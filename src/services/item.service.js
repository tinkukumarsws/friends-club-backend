import { prisma } from '../lib/prisma.js';
import { ApiError } from '../utils/ApiError.js';
import { toPrismaPage, buildMeta } from '../utils/pagination.js';
import { createItemSchema } from '../validations/item.validation.js';
import { toApiError } from '../middlewares/errorHandler.js';
import { logger } from '../utils/logger.js';

const buildWhere = ({ search, shop, category, status }) => ({
  ...(shop && { shop }),
  ...(category && { category }),
  ...(status && { status }),
  ...(search && {
    OR: [
      { name: { contains: search, mode: 'insensitive' } },
      { subcat: { contains: search, mode: 'insensitive' } },
      { cuisine: { contains: search, mode: 'insensitive' } },
      // A number typed in search also matches the item code exactly.
      ...(/^\d+$/.test(search) && Number(search) <= 2147483647 ? [{ icode: Number(search) }] : []),
    ],
  }),
});

/** Columns offered as dropdowns, with the values already in use. */
const OPTION_FIELDS = {
  shops: 'shop',
  uoms: 'uom',
  taxTypes: 'taxType',
  categories: 'category',
  gtypes: 'gtype',
  subcats: 'subcat',
  cuisines: 'cuisine',
  menus: 'menu',
};

export const itemService = {
  async list(query) {
    const where = buildWhere(query);
    const [items, total] = await prisma.$transaction([
      prisma.item.findMany({ where, orderBy: { [query.sortBy]: query.sortOrder }, ...toPrismaPage(query) }),
      prisma.item.count({ where }),
    ]);
    return { items, meta: buildMeta(query, total) };
  },

  async getById(id) {
    const item = await prisma.item.findUnique({ where: { id } });
    if (!item) throw ApiError.notFound('Item not found');
    return item;
  },

  // A duplicate icode -> P2002 -> 409 "Icode already exists" via the error handler.
  create(data) {
    return prisma.item.create({ data });
  },

  // Missing id -> P2025 -> 404 via the error handler.
  update(id, data) {
    return prisma.item.update({ where: { id }, data });
  },

  async remove(id) {
    await prisma.item.delete({ where: { id } });
  },

  /** { shops: ['BBON', 'CRKY', ...], uoms, taxTypes, categories, gtypes, subcats, cuisines, menus } */
  async options() {
    const entries = await Promise.all(
      Object.entries(OPTION_FIELDS).map(async ([key, field]) => {
        const rows = await prisma.item.findMany({
          where: { [field]: { not: null } },
          distinct: [field],
          select: { [field]: true },
          orderBy: { [field]: 'asc' },
        });
        return [key, rows.map((r) => r[field]).filter(Boolean)];
      }),
    );
    return Object.fromEntries(entries);
  },

  /**
   * Bulk import by item code: a new icode is added, an existing one is updated with the
   * row's values. Each row is checked and saved on its own, so good rows go in even when
   * others fail.
   * @returns {{ created, updated, results: Array<{ row, success, action?, errors? }> }}
   */
  async importMany(rows) {
    const results = [];
    for (const { row, data } of rows) {
      const parsed = await createItemSchema.body.safeParseAsync(data);
      if (!parsed.success) {
        results.push({ row, success: false, errors: parsed.error.issues.map((i) => i.message) });
        continue;
      }
      try {
        const { icode, ...rest } = parsed.data;
        const existing = await prisma.item.findUnique({ where: { icode }, select: { id: true } });
        await prisma.item.upsert({ where: { icode }, create: parsed.data, update: rest });
        results.push({ row, success: true, action: existing ? 'updated' : 'created' });
      } catch (error) {
        const apiError = toApiError(error);
        if (!apiError) logger.error(`item import row ${row}`, error);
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
