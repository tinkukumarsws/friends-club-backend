import { billService } from '../services/bill.service.js';
import { sendSuccess, sendCreated } from '../utils/apiResponse.js';
import { hasPermission, MODULES } from '../constants/permissions.js';

export const billController = {
  async list(req, res) {
    const { items, meta } = await billService.list(req.validated.query);
    sendSuccess(res, { data: items, meta });
  },

  async options(req, res) {
    sendSuccess(res, { data: await billService.options() });
  },

  async openKots(req, res) {
    sendSuccess(res, { data: await billService.openKots(req.validated.query) });
  },

  async getById(req, res) {
    sendSuccess(res, { data: await billService.getById(req.validated.params.id) });
  },

  async create(req, res) {
    const bill = await billService.create(req.body, { userId: req.user?.id });
    const signed = bill.signedCopy ? ' and signed' : bill.signError ? `, but not signed: ${bill.signError}` : '';
    sendCreated(res, bill, `Invoice ${bill.invS} / ${bill.invNo} saved${signed}, total ${bill.total}`);
  },

  /** The bill these KOTs would make, as the PDF to sign before saving. */
  async previewPdf(req, res) {
    const pdf = await billService.previewPdf(req.body);
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Length': String(pdf.length),
      'Content-Disposition': 'inline; filename="Bill preview.pdf"',
      'Cache-Control': 'private, no-store',
    });
    res.end(pdf);
  },

  async update(req, res) {
    const bill = await billService.update(req.validated.params.id, req.body);
    sendSuccess(res, { data: bill, message: `Invoice ${bill.invS} / ${bill.invNo} updated` });
  },

  async cancel(req, res) {
    const bill = await billService.cancel(req.validated.params.id);
    sendSuccess(res, { data: bill, message: `Invoice ${bill.invS} / ${bill.invNo} cancelled; its KOTs are open again` });
  },

  async print(req, res) {
    const bill = await billService.markPrinted(req.validated.params.id);
    sendSuccess(res, { data: bill, message: `Invoice ${bill.invS} / ${bill.invNo} print #${bill.prn}` });
  },

  /** Body: { signature: "data:image/png;base64,..." }. Signing again (replacing the PDF) needs `update`. */
  async sign(req, res) {
    const bill = await billService.signBill(req.validated.params.id, {
      signature: req.body.signature,
      userId: req.user?.id,
      canReplace: hasPermission(req.user, MODULES.BILLING, 'update'),
    });
    sendSuccess(res, { data: bill, message: `Invoice ${bill.invS} / ${bill.invNo} signed` });
  },

  /** The unsigned bill PDF, made now from the saved bill (what the member is asked to sign). */
  async pdf(req, res) {
    const { pdf, fileName } = await billService.billPdf(req.validated.params.id);
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Length': String(pdf.length),
      'Content-Disposition': `inline; filename="${fileName}"`,
      'Cache-Control': 'private, no-store',
    });
    res.end(pdf);
  },

  /** Streams the file from disk (UPLOAD_DIR); only through here, never as a public static file. */
  async downloadSignedCopy(req, res) {
    const file = await billService.getSignedCopy(req.validated.params.id);
    await new Promise((resolve, reject) => {
      res.sendFile(
        file.filePath,
        {
          headers: {
            'Content-Type': file.mimeType,
            'Content-Disposition': `inline; filename="${file.fileName}"`,
            'Cache-Control': 'private, no-store',
          },
          lastModified: false,
          etag: false,
        },
        (error) => (error ? reject(error) : resolve()),
      );
    });
  },

  async removeSignedCopy(req, res) {
    const bill = await billService.removeSignedCopy(req.validated.params.id);
    sendSuccess(res, { data: bill, message: `Signature of invoice ${bill.invS} / ${bill.invNo} removed` });
  },
};
