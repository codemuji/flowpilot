/** Shared types for the audit engine and the report stored on AuditRun. */

export interface PageAudit {
  url: string;
  status: number | null;
  responseTimeMs: number | null;
  sizeBytes: number | null;
  title: string | null;
  metaDescription: string | null;
  h1Count: number;
  headingCount: number;
  imagesTotal: number;
  imagesMissingAlt: number;
  internalLinks: number;
  hasStructuredData: boolean;
  error?: string;
}

export type IssueSeverity = 'critical' | 'warning' | 'info';

export interface AuditIssue {
  category: 'technical' | 'seo' | 'accessibility' | 'performance';
  severity: IssueSeverity;
  message: string;
}

export interface AuditReport {
  url: string;
  crawledAt: string;
  pagesCrawled: number;
  categoryScores: {
    technical: number;
    seo: number;
    accessibility: number;
    performance: number;
  };
  overallScore: number;
  issues: AuditIssue[];
  pages: PageAudit[];
  robotsTxt: 'present' | 'missing' | 'error';
  sitemap: 'present' | 'missing' | 'error';
}
