import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import app from '../server';
import User from '../models/User';
import Subscription from '../models/Subscription';
import Website from '../models/Website';
import AuditRun from '../models/AuditRun';

const uri = process.env.MONGODB_URI?.replace(
  /(mongodb(\+srv)?:\/\/[^/]+)\/[^?]*/,
  '$1/flowpilot-test'
);
const canRun = Boolean(uri);

async function signup() {
  const email = `site-${Date.now()}-${Math.random().toString(36).slice(2)}@example.com`;
  const res = await request(app)
    .post('/api/auth/signup')
    .send({ name: 'Site Test', email, password: 'password123' });
  expect(res.status).toBe(201);
  return { userId: res.body.user.id as string, token: res.body.accessToken as string };
}

const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

describe.skipIf(!canRun)('websites', () => {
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

  it('rejects malformed URLs', async () => {
    const { token } = await signup();
    const res = await request(app)
      .post('/api/websites')
      .set(auth(token))
      .send({ url: 'not a url at all' });
    expect(res.status).toBe(400);
  });

  it('rejects non-http(s) schemes', async () => {
    const { token } = await signup();
    const res = await request(app)
      .post('/api/websites')
      .send({ url: 'ftp://example.com' })
      .set(auth(token));
    expect(res.status).toBe(400);
  });

  it('rejects private/internal hosts (SSRF guard)', async () => {
    const { token } = await signup();
    for (const url of ['http://localhost:3000', 'http://192.168.1.1', 'http://127.0.0.1']) {
      const res = await request(app)
        .post('/api/websites')
        .set(auth(token))
        .send({ url });
      expect(res.status).toBe(400);
    }
  });

  it('rejects made-up domains that do not resolve', async () => {
    const { token } = await signup();
    const res = await request(app)
      .post('/api/websites')
      .set(auth(token))
      .send({ url: 'https://this-domain-does-not-exist-flowpilot-test.xyz' });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/resolve|unreachable/i);
  });

  it('free plan: 1st site ok, 2nd rejected with PLAN_LIMIT', async () => {
    const { token } = await signup();

    const first = await request(app)
      .post('/api/websites')
      .set(auth(token))
      .send({ url: 'https://example.com' });
    expect(first.status).toBe(201);
    expect(first.body.website.url).toContain('example.com');

    const second = await request(app)
      .post('/api/websites')
      .set(auth(token))
      .send({ url: 'https://www.iana.org' });
    expect(second.status).toBe(403);
    expect(second.body.error).toMatch(/PLAN_LIMIT/);
  });

  it('manual audit runs async and produces a scored report (example.com)', async () => {
    const { token } = await signup();
    const add = await request(app)
      .post('/api/websites')
      .set(auth(token))
      .send({ url: 'https://example.com' });
    const websiteId = add.body.website.id || add.body.website._id;

    const trigger = await request(app)
      .post(`/api/websites/${websiteId}/audit`)
      .set(auth(token));
    expect(trigger.status).toBe(202);
    expect(trigger.body.run.status).toBe('queued');

    // Poll until the async run finishes (real network audit, up to ~30s)
    let run: { status: string; score?: number; report?: { overallScore?: number } } | null = null;
    for (let i = 0; i < 30; i++) {
      await new Promise((r) => setTimeout(r, 1000));
      const detail = await request(app).get(`/api/websites/${websiteId}`).set(auth(token));
      run = detail.body.runs[0];
      if (run && (run.status === 'success' || run.status === 'failed')) break;
    }

    expect(run?.status).toBe('success');
    expect(run?.score).toBeGreaterThanOrEqual(0);
    expect(run?.score).toBeLessThanOrEqual(100);

    const report = run?.report as { categoryScores?: object; issues?: unknown[]; pagesCrawled?: number };
    expect(report?.categoryScores).toBeTruthy();
    expect(report?.pagesCrawled).toBeGreaterThanOrEqual(1);
  }, 45000);

  it('users cannot see or audit each other\'s websites', async () => {
    const a = await signup();
    const b = await signup();
    const add = await request(app)
      .post('/api/websites')
      .set(auth(a.token))
      .send({ url: 'https://example.com' });
    const websiteId = add.body.website.id || add.body.website._id;

    const detail = await request(app).get(`/api/websites/${websiteId}`).set(auth(b.token));
    expect(detail.status).toBe(404);

    const list = await request(app).get('/api/websites').set(auth(b.token));
    expect(list.body.websites).toHaveLength(0);
  });

  it('delete removes website and its audit runs', async () => {
    const { token, userId } = await signup();
    const add = await request(app)
      .post('/api/websites')
      .set(auth(token))
      .send({ url: 'https://example.com' });
    const websiteId = add.body.website.id || add.body.website._id;

    const del = await request(app).delete(`/api/websites/${websiteId}`).set(auth(token));
    expect(del.status).toBe(204);

    expect(await Website.countDocuments({ userId })).toBe(0);
    expect(await AuditRun.countDocuments({})).toBe(0);
  });
});
