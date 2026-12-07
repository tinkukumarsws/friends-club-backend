import { ApiError } from '../utils/ApiError.js';
import { hasPermission } from '../constants/permissions.js';

/**
 * Per-user module access. Use after `authenticate`.
 *
 *   router.get('/', requirePermission(MODULES.MEMBERS, 'view'), controller.list);
 *   router.delete('/:id', requirePermission(MODULES.MEMBERS, 'delete'), controller.remove);
 *
 * ADMIN always passes; EMP needs the matching UserPermission flag.
 */
export const requirePermission = (module, action) => (req, res, next) => {
  if (!req.user) return next(ApiError.unauthorized());
  if (!hasPermission(req.user, module, action)) {
    return next(ApiError.forbidden(`You don't have permission to ${action} ${module.toLowerCase()}`));
  }
  return next();
};
