import { Router } from 'express';
import User from '../models/User';
import { requireAuth, requireAdmin } from '../middleware/auth';

const router = Router();

// Minimal admin endpoint — proves role enforcement now; the full admin
// panel (list/disable users) is built out in Step 8 on top of this.
router.get('/users', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const users = await User.find()
      .select('-passwordHash -refreshTokens -passwordResetTokenHash')
      .sort({ createdAt: -1 })
      .limit(200);
    res.json({ users });
  } catch (err) {
    next(err);
  }
});

export default router;
