import { waiterService } from '../services/waiter.service.js';
import { sendSuccess, sendCreated } from '../utils/apiResponse.js';

export const waiterController = {
  async list(req, res) {
    const { items, meta } = await waiterService.list(req.validated.query);
    sendSuccess(res, { data: items, meta });
  },

  async options(req, res) {
    sendSuccess(res, { data: waiterService.options() });
  },

  async getById(req, res) {
    sendSuccess(res, { data: await waiterService.getById(req.validated.params.id) });
  },

  async create(req, res) {
    sendCreated(res, await waiterService.create(req.body), 'Waiter created successfully');
  },

  async importMany(req, res) {
    const result = await waiterService.importMany(req.body.waiters);
    sendSuccess(res, {
      data: result,
      message: `${result.created} added, ${result.updated} updated of ${req.body.waiters.length} waiters`,
    });
  },

  async update(req, res) {
    const waiter = await waiterService.update(req.validated.params.id, req.body);
    sendSuccess(res, { data: waiter, message: 'Waiter updated successfully' });
  },

  async remove(req, res) {
    await waiterService.remove(req.validated.params.id);
    sendSuccess(res, { data: { id: req.validated.params.id }, message: 'Waiter deleted successfully' });
  },
};
