import { Router } from 'express';
import { billController } from '../controllers/bill.controller.js';
import { validate } from '../middlewares/validate.js';
import { requirePermission } from '../middlewares/requirePermission.js';
import { MODULES } from '../constants/permissions.js';
import { lookupSchema } from '../validations/kot.validation.js';
import { kotController } from '../controllers/kot.controller.js';
import { createBillSchema, getBillSchema, listBillsSchema, openKotsSchema, previewBillSchema, signBillSchema, updateBillSchema } from '../validations/bill.validation.js';

/**
 * Bills: one bill (with the invoice No) for one or more open KOTs. ADMIN has full access; other
 * users need the BILLING module permission. Cancelling a bill needs `delete`: it deletes the invoice
 * (transaction + item_tran rows) and opens its KOTs again.
 */
const router = Router();
const can = (action) => requirePermission(MODULES.BILLING, action);

router.get('/', can('view'), validate(listBillsSchema), billController.list);
// Before '/:id' so these aren't read as an id.
router.get('/options', can('view'), billController.options);
router.get('/open-kots', can('view'), validate(openKotsSchema), billController.openKots);
// Member picker here too, so billing doesn't need KOT / MEMBERS access.
router.get('/lookup/members', can('view'), validate(lookupSchema), kotController.lookupMembers);
router.get('/:id', can('view'), validate(getBillSchema), billController.getById);
router.post('/', can('create'), validate(createBillSchema), billController.create);
// The bill as a PDF before it is saved (the member signs it, then it is saved with the signature).
router.post('/preview-pdf', can('create'), validate(previewBillSchema), billController.previewPdf);
router.patch('/:id', can('update'), validate(updateBillSchema), billController.update);
router.post('/:id/cancel', can('delete'), validate(getBillSchema), billController.cancel);
router.post('/:id/print', can('view'), validate(getBillSchema), billController.print);

// The member signs on screen; the server makes the signed bill PDF (see billPdf.js) and keeps it.
// Anyone who can bill can take a signature; signing an already-signed bill again needs `update`.
router.get('/:id/pdf', can('view'), validate(getBillSchema), billController.pdf);
router.post('/:id/sign', can('create'), validate(signBillSchema), billController.sign);
router.get('/:id/signed-copy', can('view'), validate(getBillSchema), billController.downloadSignedCopy);
router.delete('/:id/signed-copy', can('delete'), validate(getBillSchema), billController.removeSignedCopy);

export default router;
