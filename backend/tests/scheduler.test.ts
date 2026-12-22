import 'dotenv/config';
import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import mongoose from 'mongoose';
import User from '../models/User';
import Subscription from '../models/Subscription';
import Website from '../models/Website';
import AuditRun from '../models/AuditRun';
import { scanDueAudits } from '../services/scheduler.service';
import { isTransientAuditError } from '../services/audit/audit.service';
import { PLANS } from '../config/plans';

const uri = process.env.MONGODB_URI?.replace(
  /(mongodb(\+srv)?:\/\/[^/]+)\/[^?]*/,
  '$1/flowpilot-test'
);
const canRun = Boolean(uri);

async function makeUser(plan: 'free' | 'pro' | 'business' = 'free') {
  const user = await User.create({
    email: `sched-${Date.now()}-${Math.random().toString(36).slice(2)}@example.com`,
    passwordHash: 'x',
    name: 'Sched',
    role: 'user',
  });
  await Subscription.create({ userId: user._id, plan, status: 'active', provider: 'mock' });
  return user;
}

async function makeSite(userId: mongoose.Types.ObjectId, opts: {
  url?: string; status?: string; nextRunAt?: Date | null; lockedUntil?: Date | null;
} = {}) {
  return Website.create({
    userId,
    url: opts.url || 'https://example.com',
    name: 't',
    status: (opts.status as 'active' | 'paused') || 'active',
    nextRunAt: opts.nextRunAt === undefined ? new Date(Date.now() - 1000) : opts.nextRunAt,
    lockedUntil: opts.lockedUntil ?? null,
  });
}

describe.skipIf(!canRun)('scheduler', () => {
  beforeAll(async () => {
    await mongoose.connect(uri!);
  });
  afterAll(async () => {
    await mongoose.disconnect();
  });
  afterEach(async () => {
    await User.deleteMany({});
    await Subscription.deleteMany({});
    await Website.deleteMany({});
    await AuditRun.deleteMany({});
  });

  it('two concurrent scanners produce exactly one run for the same site', async () => {
    const user = await makeUser('pro');
    const site = await makeSite(user._id);

    const [a, b] = await Promise.all([scanDueAudits(), scanDueAudits()]);
    expect(a.claimed + b.claimed).toBe(1);

    const runs = await AuditRun.find({ websiteId: site._id });
    expect(runs).toHaveLength(1);
    expect(runs[0].trigger).toBe('schedule');
    expect(runs[0].runKey).toBe(`${site._id.toString()}:${site.nextRunAt!.toISOString()}`);
  });

  it('same runKey upserted twice yields one document', async () => {
    const user = await makeUser();
    const site = await makeSite(user._id);
    const runKey = `key-${Date.now()}`;
    const base = { websiteId: site._id, userId: user._id, status: 'queued', trigger: 'schedule', runKey };

    const r1 = await AuditRun.findOneAndUpdate({ runKey }, { $setOnInsert: base }, { upsert: true, returnDocument: 'after' });
    const r2 = await AuditRun.findOneAndUpdate({ runKey }, { $setOnInsert: base }, { upsert: true, returnDocument: 'after' });

    expect(r1!._id.toString()).toBe(r2!._id.toString());
    expect(await AuditRun.countDocuments({ runKey })).toBe(1);
  });

  it('paused websites are never picked up', async () => {
    const user = await makeUser();
    await makeSite(user._id, { status: 'paused' });
    const res = await scanDueAudits();
    expect(res.claimed).toBe(0);
    expect(await AuditRun.countDocuments({})).toBe(0);
  });

  it('site overdue by 3 days runs once and nextRunAt lands in the future', async () => {
    const user = await makeUser('free'); // 24h interval
    const threeDaysAgo = new Date(Date.now() - 3 * 86400e3);
    const site = await makeSite(user._id, { nextRunAt: threeDaysAgo });

    const res = await scanDueAudits();
    expect(res.claimed).toBe(1);

    const runs = await AuditRun.find({ websiteId: site._id });
    expect(runs).toHaveLength(1);
    expect(runs[0].status).toBe('success'); // example.com is reachable

    const updated = await Website.findById(site._id);
    // No catch-up storm: scheduledFor+24h is still ~2 days past, so
    // nextRunAt must be now+24h — one interval from NOW.
    const expectedMin = Date.now() + PLANS.free.auditIntervalMinutes * 60e3 - 5000;
    expect(updated!.nextRunAt!.getTime()).toBeGreaterThan(expectedMin);
    expect(updated!.lockedUntil).toBeNull();
  });

  it('Business sites are claimed before Pro/Free when slots are scarce', async () => {
    // 4 due sites, 3 slots → the NEWEST free site should be left behind.
    const freeUser = await makeUser('free');
    const proUser = await makeUser('pro');
    const bizUser = await makeUser('business');
    const old = new Date(Date.now() - 3600e3);

    const bizSite = await makeSite(bizUser._id, { url: 'https://example.com/?b=1', nextRunAt: old });
    const proSite = await makeSite(proUser._id, { url: 'https://example.com/?p=1', nextRunAt: old });
    const freeOld = await makeSite(freeUser._id, { url: 'https://example.com/?f1=1', nextRunAt: old });
    const freeNew = await makeSite(freeUser._id, { url: 'https://example.com/?f2=1', nextRunAt: new Date() });

    const res = await scanDueAudits();
    expect(res.claimed).toBe(3);

    const ranUrls = (await AuditRun.find({}).lean()).map((r) =>
      // runs store websiteId; map back via sites
      r.websiteId.toString()
    );
    const claimedIds = new Set(ranUrls);
    expect(claimedIds.has(bizSite._id.toString())).toBe(true);
    expect(claimedIds.has(proSite._id.toString())).toBe(true);
    expect(claimedIds.has(freeOld._id.toString())).toBe(true);
    expect(claimedIds.has(freeNew._id.toString())).toBe(false);
    // freeNew stays due for the next scan — untouched
    const untouched = await Website.findById(freeNew._id);
    expect(untouched!.lockedUntil).toBeNull();
  });

  it('a locked site is skipped until the lock expires', async () => {
    const user = await makeUser();
    await makeSite(user._id, { lockedUntil: new Date(Date.now() + 60_000) });
    const res = await scanDueAudits();
    expect(res.claimed).toBe(0);
    expect(await AuditRun.countDocuments({})).toBe(0);
  });
});

describe('retry classification', () => {
  it('transient: timeout, socket resets, fetch failures', () => {
    expect(isTransientAuditError(new Error('Timeout after 10000ms'))).toBe(true);
    expect(isTransientAuditError(new Error('Site unreachable: ECONNREFUSED: fetch failed'))).toBe(true);
    expect(isTransientAuditError(new Error('fetch failed'))).toBe(true);
    expect(isTransientAuditError(new Error('socket hang up'))).toBe(true);
  });
  it('permanent: DNS, 4xx, SSRF/validation', () => {
    expect(isTransientAuditError(new Error('Site unreachable: ENOTFOUND: nope.invalid'))).toBe(false);
    expect(isTransientAuditError(new Error('getaddrinfo EAI_AGAIN host'))).toBe(false);
    expect(isTransientAuditError(new Error('Site unreachable: HTTP 404'))).toBe(false);
    expect(isTransientAuditError(new Error('URL targets a private IP address'))).toBe(false);
    expect(isTransientAuditError(new Error('Invalid URL scheme'))).toBe(false);
  });
});
