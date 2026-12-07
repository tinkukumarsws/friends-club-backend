import { Router } from 'express';
import { memberController } from '../controllers/member.controller.js';
import { validate } from '../middlewares/validate.js';
import { authorize } from '../middlewares/authorize.js';
import { ROLES } from '../constants/roles.js';
import {
  listMembersSchema,
  getMemberSchema,
  createMemberSchema,
  updateMemberSchema,
  deleteMemberSchema,
} from '../validations/member.validation.js';

/**
 * Members: staff (ADMIN, EMP) can view / create / edit; only ADMIN can delete.
 * Authentication is already enforced in routes/index.js.
 */
const router = Router();
const staff = authorize(ROLES.ADMIN, ROLES.EMP);
const adminOnly = authorize(ROLES.ADMIN);

router.get('/', staff, validate(listMembersSchema), memberController.list);
router.get('/:id', staff, validate(getMemberSchema), memberController.getById);
router.post('/', staff, validate(createMemberSchema), memberController.create);
router.patch('/:id', staff, validate(updateMemberSchema), memberController.update);
router.delete('/:id', adminOnly, validate(deleteMemberSchema), memberController.remove);

export default router;
