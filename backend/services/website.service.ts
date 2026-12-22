import Website, { IWebsite } from '../models/Website';
import AuditRun from '../models/AuditRun';
import { assertCanAddWebsite, getLimits } from './billing.service';
import { assertPublicHttpUrl } from '../utils/ssrf';
import { fetchPage } from '../utils/fetchPage';
import { badRequest, forbidden, notFound, HttpError } from '../utils/httpError';
import { executeAuditRun } from './audit/audit.service';

/** Normalize + validate a user-supplied URL: format, DNS, private-IP block. */
export async function normalizeAndValidateUrl(input: string): Promise<string> {
  const trimmed = input.trim();
  if (!trimmed) throw badRequest('URL is required');
  // Prepend https:// only when there's no explicit scheme (any scheme://).
  // Otherwise 'ftp://x.com' would become 'https://ftp://x.com' and the
  // hostname check would DNS-resolve 'ftp' instead of rejecting fast.
  const withScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;
  const url = await assertPublicHttpUrl(withScheme);
  return url.toString();
}

export async function addWebsite(
  userId: string,
  input: { url: string; name?: string }
): Promise<IWebsite> {
  const normalized = await normalizeAndValidateUrl(input.url);

  // Plan limit enforced server-side BEFORE the liveness probe — a user
  // over their limit gets PLAN_LIMIT fast instead of waiting on a fetch.
  await assertCanAddWebsite(userId);
  const limits = await getLimits(userId);

  // Liveness probe — domain must actually respond to HTTP(S)
  const probe = await fetchPage(normalized, 8000);
  if (probe.status === null) {
    throw badRequest(`Site is unreachable: ${probe.error || 'no response'}`);
  }

  // First scheduled audit lands one plan-interval from now.
  const nextRunAt = new Date(Date.now() + limits.auditIntervalMinutes * 60_000);

  return Website.create({
    userId,
    url: normalized,
    name: (input.name || '').trim(),
    nextRunAt,
  });
}

export async function listWebsites(userId: string) {
  const sites = await Website.find({ userId }).sort({ createdAt: 1 }).lean();
  // Attach the latest run summary so the list can show scores without
  // N detail-page fetches. Bounded: plans cap sites at ≤10 (Business
  // unlimited but realistically small) — one findOne per site.
  return Promise.all(
    sites.map(async (site) => {
      const latest = await AuditRun.findOne({ websiteId: site._id })
        .sort({ createdAt: -1 })
        .select('status score trigger createdAt error')
        .lean();
      return { ...site, latestRun: latest || null };
    })
  );
}

export async function getWebsite(userId: string, websiteId: string) {
  const website = await Website.findOne({ _id: websiteId, userId });
  if (!website) throw notFound('Website not found');
  return website;
}

export async function getWebsiteWithRuns(userId: string, websiteId: string) {
  const website = await getWebsite(userId, websiteId);
  const runs = await AuditRun.find({ websiteId: website._id })
    .sort({ createdAt: -1 })
    .limit(20)
    .lean();
  return { website, runs };
}

export async function updateWebsite(
  userId: string,
  websiteId: string,
  input: { name?: string; url?: string; status?: string }
): Promise<IWebsite> {
  const website = await getWebsite(userId, websiteId);
  if (input.name !== undefined) website.name = input.name.trim().slice(0, 100);
  if (input.url !== undefined) {
    website.url = await normalizeAndValidateUrl(input.url);
  }
  if (input.status !== undefined) {
    if (input.status !== 'active' && input.status !== 'paused') {
      throw badRequest('status must be active or paused');
    }
    if (input.status === 'active' && website.status === 'paused') {
      // Resuming counts against the plan limit — a downgrade-paused site
      // can't jump back over capacity just because the user toggled it.
      const plan = await getLimits(userId);
      if (Number.isFinite(plan.websites)) {
        const activeCount = await Website.countDocuments({ userId, status: 'active' });
        if (activeCount >= plan.websites) {
          throw new HttpError(403, `PLAN_LIMIT: your ${plan.name} plan allows ${plan.websites} active website${plan.websites === 1 ? '' : 's'}. Upgrade or pause another site first.`);
        }
      }
    }
    website.status = input.status;
    if (input.status === 'paused') website.lockedUntil = null;
  }
  await website.save();
  return website;
}

export async function deleteWebsite(userId: string, websiteId: string): Promise<void> {
  const website = await getWebsite(userId, websiteId);
  await AuditRun.deleteMany({ websiteId: website._id });
  await website.deleteOne();
}

/**
 * Queue a manual audit. The run is persisted as 'queued' immediately and
 * executed asynchronously — never inside the request/response cycle.
 * (Interim in-process trigger via setImmediate; Step 5 replaces this with
 * durable Agenda scheduling + retries.)
 */
export async function triggerAudit(userId: string, websiteId: string) {
  const website = await getWebsite(userId, websiteId);
  if (website.status === 'paused') {
    throw forbidden('This website is paused — upgrade your plan to resume audits');
  }
  const run = await AuditRun.create({
    websiteId: website._id,
    userId,
    status: 'queued',
    trigger: 'manual',
  });
  const runId = run.id;
  setImmediate(() => {
    executeAuditRun(runId).catch((err) =>
      console.error(`Audit run ${runId} crashed:`, err)
    );
  });
  return run;
}
