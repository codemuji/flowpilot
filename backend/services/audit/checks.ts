import * as cheerio from 'cheerio';
import { fetchPage, FetchResult } from '../../utils/fetchPage';
import { PageAudit } from './types';

/** Parse an already-fetched page into per-page check results. */
export function parsePageAudit(url: string, res: FetchResult): PageAudit {
  const base: PageAudit = {
    url,
    status: res.status,
    responseTimeMs: res.responseTimeMs,
    sizeBytes: res.ok ? Buffer.byteLength(res.body, 'utf8') : null,
    title: null,
    metaDescription: null,
    h1Count: 0,
    headingCount: 0,
    imagesTotal: 0,
    imagesMissingAlt: 0,
    internalLinks: 0,
    hasStructuredData: false,
  };

  if (!res.ok || !res.body) {
    return { ...base, error: res.error || `HTTP ${res.status ?? 'no response'}` };
  }

  const $ = cheerio.load(res.body);
  base.title = $('title').first().text().trim() || null;
  base.metaDescription =
    $('meta[name="description"]').attr('content')?.trim() ||
    $('meta[property="og:description"]').attr('content')?.trim() ||
    null;
  base.h1Count = $('h1').length;
  base.headingCount = $('h1,h2,h3,h4,h5,h6').length;
  base.imagesTotal = $('img').length;
  base.imagesMissingAlt = $('img').filter((_, el) => {
    const alt = $(el).attr('alt');
    return alt === undefined; // missing attribute entirely (alt="" is valid)
  }).length;
  base.hasStructuredData =
    $('script[type="application/ld+json"]').length > 0 ||
    $('[itemtype]').length > 0;
  base.internalLinks = $('a[href]').length;

  return base;
}

/** Fetch one page and extract every per-page check we score. */
export async function auditPage(url: string): Promise<PageAudit> {
  return parsePageAudit(url, await fetchPage(url));
}
