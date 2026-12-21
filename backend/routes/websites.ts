import { Router, Request, Response } from 'express';
import { requireAuth } from '../middleware/auth';
import * as websites from '../services/website.service';

const router = Router();

function wrap(fn: (req: Request, res: Response) => Promise<unknown>) {
  return (req: Request, res: Response, next: (err?: unknown) => void) => {
    fn(req, res).catch(next);
  };
}

const uid = (req: Request) => req.user!.id;

router.get(
  '/',
  requireAuth,
  wrap(async (req, res) => {
    res.json({ websites: await websites.listWebsites(uid(req)) });
  })
);

router.post(
  '/',
  requireAuth,
  wrap(async (req, res) => {
    const website = await websites.addWebsite(uid(req), req.body || {});
    res.status(201).json({ website });
  })
);

router.get(
  '/:id',
  requireAuth,
  wrap(async (req, res) => {
    res.json(await websites.getWebsiteWithRuns(uid(req), req.params.id));
  })
);

router.patch(
  '/:id',
  requireAuth,
  wrap(async (req, res) => {
    const website = await websites.updateWebsite(uid(req), req.params.id, req.body || {});
    res.json({ website });
  })
);

router.delete(
  '/:id',
  requireAuth,
  wrap(async (req, res) => {
    await websites.deleteWebsite(uid(req), req.params.id);
    res.status(204).end();
  })
);

router.post(
  '/:id/audit',
  requireAuth,
  wrap(async (req, res) => {
    const run = await websites.triggerAudit(uid(req), req.params.id);
    res.status(202).json({ run });
  })
);

export default router;
