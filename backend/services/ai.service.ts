import AuditRun from '../models/AuditRun';
import { AuditReport } from './audit/types';
import { getUserPlan } from './billing.service';
import { PLANS } from '../config/plans';
import {
  AiProvider,
  AiProviderError,
  AiSuggestionItem,
  GeminiProvider,
  getGeminiProvider,
  RuleBasedProvider,
} from '../providers/ai';

/**
 * AI suggestions for a completed audit run.
 *
 * Rules (from spec):
 * - Input is the structured report JSON ONLY — never raw HTML.
 * - Plan gate is server-side: Free plan never reaches a provider.
 * - Generate ONCE per run; the result is stored on the run document.
 *   Viewing the report again never re-calls the model.
 * - AI failure never fails the audit: status pending → ready (AI) /
 *   fallback (rule-based) / failed. One retry on transient errors only.
 * - Model output is untrusted: validated item-by-item, malformed items
 *   dropped, suggestions must cite a real issueIndex from the report.
 */

const VALID_CATEGORIES = new Set(['technical', 'seo', 'accessibility', 'performance', 'general']);
const MAX_ITEMS = 5;
const MAX_INPUT_CHARS = 8000;

interface SuggestionsDoc {
  status: 'pending' | 'ready' | 'fallback' | 'failed';
  source: 'ai' | 'rule-based' | null;
  model: string | null;
  items: AiSuggestionItem[];
  generatedAt: string;
  reason?: string;
}

/** Compact report → the ONLY thing the model ever sees. No page HTML,
 *  no full page text — scores + issue list, hard-capped in size. */
export function buildAiInput(report: AuditReport): unknown {
  const issues = report.issues.slice(0, 20).map((i) => ({
    category: i.category,
    severity: i.severity,
    message: i.message.slice(0, 300),
  }));
  return {
    overallScore: report.overallScore,
    categoryScores: report.categoryScores,
    robotsTxt: report.robotsTxt,
    sitemap: report.sitemap,
    pagesCrawled: report.pagesCrawled,
    issues,
    issuesTruncated: report.issues.length > issues.length,
  };
}

function capInput(input: unknown): unknown {
  const json = JSON.stringify(input);
  if (json.length <= MAX_INPUT_CHARS) return input;
  // Shrink issues further rather than sending an oversized prompt.
  const copy = JSON.parse(json) as { issues?: unknown[] };
  if (Array.isArray(copy.issues)) copy.issues = copy.issues.slice(0, 10);
  return copy;
}

/**
 * Validate untrusted model output. Returns only well-formed items whose
 * issueIndex points at a real issue in the sent report — invented
 * problems are dropped here, not trusted.
 */
export function validateSuggestions(payload: unknown, issueCount: number): AiSuggestionItem[] {
  const list = Array.isArray(payload)
    ? payload
    : (payload as { suggestions?: unknown[] })?.suggestions;
  if (!Array.isArray(list)) return [];

  const valid: AiSuggestionItem[] = [];
  for (const raw of list) {
    if (valid.length >= MAX_ITEMS) break;
    const item = raw as Partial<AiSuggestionItem>;
    if (
      typeof item.category !== 'string' ||
      !VALID_CATEGORIES.has(item.category) ||
      typeof item.title !== 'string' || !item.title.trim() || item.title.length > 140 ||
      typeof item.detail !== 'string' || !item.detail.trim() || item.detail.length > 400 ||
      (item.priority !== 'high' && item.priority !== 'medium' && item.priority !== 'low') ||
      typeof item.issueIndex !== 'number' ||
      !Number.isInteger(item.issueIndex) ||
      item.issueIndex < 0 ||
      item.issueIndex >= issueCount
    ) {
      continue; // malformed or references a nonexistent issue — drop it
    }
    valid.push({
      category: item.category,
      title: item.title.trim(),
      detail: item.detail.trim(),
      priority: item.priority,
      issueIndex: item.issueIndex,
    });
  }
  return valid;
}

async function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

/**
 * Generate (or return cached) suggestions for a run. Never throws —
 * every outcome is persisted on run.suggestions.
 * `providerOverride` exists for tests.
 */
export async function generateSuggestionsForRun(
  runId: string,
  providerOverride?: AiProvider
): Promise<void> {
  const run = await AuditRun.findById(runId);
  if (!run || !run.report) return;

  // Generate once: a completed generation is never repeated.
  const existing = run.suggestions as SuggestionsDoc | null;
  if (existing && (existing.status === 'ready' || existing.status === 'fallback')) return;

  const report = run.report as unknown as AuditReport;
  const userPlan = await getUserPlan(run.userId.toString());

  // Server-side plan gate — Free gets nothing, even on a direct call.
  if (!PLANS[userPlan].aiSuggestions) {
    run.suggestions = {
      status: 'failed',
      source: null,
      model: null,
      items: [],
      generatedAt: new Date().toISOString(),
      reason: 'plan_required',
    } satisfies SuggestionsDoc;
    await run.save();
    return;
  }

  run.suggestions = {
    status: 'pending',
    source: null,
    model: null,
    items: [],
    generatedAt: new Date().toISOString(),
  } satisfies SuggestionsDoc;
  await run.save();

  const input = capInput(buildAiInput(report));
  const issueCount = (report.issues || []).length;
  const gemini = providerOverride || getGeminiProvider();
  const fallback = new RuleBasedProvider();

  const finish = async (doc: SuggestionsDoc) => {
    run.suggestions = doc as unknown as Record<string, unknown>;
    await run.save();
  };

  // AI path — only if a provider is configured.
  let aiFailureReason = 'ai_not_configured';
  if (gemini.isConfigured()) {
    aiFailureReason = 'ai_error';
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const { payload, model } = await gemini.generate(input);
        const items = validateSuggestions(payload, issueCount);
        if (items.length === 0) {
          // Garbage-but-parseable output → straight to fallback, no retry.
          aiFailureReason = 'ai_empty_or_invalid_output';
          break;
        }
        await finish({
          status: 'ready',
          source: 'ai',
          model,
          items,
          generatedAt: new Date().toISOString(),
        });
        return;
      } catch (err) {
        aiFailureReason = err instanceof Error ? err.message : 'ai_error';
        const transient = err instanceof AiProviderError ? err.transient : true;
        if (!transient || attempt === 2) break;
        await sleep(800 + Math.floor(Math.random() * 400)); // one retry, backoff+jitter
      }
    }
  }

  // Fallback path — deterministic, always works. Record WHY the AI path
  // was skipped so Render logs / the UI can show the real cause
  // (missing key, dead model, quota, timeout) instead of a silent swap.
  console.warn(`[ai] run ${runId}: falling back to rule-based (${aiFailureReason})`);
  try {
    const { payload, model } = await fallback.generate(input);
    const items = validateSuggestions(payload, issueCount);
    await finish({
      status: 'fallback',
      source: 'rule-based',
      model,
      items,
      generatedAt: new Date().toISOString(),
      reason: aiFailureReason.slice(0, 200),
    });
  } catch (err) {
    await finish({
      status: 'failed',
      source: null,
      model: null,
      items: [],
      generatedAt: new Date().toISOString(),
      reason: err instanceof Error ? err.message : 'suggestion generation failed',
    });
  }
}
