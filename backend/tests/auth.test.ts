import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import app from '../server';
import User from '../models/User';
import Subscription from '../models/Subscription';

/**
 * Auth tests run against a dedicated `flowpilot-test` database on Atlas.
 * The DB name in MONGODB_URI is rewritten; skipped entirely if no URI is set.
 */
const uri = process.env.MONGODB_URI?.replace(
  /(mongodb(\+srv)?:\/\/[^/]+)\/[^?]*/,
  '$1/flowpilot-test'
);
const canRun = Boolean(uri);

function cookieFrom(res: request.Response): string {
  const setCookie = res.headers['set-cookie'];
  const raw = Array.isArray(setCookie) ? setCookie[0] : setCookie;
  expect(raw).toBeTruthy();
  return String(raw).split(';')[0]; // "fp_refresh=..."
}

async function signupAndLogin() {
  const email = `test-${Date.now()}-${Math.random().toString(36).slice(2)}@example.com`;
  const signup = await request(app)
    .post('/api/auth/signup')
    .send({ name: 'Test User', email, password: 'password123' });
  expect(signup.status).toBe(201);
  return { email, cookie: cookieFrom(signup), accessToken: signup.body.accessToken };
}

describe.skipIf(!canRun)('auth', () => {
  beforeAll(async () => {
    await mongoose.connect(uri!);
  });

  afterAll(async () => {
    await mongoose.disconnect();
  });

  afterEach(async () => {
    await User.deleteMany({});
    await Subscription.deleteMany({});
  });

  it('signup returns user + access token and sets refresh cookie', async () => {
    const res = await request(app)
      .post('/api/auth/signup')
      .send({ name: 'New User', email: 'new@example.com', password: 'password123' });
    expect(res.status).toBe(201);
    expect(res.body.user.email).toBe('new@example.com');
    expect(res.body.user.role).toBe('user');
    expect(res.body.accessToken).toBeTruthy();
    expect(res.headers['set-cookie']?.[0]).toContain('fp_refresh=');
    expect(res.headers['set-cookie']?.[0]).toContain('HttpOnly');
    // password hash must never be returned
    expect(res.body.user.passwordHash).toBeUndefined();
  });

  it('rejects duplicate email signup', async () => {
    await request(app)
      .post('/api/auth/signup')
      .send({ name: 'A', email: 'dup@example.com', password: 'password123' });
    const res = await request(app)
      .post('/api/auth/signup')
      .send({ name: 'B', email: 'dup@example.com', password: 'password123' });
    expect(res.status).toBe(409);
  });

  it('login rejects wrong password with generic error', async () => {
    await request(app)
      .post('/api/auth/signup')
      .send({ name: 'A', email: 'a@example.com', password: 'password123' });
    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: 'a@example.com', password: 'wrong-password' });
    expect(res.status).toBe(401);
    expect(res.body.error).toMatch(/invalid email or password/i);
  });

  it('rotates refresh token and rejects reuse of the old one (revokes family)', async () => {
    const { cookie: cookie1 } = await signupAndLogin();

    // First rotation works
    const r1 = await request(app).post('/api/auth/refresh').set('Cookie', cookie1);
    expect(r1.status).toBe(200);
    expect(r1.body.accessToken).toBeTruthy();
    const cookie2 = cookieFrom(r1);
    expect(cookie2).not.toBe(cookie1);

    // Reusing the OLD (already-rotated) token must be rejected AND
    // revoke the whole family — the newest cookie must now fail too.
    const reuse = await request(app).post('/api/auth/refresh').set('Cookie', cookie1);
    expect(reuse.status).toBe(401);

    const afterReuse = await request(app).post('/api/auth/refresh').set('Cookie', cookie2);
    expect(afterReuse.status).toBe(401);
  });

  it('logout revokes the refresh token', async () => {
    const { cookie } = await signupAndLogin();
    const out = await request(app).post('/api/auth/logout').set('Cookie', cookie);
    expect(out.status).toBe(204);

    const refresh = await request(app).post('/api/auth/refresh').set('Cookie', cookie);
    expect(refresh.status).toBe(401);
  });

  it('forgot + reset password flow: token single-use, sessions revoked', async () => {
    const { email, cookie } = await signupAndLogin();

    const forgot = await request(app).post('/api/auth/forgot-password').send({ email });
    expect(forgot.status).toBe(200);
    // Non-production returns the demo link with the raw token embedded.
    const link: string | null = forgot.body.demoResetLink;
    expect(link).toBeTruthy();
    const token = new URL(link!).searchParams.get('token')!;
    expect(token).toBeTruthy();

    const reset = await request(app)
      .post('/api/auth/reset-password')
      .send({ token, password: 'newpassword456' });
    expect(reset.status).toBe(200);

    // Token is single-use
    const reuseReset = await request(app)
      .post('/api/auth/reset-password')
      .send({ token, password: 'anotherpassword' });
    expect(reuseReset.status).toBe(400);

    // Old password no longer works, new one does
    const oldLogin = await request(app).post('/api/auth/login').send({ email, password: 'password123' });
    expect(oldLogin.status).toBe(401);
    const newLogin = await request(app).post('/api/auth/login').send({ email, password: 'newpassword456' });
    expect(newLogin.status).toBe(200);

    // Password reset revoked all sessions — old refresh cookie is dead
    const staleRefresh = await request(app).post('/api/auth/refresh').set('Cookie', cookie);
    expect(staleRefresh.status).toBe(401);
  });

  it('forgot-password does not reveal whether email exists', async () => {
    const res = await request(app)
      .post('/api/auth/forgot-password')
      .send({ email: 'nobody@example.com' });
    expect(res.status).toBe(200);
    expect(res.body.demoResetLink).toBeNull();
  });

  it('/me requires a valid access token', async () => {
    const { email, accessToken } = await signupAndLogin();

    const noToken = await request(app).get('/api/auth/me');
    expect(noToken.status).toBe(401);

    const me = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${accessToken}`);
    expect(me.status).toBe(200);
    expect(me.body.email).toBe(email);
  });

  it('admin routes reject normal users (403) and allow admins', async () => {
    // Normal user → 403
    const { accessToken: userToken } = await signupAndLogin();
    const denied = await request(app)
      .get('/api/admin/users')
      .set('Authorization', `Bearer ${userToken}`);
    expect(denied.status).toBe(403);

    // Admin user (created directly — signup always makes 'user' role)
    const passwordHash = await bcrypt.hash('adminpass123', 10);
    await User.create({
      name: 'Admin',
      email: 'admin@example.com',
      passwordHash,
      role: 'admin',
    });
    const login = await request(app)
      .post('/api/auth/login')
      .send({ email: 'admin@example.com', password: 'adminpass123' });
    expect(login.status).toBe(200);

    const allowed = await request(app)
      .get('/api/admin/users')
      .set('Authorization', `Bearer ${login.body.accessToken}`);
    expect(allowed.status).toBe(200);
    expect(allowed.body.users.length).toBeGreaterThanOrEqual(1);
    // sensitive fields must not leak
    expect(allowed.body.users[0].passwordHash).toBeUndefined();
    expect(allowed.body.users[0].refreshTokens).toBeUndefined();
  });

  it('admin can disable a user — blocks login AND refresh; re-enable restores', async () => {
    // Admin
    const adminHash = await bcrypt.hash('adminpass123', 10);
    await User.create({ name: 'Admin2', email: 'admin2@example.com', passwordHash: adminHash, role: 'admin' });
    const adminLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: 'admin2@example.com', password: 'adminpass123' });
    const adminToken = adminLogin.body.accessToken as string;

    // Victim user with a live session
    const { email: victimEmail, cookie: victimCookie } = await signupAndLogin();
    const victim = await User.findOne({ email: victimEmail });

    // Admin disables the victim
    const disable = await request(app)
      .patch(`/api/admin/users/${victim!._id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isDisabled: true });
    expect(disable.status).toBe(200);
    expect(disable.body.user.isDisabled).toBe(true);

    // Login blocked
    const relogin = await request(app)
      .post('/api/auth/login')
      .send({ email: victimEmail, password: 'password123' });
    expect(relogin.status).toBe(403);

    // Refresh blocked — 403 "account disabled" (tokens were revoked on disable anyway)
    const refresh = await request(app)
      .post('/api/auth/refresh')
      .set('Cookie', victimCookie);
    expect(refresh.status).toBe(403);

    // Admin cannot disable themselves
    const adminDoc = await User.findOne({ email: 'admin2@example.com' });
    const selfDisable = await request(app)
      .patch(`/api/admin/users/${adminDoc!._id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isDisabled: true });
    expect(selfDisable.status).toBe(400);

    // Re-enable restores login
    await request(app)
      .patch(`/api/admin/users/${victim!._id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isDisabled: false });
    const restored = await request(app)
      .post('/api/auth/login')
      .send({ email: victimEmail, password: 'password123' });
    expect(restored.status).toBe(200);
  });
});
