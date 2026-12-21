import { AuditIssue, AuditReport, IssueSeverity, PageAudit } from './types';

/**
 * Scoring rubric (documented in DECISIONS.md):
 * - technical (25%): HTTPS, homepage status <400, pages reachable
 * - seo (30%): title, meta description, H1, robots.txt, sitemap, structured data
 * - accessibility (20%): image alt-text coverage across crawled pages
 * - performance (25%): MOCK Core Web Vitals estimate from response time +
 *   page size — real CWV needs Lighthouse/PSI, out of scope (see DECISIONS.md)
 * Overall = weighted average, 0–100.
 */
const WEIGHTS = { technical: 0.25, seo: 0.3, accessibility: 0.2, performance: 0.25 } as const;

function clamp(n: number) {
  return Math.max(0, Math.min(100, Math.round(n)));
}

function avgResponseTime(pages: PageAudit[]): number | null {
  const times = pages.map((p) => p.responseTimeMs).filter((t): t is number => t !== null);
  if (!times.length) return null;
  return times.reduce((a, b) => a + b, 0) / times.length;
}

function technicalScore(pages: PageAudit[], url: string): number {
  let score = 0;
  const home = pages[0];
  if (url.startsWith('https://')) score += 40;
  if (home?.status !== null && home?.status !== undefined && home.status < 400) score += 40;
  const reachable = pages.filter((p) => p.status !== null && p.status < 500).length;
  score += pages.length ? (reachable / pages.length) * 20 : 0;
  return clamp(score);
}

function seoScore(pages: PageAudit[], robotsTxt: AuditReport['robotsTxt'], sitemap: AuditReport['sitemap']): number {
  const home = pages[0];
  let score = 0;
  if (home?.title) score += 25;
  if (home?.metaDescription) score += 20;
  if ((home?.h1Count ?? 0) >= 1) score += 20;
  if (robotsTxt === 'present') score += 10;
  if (sitemap === 'present') score += 15;
  if (pages.some((p) => p.hasStructuredData)) score += 10;
  return clamp(score);
}

function accessibilityScore(pages: PageAudit[]): number {
  const total = pages.reduce((s, p) => s + p.imagesTotal, 0);
  if (!total) return 100; // no images → nothing to miss
  const missing = pages.reduce((s, p) => s + p.imagesMissingAlt, 0);
  return clamp(((total - missing) / total) * 100);
}

function performanceScore(pages: PageAudit[]): number {
  const ms = avgResponseTime(pages);
  const size = pages.reduce((s, p) => s + (p.sizeBytes ?? 0), 0) / Math.max(pages.length, 1);
  // MOCK estimate — real CWV requires Lighthouse. See DECISIONS.md.
  const timeScore = ms === null ? 0 : ms < 1000 ? 100 : ms < 2500 ? 70 : ms < 4000 ? 40 : 20;
  const sizeScore = size < 500_000 ? 100 : size < 1_000_000 ? 80 : size < 2_000_000 ? 60 : 40;
  return clamp((timeScore + sizeScore) / 2);
}

export function buildIssues(
  pages: PageAudit[],
  robotsTxt: AuditReport['robotsTxt'],
  sitemap: AuditReport['sitemap'],
  url: string
): AuditIssue[] {
  const issues: AuditIssue[] = [];
  const home = pages[0];
  const push = (category: AuditIssue['category'], severity: IssueSeverity, message: string) =>
    issues.push({ category, severity, message });

  if (!url.startsWith('https://')) push('technical', 'warning', 'Site is not served over HTTPS');
  if (home?.status === null || home?.status === undefined) {
    push('technical', 'critical', `Homepage unreachable: ${home?.error || 'no response'}`);
  } else if (home.status >= 400) {
    push('technical', 'critical', `Homepage returned HTTP ${home.status}`);
  }
  const slow = pages.filter((p) => (p.responseTimeMs ?? 0) > 3000);
  if (slow.length) push('performance', 'warning', `${slow.length} page(s) respond slower than 3s`);

  if (!home?.title) push('seo', 'warning', 'Missing <title> tag');
  else if (home.title.length > 60) push('seo', 'info', 'Title tag is longer than 60 characters');
  if (!home?.metaDescription) push('seo', 'warning', 'Missing meta description');
  if ((home?.h1Count ?? 0) === 0) push('seo', 'warning', 'No H1 heading found');
  if ((home?.h1Count ?? 0) > 1) push('seo', 'info', 'Multiple H1 headings found');
  if (robotsTxt === 'missing') push('seo', 'info', 'No robots.txt found');
  if (sitemap === 'missing') push('seo', 'info', 'No sitemap.xml found');
  if (!pages.some((p) => p.hasStructuredData)) push('seo', 'info', 'No structured data (schema.org) detected');

  const totalImg = pages.reduce((s, p) => s + p.imagesTotal, 0);
  const missingAlt = pages.reduce((s, p) => s + p.imagesMissingAlt, 0);
  if (missingAlt > 0) {
    push('accessibility', 'warning', `${missingAlt} of ${totalImg} images missing alt text`);
  }
  return issues;
}

export function scoreAudit(
  pages: PageAudit[],
  robotsTxt: AuditReport['robotsTxt'],
  sitemap: AuditReport['sitemap'],
  url: string
) {
  const categoryScores = {
    technical: technicalScore(pages, url),
    seo: seoScore(pages, robotsTxt, sitemap),
    accessibility: accessibilityScore(pages),
    performance: performanceScore(pages),
  };
  const overallScore = clamp(
    categoryScores.technical * WEIGHTS.technical +
      categoryScores.seo * WEIGHTS.seo +
      categoryScores.accessibility * WEIGHTS.accessibility +
      categoryScores.performance * WEIGHTS.performance
  );
  return { categoryScores, overallScore, issues: buildIssues(pages, robotsTxt, sitemap, url) };
}
