/**
 * Seed demo accounts + websites for reviewers.
 * Run: npm run seed   (uses MONGODB_URI from .env — point it at prod for live demo)
 *
 * Creates: admin, plus free/pro/business demo users — each with one
 * website. The Business site's nextRunAt is ~70s out so the scanner
 * picks it up on its next 1-minute tick and a 'schedule' run appears.
 */
import 'dotenv/config';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import User from '../models/User';
import Subscription from '../models/Subscription';
import Website from '../models/Website';
import { PLANS, PlanId } from '../config/plans';

const DEMO_PASSWORD = 'DemoPass123!';
const ADMIN_PASSWORD = 'AdminPass123!';

async function main() {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error('MONGODB_URI missing');
  await mongoose.connect(uri);

  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 10);
  const adminHash = await bcrypt.hash(ADMIN_PASSWORD, 10);

  const admin = await User.findOneAndUpdate(
    { email: 'admin@flowpilot.app' },
    { email: 'admin@flowpilot.app', passwordHash: adminHash, name: 'Admin', role: 'admin' },
    { upsert: true, returnDocument: 'after' }
  );
  console.log(`admin: ${admin!.email} / ${ADMIN_PASSWORD}`);

  const demos: { email: string; plan: PlanId; url: string; dueInMs: number }[] = [
    { email: 'demo-free@flowpilot.app', plan: 'free', url: 'https://example.com', dueInMs: 23 * 3600e3 },
    { email: 'demo-pro@flowpilot.app', plan: 'pro', url: 'https://www.iana.org', dueInMs: 55 * 60e3 },
    { email: 'demo-business@flowpilot.app', plan: 'business', url: 'https://codemuji.com', dueInMs: 70e3 },
  ];

  for (const d of demos) {
    const user = await User.findOneAndUpdate(
      { email: d.email },
      { email: d.email, passwordHash, name: `Demo ${d.plan}`, role: 'user' },
      { upsert: true, returnDocument: 'after' }
    );
    await Subscription.findOneAndUpdate(
      { userId: user!._id },
      { userId: user!._id, plan: d.plan, status: 'active', provider: 'mock', currentPeriodEnd: new Date(Date.now() + 30 * 86400e3) },
      { upsert: true }
    );
    const nextRunAt = new Date(Date.now() + d.dueInMs);
    await Website.findOneAndUpdate(
      { userId: user!._id, url: d.url },
      { userId: user!._id, url: d.url, name: `${d.plan} demo site`, status: 'active', nextRunAt, lockedUntil: null },
      { upsert: true }
    );
    console.log(`${d.plan}: ${d.email} / ${DEMO_PASSWORD}  site=${d.url} nextRunAt=${nextRunAt.toISOString()}`);
  }

  await mongoose.disconnect();
  console.log('Seed complete.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
