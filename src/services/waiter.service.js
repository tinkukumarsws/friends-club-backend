import { prisma } from '../lib/prisma.js';
import { ApiError } from '../utils/ApiError.js';
import { toPrismaPage, buildMeta } from '../utils/pagination.js';
import { createWaiterSchema } from '../validations/waiter.validation.js';
import { toApiError } from '../middlewares/errorHandler.js';
import { logger } from '../utils/logger.js';
import { WAITER_POSTS } from '../constants/waiterPosts.js';

const buildWhere = ({ search, post, status }) => ({
  ...(post && { post }),
  ...(status && { status }),
  ...(search && {
    OR: [
      { waiterNo: { contains: search, mode: 'insensitive' } },
      { name: { contains: search, mode: 'insensitive' } },
      { post: { contains: search, mode: 'insensitive' } },
    ],
  }),
});

export const waiterService = {
  async list(query) {
    const where = buildWhere(query);
    const [items, total] = await prisma.$transaction([
      prisma.waiter.findMany({ where, orderBy: { [query.sortBy]: query.sortOrder }, ...toPrismaPage(query) }),
      prisma.waiter.count({ where }),
    ]);
    return { items, meta: buildMeta(query, total) };
  },

  async getById(id) {
    const waiter = await prisma.waiter.findUnique({ where: { id } });
    if (!waiter) throw ApiError.notFound('Waiter not found');
    return waiter;
  },

  // A duplicate waiter_no -> P2002 -> 409 "Waiter no already exists" via the error handler.
  create(data) {
    return prisma.waiter.create({ data });
  },

  // Missing id -> P2025 -> 404 via the error handler.
  update(id, data) {
    return prisma.waiter.update({ where: { id }, data });
  },

  async remove(id) {
    await prisma.waiter.delete({ where: { id } });
  },

  /** The fixed list of posts, for the dropdown and filter: { posts: ['BARTENDER', ...] } */
  options() {
    return { posts: [...WAITER_POSTS] };
  },

  /**
   * Bulk import by waiter no: a new number is added, an existing one is updated with the row's
   * values. Each row is checked and saved on its own, so good rows go in even when others fail.
   * @returns {{ created, updated, results: Array<{ row, success, action?, errors? }> }}
   */
  async importMany(rows) {
    const results = [];
    for (const { row, data } of rows) {
      const parsed = await createWaiterSchema.body.safeParseAsync(data);
      if (!parsed.success) {
        results.push({ row, success: false, errors: parsed.error.issues.map((i) => i.message) });
        continue;
      }
      try {
        const { waiterNo, ...rest } = parsed.data;
        const existing = await prisma.waiter.findUnique({ where: { waiterNo }, select: { id: true } });
        await prisma.waiter.upsert({ where: { waiterNo }, create: parsed.data, update: rest });
        results.push({ row, success: true, action: existing ? 'updated' : 'created' });
      } catch (error) {
        const apiError = toApiError(error);
        if (!apiError) logger.error(`waiter import row ${row}`, error);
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
};
