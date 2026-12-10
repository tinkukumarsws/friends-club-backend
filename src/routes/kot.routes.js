import { Router } from 'express';
import { kotController } from '../controllers/kot.controller.js';
import { validate } from '../middlewares/validate.js';
import { requirePermission } from '../middlewares/requirePermission.js';
import { MODULES } from '../constants/permissions.js';
import {
  listKotsSchema,
  getKotSchema,
  createKotSchema,
  updateKotSchema,
  deleteKotSchema,
  lookupSchema,
} from '../validations/kot.validation.js';

/**
 * KOTs (kitchen order tickets) with their item lines. ADMIN has full access; other users need
 * the KOT module permission for each action. Authentication is enforced in routes/index.js.
 * The member / item pickers live here too, so taking orders doesn't need MEMBERS / ITEMS access.
 */
const router = Router();
const can = (action) => requirePermission(MODULES.KOT, action);

router.get('/', can('view'), validate(listKotsSchema), kotController.list);
// Before '/:id' so these aren't read as an id.
router.get('/options', can('view'), kotController.options);
router.get('/lookup/members', can('view'), validate(lookupSchema), kotController.lookupMembers);
router.get('/lookup/items', can('view'), validate(lookupSchema), kotController.lookupItems);
router.get('/:id', can('view'), validate(getKotSchema), kotController.getById);
router.post('/', can('create'), validate(createKotSchema), kotController.create);
router.patch('/:id', can('update'), validate(updateKotSchema), kotController.update);
router.delete('/:id', can('delete'), validate(deleteKotSchema), kotController.remove);

export default router;
