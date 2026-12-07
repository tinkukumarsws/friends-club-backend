import { Module } from '../generated/prisma/client.ts';
import { ROLES } from './roles.js';

/** App modules (from the Prisma enum). */
export const MODULES = Module;

/** Actions and the UserPermission column each one maps to. */
export const ACTIONS = Object.freeze({
  view: 'canView',
  create: 'canCreate',
  update: 'canUpdate',
  delete: 'canDelete',
});

/**
 * Can this user do `action` in `module`?
 * ADMIN: always. EMP: only if their permission row for that module allows it.
 * `user.permissions` is loaded with the user by the JWT strategy.
 */
export const hasPermission = (user, module, action) => {
  if (!user) return false;
  if (user.userType === ROLES.ADMIN) return true;
  const column = ACTIONS[action];
  return Boolean(user.permissions?.find((p) => p.module === module)?.[column]);
};
