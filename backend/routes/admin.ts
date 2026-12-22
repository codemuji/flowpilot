import { Router, Request, Response } from 'express';
import mongoose from 'mongoose';
import User from '../models/User';
import Website from '../models/Website';
import Subscription from '../models/Subscription';
import { requireAuth, requireAdmin } from '../middleware/auth';
import { badRequest, notFound } from '../utils/httpError';

const router = Router();

/**
 * Admin user list: email, plan, website count, disabled flag.
 * Requires admin role — enforced server-side by requireAdmin.
 */
router.get('/users', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const users = await User.find()
      .select('-passwordHash -refreshTokens -passwordResetTokenHash')
      .sort({ createdAt: -1 })
      .limit(500)
      .lean();

    const userIds = users.map((u) => u._id);
    const [subs, siteCounts] = await Promise.all([
      Subscription.find({ userId: { $in: userIds } }).select('userId plan').lean(),
      Website.aggregate([
        { $match: { userId: { $in: userIds } } },
        { $group: { _id: '$userId', count: { $sum: 1 } } },
      ]),
    ]);
    const planByUser = new Map(subs.map((s) => [s.userId.toString(), s.plan]));
    const countByUser = new Map(siteCounts.map((c) => [c._id.toString(), c.count]));

    res.json({
      users: users.map((u) => ({
        id: u._id.toString(),
        name: u.name,
        email: u.email,
        role: u.role,
        isDisabled: u.isDisabled,
        plan: planByUser.get(u._id.toString()) || 'free',
        websites: countByUser.get(u._id.toString()) || 0,
        createdAt: u.createdAt,
      })),
    });
  } catch (err) {
    next(err);
  }
});

/**
 * Disable / enable an account. Disabling revokes ALL refresh tokens so
 * existing sessions die at next refresh, and blocks future logins +
 * refreshes (checked in auth.service). Cannot disable yourself.
 */
router.patch('/users/:id', requireAuth, requireAdmin, async (req: Request, res: Response, next) => {
  try {
    const { isDisabled } = req.body || {};
    if (typeof isDisabled !== 'boolean') throw badRequest('isDisabled must be a boolean');
    if (req.params.id === req.user!.id) throw badRequest('You cannot disable your own account');
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) throw notFound('User not found');

    const user = await User.findById(req.params.id);
    if (!user) throw notFound('User not found');

    user.isDisabled = isDisabled;
    if (isDisabled) {
      const now = new Date();
      for (const t of user.refreshTokens) {
        if (!t.revokedAt) t.revokedAt = now;
      }
    }
    await user.save();

    res.json({
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        isDisabled: user.isDisabled,
      },
    });
  } catch (err) {
    next(err);
  }
});

export default router;
