import rateLimit from 'express-rate-limit';
import { ApiError } from '../utils/ApiError.js';

const handler = (message) => (req, res, next) => next(ApiError.tooManyRequests(message));

/** General limit for the whole API. */
export const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 500,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  handler: handler('Too many requests. Please slow down and try again shortly.'),
});

/** Strict limit for login to slow down password guessing. Successful logins don't count. */
export const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  skipSuccessfulRequests: true,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  handler: handler('Too many login attempts. Please try again in 15 minutes.'),
});
