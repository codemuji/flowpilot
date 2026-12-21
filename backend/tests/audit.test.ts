import { describe, it, expect } from 'vitest';
import { scoreAudit } from '../services/audit/scoring';
import { isAllowedByRobots, extractInternalLinks } from '../services/audit/crawler';
import { parsePageAudit } from '../services/audit/checks';
import type { PageAudit } from '../services/audit/types';

function page(overrides: Partial<PageAudit> = {}): PageAudit {
  return {
    url: 'https://example.com/',
    status: 200,
    responseTimeMs: 500,
    sizeBytes: 100_000,
    title: 'Example Domain',
    metaDescription: 'A description',
    h1Count: 1,
    headingCount: 3,
    imagesTotal: 2,
    imagesMissingAlt: 0,
    internalLinks: 5,
    hasStructuredData: true,
    ...overrides,
  };
}

describe('audit scoring', () => {
  it('scores a healthy page high across categories', () => {
    const result = scoreAudit([page()], 'present', 'present', 'https://example.com');
    expect(result.overallScore).toBeGreaterThan(80);
    expect(result.categoryScores.seo).toBe(100);
    expect(result.categoryScores.accessibility).toBe(100);
    expect(result.issues).toHaveLength(0);
  });

  it('penalizes missing SEO basics and generates issues', () => {
    const bad = page({ title: null, metaDescription: null, h1Count: 0, hasStructuredData: false });
    const result = scoreAudit([bad], 'missing', 'missing', 'http://example.com');
    expect(result.categoryScores.seo).toBeLessThan(50);
    expect(result.overallScore).toBeLessThan(80);
    const messages = result.issues.map((i) => i.message).join(' ');
    expect(messages).toMatch(/title/i);
    expect(messages).toMatch(/meta description/i);
    expect(messages).toMatch(/H1/i);
    expect(messages).toMatch(/HTTPS/i);
  });

  it('penalizes accessibility for missing alt text', () => {
    const result = scoreAudit(
      [page({ imagesTotal: 4, imagesMissingAlt: 2 })],
      'present',
      'present',
      'https://example.com'
    );
    expect(result.categoryScores.accessibility).toBe(50);
    expect(result.issues.some((i) => i.category === 'accessibility')).toBe(true);
  });

  it('marks unreachable homepage as critical', () => {
    const down = page({ status: null, error: 'Timeout', responseTimeMs: 10000 });
    const result = scoreAudit([down], 'error', 'error', 'https://example.com');
    expect(result.categoryScores.technical).toBeLessThan(50);
    expect(result.issues.some((i) => i.severity === 'critical')).toBe(true);
  });
});

describe('robots.txt parsing', () => {
  it('allows when no robots.txt', () => {
    expect(isAllowedByRobots(null, '/anything')).toBe(true);
  });

  it('blocks disallowed paths for * agent', () => {
    const robots = 'User-agent: *\nDisallow: /admin\nDisallow: /private';
    expect(isAllowedByRobots(robots, '/admin/panel')).toBe(false);
    expect(isAllowedByRobots(robots, '/public/page')).toBe(true);
  });

  it('respects our bot-specific group', () => {
    const robots = 'User-agent: FlowPilotBot\nDisallow: /\n\nUser-agent: *\nDisallow:';
    expect(isAllowedByRobots(robots, '/page')).toBe(false);
  });
});

describe('internal link extraction', () => {
  const html = `
    <html><body>
      <a href="/about">About</a>
      <a href="https://example.com/contact?x=1#top">Contact</a>
      <a href="https://other.com/external">External</a>
      <a href="mailto:a@b.com">Mail</a>
      <a href="/about">Dup</a>
      <a href="#section">Anchor</a>
    </body></html>`;

  it('keeps same-host http(s) links only, deduped, no fragments', () => {
    const links = extractInternalLinks(html, 'https://example.com/', 5);
    expect(links).toContain('https://example.com/about');
    expect(links).toContain('https://example.com/contact?x=1');
    expect(links).not.toContain('https://other.com/external');
    expect(links.filter((l) => l.includes('/about'))).toHaveLength(1);
  });
});

describe('page parsing', () => {
  it('extracts SEO + accessibility fields from HTML', () => {
    const html = `<html><head><title>Hi</title>
      <meta name="description" content="desc"></head><body>
      <h1>One</h1><h2>Two</h2>
      <img src="a.png"><img src="b.png" alt=""><img src="c.png" alt="pic">
      <script type="application/ld+json">{}</script>
      <a href="/x">x</a><a href="/y">y</a>
    </body></html>`;
    const page = parsePageAudit('https://example.com/', {
      ok: true,
      status: 200,
      body: html,
      responseTimeMs: 100,
      finalUrl: 'https://example.com/',
    });
    expect(page.title).toBe('Hi');
    expect(page.metaDescription).toBe('desc');
    expect(page.h1Count).toBe(1);
    expect(page.imagesTotal).toBe(3);
    expect(page.imagesMissingAlt).toBe(1); // only the one without alt attr
    expect(page.hasStructuredData).toBe(true);
    expect(page.internalLinks).toBe(2);
  });
});
