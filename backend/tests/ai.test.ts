import 'dotenv/config';
import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import mongoose from 'mongoose';
import User from '../models/User';
import Subscription from '../models/Subscription';
import Website from '../models/Website';
import AuditRun from '../models/AuditRun';
import {
  generateSuggestionsForRun,
  validateSuggestions,
  buildAiInput,
} from '../services/ai.service';
import { AiProvider, AiProviderResult } from '../providers/ai';
import { AuditReport } from '../services/audit/types';
import { PLANS } from '../config/plans';

const uri = process.env.MONGODB_URI?.replace(
  /(mongodb(\+srv)?:\/\/[^/]+)\/[^?]*/,
  '$1/flowpilot-test'
);
const canRun = Boolean(uri);

const fakeReport: AuditReport = {
  url: 'https://example.com',
  crawledAt: new Date().toISOString(),
  pagesCrawled: 1,
  categoryScores: { technical: 80, seo: 60, accessibility: 70, performance: 90 },
  overallScore: 74,
  issues: [
    { category: 'seo', severity: 'warning', message: 'Missing meta description' },
    { category: 'accessibility', severity: 'critical', message: '3 images missing alt text' },
  ],
  pages: [],
  robotsTxt: 'missing',
  sitemap: 'missing',
};

class FakeProvider implements AiProvider {
  name = 'fake';
  calls = 0;
  constructor(private result: () => Promise<AiProviderResult>) {}
  isConfigured() { return true; }
  async generate(input: unknown) { this.calls++; return this.result(); }
}

async function makeRunWithReport(plan: 'free' | 'pro' | 'business') {
  const user = await User.create({
    email: `ai-${Date.now()}-${Math.random().toString(36).slice(2)}@example.com`,
    passwordHash: 'x', name: 'AI', role: 'user',
  });
  await Subscription.create({ userId: user._id, plan, status: 'active', provider: 'mock' });
  const site = await Website.create({ userId: user._id, url: 'https://example.com', name: 't' });
  return AuditRun.create({
    websiteId: site._id, userId: user._id, status: 'success', trigger: 'manual',
    score: 74, report: fakeReport as unknown as Record<string, unknown>,
  });
}

describe.skipIf(!canRun)('ai suggestions', () => {
  beforeAll(async () => { await mongoose.connect(uri!); });
  afterAll(async () => { await mongoose.disconnect(); });
  afterEach(async () => {
    await User.deleteMany({}); await Subscription.deleteMany({});
    await Website.deleteMany({}); await AuditRun.deleteMany({});
    delete process.env.GEMINI_API_KEY;
  });

  it('Free plan gets NO suggestions even on a direct service call', async () => {
    const run = await makeRunWithReport('free');
    const spy = new FakeProvider(async () => ({ payload: [], model: 'fake' }));
    await generateSuggestionsForRun(run._id.toString(), spy);
    const updated = await AuditRun.findById(run._id);
    expect(spy.calls).toBe(0); // provider never invoked
    expect((updated!.suggestions as { status: string }).status).toBe('failed');
    expect((updated!.suggestions as { reason: string }).reason).toBe('plan_required');
  });

  it('missing API key → deterministic rule-based fallback', async () => {
    delete process.env.GEMINI_API_KEY;
    const run = await makeRunWithReport('pro');
    // providerOverride simulates "no gemini configured": pass a provider
    // that reports isConfigured()=false
    const unconfigured = new FakeProvider(async () => ({ payload: [], model: 'x' }));
    unconfigured.isConfigured = () => false;
    await generateSuggestionsForRun(run._id.toString(), unconfigured);
    const updated = await AuditRun.findById(run._id);
    const s = updated!.suggestions as { status: string; source: string; items: { issueIndex: number }[] };
    expect(s.status).toBe('fallback');
    expect(s.source).toBe('rule-based');
    expect(s.items.length).toBeGreaterThan(0);
    expect(s.items.every((i) => i.issueIndex < fakeReport.issues.length)).toBe(true);
  });

  it('malformed model JSON does not crash — falls back', async () => {
    const run = await makeRunWithReport('business');
    const garbage = new FakeProvider(async () => ({
      payload: { not: 'an array', suggestions: 'nope' },
      model: 'fake-model',
    }));
    await generateSuggestionsForRun(run._id.toString(), garbage);
    const updated = await AuditRun.findById(run._id);
    const s = updated!.suggestions as { status: string; source: string };
    expect(s.status).toBe('fallback');
    expect(s.source).toBe('rule-based');
  });

  it('valid AI output → status ready, source ai, model recorded; second call does NOT re-call', async () => {
    const run = await makeRunWithReport('pro');
    const good = new FakeProvider(async () => ({
      payload: [
        { category: 'seo', title: 'Add meta description', detail: 'Pages lack meta descriptions', priority: 'high', issueIndex: 0 },
        { category: 'seo', title: 'Invented problem', detail: 'x', priority: 'low', issueIndex: 99 }, // dropped: bad index
        { category: 'hacking', title: 'Bad category', detail: 'x', priority: 'low', issueIndex: 0 }, // dropped
      ],
      model: 'gemini-2.0-flash',
    }));
    await generateSuggestionsForRun(run._id.toString(), good);
    await generateSuggestionsForRun(run._id.toString(), good); // must be a no-op

    expect(good.calls).toBe(1);
    const updated = await AuditRun.findById(run._id);
    const s = updated!.suggestions as {
      status: string; source: string; model: string;
      items: { title: string; issueIndex: number }[];
    };
    expect(s.status).toBe('ready');
    expect(s.source).toBe('ai');
    expect(s.model).toBe('gemini-2.0-flash');
    expect(s.items).toHaveLength(1); // only the valid item survived
    expect(s.items[0].issueIndex).toBe(0);
  });

  it('transient provider error retries once then falls back', async () => {
    const run = await makeRunWithReport('pro');
    let calls = 0;
    const flaky = new FakeProvider(async () => {
      calls++;
      const { AiProviderError } = await import('../providers/ai');
      throw new AiProviderError('HTTP 503', true, 503);
    });
    await generateSuggestionsForRun(run._id.toString(), flaky);
    expect(calls).toBe(2); // initial + exactly one retry
    const updated = await AuditRun.findById(run._id);
    expect((updated!.suggestions as { status: string }).status).toBe('fallback');
  });
});

describe('ai input + validation units', () => {
  it('buildAiInput sends scores+issues only — no page HTML/text', () => {
    const input = buildAiInput(fakeReport) as { issues: unknown[]; pages?: unknown };
    expect(input.issues).toHaveLength(2);
    expect((input as Record<string, unknown>).pages).toBeUndefined();
    expect(JSON.stringify(input)).not.toContain('<html');
  });

  it('validateSuggestions drops malformed items and out-of-range issueIndex', () => {
    const payload = [
      { category: 'seo', title: 'ok', detail: 'd', priority: 'high', issueIndex: 0 },
      { category: 'seo', title: '', detail: 'd', priority: 'high', issueIndex: 0 },       // empty title
      { category: 'seo', title: 'ok', detail: 'd', priority: 'urgent', issueIndex: 0 },   // bad priority
      { category: 'seo', title: 'ok', detail: 'd', priority: 'low', issueIndex: 5 },      // OOR index
      { category: 'seo', title: 'ok', detail: 'd', priority: 'low' },                    // missing index
      'garbage',
    ];
    const items = validateSuggestions(payload, 2);
    expect(items).toHaveLength(1);
    expect(items[0].title).toBe('ok');
  });
});
