import { prisma } from '../lib/prisma.js';
import { userInclude } from '../lib/userSelect.js';
import { ApiError } from '../utils/ApiError.js';
import { hashPassword } from '../utils/password.js';
import { toPrismaPage, buildMeta } from '../utils/pagination.js';
import { ROLES } from '../constants/roles.js';
import { ACTIONS, hasPermission } from '../constants/permissions.js';

const buildWhere = ({ search, userType }) => ({
  ...(userType && { userType }),
  ...(search && {
    OR: [
      { name: { contains: search, mode: 'insensitive' } },
      { username: { contains: search, mode: 'insensitive' } },
      { email: { contains: search, mode: 'insensitive' } },
      { mobile: { contains: search } },
    ],
  }),
});

const isAdmin = (user) => user.userType === ROLES.ADMIN;

/**
 * Guard against privilege escalation by non-admins who manage users:
 *  - only an ADMIN can create / edit ADMIN users or change anyone's role
 *  - you can only grant permissions you have yourself
 */
const assertCanAssign = (actor, { targetIsAdmin, userType, permissions }) => {
  if (isAdmin(actor)) return;

  if (targetIsAdmin) throw ApiError.forbidden('Only an admin can manage admin users');
  if (userType && userType !== ROLES.EMP) throw ApiError.forbidden('Only an admin can assign the ADMIN role');

  for (const p of permissions ?? []) {
    for (const [action, column] of Object.entries(ACTIONS)) {
      if (p[column] && !hasPermission(actor, p.module, action)) {
        throw ApiError.forbidden(`You can't grant "${action}" on ${p.module} because you don't have it yourself`);
      }
    }
  }
};

// ADMINs have full access, so they don't keep permission rows.
const permissionRows = (userType, permissions) => (userType === ROLES.ADMIN ? [] : (permissions ?? []));

export const userService = {
  /** Paginated, searchable list with permissions. Passwords are omitted by the Prisma client. */
  async list(query) {
    const where = buildWhere(query);
    const [items, total] = await prisma.$transaction([
      prisma.user.findMany({
        where,
        include: userInclude,
        orderBy: { [query.sortBy]: query.sortOrder },
        ...toPrismaPage(query),
      }),
      prisma.user.count({ where }),
    ]);
    return { items, meta: buildMeta(query, total) };
  },

  async getById(id) {
    const user = await prisma.user.findUnique({ where: { id }, include: userInclude });
    if (!user) throw ApiError.notFound('User not found');
    return user;
  },

  /** Duplicate username / email is turned into a 409 by the error handler (P2002). */
  async create(data, actor) {
    assertCanAssign(actor, { userType: data.userType, permissions: data.permissions });

    const { permissions, password, ...rest } = data;
    return prisma.user.create({
      data: {
        ...rest,
        password: await hashPassword(password),
        permissions: { create: permissionRows(rest.userType, permissions) },
      },
      include: userInclude,
    });
  },

  async update(id, data, actor) {
    const target = await prisma.user.findUnique({ where: { id }, select: { id: true, userType: true } });
    if (!target) throw ApiError.notFound('User not found');

    if (id === actor.id) {
      if (data.userType && data.userType !== actor.userType) throw ApiError.badRequest("You can't change your own role");
      if (data.permissions) throw ApiError.badRequest("You can't change your own permissions");
      if (data.isActive === false) throw ApiError.badRequest("You can't deactivate your own account");
    }
    assertCanAssign(actor, {
      targetIsAdmin: target.userType === ROLES.ADMIN,
      userType: data.userType,
      permissions: data.permissions,
    });

    const { password, permissions, ...rest } = data;
    const finalType = rest.userType ?? target.userType;
    // Replace the whole permission set when sent, or clear it when someone becomes ADMIN.
    const replacePermissions = permissions !== undefined || (rest.userType === ROLES.ADMIN && target.userType !== ROLES.ADMIN);

    return prisma.user.update({
      where: { id },
      data: {
        ...rest,
        ...(password && { password: await hashPassword(password) }),
        ...(replacePermissions && {
          permissions: { deleteMany: {}, create: permissionRows(finalType, permissions) },
        }),
      },
      include: userInclude,
    });
  },

  async remove(id, actor) {
    if (id === actor.id) throw ApiError.badRequest("You can't delete your own account");
    const target = await prisma.user.findUnique({ where: { id }, select: { userType: true } });
    if (!target) throw ApiError.notFound('User not found');
    assertCanAssign(actor, { targetIsAdmin: target.userType === ROLES.ADMIN });
    await prisma.user.delete({ where: { id } });
  },
};
