import crypto from 'crypto';
import CheckoutSession from '../models/CheckoutSession';
import { PlanId, isPlanId } from '../config/plans';
import { randomToken } from '../utils/crypto';
import { badRequest } from '../utils/httpError';

/**
 * BillingProvider interface — the boundary between "our" subscription logic
 * and "their" payment gateway. A real provider (Razorpay/Stripe) implements
 * the same surface: createCheckout + webhook signature verify/parse.
 * Nothing outside this file should know which provider is active.
 */
export interface CheckoutResult {
  sessionId: string; // our CheckoutSession id
  providerSessionId: string;
}

export interface BillingWebhookEvent {
  id: string; // unique event id — used for idempotency
  type: 'payment.succeeded' | 'subscription.changed' | 'subscription.canceled' | 'payment.failed';
  data: {
    providerSessionId?: string;
    userId?: string;
    plan?: PlanId;
    subscriptionId?: string;
  };
}

export interface BillingProvider {
  createCheckout(userId: string, plan: PlanId): Promise<CheckoutResult>;
  /** Verify the webhook signature over the RAW request body. */
  verifySignature(rawBody: string, signature: string | undefined): boolean;
  parseEvent(rawBody: string): BillingWebhookEvent;
}

const WEBHOOK_SECRET = process.env.MOCK_WEBHOOK_SECRET || 'dev-webhook-secret';

function sign(rawBody: string): string {
  return crypto.createHmac('sha256', WEBHOOK_SECRET).update(rawBody).digest('hex');
}

class MockProvider implements BillingProvider {
  async createCheckout(userId: string, plan: PlanId): Promise<CheckoutResult> {
    if (!isPlanId(plan)) throw badRequest('Invalid plan');
    const providerSessionId = `cs_mock_${randomToken(16)}`;
    const session = await CheckoutSession.create({
      userId,
      plan,
      providerSessionId,
      status: 'pending',
    });
    return { sessionId: session.id, providerSessionId };
  }

  verifySignature(rawBody: string, signature: string | undefined): boolean {
    if (!signature) return false;
    const expected = sign(rawBody);
    // timingSafeEqual prevents timing attacks on signature comparison
    const a = Buffer.from(signature);
    const b = Buffer.from(expected);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }

  parseEvent(rawBody: string): BillingWebhookEvent {
    return JSON.parse(rawBody) as BillingWebhookEvent;
  }

  /** Mock-only: build + sign a webhook event the way a real gateway would POST it. */
  buildSignedEvent(event: BillingWebhookEvent): { rawBody: string; signature: string } {
    const rawBody = JSON.stringify(event);
    return { rawBody, signature: sign(rawBody) };
  }
}

export const billingProvider: BillingProvider = new MockProvider();
export const mockProvider = billingProvider as MockProvider;
