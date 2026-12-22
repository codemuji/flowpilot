import bcrypt from 'bcryptjs';
import jwt, { SignOptions } from 'jsonwebtoken';
import User, { IUser } from '../models/User';
import Subscription from '../models/Subscription';
import { sha256, randomToken } from '../utils/crypto';
import { badRequest, unauthorized, forbidden, conflict } from '../utils/httpError';
import { mailer } from '../providers/mailer';

const ACCESS_SECRET = process.env.JWT_ACCESS_SECRET || 'dev-access-secret';
const ACCESS_TTL = process.env.JWT_ACCESS_TTL || '15m';
const REFRESH_TTL = process.env.JWT_REFRESH_TTL || '7d';
const BCRYPT_ROUNDS = 10;
const RESET_TTL_MS = 30 * 60 * 1000; // 30 minutes

/** Parse simple TTL strings like "7d", "12h", "30m" into milliseconds. */
export function parseTtlMs(ttl: string): number {
  const m = ttl.match(/^(\d+)([smhd])$/);
  if (!m) return 7 * 24 * 60 * 60 * 1000;
  const n = parseInt(m[1], 10);
  const unit = { s: 1e3, m: 60e3, h: 3600e3, d: 86400e3 }[m[2] as 's' | 'm' | 'h' | 'd'];
  return n * unit;
}

export const REFRESH_TTL_MS = parseTtlMs(REFRESH_TTL);

function signAccessToken(user: IUser): string {
  return jwt.sign({ sub: user.id, role: user.role, type: 'access' }, ACCESS_SECRET, {
    expiresIn: ACCESS_TTL as SignOptions['expiresIn'],
  });
}

function publicUser(user: IUser) {
  return { id: user.id, name: user.name, email: user.email, role: user.role };
}

/** Create a refresh token, store ONLY its sha256 hash on the user doc. */
async function issueRefreshToken(user: IUser): Promise<string> {
  const token = randomToken(48);
  user.refreshTokens.push({
    tokenHash: sha256(token),
    expiresAt: new Date(Date.now() + REFRESH_TTL_MS),
    revokedAt: null,
    replacedByTokenHash: null,
  });
  await user.save();
  return token;
}

async function issueTokenPair(user: IUser) {
  const refreshToken = await issueRefreshToken(user);
  return { accessToken: signAccessToken(user), refreshToken, user: publicUser(user) };
}

export async function signup(input: { name: string; email: string; password: string }) {
  const email = input.email.toLowerCase().trim();
  if (!input.name?.trim()) throw badRequest('Name is required');
  if (input.password.length < 8) throw badRequest('Password must be at least 8 characters');

  const existing = await User.findOne({ email });
  if (existing) throw conflict('An account with this email already exists');

  const passwordHash = await bcrypt.hash(input.password, BCRYPT_ROUNDS);
  const user = await User.create({
    name: input.name.trim(),
    email,
    passwordHash,
  });
  // Every user gets a Subscription doc (free plan) so billing logic is uniform.
  await Subscription.create({ userId: user.id, plan: 'free', status: 'active' });

  return issueTokenPair(user);
}

export async function login(input: { email: string; password: string }) {
  const user = await User.findOne({ email: input.email.toLowerCase().trim() });
  // Same error for unknown email and wrong password — don't leak which failed.
  if (!user || !(await bcrypt.compare(input.password, user.passwordHash))) {
    throw unauthorized('Invalid email or password');
  }
  if (user.isDisabled) throw forbidden('This account has been disabled');
  return issueTokenPair(user);
}

/**
 * Rotate a refresh token. Returns a new pair.
 * Reuse detection: if the presented token was already rotated (has
 * replacedByTokenHash) or revoked, we assume theft and revoke EVERY
 * refresh token on the account — the whole family dies.
 */
