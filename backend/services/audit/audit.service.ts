import AuditRun from '../../models/AuditRun';
import Website, { IWebsite } from '../../models/Website';
import { fetchPage, FetchResult } from '../../utils/fetchPage';
import { extractInternalLinks, fetchSitemap, isAllowedByRobots } from './crawler';
import { auditPage, parsePageAudit } from './checks';
import { scoreAudit } from './scoring';
import { generateSuggestionsForRun } from '../ai.service';
import { AuditReport, PageAudit } from './types';

const MAX_INTERNAL_PAGES = 5;
const MAX_ATTEMPTS = 3;

/**
 * Retry policy: transient failures (network, timeout, 5xx-ish socket errors)
 * get up to MAX_ATTEMPTS tries with backoff+jitter. Permanent failures
 * (DNS NXDOMAIN, 4xx, SSRF/validation) fail immediately — retrying a
 * nonexistent domain or a blocked address just wastes time.
 */
export function isTransientAuditError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  if (/enotfound|eai_again|getaddrinfo|eai_nodata|nxdomain|err_name_not_resolved/i.test(msg)) {
    return false; // DNS — permanent
  }
  if (/\b40[0-9]\b/.test(msg) || /ssrf|private (ip|address)|not allowed|invalid url/i.test(msg)) {
    return false; // 4xx / SSRF / validation — permanent
  }
  return /timeout|timed out|abort|econnreset|econnrefused|etimedout|econnaborted|socket|fetch failed|network|unreachable|ehostunreach|enetunreach|502|503|504|500/i.test(msg);
}

function retryDelayMs(attempt: number): number {
  // exponential backoff 1s, 2s + up to 500ms jitter
  return attempt * 1000 + Math.floor(Math.random() * 500);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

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
export interface ExecuteOptions {
  /** Set for scheduled runs: the nextRunAt value that made this run due. */
  scheduledFor?: Date;
  /** Plan audit interval (minutes) captured at scan time. */
  intervalMinutes?: number;
}

export async function executeAuditRun(runId: string, opts: ExecuteOptions = {}): Promise<void> {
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
  run.attempts = 0;
  await run.save();

  let report: AuditReport | null = null;
  let lastError: Error | null = null;

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    run.attempts = attempt;
    try {
      report = await runAudit(website);
      lastError = null;
      break;
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err));
      run.error = lastError.message;
      const transient = isTransientAuditError(lastError);
      if (!transient || attempt === MAX_ATTEMPTS) break;
      await sleep(retryDelayMs(attempt));
    }
  }

  run.finishedAt = new Date();
  if (report) {
    run.status = 'success';
    run.score = report.overallScore;
    run.report = report as unknown as Record<string, unknown>;
    website.lastAuditAt = new Date();
    await website.save();
    await run.save();
    // AI suggestions are a post-audit bonus: generate once, store on the
    // run, and never let an AI failure change the audit outcome.
    await generateSuggestionsForRun(run._id.toString()).catch((err) =>
      console.error(`Suggestion generation failed for run ${run._id}:`, err)
    );
  } else {
    run.status = 'failed';
    run.error = lastError?.message || 'Audit failed';
  }
  await run.save();

  // Scheduled runs advance the cadence; manual runs never touch nextRunAt.
  if (opts.scheduledFor && opts.intervalMinutes) {
    const intervalMs = opts.intervalMinutes * 60_000;
    const fromSchedule = new Date(opts.scheduledFor.getTime() + intervalMs);
    const now = Date.now();
    // If the server slept through scheduled slots, don't storm-catch-up:
    // the next run is one interval from NOW, not one per missed slot.
    const nextRunAt = fromSchedule.getTime() > now ? fromSchedule : new Date(now + intervalMs);
    await Website.updateOne(
      { _id: website._id },
      { $set: { nextRunAt, lockedUntil: null } }
    );
  }
}
