import { prisma } from '../lib/prisma.js';
import { Prisma } from '../generated/prisma/client.ts';
import { ApiError } from '../utils/ApiError.js';
import { toPrismaPage, buildMeta } from '../utils/pagination.js';
import { nextMemberId } from '../utils/memberId.js';
import { TOGGLE_SECTIONS } from '../validations/member.validation.js';

const buildWhere = ({ search, memberType, status }) => ({
  ...(memberType && { memberType }),
  ...(status && { status }),
  ...(search && {
    OR: [
      { memberId: { contains: search, mode: 'insensitive' } },
      { firstName: { contains: search, mode: 'insensitive' } },
      { lastName: { contains: search, mode: 'insensitive' } },
      { email: { contains: search, mode: 'insensitive' } },
      { panNo: { contains: search, mode: 'insensitive' } },
      // Aadhaar is stored as digits only, so match the digits typed.
      ...(/\d/.test(search) ? [{ aadhaarNo: { contains: search.replace(/\D/g, '') } }] : []),
      { mobile: { contains: search } },
    ],
  }),
});

const createdBy = { select: { id: true, name: true } };
const dependentsSelect = { select: { id: true, name: true, dob: true }, orderBy: { id: 'asc' } };

// List rows stay light (dependent count); the detail view carries the full list.
const listInclude = { createdBy, _count: { select: { dependents: true } } };
const detailInclude = { createdBy, dependents: dependentsSelect };

const isMemberIdConflict = (error) =>
  error instanceof Prisma.PrismaClientKnownRequestError &&
  error.code === 'P2002' &&
  JSON.stringify(error.meta ?? {}).includes('member_id');

const fullName = ({ firstName, lastName }) => `${firstName} ${lastName}`;

export const memberService = {
  async list(query) {
    const where = buildWhere(query);
    const [items, total] = await prisma.$transaction([
      prisma.member.findMany({
        where,
        include: listInclude,
        orderBy: { [query.sortBy]: query.sortOrder },
        ...toPrismaPage(query),
      }),
      prisma.member.count({ where }),
    ]);
    return { items, meta: buildMeta(query, total) };
  },

  async getById(id) {
    const member = await prisma.member.findUnique({ where: { id }, include: detailInclude });
    if (!member) throw ApiError.notFound('Member not found');
    return member;
  },

  /**
   * memberId comes from the name + mobile. If two requests grab the same id at
   * the same moment, the unique index rejects one and we retry with the next id.
   */
  async create(data, currentUser) {
    const { dependents, ...rest } = data;
    for (let attempt = 1; ; attempt += 1) {
      const memberId = await nextMemberId(prisma, fullName(rest), rest.mobile);
      try {
        return await prisma.member.create({
          data: { ...rest, memberId, createdById: currentUser.id, dependents: { create: dependents } },
          include: detailInclude,
        });
      } catch (error) {
        if (!isMemberIdConflict(error) || attempt >= 5) throw error;
      }
    }
  },

  /** memberId is permanent. Dependents, when sent, replace the whole list. */
  async update(id, data) {
    const { dependents, ...rest } = data;

    // Turning a section (spouse / nominee) on without a name only makes sense if one is already stored.
    const needStoredName = TOGGLE_SECTIONS.filter(({ flag, nameField }) => rest[flag] === true && rest[nameField] === undefined);
    if (needStoredName.length) {
      const select = Object.fromEntries(needStoredName.map(({ nameField }) => [nameField, true]));
      const current = await prisma.member.findUnique({ where: { id }, select });
      if (!current) throw ApiError.notFound('Member not found');
      const errors = needStoredName
        .filter(({ nameField }) => !current[nameField])
        .map(({ nameField, label }) => ({ field: nameField, message: `${label} is required` }));
      if (errors.length) throw new ApiError(422, errors[0].message, { errors });
    }

    // Missing id -> P2025 -> 404 via the error handler.
    return prisma.member.update({
      where: { id },
      data: {
        ...rest,
        ...(dependents && { dependents: { deleteMany: {}, create: dependents } }),
      },
      include: detailInclude,
    });
  },

  /** Dependents are removed with the member (onDelete: Cascade). */
  async remove(id) {
    await prisma.member.delete({ where: { id } });
  },
};
