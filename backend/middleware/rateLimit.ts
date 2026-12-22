import { rateLimit } from 'express-rate-limit';
import { Request, Response, NextFunction } from 'express';

const limiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  limit: 20,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many attempts — please try again later' },
});

/**
 * Per-IP rate limit for credential endpoints (login/signup/password reset).
 * In-memory store — fine for a single Render instance; at scale this moves
 * to Redis (see DECISIONS.md). Returns 429 with a generic message.
 * Disabled under NODE_ENV=test so the suite's many logins aren't throttled.
 */
export function authLimiter(req: Request, res: Response, next: NextFunction) {
  if (process.env.NODE_ENV === 'test') return next();
  return limiter(req, res, next);
}
