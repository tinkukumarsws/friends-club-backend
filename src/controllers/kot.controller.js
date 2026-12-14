import { kotService } from '../services/kot.service.js';
import { sendSuccess, sendCreated } from '../utils/apiResponse.js';

export const kotController = {
  async list(req, res) {
    const { items, meta } = await kotService.list(req.validated.query);
    sendSuccess(res, { data: items, meta });
  },

  async options(req, res) {
    sendSuccess(res, { data: await kotService.options() });
  },

  async lookupMembers(req, res) {
    sendSuccess(res, { data: await kotService.lookupMembers(req.validated.query) });
  },

  async lookupItems(req, res) {
    sendSuccess(res, { data: await kotService.lookupItems(req.validated.query) });
  },

  async getById(req, res) {
    sendSuccess(res, { data: await kotService.getById(req.validated.params.id) });
  },

  async create(req, res) {
    const kot = await kotService.create(req.body);
    sendCreated(res, kot, `KOT ${kot.kotNo} created successfully`);
  },

  async update(req, res) {
    const kot = await kotService.update(req.validated.params.id, req.body);
    const done = kot.status === 'Cancelled' ? 'cancelled' : 'updated';
    sendSuccess(res, { data: kot, message: `KOT ${kot.kotNo} ${done} successfully` });
  },

  async print(req, res) {
    const kot = await kotService.markPrinted(req.validated.params.id);
    sendSuccess(res, { data: kot, message: `KOT ${kot.kotNo} print #${kot.prn}` });
  },

  async remove(req, res) {
    await kotService.remove(req.validated.params.id);
    sendSuccess(res, { data: { id: req.validated.params.id }, message: 'KOT deleted successfully' });
  },
};
