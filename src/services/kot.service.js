import { prisma } from '../lib/prisma.js';
import { ApiError } from '../utils/ApiError.js';
import { toPrismaPage, buildMeta } from '../utils/pagination.js';
import { INVOICE_SERIES, KITCHENS } from '../constants/kotOptions.js';
import { rankBySearch } from '../utils/searchRank.js';
import { MEMBER_SEARCH_RANK } from './member.service.js';

/** Round to 3 decimals (the columns are Decimal(14, 3)). */
const round3 = (n) => Math.round(n * 1000) / 1000;
const num = (v) => (v === null || v === undefined ? 0 : Number(v));

const memberSelect = { memberId: true, prefix: true, firstName: true, lastName: true, memberType: true, mobile: true };
const waiterSelect = { waiterNo: true, name: true };

const listInclude = {
  member: { select: memberSelect },
  waiter: { select: waiterSelect },
  items: { select: { amount: true, discount: true, taxAmt: true, status: true } },
};

const detailInclude = {
  member: { select: memberSelect },
  waiter: { select: waiterSelect },
  // Kitchen (the item's category), shop and UOM, shown on each cart line.
  items: { orderBy: { id: 'asc' }, include: { item: { select: { category: true, shop: true, uom: true } } } },
};

const invalid = (field, message) => new ApiError(422, message, { code: 'VALIDATION_ERROR', errors: [{ field, message }] });

/**
 * Totals from the item lines (cancelled lines don't count):
 *   subTotal = sum(amount - line discount); total = subTotal - KOT discount + tax.
 */
const withTotals = (kot) => {
  const active = kot.items.filter((i) => i.status !== 'Cancelled');
  const subTotal = round3(active.reduce((s, i) => s + num(i.amount) - num(i.discount), 0));
  const total = round3(subTotal - num(kot.discount) + num(kot.taxAmt));
  return { ...kot, itemCount: active.length, subTotal, total };
};

// List rows only need the totals, not every line.
const toListRow = (kot) => {
  const { items: _items, ...rest } = withTotals(kot);
  return rest;
};

const dayStart = (d) => new Date(`${d}T00:00:00`);
const dayEnd = (d) => new Date(`${d}T23:59:59.999`);

const buildWhere = ({ search, status, paymentStatus, waiterNo, kitchen, dateFrom, dateTo }) => {
  const where = {
    ...(status && { status }),
    ...(paymentStatus && { paymentStatus }),
    ...(waiterNo && { waiterNo }),
    ...(kitchen && { kitchen }),
  };
  if (dateFrom || dateTo) {
    where.kotDateTime = { ...(dateFrom && { gte: dayStart(dateFrom) }), ...(dateTo && { lte: dayEnd(dateTo) }) };
  }
  if (search) {
    const text = { contains: search, mode: 'insensitive' };
    where.OR = [
      ...(/^\d{1,9}$/.test(search) ? [{ kotNo: Number(search) }] : []),
      { tableNo: text },
      { memberId: text },
      { waiterNo: text },
      { invNo: text },
      { member: { firstName: text } },
      { member: { lastName: text } },
      { waiter: { name: text } },
    ];
  }
  return where;
};

/**
 * Item lines -> rows for kot_items. Rate, discount and tax % can't be typed: they come from the
 * item master, and are stored on the line so later item changes don't alter old KOTs.
 * @param {Array} saved  the KOT's current lines (editing): an item already on it keeps its saved
 *   name, rate, discount and tax %, so re-saving an old KOT doesn't reprice it.
 */
