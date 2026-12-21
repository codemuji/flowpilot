import { rateLimit } from 'express-rate-limit';

/**
 * Per-IP rate limit for credential endpoints (login/signup/password reset).
 * In-memory store — fine for a single Render instance; at scale this moves
 * to Redis (see DECISIONS.md). Returns 429 with a generic message.
 */
export const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  limit: 20,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many attempts — please try again later' },
});
