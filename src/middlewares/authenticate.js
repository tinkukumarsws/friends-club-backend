import passport from '../config/passport.js';
import { ApiError } from '../utils/ApiError.js';

// Map passport-jwt / jsonwebtoken failures to clear messages for the client.
const jwtFailureMessage = (info) => {
  if (!info) return 'Authentication required';
  if (info.name === 'TokenExpiredError') return 'Your session has expired. Please log in again.';
  if (info.name === 'JsonWebTokenError' || info.name === 'NotBeforeError') return 'Invalid token. Please log in again.';
  if (info.message === 'No auth token') return 'Authentication required';
  return info.message || 'Authentication required';
};

/**
 * Requires a valid "Authorization: Bearer <token>" header.
 * On success req.user is the logged-in user (without password).
 *
 * Mounted once in routes/index.js so EVERY route after it is protected by default;
 * public routes must be registered before it on purpose.
 */
export const authenticate = (req, res, next) => {
  passport.authenticate('jwt', { session: false }, (error, user, info) => {
    if (error) return next(error);
    if (!user) {
      return next(ApiError.unauthorized(jwtFailureMessage(info), { code: info?.name === 'TokenExpiredError' ? 'TOKEN_EXPIRED' : 'UNAUTHORIZED' }));
    }
    req.user = user;
    return next();
  })(req, res, next);
};

/** Login step: runs the passport "local" strategy and puts the user on req.user. */
export const authenticateLocal = (req, res, next) => {
  passport.authenticate('local', { session: false }, (error, user, info) => {
    if (error) return next(error);
    if (!user) return next(ApiError.unauthorized(info?.message || 'Invalid credentials', { code: 'INVALID_CREDENTIALS' }));
    req.user = user;
    return next();
  })(req, res, next);
};