async function buildLines(db, items, saved = []) {
  const codes = [...new Set(items.map((i) => i.icode))];
  const found = await db.item.findMany({
    where: { icode: { in: codes } },
    select: { icode: true, name: true, rate: true, tax: true },
  });
  const byCode = new Map(found.map((i) => [i.icode, i]));
  const savedByCode = new Map();
  for (const l of saved) if (!savedByCode.has(l.icode)) savedByCode.set(l.icode, l);

  return items.map((line, index) => {
    const item = byCode.get(line.icode);
    if (!item) throw invalid(`items.${index}.icode`, `Item ${line.icode} (line ${index + 1}) doesn't exist`);
    const old = savedByCode.get(line.icode);

    const rate = old ? num(old.rate) : num(item.rate);
    const amount = round3(line.qty * rate);
    // A saved discount stays, capped at the amount if the qty went down.
    const discount = old ? Math.min(num(old.discount), amount) : 0;
    const taxPer = old ? num(old.taxPer) : num(item.tax);

    return {
      icode: item.icode,
      itemName: old?.itemName ?? item.name,
      qty: line.qty,
      rate,
      amount,
      discount,
      taxPer,
      taxAmt: round3(((amount - discount) * taxPer) / 100),
      remarks: line.remarks ?? null,
      status: line.status ?? 'Active',
    };
  });
}

const lineTax = (lines) => round3(lines.filter((l) => l.status !== 'Cancelled').reduce((s, l) => s + l.taxAmt, 0));

/** Clear 422s instead of a foreign-key error, and the member's type for memType. */
async function checkLinks(db, { waiterNo, memberId }) {
  if (waiterNo) {
    const waiter = await db.waiter.findUnique({ where: { waiterNo }, select: { id: true } });
    if (!waiter) throw invalid('waiterNo', `Waiter ${waiterNo} doesn't exist`);
  }
  if (memberId) {
    const member = await db.member.findUnique({ where: { memberId }, select: { memberType: true } });
    if (!member) throw invalid('memberId', `Member ${memberId} doesn't exist`);
    return member;
  }
  return null;
}

/** Next KOT No: one after the highest. */
const nextKotNo = async (tx) => ((await tx.kot.aggregate({ _max: { kotNo: true } }))._max.kotNo ?? 0) + 1;

/** Next invoice No in a series: one after the highest numeric one ("CS" 41 -> "42"). */
const nextInvNo = async (tx, invS) => {
  const [row] = await tx.$queryRaw`
    SELECT COALESCE(MAX(CAST("inv_no" AS BIGINT)), 0) AS max
    FROM "kot" WHERE "inv_s" = ${invS} AND "inv_no" ~ '^[0-9]{1,18}$'`;
  return String(Number(row.max) + 1);
};

/**
 * Two KOTs saved at the same moment can pick the same KOT / invoice No; the unique index rejects
 * the second (P2002), and it simply tries again with fresh numbers.
 */
const withRetry = async (fn, attempts = 3) => {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await fn();
    } catch (error) {
      if (error?.code === 'P2002' && attempt < attempts) continue;
      throw error;
    }
  }
};

