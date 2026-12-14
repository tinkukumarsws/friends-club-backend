import { billService } from '../services/bill.service.js';
import { sendSuccess, sendCreated } from '../utils/apiResponse.js';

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
    const bill = await billService.create(req.body);
    sendCreated(res, bill, `Invoice ${bill.invS} / ${bill.invNo} saved, total ${bill.total}`);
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
};
