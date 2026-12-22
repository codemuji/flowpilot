import Subscription, { Plan, SubscriptionStatus } from '../models/Subscription';
import Website from '../models/Website';
import CheckoutSession from '../models/CheckoutSession';
import ProcessedEvent from '../models/ProcessedEvent';
import { billingProvider, BillingWebhookEvent } from '../providers/billing';
import { PLANS, PlanId, isPlanId } from '../config/plans';
import { HttpError, badRequest, forbidden, notFound } from '../utils/httpError';
import { randomToken } from '../utils/crypto';

const PERIOD_MS = 30 * 24 * 60 * 60 * 1000; // mock billing period: 30 days

export function getPlanConfig(plan: PlanId) {
  return PLANS[plan];
}

/** Current plan for a user — defaults to 'free' if no subscription doc exists. */
export async function getUserPlan(userId: string): Promise<PlanId> {
  const sub = await Subscription.findOne({ userId });
  return (sub?.plan as PlanId) || 'free';
}

export async function getLimits(userId: string) {
  return PLANS[await getUserPlan(userId)];
}

/**
 * Server-side plan enforcement — call before creating ANY billable resource.
 * UI hiding is cosmetic; this is the real gate.
 */
export async function assertCanAddWebsite(userId: string): Promise<void> {
  const plan = await getLimits(userId);
  const used = await Website.countDocuments({ userId });
  if (used >= plan.websites) {
    throw new HttpError(
      403,
      `PLAN_LIMIT: ${plan.name} plan allows ${plan.websites} website${plan.websites === 1 ? '' : 's'}. Upgrade to add more.`
    );
  }
}

export async function assertAiAllowed(userId: string): Promise<void> {
  const plan = await getLimits(userId);
  if (!plan.aiSuggestions) {
    throw new HttpError(403, 'PLAN_LIMIT: AI suggestions require a Pro or Business plan.');
  }
}

export async function createCheckout(userId: string, plan: PlanId) {
  if (!isPlanId(plan)) throw badRequest('Invalid plan');
  if (plan === 'free') throw badRequest('Free plan does not require checkout');
  return billingProvider.createCheckout(userId, plan);
}

/**
 * Mock "Pay" button path: builds a payment.succeeded event exactly like a
 * real gateway webhook would, signs it, and pushes it through the SAME
 * verify → dedupe → apply pipeline as POST /api/billing/webhook.
 */
export async function confirmMockPayment(sessionId: string, userId: string) {
  const session = await CheckoutSession.findById(sessionId);
  if (!session || session.userId.toString() !== userId) throw notFound('Checkout session not found');
  if (session.status !== 'pending') throw badRequest('Checkout session is not pending');

  const event: BillingWebhookEvent = {
    id: `evt_mock_${randomToken(12)}`,
    type: 'payment.succeeded',
    data: {
      providerSessionId: session.providerSessionId,
      userId: userId.toString(),
      plan: session.plan,
      subscriptionId: `sub_mock_${randomToken(12)}`,
    },
  };
  const { rawBody, signature } = (billingProvider as typeof billingProvider & {
    buildSignedEvent(e: BillingWebhookEvent): { rawBody: string; signature: string };
  }).buildSignedEvent(event);

  return processWebhook(rawBody, signature);
}

/** Mock cancel: emits subscription.canceled through the same pipeline. */
export async function cancelSubscription(userId: string) {
  const sub = await Subscription.findOne({ userId });
  if (!sub || sub.plan === 'free') throw badRequest('No active paid subscription to cancel');

  const event: BillingWebhookEvent = {
    id: `evt_mock_${randomToken(12)}`,
    type: 'subscription.canceled',
    data: { userId: userId.toString(), subscriptionId: sub.providerSubscriptionId || undefined },
  };
  const { rawBody, signature } = (billingProvider as typeof billingProvider & {
    buildSignedEvent(e: BillingWebhookEvent): { rawBody: string; signature: string };
  }).buildSignedEvent(event);
  return processWebhook(rawBody, signature);
}

/**
 * Webhook pipeline shared by the HTTP endpoint and the mock pay/cancel
 * buttons: verify signature → parse → idempotent apply.
 */
export async function processWebhook(rawBody: string, signature: string | undefined) {
  if (!billingProvider.verifySignature(rawBody, signature)) {
    throw new HttpError(401, 'Invalid webhook signature');
  }
  const event = billingProvider.parseEvent(rawBody);
  return handleEvent(event);
}