export const kotService = {
  async list(query) {
    const where = buildWhere(query);
    const [rows, total] = await prisma.$transaction([
      prisma.kot.findMany({ where, include: listInclude, orderBy: { [query.sortBy]: query.sortOrder }, ...toPrismaPage(query) }),
      prisma.kot.count({ where }),
    ]);
    return { items: rows.map(toListRow), meta: buildMeta(query, total) };
  },

  async getById(id) {
    const kot = await prisma.kot.findUnique({ where: { id }, include: detailInclude });
    if (!kot) throw ApiError.notFound('KOT not found');
    return withTotals(kot);
  },

  /**
   * The server sets KOT No (next after the highest), invoice No (next in the chosen series) and
   * both date/times (now). Retried if another KOT took the same number at the same moment.
   */
  async create({ items, ...data }) {
    const member = await checkLinks(prisma, data);
    const lines = await buildLines(prisma, items);

    return withRetry(async () => {
      const kot = await prisma.$transaction(async (tx) => {
        const now = new Date();
        return tx.kot.create({
          data: {
            ...data,
            kotNo: await nextKotNo(tx),
            kotDateTime: now,
            invNo: await nextInvNo(tx, data.invS),
            invDateTime: now,
            memType: data.memType ?? member?.memberType ?? null,
            discount: data.discount ?? 0,
            taxAmt: lineTax(lines),
            items: { create: lines },
          },
          include: detailInclude,
        });
      });
      return withTotals(kot);
    });
  },

  /**
   * Sending items replaces all lines of the KOT. KOT No and date/time never change. Moving the
   * KOT to another invoice series gives it the next invoice No in that series, dated now.
   */
  async update(id, { items, ...data }) {
    const existing = await prisma.kot.findUnique({
      where: { id },
      select: {
        memberId: true,
        invS: true,
        items: { orderBy: { id: 'asc' }, select: { icode: true, itemName: true, rate: true, discount: true, taxPer: true } },
      },
    });
    if (!existing) throw ApiError.notFound('KOT not found');

    const member = await checkLinks(prisma, data);
    // A new member and no memType sent: take the new member's type.
    if ('memberId' in data && data.memberId !== existing.memberId && data.memType === undefined) {
      data.memType = member?.memberType ?? null;
    }
    if (data.discount === null) data.discount = 0;
    const newSeries = data.invS !== undefined && data.invS !== existing.invS;

    const lines = items ? await buildLines(prisma, items, existing.items) : null;

    return withRetry(async () => {
      const kot = await prisma.$transaction(async (tx) => {
        if (lines) await tx.kotItem.deleteMany({ where: { kotId: id } });
        return tx.kot.update({
          where: { id },
          data: {
            ...data,
            ...(newSeries && { invNo: await nextInvNo(tx, data.invS), invDateTime: new Date() }),
            ...(lines && { taxAmt: lineTax(lines), items: { create: lines } }),
          },
          include: detailInclude,
        });
      });
      return withTotals(kot);
    });
  },

  /**
   * Record a print: adds 1 to prn (the database does the counting, so two prints at once both count)
   * and returns the full KOT to print. The client prints it; this can't know whether paper came out.
   */
  async markPrinted(id) {
    const kot = await prisma.kot.update({ where: { id }, data: { prn: { increment: 1 } }, include: detailInclude });
    return withTotals(kot);
  },

  // Its lines go with it (ON DELETE CASCADE).
  async remove(id) {
    await prisma.kot.delete({ where: { id } });
  },

  /**
   * For the form and filters: active waiters, the fixed kitchens and invoice series
   * (constants/kotOptions.js), and tables already used.
   */
  async options() {
    const [waiters, tables] = await prisma.$transaction([
      prisma.waiter.findMany({ where: { status: 'Active' }, select: waiterSelect }),
      prisma.kot.findMany({ where: { tableNo: { not: null } }, distinct: ['tableNo'], select: { tableNo: true } }),
    ]);
    // Natural order, so "2" comes before "10".
    const natural = (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
    return {
      waiters: waiters.sort((a, b) => natural(a.waiterNo, b.waiterNo)),
      kitchens: [...KITCHENS],
      invoiceSeries: [...INVOICE_SERIES],
      tables: tables.map((t) => t.tableNo).sort(natural),
    };
  },

  /** Member picker: active members matching id, name or mobile, best match first (top 20). */
  async lookupMembers({ search }) {
    const text = search && { contains: search, mode: 'insensitive' };
    const matches = await prisma.member.findMany({
      where: {
        status: 'Active',
        ...(search && { OR: [{ memberId: text }, { firstName: text }, { lastName: text }, { mobile: text }] }),
      },
      select: memberSelect,
      orderBy: { memberId: 'asc' },
      // Without a search the first 20 are enough; with one, rank a wider set so the best match is in it.
      take: search ? 500 : 20,
    });
    return rankBySearch(matches, search, MEMBER_SEARCH_RANK).slice(0, 20);
  },

  /** Item picker: active items matching code or name (first 20), leaving out `exclude` (already in the cart). */
  lookupItems({ search, exclude = [] }) {
    const or = search && [
      { name: { contains: search, mode: 'insensitive' } },
      ...(/^\d{1,9}$/.test(search) ? [{ icode: Number(search) }] : []),
    ];
    return prisma.item.findMany({
      where: { status: 'Active', ...(exclude.length && { icode: { notIn: exclude } }), ...(or && { OR: or }) },
      select: { icode: true, name: true, rate: true, tax: true, uom: true, shop: true, category: true },
      orderBy: { name: 'asc' },
      take: 20,
    });
  },
};
