import { Router } from 'express';
import { isDbConnected } from '../db/connect';

const router = Router();

router.get('/', (req, res) => {
  res.json({ ok: true, service: 'flowpilot-api', db: isDbConnected() ? 'connected' : 'disconnected' });
});

export default router;
