import { prisma } from '../lib/prisma.js';
import { ApiError } from '../utils/ApiError.js';
import { toPrismaPage, buildMeta } from '../utils/pagination.js';
import { INVOICE_SERIES, KITCHENS } from '../constants/kotOptions.js';
import { rankBySearch } from '../utils/searchRank.js';
import { MEMBER_SEARCH_RANK } from './member.service.js';

/** Round to 3 decimals (the columns are Decimal(14, 3)). */
export const round3 = (n) => Math.round(n * 1000) / 1000;
export const num = (v) => (v === null || v === undefined ? 0 : Number(v));

export const memberSelect = { memberId: true, prefix: true, firstName: true, lastName: true, memberType: true, mobile: true };
export const waiterSelect = { waiterNo: true, name: true };
// The bill a KOT is on, shown in the list and details.
const billSelect = { id: true, billNo: true, invS: true, invNo: true, status: true };

const listInclude = {
  member: { select: memberSelect },
  waiter: { select: waiterSelect },
  bill: { select: billSelect },
  items: { select: { amount: true, discount: true, taxAmt: true, status: true } },
};

export const detailInclude = {
  member: { select: memberSelect },
  waiter: { select: waiterSelect },
  bill: { select: billSelect },
  // Kitchen (the item's category), shop and UOM, shown on each cart line.
  items: { orderBy: { id: 'asc' }, include: { item: { select: { category: true, shop: true, uom: true, taxType: true } } } },
};

const billedError = (bill) =>
  new ApiError(409, `This KOT is on bill ${bill.billNo}. Cancel that bill first to change it.`, { code: 'KOT_BILLED' });

const invalid = (field, message) => new ApiError(422, message, { code: 'VALIDATION_ERROR', errors: [{ field, message }] });

/**
 * Totals from the item lines (cancelled lines don't count):
 *   subTotal = sum(amount - line discount); total = subTotal - KOT discount + tax.
 */
export const withTotals = (kot) => {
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

export const dayStart = (d) => new Date(`${d}T00:00:00`);
export const dayEnd = (d) => new Date(`${d}T23:59:59.999`);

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
      { bill: { invNo: text } },
      { member: { firstName: text } },
      { member: { lastName: text } },
      { waiter: { name: text } },
    ];
  }
  return where;
};

/**
 * Item lines -> rows for kot_items. Rate, discount and tax % can't be typed: they come from the
 * item master (discount = the item's disc % of the line amount), and are stored on the line so later item changes don't alter old KOTs.
 * @param {Array} saved  the KOT's current lines (editing): an item already on it keeps its saved
 *   name, rate, discount and tax %, so re-saving an old KOT doesn't reprice it.
 */
async function buildLines(db, items, saved = []) {
  const codes = [...new Set(items.map((i) => i.icode))];
  const found = await db.item.findMany({
    where: { icode: { in: codes } },
    select: { icode: true, name: true, rate: true, tax: true, disc: true },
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
    // Discount: the item's disc %; a saved line keeps its own % (so it follows a qty change).
    const discPer = old ? (num(old.amount) ? (num(old.discount) * 100) / num(old.amount) : 0) : num(item.disc);
    const discount = Math.min(round3((amount * discPer) / 100), amount);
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

/**
 * One waiter per table: while a table has open KOTs (not billed, not cancelled) it belongs to
 * their waiter, and another waiter can't take an order for it until it's free again. A waiter
 * can have several tables. Run inside the saving transaction: the advisory lock makes two
 * counters saving for the same table at once wait for each other, so both can't get through.
 * @param {number} [exceptId]  the KOT being edited (its own row doesn't count)
 */
async function checkTableWaiter(tx, { tableNo, waiterNo, status = 'Open' }, exceptId) {
  if (!tableNo || !waiterNo || status !== 'Open') return;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`kot-table:${tableNo.toUpperCase()}`}))`;
  const other = await tx.kot.findFirst({
    where: {
      tableNo: { equals: tableNo, mode: 'insensitive' },
      status: 'Open',
      billId: null,
      waiterNo: { not: waiterNo },
      ...(exceptId && { id: { not: exceptId } }),
    },
    select: { kotNo: true, waiter: { select: waiterSelect } },
    orderBy: { kotNo: 'asc' },
  });
  if (!other) return;
  const who = other.waiter ? `${other.waiter.waiterNo} · ${other.waiter.name}` : 'another waiter';
  throw new ApiError(409, `Table ${tableNo} is with waiter ${who} (KOT ${other.kotNo}) until it's billed.`, {
    code: 'TABLE_TAKEN',
    errors: [{ field: 'waiterNo', message: `Table ${tableNo} is with waiter ${who} until it's billed` }],
  });
}

