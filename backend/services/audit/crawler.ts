import * as cheerio from 'cheerio';
import { fetchPage } from '../../utils/fetchPage';

/**
 * Minimal robots.txt parser — groups are separated by blank lines; each group
 * has User-agent lines + rules. The MOST SPECIFIC matching group wins
 * (a bot-specific group beats '*'), matching real crawler semantics.
 */
export function isAllowedByRobots(robotsTxt: string | null, path: string): boolean {
  if (!robotsTxt) return true; // no robots.txt → allowed

  let best: { specificity: number; disallow: string[] } | null = null;

  for (const group of robotsTxt.split(/\n\s*\n/)) {
    const agents: string[] = [];
    const disallow: string[] = [];
    for (const line of group.split('\n')) {
      const idx = line.indexOf(':');
      if (idx === -1) continue;
      const key = line.slice(0, idx).trim().toLowerCase();
      const value = line.slice(idx + 1).trim();
      if (key === 'user-agent') agents.push(value.toLowerCase());
      else if (key === 'disallow' && value) disallow.push(value);
    }
    const match = agents.find((a) => a === '*' || a.includes('flowpilot'));
    if (!match) continue;
    const specificity = match === '*' ? 0 : 1;
    if (!best || specificity > best.specificity) best = { specificity, disallow };
  }

  if (!best) return true; // no group applies to us
  return !best.disallow.some((d) => path.startsWith(d));
}

export async function fetchRobotsTxt(origin: string): Promise<'present' | 'missing' | 'error'> {
  const res = await fetchPage(`${origin}/robots.txt`, 8000);
  if (!res.ok) return 'error';
  if (res.status === 404 || res.status === 410) return 'missing';
  return res.status && res.status < 400 ? 'present' : 'error';
}

export async function fetchSitemap(origin: string): Promise<'present' | 'missing' | 'error'> {
  for (const path of ['/sitemap.xml', '/sitemap_index.xml']) {
    const res = await fetchPage(`${origin}${path}`, 8000);
    if (!res.ok) continue;
    if (res.status === 404 || res.status === 410) continue;
    if (res.status && res.status < 400 && res.body.includes('<')) return 'present';
  }
  return 'missing';
}

/**
 * Extract up to `max` internal page links from homepage HTML — same host,
 * http(s) only, no fragments/mailto/tel, deduped, homepage excluded.
 */
export function extractInternalLinks(html: string, baseUrl: string, max = 5): string[] {
  const $ = cheerio.load(html);
  const base = new URL(baseUrl);
  const seen = new Set<string>([base.origin + '/']);
  const links: string[] = [];

  $('a[href]').each((_, el) => {
    if (links.length >= max) return false;
    const href = $(el).attr('href');
    if (!href) return;
    try {
      const url = new URL(href, baseUrl);
      if (url.protocol !== 'http:' && url.protocol !== 'https:') return;
      if (url.hostname !== base.hostname) return; // internal only
      url.hash = '';
      const normalized = url.origin + url.pathname + url.search;
      if (seen.has(normalized)) return;
      seen.add(normalized);
      links.push(normalized);
    } catch {
      // malformed href — skip
    }
  });
  return links;
}
