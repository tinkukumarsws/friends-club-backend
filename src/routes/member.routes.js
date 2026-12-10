import { Router } from 'express';
import { memberController } from '../controllers/member.controller.js';
import { validate } from '../middlewares/validate.js';
import { requirePermission } from '../middlewares/requirePermission.js';
import { MODULES } from '../constants/permissions.js';
import {
  listMembersSchema,
  getMemberSchema,
  createMemberSchema,
  updateMemberSchema,
  deleteMemberSchema,
  importMembersSchema,
} from '../validations/member.validation.js';

/**
 * Members. ADMIN has full access; other users need the MEMBERS module
 * permission for each action. Authentication is enforced in routes/index.js.
 */
const router = Router();
const can = (action) => requirePermission(MODULES.MEMBERS, action);

router.get('/', can('view'), validate(listMembersSchema), memberController.list);
router.get('/:id', can('view'), validate(getMemberSchema), memberController.getById);
router.post('/', can('create'), validate(createMemberSchema), memberController.create);
router.post('/import', can('create'), validate(importMembersSchema), memberController.importMany);
router.patch('/:id', can('update'), validate(updateMemberSchema), memberController.update);
router.delete('/:id', can('delete'), validate(deleteMemberSchema), memberController.remove);

export default router;
