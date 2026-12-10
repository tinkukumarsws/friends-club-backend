import { itemService } from '../services/item.service.js';
import { sendSuccess, sendCreated } from '../utils/apiResponse.js';

export const itemController = {
  async list(req, res) {
    const { items, meta } = await itemService.list(req.validated.query);
    sendSuccess(res, { data: items, meta });
  },

  async options(req, res) {
    sendSuccess(res, { data: await itemService.options() });
  },

  async getById(req, res) {
    sendSuccess(res, { data: await itemService.getById(req.validated.params.id) });
  },

  async create(req, res) {
    sendCreated(res, await itemService.create(req.body), 'Item created successfully');
  },

  async importMany(req, res) {
    const result = await itemService.importMany(req.body.items);
    sendSuccess(res, {
      data: result,
      message: `${result.created} added, ${result.updated} updated of ${req.body.items.length} items`,
    });
  },

  async update(req, res) {
    const item = await itemService.update(req.validated.params.id, req.body);
    sendSuccess(res, { data: item, message: 'Item updated successfully' });
  },

  async remove(req, res) {
    await itemService.remove(req.validated.params.id);
    sendSuccess(res, { data: { id: req.validated.params.id }, message: 'Item deleted successfully' });
  },
};
