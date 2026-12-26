import { userService } from '../services/user.service.js';
import { sendSuccess, sendCreated } from '../utils/apiResponse.js';

export const userController = {
  async list(req, res) {
    const { items, meta } = await userService.list(req.validated.query);
    sendSuccess(res, { data: items, meta });
  },

  async getById(req, res) {
    sendSuccess(res, { data: await userService.getById(req.validated.params.id) });
  },

  async create(req, res) {
    sendCreated(res, await userService.create(req.body, req.user), 'User created successfully');
  },

  async importMany(req, res) {
    const result = await userService.importMany(req.body.users, req.user);
    sendSuccess(res, {
      data: result,
      message: `${result.created} added, ${result.updated} updated of ${req.body.users.length} users`,
    });
  },

  async update(req, res) {
    const user = await userService.update(req.validated.params.id, req.body, req.user);
    sendSuccess(res, { data: user, message: 'User updated successfully' });
  },

  async remove(req, res) {
    await userService.remove(req.validated.params.id, req.user);
    sendSuccess(res, { data: { id: req.validated.params.id }, message: 'User deleted successfully' });
  },
};
