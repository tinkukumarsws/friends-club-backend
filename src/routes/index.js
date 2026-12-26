import { Router } from 'express';
import { authenticate } from '../middlewares/authenticate.js';
import { publicAuthRoutes, authRoutes } from './auth.routes.js';
import userRoutes from './user.routes.js';
import memberRoutes from './member.routes.js';
import itemRoutes from './item.routes.js';
import waiterRoutes from './waiter.routes.js';
import kotRoutes from './kot.routes.js';
import billRoutes from './bill.routes.js';
import importRoutes from './import.routes.js';

const router = Router();

/* ------------------------------------------------------------------
 * PUBLIC routes — the ONLY routes reachable without a token.
 * Add something here only if it must work for logged-out users.
 * ------------------------------------------------------------------ */
router.get('/health', (req, res) => {
  res.json({ success: true, message: 'OK', data: { uptime: Math.round(process.uptime()) } });
});
router.use('/auth', publicAuthRoutes);

/* ------------------------------------------------------------------
 * Everything below requires a valid JWT. New routers are protected
 * automatically; use authorize(...) inside them for role checks.
 * ------------------------------------------------------------------ */
router.use(authenticate);

router.use('/auth', authRoutes);
router.use('/users', userRoutes);
router.use('/members', memberRoutes);
router.use('/items', itemRoutes);
router.use('/waiters', waiterRoutes);
router.use('/kot', kotRoutes);
router.use('/bills', billRoutes);
router.use('/import', importRoutes);

export default router;
