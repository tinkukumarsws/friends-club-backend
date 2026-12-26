import { memberService } from '../services/member.service.js';
import { sendSuccess, sendCreated } from '../utils/apiResponse.js';
import { MODULES, hasPermission } from '../constants/permissions.js';

export const memberController = {
  async list(req, res) {
    const { items, meta } = await memberService.list(req.validated.query);
    sendSuccess(res, { data: items, meta });
  },

  async getById(req, res) {
    sendSuccess(res, { data: await memberService.getById(req.validated.params.id) });
  },

  async create(req, res) {
    sendCreated(res, await memberService.create(req.body, req.user), 'Member created successfully');
  },

  async importMany(req, res) {
    // Existing PCODEs are updated only for users who may update members.
    const canUpdate = hasPermission(req.user, MODULES.MEMBERS, 'update');
    const result = await memberService.importMany(req.body.members, req.user, { canUpdate });
    sendSuccess(res, {
      data: result,
      message: `${result.created} added, ${result.updated} updated of ${req.body.members.length} members`,
    });
  },

  async update(req, res) {
    const member = await memberService.update(req.validated.params.id, req.body);
    sendSuccess(res, { data: member, message: 'Member updated successfully' });
  },

  async remove(req, res) {
    await memberService.remove(req.validated.params.id);
    sendSuccess(res, { data: { id: req.validated.params.id }, message: 'Member deleted successfully' });
  },
};
