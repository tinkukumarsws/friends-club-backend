import { prisma } from '../lib/prisma.js';
import { Prisma } from '../generated/prisma/client.ts';
import { ApiError } from '../utils/ApiError.js';
import { toPrismaPage, buildMeta } from '../utils/pagination.js';
import { nextMemberId } from '../utils/memberId.js';
import { TOGGLE_SECTIONS, createMemberSchema } from '../validations/member.validation.js';
import { toApiError } from '../middlewares/errorHandler.js';
import { logger } from '../utils/logger.js';
import { rankBySearch } from '../utils/searchRank.js';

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
const dependentsSelect = { select: { id: true, name: true, dob: true, mobile: true }, orderBy: { id: 'asc' } };

// List rows stay light (dependent count); the detail view carries the full list.
const listInclude = { createdBy, _count: { select: { dependents: true } } };
const detailInclude = { createdBy, dependents: dependentsSelect };

const isMemberIdConflict = (error) =>
  error instanceof Prisma.PrismaClientKnownRequestError &&
  error.code === 'P2002' &&
  JSON.stringify(error.meta ?? {}).includes('member_id');

const fullName = ({ firstName, lastName }) => [firstName, lastName].filter(Boolean).join(' ');

/** Search results: exact member ID first, then IDs starting with it, exact mobile / PAN / Aadhaar, names starting with it. */
export const MEMBER_SEARCH_RANK = [
  ['memberId', 'exact'],
  ['memberId', 'prefix'],
  ['mobile', 'exact'],
  ['panNo', 'exact'],
  ['aadhaarNo', 'exact'],
  ['firstName', 'prefix'],
  ['lastName', 'prefix'],
];
const rankFields = { id: true, memberId: true, mobile: true, panNo: true, aadhaarNo: true, firstName: true, lastName: true };

export const memberService = {
  async list(query) {
    const where = buildWhere(query);

    // Searching: best matches first (e.g. member ID "105" above "1050" and names containing 105).
    // Rank every match on a few light columns, then load the full rows for the requested page.
    if (query.search) {
      const matches = await prisma.member.findMany({ where, select: rankFields, orderBy: { [query.sortBy]: query.sortOrder } });
      const ranked = rankBySearch(matches, query.search, MEMBER_SEARCH_RANK);
      const { skip, take } = toPrismaPage(query);
      const pageIds = ranked.slice(skip, skip + take).map((m) => m.id);
      const rows = await prisma.member.findMany({ where: { id: { in: pageIds } }, include: listInclude });
      const byId = new Map(rows.map((r) => [r.id, r]));
      return { items: pageIds.map((id) => byId.get(id)).filter(Boolean), meta: buildMeta(query, matches.length) };
    }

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
   * memberId is the one sent (an existing member code), or else comes from the name + mobile.
   * A sent id that's taken fails with "Member id already exists". For a generated one, if two
   * requests grab the same id at the same moment, the unique index rejects one and we retry.
   */
  async create(data, currentUser) {
    const { dependents, memberId: givenId, ...rest } = data;
    if (givenId) {
      return prisma.member.create({
        data: { ...rest, memberId: givenId, createdById: currentUser.id, dependents: { create: dependents } },
        include: detailInclude,
      });
    }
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

  /**
   * Bulk import: validate and save each row on its own, so good rows are saved even when others
   * fail. Rows run one after another to keep member ids in file order.
   * A PCODE (memberId) already here updates that member when the user may update members
   * (otherwise it fails with "Member id already exists"). On update the sheet's values replace
   * the stored ones, except: the status is kept, dependents are kept unless the sheet lists some,
   * and the nominee is kept (the sheet has no nominee columns).
   * @returns {{ created, updated, results: Array<{ row, success, action?, memberId?, errors? }> }}
   */
  async importMany(rows, currentUser, { canUpdate = false } = {}) {
    const results = [];
    for (const { row, data } of rows) {
      const parsed = await createMemberSchema.body.safeParseAsync(data);
      if (!parsed.success) {
        results.push({ row, success: false, errors: parsed.error.issues.map((i) => i.message) });
        continue;
      }
      try {
        const { memberId } = parsed.data;
        const existing =
          canUpdate && memberId ? await prisma.member.findUnique({ where: { memberId }, select: { id: true } }) : null;
        if (existing) {
          const { memberId: _id, status: _status, dependents, ...values } = parsed.data;
          for (const key of Object.keys(values)) if (key === 'hasNominee' || key.startsWith('nominee')) delete values[key];
          await this.update(existing.id, { ...values, ...(dependents.length && { dependents }) });
          results.push({ row, success: true, action: 'updated', memberId });
          continue;
        }
        const member = await this.create(parsed.data, currentUser);
        results.push({ row, success: true, action: 'created', memberId: member.memberId });
      } catch (error) {
        const apiError = toApiError(error);
        if (!apiError) logger.error(`member import row ${row}`, error);
        // Database down: every remaining row would fail the same way.
        if (apiError?.statusCode === 503) throw apiError;
        results.push({ row, success: false, errors: [apiError?.message ?? 'Could not save this row'] });
      }
    }
    return {
      created: results.filter((r) => r.action === 'created').length,
      updated: results.filter((r) => r.action === 'updated').length,
      results,
    };
  },

  /** Dependents are removed with the member (onDelete: Cascade). */
  async remove(id) {
    await prisma.member.delete({ where: { id } });
  },
};
