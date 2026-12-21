import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import app from '../server';
import User from '../models/User';
import Subscription from '../models/Subscription';
import Website from '../models/Website';
import CheckoutSession from '../models/CheckoutSession';
import ProcessedEvent from '../models/ProcessedEvent';
import { mockProvider } from '../providers/billing';
import { assertCanAddWebsite } from '../services/billing.service';
import type { BillingWebhookEvent } from '../providers/billing';

const uri = process.env.MONGODB_URI?.replace(
  /(mongodb(\+srv)?:\/\/[^/]+)\/[^?]*/,
  '$1/flowpilot-test'
);
const canRun = Boolean(uri);

async function signup() {
  const email = `bill-${Date.now()}-${Math.random().toString(36).slice(2)}@example.com`;
  const res = await request(app)
    .post('/api/auth/signup')
    .send({ name: 'Bill Test', email, password: 'password123' });
  expect(res.status).toBe(201);
  return { userId: res.body.user.id as string, token: res.body.accessToken as string };
}

function auth(token: string) {
  return { Authorization: `Bearer ${token}` };
}

async function postWebhook(event: BillingWebhookEvent) {
  const { rawBody, signature } = mockProvider.buildSignedEvent(event);
  return request(app)
    .post('/api/billing/webhook')
    .set('Content-Type', 'application/json')
    .set('x-flowpilot-signature', signature)
    .send(rawBody);
}

async function makeWebsite(userId: string, url: string) {
  const user = await User.findById(userId);
  return Website.create({ userId: user!._id, url });
}

describe.skipIf(!canRun)('billing', () => {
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
    await CheckoutSession.deleteMany({});
    await ProcessedEvent.deleteMany({});
  });

  it('checkout → mock pay → subscription activated as pro', async () => {
    const { userId, token } = await signup();

    const checkout = await request(app)
      .post('/api/billing/checkout')
      .set(auth(token))
      .send({ plan: 'pro' });
    expect(checkout.status).toBe(201);
    const { sessionId, providerSessionId } = checkout.body;
    expect(providerSessionId).toContain('cs_mock_');

    const pay = await request(app)
      .post(`/api/billing/checkout/${sessionId}/pay`)
      .set(auth(token));
    expect(pay.status).toBe(200);
    expect(pay.body.received).toBe(true);

    const view = await request(app).get('/api/billing/subscription').set(auth(token));
    expect(view.body.plan).toBe('pro');
    expect(view.body.usage.websites.limit).toBe(10);
    expect(view.body.usage.aiSuggestions).toBe(true);
  });

  it('webhook rejects bad signature', async () => {
    const res = await request(app)
      .post('/api/billing/webhook')
      .set('Content-Type', 'application/json')
      .set('x-flowpilot-signature', 'deadbeef')
      .send(JSON.stringify({ id: 'evt_x', type: 'payment.succeeded', data: {} }));
    expect(res.status).toBe(401);
  });

  it('same webhook event delivered twice applies state once (idempotent)', async () => {
    const { userId, token } = await signup();

    const checkout = await request(app)
      .post('/api/billing/checkout')
      .set(auth(token))
      .send({ plan: 'business' });
    const { providerSessionId } = checkout.body;

    const event: BillingWebhookEvent = {
      id: 'evt_idem_1',
      type: 'payment.succeeded',
      data: { providerSessionId, userId, plan: 'business', subscriptionId: 'sub_1' },
    };

    const first = await postWebhook(event);
    expect(first.status).toBe(200);
    expect(first.body.duplicate).toBeUndefined();

    const second = await postWebhook(event); // exact same event id + body
    expect(second.status).toBe(200);
    expect(second.body.duplicate).toBe(true);

    // Only one ProcessedEvent row exists for this event id
    const count = await ProcessedEvent.countDocuments({ eventId: 'evt_idem_1' });
    expect(count).toBe(1);

    const sub = await Subscription.findOne({ userId });
    expect(sub?.plan).toBe('business');
    expect(sub?.providerSubscriptionId).toBe('sub_1');
  });

  it('free plan rejects a 2nd website server-side (PLAN_LIMIT)', async () => {
    const { userId } = await signup(); // free plan by default

    await makeWebsite(userId, 'https://one.example.com');
    await expect(assertCanAddWebsite(userId)).rejects.toThrow(/PLAN_LIMIT/);

    // pro plan allows it
    await Subscription.findOneAndUpdate(
      { userId },
      { plan: 'pro', status: 'active' },
      { upsert: true }
    );
    await expect(assertCanAddWebsite(userId)).resolves.toBeUndefined();
  });

  it('downgrade business→free pauses all but the oldest website', async () => {
    const { userId, token } = await signup();

    // Give the user business plan + 3 websites
    await Subscription.findOneAndUpdate(
      { userId },
      { plan: 'business', status: 'active' },
      { upsert: true }
    );
    const w1 = await makeWebsite(userId, 'https://oldest.example.com');
    const w2 = await makeWebsite(userId, 'https://middle.example.com');
    const w3 = await makeWebsite(userId, 'https://newest.example.com');
    // ensure distinct createdAt ordering
    await Website.updateOne({ _id: w1._id }, { $set: { createdAt: new Date('2024-01-01') } });
    await Website.updateOne({ _id: w2._id }, { $set: { createdAt: new Date('2024-06-01') } });
    await Website.updateOne({ _id: w3._id }, { $set: { createdAt: new Date('2025-01-01') } });

    // Webhook: plan changed business → free
    const event: BillingWebhookEvent = {
      id: 'evt_down_1',
      type: 'subscription.changed',
      data: { userId, plan: 'free' },
    };
    const res = await postWebhook(event);
    expect(res.status).toBe(200);

    const sites = await Website.find({ userId }).sort({ createdAt: 1 });
    expect(sites).toHaveLength(3); // nothing deleted
    expect(sites[0].status).toBe('active');   // oldest kept
    expect(sites[1].status).toBe('paused');
    expect(sites[2].status).toBe('paused');

    const sub = await Subscription.findOne({ userId });
    expect(sub?.plan).toBe('free');

    // And the plan-limit gate now rejects new sites for this user
    await expect(assertCanAddWebsite(userId)).rejects.toThrow(/PLAN_LIMIT/);
  });

  it('cancel subscription returns user to free plan', async () => {
    const { userId, token } = await signup();
    await Subscription.findOneAndUpdate(
      { userId },
      { plan: 'pro', status: 'active', providerSubscriptionId: 'sub_cancel_1' },
      { upsert: true }
    );

    const res = await request(app).post('/api/billing/cancel').set(auth(token));
    expect(res.status).toBe(200);

    const view = await request(app).get('/api/billing/subscription').set(auth(token));
    expect(view.body.plan).toBe('free');
    expect(view.body.status).toBe('canceled');
  });
});
