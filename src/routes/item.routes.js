import { Router } from 'express';
import { itemController } from '../controllers/item.controller.js';
import { validate } from '../middlewares/validate.js';
import { requirePermission } from '../middlewares/requirePermission.js';
import { MODULES } from '../constants/permissions.js';
import {
  listItemsSchema,
  getItemSchema,
  createItemSchema,
  updateItemSchema,
  deleteItemSchema,
  importItemsSchema,
} from '../validations/item.validation.js';

/**
 * Items. ADMIN has full access; other users need the ITEMS module permission for each
 * action. Authentication is enforced in routes/index.js.
 */
const router = Router();
const can = (action) => requirePermission(MODULES.ITEMS, action);

router.get('/', can('view'), validate(listItemsSchema), itemController.list);
// Before '/:id' so "options" isn't read as an id.
router.get('/options', can('view'), itemController.options);
router.get('/:id', can('view'), validate(getItemSchema), itemController.getById);
router.post('/', can('create'), validate(createItemSchema), itemController.create);
// Import adds new codes and updates existing ones, so it needs both.
router.post('/import', can('create'), can('update'), validate(importItemsSchema), itemController.importMany);
router.patch('/:id', can('update'), validate(updateItemSchema), itemController.update);
router.delete('/:id', can('delete'), validate(deleteItemSchema), itemController.remove);

export default router;
