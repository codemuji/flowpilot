import AuditRun from '../../models/AuditRun';
import Website, { IWebsite } from '../../models/Website';
import { fetchPage, FetchResult } from '../../utils/fetchPage';
import { extractInternalLinks, fetchSitemap, isAllowedByRobots } from './crawler';
import { auditPage, parsePageAudit } from './checks';
import { scoreAudit } from './scoring';
import { AuditReport, PageAudit } from './types';

const MAX_INTERNAL_PAGES = 5;

function classifyRobots(res: FetchResult): AuditReport['robotsTxt'] {
  if (!res.ok) return 'error';
  if (res.status === 404 || res.status === 410) return 'missing';
  return res.status && res.status < 400 ? 'present' : 'error';
}

/**
 * Run a full audit against a website: homepage + up to 5 internal pages,
 * robots.txt + sitemap checks, per-page checks, scored report.
 * Throws only when the homepage is unreachable — callers mark the run failed.
 */
export async function runAudit(website: IWebsite): Promise<AuditReport> {
  const url = website.url;
  const origin = new URL(url).origin;

  const homeRes = await fetchPage(url);
  if (homeRes.status === null) {
    throw new Error(`Site unreachable: ${homeRes.error || 'no response'}`);
  }
  const homePage = parsePageAudit(url, homeRes);

  const pages: PageAudit[] = [homePage];

  // robots.txt once — used for presence score AND crawl politeness
  const robotsRes = await fetchPage(`${origin}/robots.txt`, 8000);
  const robotsTxt = classifyRobots(robotsRes);
  const robotsBody = robotsRes.ok ? robotsRes.body : null;

  const sitemap = await fetchSitemap(origin);

  // Sample internal links from homepage HTML (respect robots.txt)
  const links = homeRes.ok
    ? extractInternalLinks(homeRes.body, url, MAX_INTERNAL_PAGES).filter((link) => {
        const path = new URL(link).pathname;
        return isAllowedByRobots(robotsBody, path);
      })
    : [];

  for (const link of links) {
    pages.push(await auditPage(link)); // sequential — polite crawling
  }

  const { categoryScores, overallScore, issues } = scoreAudit(pages, robotsTxt, sitemap, url);

  return {
    url,
    crawledAt: new Date().toISOString(),
    pagesCrawled: pages.length,
    categoryScores,
    overallScore,
    issues,
    pages,
    robotsTxt,
    sitemap,
  };
}

/**
 * Execute a queued AuditRun end-to-end. NEVER throws — every outcome
 * (success or failure with reason) is persisted on the run document.
 */
export async function executeAuditRun(runId: string): Promise<void> {
  const run = await AuditRun.findById(runId);
  if (!run) return;
  const website = await Website.findById(run.websiteId);
  if (!website) {
    run.status = 'failed';
    run.error = 'Website no longer exists';
    run.finishedAt = new Date();
    await run.save();
    return;
  }

  run.status = 'running';
  run.startedAt = new Date();
  run.attempts += 1;
  await run.save();

  try {
    const report = await runAudit(website);
    run.status = 'success';
    run.score = report.overallScore;
    run.report = report as unknown as Record<string, unknown>;
    website.lastAuditAt = new Date();
    await website.save();
  } catch (err) {
    run.status = 'failed';
    run.error = err instanceof Error ? err.message : 'Audit failed';
  } finally {
    run.finishedAt = new Date();
    await run.save();
  }
}