export async function rotateRefreshToken(rawToken: string | undefined) {
  if (!rawToken) throw unauthorized('No refresh token');
  const tokenHash = sha256(rawToken);

  const user = await User.findOne({ 'refreshTokens.tokenHash': tokenHash });
  if (!user) throw unauthorized('Invalid refresh token');

  // Disabled accounts can't refresh — kill the whole family immediately
  // so existing sessions die at the next refresh (≤ access-token TTL).
  if (user.isDisabled) {
    for (const t of user.refreshTokens) {
      if (!t.revokedAt) t.revokedAt = new Date();
    }
    await user.save();
    throw forbidden('This account has been disabled');
  }

  const record = user.refreshTokens.find((t) => t.tokenHash === tokenHash);
  if (!record) throw unauthorized('Invalid refresh token');

  const now = new Date();
  const rotated = Boolean(record.replacedByTokenHash);
  const loggedOut = Boolean(record.revokedAt) && !rotated;

  if (rotated || loggedOut || record.expiresAt < now) {
    // Token reuse after rotation, or use of a logged-out/expired token →
    // revoke the entire token family for this user.
    for (const t of user.refreshTokens) {
      if (!t.revokedAt) t.revokedAt = now;
    }
    await user.save();
    throw unauthorized('Session expired — please log in again');
  }

  // Normal rotation: revoke old, mark what replaced it, issue new.
  const newToken = randomToken(48);
  const newHash = sha256(newToken);
  record.revokedAt = now;
  record.replacedByTokenHash = newHash;
  user.refreshTokens.push({
    tokenHash: newHash,
    expiresAt: new Date(now.getTime() + REFRESH_TTL_MS),
    revokedAt: null,
    replacedByTokenHash: null,
  });
  await user.save();

  return { accessToken: signAccessToken(user), refreshToken: newToken };
}

export async function logout(rawToken: string | undefined) {
  if (!rawToken) return;
  const tokenHash = sha256(rawToken);
  const user = await User.findOne({ 'refreshTokens.tokenHash': tokenHash });
  if (!user) return;
  const record = user.refreshTokens.find((t) => t.tokenHash === tokenHash);
  if (record && !record.revokedAt) {
    record.revokedAt = new Date();
    await user.save();
  }
}

export async function forgotPassword(email: string) {
  const user = await User.findOne({ email: email.toLowerCase().trim() });
  // Always return ok — don't reveal whether the email exists.
  if (!user) return { demoResetLink: null };

  const token = randomToken(32);
  user.passwordResetTokenHash = sha256(token);
  user.passwordResetExpiresAt = new Date(Date.now() + RESET_TTL_MS);
  await user.save();

  const appUrl = getAppUrl();
  const resetUrl = `${appUrl}/reset-password?token=${token}`;
  await mailer.sendPasswordReset({ to: user.email, resetUrl });

  // Demo only: surface the link so the flow is testable without email.
  // Never returned in production.
  const demoResetLink = process.env.NODE_ENV !== 'production' ? resetUrl : null;
  return { demoResetLink };
}

export async function resetPassword(token: string, newPassword: string) {
  if (!token) throw badRequest('Reset token is required');
  if (newPassword.length < 8) throw badRequest('Password must be at least 8 characters');

  const user = await User.findOne({
    passwordResetTokenHash: sha256(token),
    passwordResetExpiresAt: { $gt: new Date() },
  });
  if (!user) throw badRequest('Reset link is invalid or has expired');

  user.passwordHash = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);
  user.passwordResetTokenHash = null;
  user.passwordResetExpiresAt = null;
  // Password change kills all sessions — standard security practice.
  for (const t of user.refreshTokens) {
    if (!t.revokedAt) t.revokedAt = new Date();
  }
  await user.save();
  return { ok: true };
}

export async function getMe(userId: string) {
  const user = await User.findById(userId);
  if (!user) throw unauthorized('User not found');
  return publicUser(user);
}

function getAppUrl(): string {
  if (process.env.APP_URL) return process.env.APP_URL;
  const origins = (process.env.CORS_ORIGIN || 'http://localhost:3000').split(',');
  return origins.find((o) => o.trim().startsWith('https'))?.trim() || origins[0].trim();
}
