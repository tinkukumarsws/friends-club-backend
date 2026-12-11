import { prisma } from '../lib/prisma.js';
import { ApiError } from '../utils/ApiError.js';
import { toPrismaPage, buildMeta } from '../utils/pagination.js';
import { INVOICE_SERIES } from '../constants/kotOptions.js';
import { PaymentMode } from '../generated/prisma/client.ts';
import {
  dayEnd,
  dayStart,
  detailInclude as kotDetailInclude,
  memberSelect,
  num,
  round3,
  withRetry,
  withTotals,
} from './kot.service.js';

const invalid = (field, message) => new ApiError(422, message, { code: 'VALIDATION_ERROR', errors: [{ field, message }] });

// KOTs on a bill, with their lines (and each line's kitchen / shop) for the details and the print.
const { bill: _bill, ...kotInclude } = kotDetailInclude;

const listInclude = { member: { select: memberSelect } };
const detailInclude = {
  member: { select: memberSelect },
  kots: { orderBy: { kotNo: 'asc' }, include: kotInclude },
};

/** A bill with its KOTs' totals worked out (KOTs are only there while the bill is Active). */
const withKots = (bill) => ({ ...bill, kots: (bill.kots ?? []).map(withTotals) });

/** Only KOTs not billed yet and still Open can go on a bill. */
const openKotWhere = { status: 'Open', billId: null };

const buildWhere = ({ search, status, paymentStatus, paymentMode, dateFrom, dateTo }) => {
  const where = {
    ...(status && { status }),
    ...(paymentStatus && { paymentStatus }),
    ...(paymentMode && { paymentMode }),
  };
  if (dateFrom || dateTo) {
    where.billDateTime = { ...(dateFrom && { gte: dayStart(dateFrom) }), ...(dateTo && { lte: dayEnd(dateTo) }) };
  }
  if (search) {
    const text = { contains: search, mode: 'insensitive' };
    const number = /^\d{1,9}$/.test(search) ? Number(search) : null;
    where.OR = [
      ...(number ? [{ billNo: number }, { kotNos: { has: number } }] : []),
      { invNo: text },
      { tableNo: text },
      { memberId: text },
      { member: { firstName: text } },
      { member: { lastName: text } },
    ];
  }
  return where;
};

/** Next Bill No: one after the highest. */
const nextBillNo = async (tx) => ((await tx.bill.aggregate({ _max: { billNo: true } }))._max.billNo ?? 0) + 1;

/** Next invoice No in a series: one after the highest numeric one ("CS" 41 -> "42"). */
const nextInvNo = async (tx, invS) => {
  const [row] = await tx.$queryRaw`
    SELECT COALESCE(MAX(CAST("inv_no" AS BIGINT)), 0) AS max
    FROM "bills" WHERE "inv_s" = ${invS} AND "inv_no" ~ '^[0-9]{1,18}$'`;
  return String(Number(row.max) + 1);
};

/**
 * Totals of a bill from its KOTs (cancelled lines don't count):
 *   subTotal = sum of each KOT's (item amounts - line discounts - KOT discount)
 *   taxAmt   = sum of the KOTs' tax
 *   total    = subTotal + taxAmt - bill discount
 */
const billTotals = (kots, discount) => {
  const priced = kots.map(withTotals);
  const subTotal = round3(priced.reduce((s, k) => s + k.subTotal - num(k.discount), 0));
  const taxAmt = round3(priced.reduce((s, k) => s + num(k.taxAmt), 0));
  return { subTotal, taxAmt, total: round3(subTotal + taxAmt - discount) };
};

