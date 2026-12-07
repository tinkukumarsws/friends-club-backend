import { Router } from 'express';
import { authController } from '../controllers/auth.controller.js';
import { validate } from '../middlewares/validate.js';
import { authenticateLocal } from '../middlewares/authenticate.js';
import { authLimiter } from '../middlewares/rateLimiter.js';
import { loginSchema, updateProfileSchema, changePasswordSchema } from '../validations/auth.validation.js';

/** PUBLIC: mounted before `authenticate` in routes/index.js. */
export const publicAuthRoutes = Router();

publicAuthRoutes.post('/login', authLimiter, validate(loginSchema), authenticateLocal, authController.login);

/** PROTECTED: any logged-in user. */
export const authRoutes = Router();

authRoutes.get('/me', authController.me);
authRoutes.patch('/me', validate(updateProfileSchema), authController.updateProfile);
authRoutes.patch('/change-password', validate(changePasswordSchema), authController.changePassword);
