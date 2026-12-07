import { ApiError } from '../utils/ApiError.js';

/**
 * Role-based access control. Use after `authenticate`.
 *
 *   router.delete('/:id', authorize(ROLES.ADMIN), controller.remove);
 *   router.get('/', authorize(ROLES.ADMIN, ROLES.EMP), controller.list);
 *
 * 401 if not logged in, 403 if logged in but the role isn't allowed.
 */
export const authorize =
  (...allowedRoles) =>
  (req, res, next) => {
    if (!req.user) return next(ApiError.unauthorized());
    if (allowedRoles.length && !allowedRoles.includes(req.user.userType)) {
      return next(ApiError.forbidden(`This action requires role: ${allowedRoles.join(' or ')}`));
    }
    return next();
  };