/** "4" or "4, 6": the KOTs' tables, in natural order. */
const tablesOf = (kots) =>
  [...new Set(kots.map((k) => k.tableNo).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
    .join(', ') || null;

export const billService = {
  async list(query) {
    const where = buildWhere(query);
    const [items, total] = await prisma.$transaction([
      prisma.bill.findMany({ where, include: listInclude, orderBy: { [query.sortBy]: query.sortOrder }, ...toPrismaPage(query) }),
      prisma.bill.count({ where }),
    ]);
    return { items, meta: buildMeta(query, total) };
  },

  async getById(id) {
    const bill = await prisma.bill.findUnique({ where: { id }, include: detailInclude });
    if (!bill) throw ApiError.notFound('Bill not found');
    return withKots(bill);
  },

  /** For the billing screen: invoice series, payment modes, and tables that have open KOTs. */
  async options() {
    const tables = await prisma.kot.findMany({
      where: { ...openKotWhere, tableNo: { not: null } },
      distinct: ['tableNo'],
      select: { tableNo: true },
    });
    return {
      invoiceSeries: [...INVOICE_SERIES],
      paymentModes: Object.values(PaymentMode),
      openTables: tables.map((t) => t.tableNo).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })),
    };
  },

  /** Open, unbilled KOTs of a member and / or a table (either matches), oldest first, with totals. */
  async openKots({ memberId, tableNo }) {
    const kots = await prisma.kot.findMany({
      where: { ...openKotWhere, OR: [...(memberId ? [{ memberId }] : []), ...(tableNo ? [{ tableNo }] : [])] },
      include: kotInclude,
      orderBy: { kotNo: 'asc' },
    });
    return kots.map(withTotals);
  },

  /**
   * Bill the given KOTs together: Bill No (next after the highest), invoice No (next in the series)
   * and date/time (now) are set here; the KOTs become Billed. All KOTs must be Open and not on
   * another bill: if one was billed meanwhile (e.g. on another counter), nothing is saved.
   */
  async create({ kotIds, invS, discount, remarks, paymentMode, paymentStatus = 'Unpaid' }) {
    const kots = await prisma.kot.findMany({
      where: { id: { in: kotIds } },
      include: { items: { select: { amount: true, discount: true, status: true } } },
    });
    if (kots.length !== kotIds.length) throw invalid('kotIds', 'Some of these KOTs no longer exist. Reload and try again.');
    const notOpen = kots.filter((k) => k.status !== 'Open' || k.billId !== null);
    if (notOpen.length) {
      throw new ApiError(409, `KOT ${notOpen.map((k) => k.kotNo).join(', ')} is already billed or cancelled. Reload and try again.`, {
        code: 'KOT_NOT_OPEN',
      });
    }
    const members = [...new Set(kots.map((k) => k.memberId).filter(Boolean))];
    if (members.length > 1) {
      throw invalid('kotIds', `These KOTs are for different members (${members.join(', ')}). Bill each member separately.`);
    }

    const billDiscount = discount ?? 0;
    const totals = billTotals(kots, billDiscount);
    if (totals.total < 0) throw invalid('discount', 'Discount is more than the bill amount');

    return withRetry(async () => {
      const bill = await prisma.$transaction(async (tx) => {
        const created = await tx.bill.create({
          data: {
            billNo: await nextBillNo(tx),
            billDateTime: new Date(),
            invS,
            invNo: await nextInvNo(tx, invS),
            memberId: members[0] ?? null,
            tableNo: tablesOf(kots),
            kotNos: kots.map((k) => k.kotNo).sort((a, b) => a - b),
            ...totals,
            discount: billDiscount,
            paymentMode: paymentMode ?? null,
            paymentStatus,
            remarks: remarks ?? null,
          },
        });
        // Claim the KOTs only if they're still open: two counters billing the same KOT -> one wins.
        const { count } = await tx.kot.updateMany({
          where: { id: { in: kotIds }, ...openKotWhere },
          data: { billId: created.id, status: 'Billed', paymentStatus },
        });
        if (count !== kotIds.length) {
          throw new ApiError(409, 'Some of these KOTs were billed meanwhile. Reload and try again.', { code: 'KOT_NOT_OPEN' });
        }
        return tx.bill.findUnique({ where: { id: created.id }, include: detailInclude });
      });
      return withKots(bill);
    });
  },

  /** Payment and remarks only; the KOTs follow the bill's payment status. */
  async update(id, data) {
    const existing = await prisma.bill.findUnique({ where: { id }, select: { status: true, paymentMode: true } });
    if (!existing) throw ApiError.notFound('Bill not found');
    if (existing.status === 'Cancelled') throw new ApiError(409, "A cancelled bill can't be changed", { code: 'BILL_CANCELLED' });
    if (data.paymentStatus === 'Paid' && !(data.paymentMode ?? existing.paymentMode)) {
      throw invalid('paymentMode', 'Pick a payment mode for a paid bill');
    }

    const bill = await prisma.$transaction(async (tx) => {
      const updated = await tx.bill.update({ where: { id }, data, include: detailInclude });
      if (data.paymentStatus) await tx.kot.updateMany({ where: { billId: id }, data: { paymentStatus: data.paymentStatus } });
      return data.paymentStatus ? tx.bill.findUnique({ where: { id }, include: detailInclude }) : updated;
    });
    return withKots(bill);
  },

  /**
   * Cancel: the bill stays on record (with its invoice No, KOT Nos and totals) but its KOTs are
   * released, back to Open and Unpaid, so they can be changed or billed again.
   */
  async cancel(id) {
    const existing = await prisma.bill.findUnique({ where: { id }, select: { status: true } });
    if (!existing) throw ApiError.notFound('Bill not found');
    if (existing.status === 'Cancelled') throw new ApiError(409, 'This bill is already cancelled', { code: 'BILL_CANCELLED' });

    const bill = await prisma.$transaction(async (tx) => {
      await tx.kot.updateMany({ where: { billId: id }, data: { billId: null, status: 'Open', paymentStatus: 'Unpaid' } });
      return tx.bill.update({ where: { id }, data: { status: 'Cancelled' }, include: detailInclude });
    });
    return withKots(bill);
  },

  /** Record a print (prn + 1) and return the full bill to print. */
  async markPrinted(id) {
    const bill = await prisma.bill.update({ where: { id }, data: { prn: { increment: 1 } }, include: detailInclude });
    return withKots(bill);
  },
};
