/**
 * Seed demo accounts + websites for reviewers. Idempotent — safe to
 * re-run; upserts mean no duplicate users/sites, and audits only run
 * for sites that don't already have a successful run.
 *
 * Run: npm run seed   (uses MONGODB_URI from .env — point it at prod for live demo)
 *
 * Accounts (documented in README):
 *   admin@flowpilot.app            / AdminPass123!   — admin role
 *   demo-free@flowpilot.app        / DemoPass123!   — Free plan, 1 site
 *   demo-pro@flowpilot.app         / DemoPass123!   — Pro plan (REVIEWER):
 *       2 sites pre-audited with scores + AI suggestions, 1 site due ~70s
 *   demo-business@flowpilot.app    / DemoPass123!   — Business plan, site due ~70s
 */
import 'dotenv/config';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import User from '../models/User';
import Subscription from '../models/Subscription';
import Website from '../models/Website';
import AuditRun from '../models/AuditRun';
import { PlanId } from '../config/plans';
import { executeAuditRun } from '../services/audit/audit.service';

const DEMO_PASSWORD = 'DemoPass123!';
const ADMIN_PASSWORD = 'AdminPass123!';

async function upsertUser(email: string, name: string, role: 'user' | 'admin', hash: string) {
  return User.findOneAndUpdate(
    { email },
    { email, passwordHash: hash, name, role },
    { upsert: true, returnDocument: 'after' }
  );
}

async function upsertSubscription(userId: mongoose.Types.ObjectId, plan: PlanId) {
  await Subscription.findOneAndUpdate(
    { userId },
    { userId, plan, status: 'active', provider: 'mock', currentPeriodEnd: new Date(Date.now() + 30 * 86400e3) },
    { upsert: true }
  );
}

async function upsertSite(
  userId: mongoose.Types.ObjectId,
  url: string,
  name: string,
  nextRunAt: Date
) {
  return Website.findOneAndUpdate(
    { userId, url },
    { userId, url, name, status: 'active', nextRunAt, lockedUntil: null },
    { upsert: true, returnDocument: 'after' }
  );
}

/** Run a real audit for a site that has no successful run yet (idempotent). */
async function ensureAudited(site: { _id: mongoose.Types.ObjectId; userId: mongoose.Types.ObjectId }, label: string) {
  const existing = await AuditRun.countDocuments({ websiteId: site._id, status: 'success' });
  if (existing > 0) {
    console.log(`  ${label}: already audited, skipping`);
    return;
  }
  const run = await AuditRun.create({
    websiteId: site._id,
    userId: site.userId,
    status: 'queued',
    trigger: 'manual',
  });
  console.log(`  ${label}: auditing ${'site'} (real fetch + AI suggestions)…`);
  await executeAuditRun(run._id.toString());
  const done = await AuditRun.findById(run._id).lean();
  console.log(`  ${label}: ${done?.status} score=${done?.score ?? 'n/a'}`);
}

async function main() {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error('MONGODB_URI missing');
  await mongoose.connect(uri);

  const demoHash = await bcrypt.hash(DEMO_PASSWORD, 10);
  const adminHash = await bcrypt.hash(ADMIN_PASSWORD, 10);

  const admin = await upsertUser('admin@flowpilot.app', 'Admin', 'admin', adminHash);
  console.log(`admin: ${admin!.email} / ${ADMIN_PASSWORD}`);

  const hour = 3600e3;
  const now = Date.now();

  // Free demo — shows plan limits, audits daily
  const free = await upsertUser('demo-free@flowpilot.app', 'Demo free', 'user', demoHash);
  await upsertSubscription(free!._id, 'free');
  await upsertSite(free!._id, 'https://example.com', 'free demo site', new Date(now + 23 * hour));
  console.log(`free: ${free!.email} / ${DEMO_PASSWORD}`);

  // Pro demo — THE reviewer account: 2 pre-audited sites + 1 due soon
  const pro = await upsertUser('demo-pro@flowpilot.app', 'Demo pro', 'user', demoHash);
  await upsertSubscription(pro!._id, 'pro');
  const proAudited1 = await upsertSite(pro!._id, 'https://codemuji.com', 'pro site 1 — codemuji', new Date(now + hour));
  const proAudited2 = await upsertSite(pro!._id, 'https://www.iana.org', 'pro site 2 — iana', new Date(now + 2 * hour));
  const proSoon = await upsertSite(pro!._id, 'https://example.com', 'pro site 3 — due soon', new Date(now + 70e3));
  console.log(`pro: ${pro!.email} / ${DEMO_PASSWORD} — auditing 2 sites (may take ~1min)…`);
  await ensureAudited(proAudited1!, 'pro/codemuji.com');
  await ensureAudited(proAudited2!, 'pro/iana.org');
  console.log(`  pro/example.com nextRunAt=${proSoon!.nextRunAt?.toISOString()}`);

  // Business demo — priority queue + 15-min cadence, site due ~70s
  const biz = await upsertUser('demo-business@flowpilot.app', 'Demo business', 'user', demoHash);
  await upsertSubscription(biz!._id, 'business');
  const bizSite = await upsertSite(biz!._id, 'https://codemuji.com', 'business demo site', new Date(now + 70e3));
  console.log(`business: ${biz!.email} / ${DEMO_PASSWORD} site=codemuji.com nextRunAt=${bizSite!.nextRunAt?.toISOString()}`);

  await mongoose.disconnect();
  console.log('Seed complete.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
