import { Router, Request, Response } from 'express';
import { requireAuth } from '../middleware/auth';
import { PLANS } from '../config/plans';
import * as billing from '../services/billing.service';
import { processWebhook } from '../services/billing.service';

const router = Router();

function wrap(fn: (req: Request, res: Response) => Promise<unknown>) {
  return (req: Request, res: Response, next: (err?: unknown) => void) => {
    fn(req, res).catch(next);
  };
}

router.get(
  '/plans',
  requireAuth,
  wrap(async (req, res) => {
    res.json({ plans: Object.values(PLANS) });
  })
);

router.get(
  '/subscription',
  requireAuth,
  wrap(async (req, res) => {
    res.json(await billing.getSubscriptionView(req.user!.id));
  })
);

router.post(
  '/checkout',
  requireAuth,
  wrap(async (req, res) => {
    const result = await billing.createCheckout(req.user!.id, req.body?.plan);
    res.status(201).json(result);
  })
);

// Mock gateway "Pay" button — pushes a signed payment.succeeded event
// through the real webhook pipeline (verify → dedupe → apply).
router.post(
  '/checkout/:sessionId/pay',
  requireAuth,
  wrap(async (req, res) => {
    const result = await billing.confirmMockPayment(req.params.sessionId, req.user!.id);
    res.json(result);
  })
);

router.post(
  '/cancel',
  requireAuth,
  wrap(async (req, res) => {
    const result = await billing.cancelSubscription(req.user!.id);
    res.json(result);
  })
);

// Gateway callback — NO auth (the signature IS the auth). Needs the raw
// body for HMAC verification, captured by express.json's verify hook.
router.post(
  '/webhook',
  wrap(async (req, res) => {
    const rawBody = (req as Request & { rawBody?: string }).rawBody || '';
    const signature = req.headers['x-flowpilot-signature'] as string | undefined;
    const result = await processWebhook(rawBody, signature);
    res.json(result);
  })
);

export default router;
