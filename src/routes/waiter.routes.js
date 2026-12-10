import { Router } from 'express';
import { waiterController } from '../controllers/waiter.controller.js';
import { validate } from '../middlewares/validate.js';
import { requirePermission } from '../middlewares/requirePermission.js';
import { MODULES } from '../constants/permissions.js';
import {
  listWaitersSchema,
  getWaiterSchema,
  createWaiterSchema,
  updateWaiterSchema,
  deleteWaiterSchema,
  importWaitersSchema,
} from '../validations/waiter.validation.js';

/**
 * Waiters. ADMIN has full access; other users need the WAITERS module permission for each
 * action. Authentication is enforced in routes/index.js.
 */
const router = Router();
const can = (action) => requirePermission(MODULES.WAITERS, action);

router.get('/', can('view'), validate(listWaitersSchema), waiterController.list);
// Before '/:id' so "options" isn't read as an id.
router.get('/options', can('view'), waiterController.options);
router.get('/:id', can('view'), validate(getWaiterSchema), waiterController.getById);
router.post('/', can('create'), validate(createWaiterSchema), waiterController.create);
// Import adds new waiter numbers and updates existing ones, so it needs both.
router.post('/import', can('create'), can('update'), validate(importWaitersSchema), waiterController.importMany);
router.patch('/:id', can('update'), validate(updateWaiterSchema), waiterController.update);
router.delete('/:id', can('delete'), validate(deleteWaiterSchema), waiterController.remove);

export default router;