/** Idempotent event application — safe to deliver the same event twice. */
export async function handleEvent(event: BillingWebhookEvent): Promise<{ received: boolean; duplicate?: boolean }> {
  try {
    await ProcessedEvent.create({ eventId: event.id, type: event.type });
  } catch (err) {
    // Duplicate key = event already processed → acknowledge, don't re-apply.
    if ((err as { code?: number }).code === 11000) {
      return { received: true, duplicate: true };
    }
    throw err;
  }

  switch (event.type) {
    case 'payment.succeeded':
      await onPaymentSucceeded(event);
      break;
    case 'subscription.changed':
      await onSubscriptionChanged(event);
      break;
    case 'subscription.canceled':
      await onSubscriptionCanceled(event);
      break;
    case 'payment.failed':
      await onPaymentFailed(event);
      break;
    default:
      // Unknown event types are recorded but not applied.
      break;
  }
  return { received: true };
}

async function onPaymentSucceeded(event: BillingWebhookEvent) {
  const { providerSessionId, plan, userId, subscriptionId } = event.data;
  if (!providerSessionId || !isPlanId(plan)) return;

  const session = await CheckoutSession.findOne({ providerSessionId });
  const ownerId = userId || session?.userId?.toString();
  if (!ownerId) return;

  if (session && session.status === 'pending') {
    session.status = 'paid';
    await session.save();
  }

  await Subscription.findOneAndUpdate(
    { userId: ownerId },
    {
      plan,
      status: 'active',
      provider: 'mock',
      providerSubscriptionId: subscriptionId || providerSessionId,
      currentPeriodEnd: new Date(Date.now() + PERIOD_MS),
    },
    { upsert: true, returnDocument: 'after' }
  );
  await applyPlanLimits(ownerId);
  await rescheduleUserAudits(ownerId);
}

async function onSubscriptionChanged(event: BillingWebhookEvent) {
  const { plan, userId, subscriptionId } = event.data;
  if (!isPlanId(plan)) return;
  const sub = await findSubscription(event);
  if (!sub) return;
  sub.plan = plan as Plan;
  sub.status = 'active';
  await sub.save();
  await applyPlanLimits(sub.userId.toString());
  await rescheduleUserAudits(sub.userId.toString());
}

async function onSubscriptionCanceled(event: BillingWebhookEvent) {
  const sub = await findSubscription(event);
  if (!sub) return;
  sub.plan = 'free';
  sub.status = 'canceled';
  sub.currentPeriodEnd = null;
  await sub.save();
  await applyPlanLimits(sub.userId.toString());
  await rescheduleUserAudits(sub.userId.toString());
}

async function onPaymentFailed(event: BillingWebhookEvent) {
  const sub = await findSubscription(event);
  if (!sub) return;
  sub.status = 'past_due';
  await sub.save();
}

async function findSubscription(event: BillingWebhookEvent) {
  const { userId, subscriptionId } = event.data;
  if (userId) return Subscription.findOne({ userId });
  if (subscriptionId) return Subscription.findOne({ providerSubscriptionId: subscriptionId });
  return null;
}

/**
 * Downgrade rule: if the user's plan allows fewer websites than they have
 * active, keep the OLDEST `limit` sites active and pause the rest.
 * Data is never deleted — paused sites resume on upgrade.
 */
export async function applyPlanLimits(userId: string): Promise<void> {
  const plan = await getLimits(userId);
  if (!Number.isFinite(plan.websites)) return; // unlimited

  const active = await Website.find({ userId, status: 'active' }).sort({ createdAt: 1 });
  const excess = active.slice(plan.websites);
  for (const site of excess) {
    site.status = 'paused';
    await site.save();
  }
}

/**
 * On plan change the audit interval changes — recompute nextRunAt for all
 * active sites so the new cadence applies promptly (one interval from now)
 * instead of waiting out the old schedule.
 */
async function rescheduleUserAudits(userId: string): Promise<void> {
  const plan = await getLimits(userId);
  const nextRunAt = new Date(Date.now() + plan.auditIntervalMinutes * 60_000);
  await Website.updateMany(
    { userId, status: 'active' },
    { $set: { nextRunAt, lockedUntil: null } }
  );
}

export async function getSubscriptionView(userId: string) {
  const sub = await Subscription.findOne({ userId });
  const plan = (sub?.plan as PlanId) || 'free';
  const config = PLANS[plan];
  const used = await Website.countDocuments({ userId });
  const active = await Website.countDocuments({ userId, status: 'active' });
  return {
    plan,
    status: (sub?.status as SubscriptionStatus) || 'active',
    currentPeriodEnd: sub?.currentPeriodEnd || null,
    usage: {
      websites: { used, limit: config.websites === Infinity ? null : config.websites, active },
      aiSuggestions: config.aiSuggestions,
      auditIntervalMinutes: config.auditIntervalMinutes,
      queuePriority: config.queuePriority,
    },
  };
}
