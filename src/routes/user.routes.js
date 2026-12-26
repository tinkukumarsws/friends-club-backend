import { Router } from 'express';
import { userController } from '../controllers/user.controller.js';
import { validate } from '../middlewares/validate.js';
import { requirePermission } from '../middlewares/requirePermission.js';
import { MODULES } from '../constants/permissions.js';
import {
  listUsersSchema,
  getUserSchema,
  createUserSchema,
  updateUserSchema,
  deleteUserSchema,
  importUsersSchema,
} from '../validations/user.validation.js';

/**
 * User management. ADMIN has full access; other users need the USERS module
 * permission for each action. Authentication is enforced in routes/index.js.
 */
const router = Router();
const can = (action) => requirePermission(MODULES.USERS, action);

router.get('/', can('view'), validate(listUsersSchema), userController.list);
// Import adds new user names and updates existing ones, so it needs both.
router.post('/import', can('create'), can('update'), validate(importUsersSchema), userController.importMany);
router.get('/:id', can('view'), validate(getUserSchema), userController.getById);
router.post('/', can('create'), validate(createUserSchema), userController.create);
router.patch('/:id', can('update'), validate(updateUserSchema), userController.update);
router.delete('/:id', can('delete'), validate(deleteUserSchema), userController.remove);

export default router;