/** Next KOT No: one after the highest. */
const nextKotNo = async (tx) => ((await tx.kot.aggregate({ _max: { kotNo: true } }))._max.kotNo ?? 0) + 1;

/**
 * Two KOTs saved at the same moment can pick the same KOT No; the unique index rejects
 * the second (P2002), and it simply tries again with fresh numbers.
 */
export const withRetry = async (fn, attempts = 3) => {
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
   * The server sets KOT No (next after the highest) and its date/time (now). Retried if another
   * KOT took the same number at the same moment. The invoice No is given later, on the bill.
   */
  async create({ items, ...data }) {
    const member = await checkLinks(prisma, data);
    const lines = await buildLines(prisma, items);

    return withRetry(async () => {
      const kot = await prisma.$transaction(async (tx) => {
        await checkTableWaiter(tx, data);
        const now = new Date();
        return tx.kot.create({
          data: {
            ...data,
            kotNo: await nextKotNo(tx),
            kotDateTime: now,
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
   * Sending items replaces all lines of the KOT. KOT No and date/time never change.
   * A billed KOT can't be changed: cancel its bill first (that puts the KOT back to Open).
   */
  async update(id, { items, ...data }) {
    const existing = await prisma.kot.findUnique({
      where: { id },
      select: {
        kotNo: true,
        memberId: true,
        tableNo: true,
        waiterNo: true,
        status: true,
        bill: { select: { billNo: true } },
        items: { orderBy: { id: 'asc' }, select: { icode: true, itemName: true, rate: true, amount: true, discount: true, taxPer: true } },
      },
    });
    if (!existing) throw ApiError.notFound('KOT not found');
    if (existing.bill) throw billedError(existing.bill);

    const member = await checkLinks(prisma, data);
    // A new member and no memType sent: take the new member's type.
    if ('memberId' in data && data.memberId !== existing.memberId && data.memType === undefined) {
      data.memType = member?.memberType ?? null;
    }
    if (data.discount === null) data.discount = 0;

    const lines = items ? await buildLines(prisma, items, existing.items) : null;

    return withRetry(async () => {
      const kot = await prisma.$transaction(async (tx) => {
        // The KOT as it will be after this change (fields not sent stay as they are).
        await checkTableWaiter(
          tx,
          {
            tableNo: 'tableNo' in data ? data.tableNo : existing.tableNo,
            waiterNo: 'waiterNo' in data ? data.waiterNo : existing.waiterNo,
            status: data.status ?? existing.status,
          },
          id,
        );
        if (lines) await tx.kotItem.deleteMany({ where: { kotNo: existing.kotNo } });
        return tx.kot.update({
          where: { id },
          data: {
            ...data,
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

  /**
   * A KOT is never deleted once created: it stays on record. To drop one, cancel it (status
   * Cancelled, left out of totals and billing). The route stays so old clients get this reason.
   */
  async remove(id) {
    const kot = await prisma.kot.findUnique({ where: { id }, select: { kotNo: true } });
    if (!kot) throw ApiError.notFound('KOT not found');
    throw new ApiError(409, `KOT ${kot.kotNo} can't be deleted. Cancel it instead.`, { code: 'KOT_NO_DELETE' });
  },

  /**
   * For the form and filters: active waiters, the fixed kitchens and invoice series
   * (constants/kotOptions.js), tables already used, and the busy (running) tables, i.e. those
   * with open KOTs, so a new order for the same table can start from them:
   *   busyTables: [{ tableNo, waiter, member, cover, invS, kotNos, total,
   *                  kots: [{ id, kotNo, kotDateTime, itemCount, total, prn,
   *                           items: [{ icode, itemName, category, qty, rate, amount, discount,
   *                                     taxPer, taxAmt, status }] }] }]
   * waiter / member / cover / invS are from the table's latest open KOT; total is all of them;
   * prn is how many times each KOT was printed (0 = not yet).
   */
  async options() {
    const [waiters, tables, open] = await prisma.$transaction([
      prisma.waiter.findMany({ where: { status: 'Active' }, select: waiterSelect }),
      prisma.kot.findMany({ where: { tableNo: { not: null } }, distinct: ['tableNo'], select: { tableNo: true } }),
      prisma.kot.findMany({
        where: { tableNo: { not: null }, status: 'Open', billId: null },
        select: {
          id: true,
          kotNo: true,
          kotDateTime: true,
          prn: true,
          tableNo: true,
          cover: true,
          invS: true,
          discount: true,
          taxAmt: true,
          waiter: { select: waiterSelect },
          member: { select: memberSelect },
          items: {
            select: {
              icode: true,
              itemName: true,
              qty: true,
              rate: true,
              amount: true,
              discount: true,
              taxPer: true,
              taxAmt: true,
              status: true,
              item: { select: { category: true, taxType: true } },
            },
            orderBy: { id: 'asc' },
          },
        },
        orderBy: { kotNo: 'asc' },
      }),
    ]);
    // Natural order, so "2" comes before "10".
    const natural = (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });

    const busy = new Map();
    for (const kot of open) {
      const key = kot.tableNo.toUpperCase();
      const { total, itemCount } = withTotals(kot);
      const prev = busy.get(key);
      const entry = {
        id: kot.id,
        kotNo: kot.kotNo,
        kotDateTime: kot.kotDateTime,
        itemCount,
        total,
        prn: kot.prn,
        items: kot.items.map((i) => ({
          icode: i.icode,
          itemName: i.itemName,
          category: i.item?.category ?? null,
          taxType: i.item?.taxType ?? null,
          qty: num(i.qty),
          rate: num(i.rate),
          amount: num(i.amount),
          discount: num(i.discount),
          taxPer: num(i.taxPer),
          taxAmt: num(i.taxAmt),
          status: i.status,
        })),
      };
      busy.set(key, {
        tableNo: kot.tableNo,
        // Oldest KOT first, so the latest one's details win.
        waiter: kot.waiter ?? prev?.waiter ?? null,
        member: kot.member ?? prev?.member ?? null,
        cover: kot.cover ?? prev?.cover ?? null,
        invS: kot.invS ?? prev?.invS ?? null,
        kotNos: [...(prev?.kotNos ?? []), kot.kotNo],
        kots: [...(prev?.kots ?? []), entry],
        total: round3((prev?.total ?? 0) + total),
      });
    }

    return {
      waiters: waiters.sort((a, b) => natural(a.waiterNo, b.waiterNo)),
      kitchens: [...KITCHENS],
      invoiceSeries: [...INVOICE_SERIES],
      tables: tables.map((t) => t.tableNo).sort(natural),
      busyTables: [...busy.values()].sort((a, b) => natural(a.tableNo, b.tableNo)),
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
      select: { icode: true, name: true, rate: true, tax: true, uom: true, shop: true, category: true, taxType: true, disc: true },
      orderBy: { name: 'asc' },
      take: 20,
    });
  },
};
