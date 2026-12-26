import { Router } from 'express';
import { validate } from '../middlewares/validate.js';
import { requirePermission } from '../middlewares/requirePermission.js';
import { MODULES } from '../constants/permissions.js';
import { tranImportService } from '../services/tranImport.service.js';
import { sendSuccess } from '../utils/apiResponse.js';
import { importItemTranSchema, importKotsSchema, importTransactionsSchema } from '../validations/tranImport.validation.js';

/**
 * Excel imports of the old system's transaction tables (the Import Data screen). Each adds new
 * records and replaces existing ones, so it needs create and update on its module.
 * Members, items, waiters and users are imported on their own routes (POST /<module>/import).
 * Authentication is enforced in routes/index.js.
 */
const router = Router();
const canWrite = (module) => [requirePermission(module, 'create'), requirePermission(module, 'update')];

/** POST handler: run `importFn` on req.body[key] and report the counts. */
const handler = (key, noun, importFn) => async (req, res) => {
  const records = req.body[key];
  const result = await importFn(records);
  sendSuccess(res, {
    data: result,
    message: `${result.created} added, ${result.updated} replaced of ${records.length} ${noun}s`,
  });
};

router.post('/kot-tran', ...canWrite(MODULES.KOT), validate(importKotsSchema), handler('kots', 'KOT', tranImportService.kotTran));
router.post(
  '/item-tran',
  ...canWrite(MODULES.BILLING),
  validate(importItemTranSchema),
  handler('invoices', 'invoice', tranImportService.itemTran),
);
router.post(
  '/transactions',
  ...canWrite(MODULES.BILLING),
  validate(importTransactionsSchema),
  handler('invoices', 'invoice', tranImportService.transactions),
);

export default router;
