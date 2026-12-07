import { prisma } from '../lib/prisma.js';
import { ApiError } from '../utils/ApiError.js';
import { hashPassword } from '../utils/password.js';
import { toPrismaPage, buildMeta } from '../utils/pagination.js';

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

export const userService = {
  /** Paginated, searchable list. Passwords are omitted by the Prisma client. */
  async list(query) {
    const where = buildWhere(query);
    const [items, total] = await prisma.$transaction([
      prisma.user.findMany({
        where,
        orderBy: { [query.sortBy]: query.sortOrder },
        ...toPrismaPage(query),
      }),
      prisma.user.count({ where }),
    ]);
    return { items, meta: buildMeta(query, total) };
  },

  async getById(id) {
    const user = await prisma.user.findUnique({ where: { id } });
    if (!user) throw ApiError.notFound('User not found');
    return user;
  },

  /** Duplicate username / email is turned into a 409 by the error handler (P2002). */
  async create(data) {
    return prisma.user.create({
      data: { ...data, password: await hashPassword(data.password) },
    });
  },

  async update(id, data, currentUser) {
    if (id === currentUser.id) {
      if (data.userType && data.userType !== currentUser.userType) {
        throw ApiError.badRequest("You can't change your own role");
      }
      if (data.isActive === false) throw ApiError.badRequest("You can't deactivate your own account");
    }

    const { password, ...rest } = data;
    return prisma.user.update({
      where: { id },
      data: { ...rest, ...(password && { password: await hashPassword(password) }) },
    });
  },

  async remove(id, currentUser) {
    if (id === currentUser.id) throw ApiError.badRequest("You can't delete your own account");
    await prisma.user.delete({ where: { id } });
  },
};
