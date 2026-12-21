import { Router, Request, Response } from 'express';
import * as authService from '../services/auth.service';
import { requireAuth } from '../middleware/auth';
import { authLimiter } from '../middleware/rateLimit';
import { REFRESH_TTL_MS } from '../services/auth.service';

const router = Router();
const COOKIE_NAME = 'fp_refresh';
const isProd = () => process.env.NODE_ENV === 'production';

function setRefreshCookie(res: Response, token: string) {
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    secure: isProd(),
    // Cross-site (Vercel -> Render) needs SameSite=None + Secure in prod.
    sameSite: isProd() ? 'none' : 'lax',
    path: '/api/auth', // only sent to auth endpoints
    maxAge: REFRESH_TTL_MS,
  });
}

function clearRefreshCookie(res: Response) {
  res.clearCookie(COOKIE_NAME, { path: '/api/auth' });
}

function wrap(fn: (req: Request, res: Response) => Promise<unknown>) {
  return (req: Request, res: Response, next: (err?: unknown) => void) => {
    fn(req, res).catch(next);
  };
}

router.post(
  '/signup',
  authLimiter,
  wrap(async (req, res) => {
    const { accessToken, refreshToken, user } = await authService.signup(req.body);
    setRefreshCookie(res, refreshToken);
    res.status(201).json({ user, accessToken });
  })
);

router.post(
  '/login',
  authLimiter,
  wrap(async (req, res) => {
    const { accessToken, refreshToken, user } = await authService.login(req.body);
    setRefreshCookie(res, refreshToken);
    res.status(200).json({ user, accessToken });
  })
);

router.post(
  '/refresh',
  wrap(async (req, res) => {
    const { accessToken, refreshToken } = await authService.rotateRefreshToken(req.cookies?.[COOKIE_NAME]);
    setRefreshCookie(res, refreshToken);
    res.json({ accessToken });
  })
);

router.post(
  '/logout',
  wrap(async (req, res) => {
    await authService.logout(req.cookies?.[COOKIE_NAME]);
    clearRefreshCookie(res);
    res.status(204).end();
  })
);

router.post(
  '/forgot-password',
  authLimiter,
  wrap(async (req, res) => {
    const result = await authService.forgotPassword(req.body?.email || '');
    res.json(result); // { ok: true, demoResetLink? } — link only outside production
  })
);

router.post(
  '/reset-password',
  authLimiter,
  wrap(async (req, res) => {
    await authService.resetPassword(req.body?.token || '', req.body?.password || '');
    clearRefreshCookie(res);
    res.json({ ok: true });
  })
);

router.get(
  '/me',
  requireAuth,
  wrap(async (req, res) => {
    res.json(await authService.getMe(req.user!.id));
  })
);

export default router;
