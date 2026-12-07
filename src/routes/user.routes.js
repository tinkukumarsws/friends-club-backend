import { Router } from 'express';
import { userController } from '../controllers/user.controller.js';
import { validate } from '../middlewares/validate.js';
import { authorize } from '../middlewares/authorize.js';
import { ROLES } from '../constants/roles.js';
import {
  listUsersSchema,
  getUserSchema,
  createUserSchema,
  updateUserSchema,
  deleteUserSchema,
} from '../validations/user.validation.js';

/** User management: ADMIN only (authentication already enforced in routes/index.js). */
const router = Router();

router.use(authorize(ROLES.ADMIN));

router.get('/', validate(listUsersSchema), userController.list);
router.get('/:id', validate(getUserSchema), userController.getById);
router.post('/', validate(createUserSchema), userController.create);
router.patch('/:id', validate(updateUserSchema), userController.update);
router.delete('/:id', validate(deleteUserSchema), userController.remove);

export default router;
