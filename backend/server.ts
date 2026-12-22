import 'dotenv/config';
import express, { Request, Response, NextFunction } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import connectDB, { isDbConnected } from './db/connect';
import healthRoutes from './routes/health';
import authRoutes from './routes/auth';
import adminRoutes from './routes/admin';
import billingRoutes from './routes/billing';
import websiteRoutes from './routes/websites';
import { startScheduler, stopScheduler, isSchedulerEnabled, schedulerMongoReady } from './services/scheduler.service';

const app = express();
const PORT = process.env.PORT || 5000;

// Render sits behind a load balancer that sets X-Forwarded-For. Trust
// exactly ONE hop so express-rate-limit sees the real client IP —
// without this it throws ERR_ERL_UNEXPECTED_X_FORWARDED_FOR per request.
app.set('trust proxy', 1);

app.use(helmet());
// Vercel preview deploys get per-deployment hostnames like
// frontend-abc123-codemuji.vercel.app. Scoped to the -codemuji team
// suffix — a bare *.vercel.app would let any stranger's deployment
// call this API with credentials.
const vercelPreviewOrigin = /^https:\/\/[a-z0-9-]+-codemuji\.vercel\.app$/;
app.use(
  cors({
    origin: [
      ...(process.env.CORS_ORIGIN || 'http://localhost:3000').split(','),
      vercelPreviewOrigin,
    ],
    credentials: true,
  })
);
// verify hook keeps the raw body for webhook HMAC verification
app.use(express.json({
  limit: '1mb',
  verify: (req, _res, buf) => {
    (req as Request & { rawBody?: string }).rawBody = buf.toString('utf8');
  },
}));
app.use(cookieParser());

app.use('/api/health', healthRoutes);
app.use('/api/auth', authRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/billing', billingRoutes);
app.use('/api/websites', websiteRoutes);

app.use((req: Request, res: Response) => res.status(404).json({ error: 'Not found' }));

// eslint-disable-next-line @typescript-eslint/no-unused-vars
app.use((err: Error & { status?: number }, req: Request, res: Response, next: NextFunction) => {
  console.error(err);
  res.status(err.status || 500).json({ error: err.message || 'Internal server error' });
});

async function start() {
  await connectDB();
  app.listen(PORT, () => console.log(`FlowPilot API listening on :${PORT}`));

  // Agenda scheduler starts only after Mongo is connected and can be
  // disabled with ENABLE_SCHEDULER=false (tests, one-off scripts).
  if (isSchedulerEnabled() && schedulerMongoReady()) {
    try {
      await startScheduler();
    } catch (err) {
      console.error('Scheduler failed to start:', err);
    }
  }
}

if (require.main === module) {
  start();

  const shutdown = async () => {
    await stopScheduler();
    process.exit(0);
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

export default app;
