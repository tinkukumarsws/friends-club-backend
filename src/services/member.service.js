import { prisma } from '../lib/prisma.js';
import { ApiError } from '../utils/ApiError.js';
import { toPrismaPage, buildMeta } from '../utils/pagination.js';

const buildWhere = ({ search, plan, status }) => ({
  ...(plan && { plan }),
  ...(status && { status }),
  ...(search && {
    OR: [
      { name: { contains: search, mode: 'insensitive' } },
      { email: { contains: search, mode: 'insensitive' } },
      { phone: { contains: search } },
    ],
  }),
});

// Who created the member, without loading the whole user.
const include = { createdBy: { select: { id: true, name: true } } };

export const memberService = {
  async list(query) {
    const where = buildWhere(query);
    const [items, total] = await prisma.$transaction([
      prisma.member.findMany({
        where,
        include,
        orderBy: { [query.sortBy]: query.sortOrder },
        ...toPrismaPage(query),
      }),
      prisma.member.count({ where }),
    ]);
    return { items, meta: buildMeta(query, total) };
  },

  async getById(id) {
    const member = await prisma.member.findUnique({ where: { id }, include });
    if (!member) throw ApiError.notFound('Member not found');
    return member;
  },

  create(data, currentUser) {
    return prisma.member.create({ data: { ...data, createdById: currentUser.id }, include });
  },

  /** Missing id -> Prisma P2025 -> 404 via the error handler. */
  update(id, data) {
    return prisma.member.update({ where: { id }, data, include });
  },

  async remove(id) {
    await prisma.member.delete({ where: { id } });
  },
};
