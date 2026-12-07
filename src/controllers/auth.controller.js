import { authService } from '../services/auth.service.js';
import { sendSuccess } from '../utils/apiResponse.js';

/**
 * Controllers stay thin: read the (already validated) request, call a service,
 * send the response. Express 5 forwards thrown / rejected errors to the error handler.
 */
export const authController = {
  /** POST /auth/login — req.user was set by the passport local strategy. */
  login(req, res) {
    sendSuccess(res, { data: authService.login(req.user), message: 'Logged in successfully' });
  },

  /** GET /auth/me */
  me(req, res) {
    sendSuccess(res, { data: req.user });
  },

  /** PATCH /auth/change-password */
  async changePassword(req, res) {
    await authService.changePassword(req.user.id, req.body);
    sendSuccess(res, { message: 'Password changed successfully' });
  },
};
