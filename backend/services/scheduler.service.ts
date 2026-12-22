import mongoose from 'mongoose';
import Agenda from 'agenda';
import Website, { IWebsite } from '../models/Website';
import Subscription from '../models/Subscription';
import AuditRun from '../models/AuditRun';
import { PLANS, PlanId } from '../config/plans';
import { executeAuditRun } from './audit/audit.service';

/**
 * ONE recurring scanner job (every 1 minute) — NOT one cron per website.
 * The scanner queries due websites, claims them atomically, and runs
 * audits with bounded parallelism. Scaling to N websites costs the same
 * single job; per-website cron would mean N agenda jobs + N mongo
 * round-trips per minute.
 */

const SCAN_JOB = 'scan-due-audits';
const SCAN_INTERVAL = '1 minute';
const MAX_PARALLEL_AUDITS = 3;
const CLAIM_LOCK_MS = 5 * 60 * 1000; // claim expires if the runner dies

let agenda: Agenda | null = null;
// In-process concurrency guard — Render runs a single instance, so a
// module counter is an accurate global cap.
let inFlight = 0;

interface DueSite {
  website: IWebsite;
  scheduledFor: Date;
  intervalMinutes: number;
}

/** Plan rank for queue ordering: Business audits jump ahead of Pro/Free. */
function planRank(plan: PlanId | undefined): number {
  return plan === 'business' ? 0 : plan === 'pro' ? 1 : 2;
}

/**
 * Find due websites (active, nextRunAt <= now, lock free/expired),
 * order Business-first then oldest-due, atomically claim up to the
 * available parallel slots, and execute each claimed audit.
 * Exported for tests — does not require Agenda to be running.
 */
export async function scanDueAudits(): Promise<{ claimed: number }> {
  const now = new Date();
  const due = await Website.find({
    status: 'active',
    nextRunAt: { $lte: now, $ne: null },
    $or: [
      { lockedUntil: { $exists: false } },
      { lockedUntil: null },
      { lockedUntil: { $lte: now } },
    ],
  }).limit(50);

  if (!due.length) return { claimed: 0 };

  // Batch-load owner subscriptions once — plan decides BOTH queue order
  // and the audit interval for the next scheduling window.
  const userIds = [...new Set(due.map((w) => w.userId.toString()))];
  const subs = await Subscription.find({ userId: { $in: userIds } }).lean();
  const planByUser = new Map(subs.map((s) => [s.userId.toString(), s.plan as PlanId]));

  const slots = Math.max(0, MAX_PARALLEL_AUDITS - inFlight);
  if (!slots) return { claimed: 0 };

  const ordered = due
    .map((website) => {
      const plan = planByUser.get(website.userId.toString()) || 'free';
      return {
        website,
        plan,
        scheduledFor: website.nextRunAt as Date,
        intervalMinutes: PLANS[plan].auditIntervalMinutes,
      };
    })
    .sort(
      (a, b) =>
        planRank(a.plan) - planRank(b.plan) ||
        a.scheduledFor.getTime() - b.scheduledFor.getTime()
    );

  const claimed: DueSite[] = [];
  for (const site of ordered) {
    if (claimed.length >= slots) break;
    const doc = await Website.findOneAndUpdate(
      {
        _id: site.website._id,
        status: 'active',
        nextRunAt: site.scheduledFor, // still due at the same instant
        $or: [
          { lockedUntil: { $exists: false } },
          { lockedUntil: null },
          { lockedUntil: { $lte: now } },
        ],
      },
      { $set: { lockedUntil: new Date(now.getTime() + CLAIM_LOCK_MS) } },
      { returnDocument: 'after' }
    );
    if (doc) claimed.push(site);
  }

  inFlight += claimed.length;
  try {
    await Promise.allSettled(claimed.map((site) => runScheduledAudit(site)));
  } finally {
    inFlight -= claimed.length;
  }
  return { claimed: claimed.length };
}

/**
 * One claimed site → one AuditRun document, idempotent on runKey.
 * runKey = websiteId:scheduledFor — the nextRunAt value that made the
 * site due, NOT execution time. A crash+retry of the same scheduled
 * slot produces the same runKey → upsert → still one document.
 */
async function runScheduledAudit({ website, scheduledFor, intervalMinutes }: DueSite): Promise<void> {
  const runKey = `${website._id.toString()}:${scheduledFor.toISOString()}`;
  try {
    const run = await AuditRun.findOneAndUpdate(
      { runKey },
      {
        $setOnInsert: {
          websiteId: website._id,
          userId: website.userId,
          status: 'queued',
          trigger: 'schedule',
          runKey,
          scheduledFor,
        },
      },
      { upsert: true, returnDocument: 'after' }
    );
    if (!run) return;
    // A completed run for this slot needs no re-execution — nextRunAt
    // was already advanced by the run that finished it.
    if (run.status !== 'success') {
      await executeAuditRun(run._id.toString(), { scheduledFor, intervalMinutes });
    }
  } finally {
    // Self-healing advance: if the site is STILL overdue after everything
    // above (crash mid-run, website deleted, early return), move
    // nextRunAt forward once and release the lock. The `$lte: now`
    // filter means a correctly-advanced nextRunAt is never dragged back.
    // Without this a stuck site gets reclaimed every minute forever.
    const intervalMs = intervalMinutes * 60_000;
    const fromSchedule = new Date(scheduledFor.getTime() + intervalMs);
    const nowMs = Date.now();
    const nextRunAt = fromSchedule.getTime() > nowMs ? fromSchedule : new Date(nowMs + intervalMs);
    await Website.updateOne(
      { _id: website._id, nextRunAt: { $lte: new Date(nowMs) } },
      { $set: { nextRunAt, lockedUntil: null } }
    ).catch(() => {});
  }
}

/** Start Agenda + register the recurring scanner. Call after Mongo connects. */
export async function startScheduler(): Promise<void> {
  if (agenda) return;
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error('MONGODB_URI is required for the scheduler');

  agenda = new Agenda();
  agenda.database(uri, 'agendaJobs');
  agenda.define(SCAN_JOB, async () => {
    const { claimed } = await scanDueAudits();
    if (claimed > 0) console.log(`[scheduler] claimed ${claimed} due audit(s)`);
  });
  await agenda.start();
  await agenda.every(SCAN_INTERVAL, SCAN_JOB, {}, { skipImmediate: true });
  console.log(`[scheduler] ${SCAN_JOB} every ${SCAN_INTERVAL}`);
}

/** Graceful shutdown — lets in-flight Agenda jobs finish bookkeeping. */
export async function stopScheduler(): Promise<void> {
  if (agenda) {
    await agenda.stop();
    agenda = null;
  }
}

export function isSchedulerEnabled(): boolean {
  return process.env.ENABLE_SCHEDULER !== 'false';
}

/** Ensure mongoose is connected before Agenda opens its own connection. */
export function schedulerMongoReady(): boolean {
  return mongoose.connection.readyState === 1;
}
