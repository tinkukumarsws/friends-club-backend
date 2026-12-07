import { Role } from '../generated/prisma/client.ts';

/**
 * User roles, straight from the Prisma enum so there's one source of truth.
 *   ROLES.ADMIN  full access
 *   ROLES.EMP    staff: manage members, no user management
 */
export const ROLES = Role;

export const ALL_ROLES = Object.values(Role);
