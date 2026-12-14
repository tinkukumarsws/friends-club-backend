import { prisma } from '../lib/prisma.js';
import { ApiError } from '../utils/ApiError.js';
import { toPrismaPage, buildMeta } from '../utils/pagination.js';
import { INVOICE_SERIES } from '../constants/kotOptions.js';
import { PAYMENT_MODES } from '../constants/billOptions.js';
import { dayEnd, dayStart, findKots, memberSelect, num, round3, unbilledWhere, waiterSelect } from './kot.service.js';

/**
 * Billing writes the old system's tables:
 *   transaction: one row per invoice (its totals);
 *   item_tran:   one row per item on the invoice (the same item, rate, tax % and discount % from
 *                several KOTs is one row, quantities added up);
 *   kot_tran:    the billed KOTs' rows get the invoice (invs, invno, invdt: date and time).
 * A bill is identified by transaction.id; its item_tran / kot_tran rows by (invs, invno).
 *
 * Charges, worked out as in the old data:
 *   net      = amount - line discount
 *   tax      = net x tax %          (GST: half SGST, half CGST)
 *   contri   = net x 3 % (5 % for a guest; none on 18 % tax items)  -> item_tran.cis / cisamt,
 *              transaction.scharge
 *   ST       = items' tax + 18 % GST on contri (9 % + 9 %, each rounded to paise)
 *   packing  = net x 3 % on invoice series HD                        -> item_tran.pack / packamt
 *   INVAMT   = gross - discounts + ST + contri + packing, rounded to the rupee (roundamt = the difference)
 */

const CONTRI_PER = 3;
const GUEST_CONTRI_PER = 5;
const NO_CONTRI_TAX = 18;
const CONTRI_GST_HALF = 9;
const HD_SERIES = 'HD';
const HD_PACKING_PER = 3;

const round2 = (n) => Math.round(n * 100) / 100;
const invalid = (field, message) => new ApiError(422, message, { code: 'VALIDATION_ERROR', errors: [{ field, message }] });

/** "20260401": DDATE, the business day. */
const dayOf = (d) => new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));

/** "4" or "4, 6": the KOTs' tables, in natural order. */
const tablesOf = (kots) =>
  [...new Set(kots.map((k) => k.tableNo).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
    .join(', ') || null;

/**
 * The KOTs' lines -> item_tran rows (without the invoice columns) and the transaction totals.
 * @param {number} billDiscount  bill discount (amount), on top of the line discounts
 */
export function priceBill(kots, { invS, guest = false, billDiscount = 0 }) {
  const contriPer = guest ? GUEST_CONTRI_PER : CONTRI_PER;
  const packPer = invS === HD_SERIES ? HD_PACKING_PER : 0;

  // Same item, rate, tax % and discount % -> one line.
  const merged = new Map();
  for (const line of kots.flatMap((k) => k.items)) {
    const discPer = line.amount ? round3((line.discount * 100) / line.amount) : 0;
    const key = `${line.icode}|${line.rate}|${line.taxPer}|${discPer}`;
    const prev = merged.get(key);
    if (prev) {
      prev.qty = round3(prev.qty + line.qty);
      prev.amt = round3(prev.amt + line.amount);
      prev.discamt = round3(prev.discamt + line.discount);
    } else {
      merged.set(key, {
        icode: line.icode,
        itemName: line.itemName,
        taxtype: line.item?.taxType ?? null,
        tax: line.taxPer,
        qty: line.qty,
        rate: line.rate,
        amt: line.amount,
        disc: discPer,
        discamt: line.discount,
      });
    }
  }

  const lines = [...merged.values()].map((l, index) => {
    const net = l.amt - l.discamt;
    const taxamt = round2((net * l.tax) / 100);
    const gst = String(l.taxtype ?? '').toUpperCase().startsWith('GST');
    const half = gst ? round2(taxamt / 2) : 0;
    const cis = num(l.tax) === NO_CONTRI_TAX ? 0 : contriPer;
    return {
      ...l,
      taxamt,
      sgstamt: half,
      cgstamt: half,
      cessamt: 0,
      cess: 0,
      cis,
      cisamt: round2((net * cis) / 100),
      pack: packPer,
      packamt: round2((net * packPer) / 100),
      othamt: 0,
      sno: index + 1,
    };
  });

  const sum = (f) => round2(lines.reduce((s, l) => s + num(l[f]), 0));
  const totamt = sum('amt');
  const lineDiscount = sum('discamt');
  const scharge = sum('cisamt');
  const st = round2(sum('taxamt') + 2 * round2((scharge * CONTRI_GST_HALF) / 100));
  const packamt = sum('packamt');
  const discamt = round2(lineDiscount + billDiscount);
  const exact = round2(totamt - discamt + st + scharge + packamt);
  const invamt = Math.round(exact);
  return {
    lines,
    totals: {
      totamt,
      discamt,
      st,
      scharge,
      packrate: packPer,
      packamt,
      roundamt: round2(invamt - exact),
      invamt,
      lineDiscount,
      billDiscount,
      itemTax: sum('taxamt'),
    },
  };
}

/** Next invoice No: one after the highest numeric one (the old data counts across all series). */
async function nextInvNo(tx) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('invoice-no'))`;
  const [row] = await tx.$queryRaw`
    SELECT COALESCE(MAX(CAST(invno AS BIGINT)), 0) AS max FROM "transaction" WHERE invno ~ '^[0-9]{1,18}$'`;
  return String(Number(row.max) + 1);
}

/* ------------------------- transaction -> bill ------------------------- */

/** Members of these transactions, looked up once. */
async function membersOf(rows) {
  const codes = [...new Set(rows.map((r) => r.pcode).filter(Boolean))];
  const members = codes.length ? await prisma.member.findMany({ where: { memberId: { in: codes } }, select: memberSelect }) : [];
  return new Map(members.map((m) => [m.memberId, m]));
}

/** KOT Nos of each invoice ("CS|5" -> [6, 7]). */
async function kotNosOf(rows) {
  if (!rows.length) return new Map();
  const kot = await prisma.kotTran.findMany({
    where: { OR: rows.map((r) => ({ invs: r.invs, invno: r.invno })) },
    distinct: ['invs', 'invno', 'kotno'],
    select: { invs: true, invno: true, kotno: true },
  });
  const out = new Map();
  for (const k of kot) {
    const key = `${k.invs}|${k.invno}`;
    out.set(key, [...(out.get(key) ?? []), k.kotno].sort((a, b) => a - b));
  }
  return out;
}

/** A transaction row -> the bill as the API gives it. */
const toBill = (t, { members, kotNos, items, kots, waiter }) => {
  const lineDiscount = items ? round2(items.reduce((s, i) => s + num(i.discamt), 0)) : null;
  const discamt = num(t.discamt);
  const itemTax = items ? round2(items.reduce((s, i) => s + num(i.taxamt), 0)) : null;
  return {
    id: t.id,
    billNo: t.invno,
    invS: t.invs,
    invNo: t.invno,
    billDateTime: t.invdt,
    memberId: t.pcode,
    member: members.get(t.pcode) ?? (t.pcode ? { memberId: t.pcode, firstName: t.pcode } : null),
    memType: t.memtype,
    tableNo: t.tableno,
    cover: t.cover,
    waiterNo: t.waiter,
    waiter: waiter ?? null,
    kotNos: kotNos.get(`${t.invs}|${t.invno}`) ?? [],
    grossTotal: num(t.totamt),
    // Before the bill discount: gross - line discounts.
    subTotal: lineDiscount === null ? null : round2(num(t.totamt) - lineDiscount),
    lineDiscount,
    discount: lineDiscount === null ? discamt : round2(discamt - lineDiscount),
    totalDiscount: discamt,
    itemTax,
    contri: num(t.scharge),
    contriGst: itemTax === null ? null : round2(num(t.st) - itemTax),
    taxAmt: num(t.st),
    packRate: num(t.packrate),
    packing: num(t.packamt),
    roundOff: num(t.roundamt),
    total: num(t.invamt),
    paymentMode: t.cash,
    status: 'Active',
    prn: t.prn ?? 0,
    ...(items && { items: items.map((i) => ({ ...i, qty: num(i.qty), rate: num(i.rate), amt: num(i.amt) })) }),
    ...(kots && { kots }),
  };
};

async function getBill(id, db = prisma) {
  const t = await db.saleTransaction.findUnique({ where: { id } });
  if (!t) throw ApiError.notFound('Bill not found');
  const inv = { invs: t.invs, invno: t.invno };
  const [members, kotNos, items, kots, waiter] = await Promise.all([
    membersOf([t]),
    kotNosOf([t]),
    db.itemTran.findMany({ where: inv, orderBy: { sno: 'asc' } }),
    findKots(inv, db),
    t.waiter ? db.waiter.findUnique({ where: { waiterNo: t.waiter }, select: waiterSelect }) : null,
  ]);
  const names = new Map(
    (await db.item.findMany({ where: { icode: { in: items.map((i) => i.icode) } }, select: { icode: true, name: true } })).map((i) => [
      i.icode,
      i.name,
    ]),
  );
  return toBill(t, {
    members,
    kotNos,
    items: items.map((i) => ({ ...i, itemName: names.get(i.icode) ?? `Item ${i.icode}` })),
    kots,
    waiter,
  });
}

/* ------------------------------- service ------------------------------- */

export const billService = {
  async list({ search, paymentMode, dateFrom, dateTo, sortBy, sortOrder, ...page }) {
    const where = { ...(paymentMode && { cash: paymentMode }) };
    if (dateFrom || dateTo) where.invdt = { ...(dateFrom && { gte: dayStart(dateFrom) }), ...(dateTo && { lte: dayEnd(dateTo) }) };
    if (search) {
      const text = { contains: search, mode: 'insensitive' };
      const byName = await prisma.member.findMany({
        where: { OR: [{ firstName: text }, { lastName: text }] },
        select: { memberId: true },
        take: 500,
      });
      const kotNo = /^\d{1,9}$/.test(search) ? Number(search) : null;
      const byKot = kotNo
        ? await prisma.kotTran.findMany({ where: { kotno: kotNo, invno: { not: null } }, distinct: ['invs', 'invno'], select: { invs: true, invno: true } })
        : [];
      where.OR = [
        { invno: search },
        { tableno: text },
        { pcode: text },
        ...(byName.length ? [{ pcode: { in: byName.map((m) => m.memberId) } }] : []),
        ...byKot.map((k) => ({ invs: k.invs, invno: k.invno })),
      ];
    }
    const orderField = { billNo: 'id', billDateTime: 'invdt', total: 'invamt' }[sortBy] ?? 'id';
    const [rows, total] = await prisma.$transaction([
      prisma.saleTransaction.findMany({ where, orderBy: { [orderField]: sortOrder }, ...toPrismaPage(page) }),
      prisma.saleTransaction.count({ where }),
    ]);
    const [members, kotNos] = await Promise.all([membersOf(rows), kotNosOf(rows)]);
    return { items: rows.map((t) => toBill(t, { members, kotNos })), meta: buildMeta(page, total) };
  },

  getById: (id) => getBill(id),

  /** For the billing screen: invoice series, payment modes, and tables that have KOTs not billed yet. */
  async options() {
    const tables = await prisma.kotTran.findMany({
      where: { ...unbilledWhere, tableno: { not: null } },
      distinct: ['tableno'],
      select: { tableno: true },
    });
    return {
      invoiceSeries: [...INVOICE_SERIES],
      paymentModes: PAYMENT_MODES.map((m) => ({ ...m })),
      openTables: tables.map((t) => t.tableno).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })),
    };
  },

  /** KOTs not billed yet of a member and / or a table (either matches), oldest first, with totals. */
  openKots({ memberId, tableNo }) {
    return findKots({
      ...unbilledWhere,
      AND: [{ OR: [...(memberId ? [{ pcode: memberId }] : []), ...(tableNo ? [{ tableno: { equals: tableNo, mode: 'insensitive' } }] : [])] }],
    });
  },

  /**
   * Bill the given KOTs together: the invoice No (next after the highest) and date/time (now) are
   * set here. Writes one transaction row, the item_tran rows, and the invoice on the KOTs' rows.
   * If one of the KOTs was billed meanwhile (another counter), nothing is saved.
   */
  async create({ kotIds, invS, discount, paymentMode, guest = false }) {
    const kots = await findKots({ kotno: { in: kotIds } });
    if (kots.length !== kotIds.length) throw invalid('kotIds', 'Some of these KOTs no longer exist. Reload and try again.');
    const billed = kots.filter((k) => k.status !== 'Open');
    if (billed.length) {
      throw new ApiError(409, `KOT ${billed.map((k) => k.kotNo).join(', ')} is already billed. Reload and try again.`, {
        code: 'KOT_NOT_OPEN',
      });
    }
    const members = [...new Set(kots.map((k) => k.memberId).filter(Boolean))];
    if (members.length > 1) {
      throw invalid('kotIds', `These KOTs are for different members (${members.join(', ')}). Bill each member separately.`);
    }

    const { lines, totals } = priceBill(kots, { invS, guest, billDiscount: discount ?? 0 });
    if (totals.invamt < 0) throw invalid('discount', 'Discount is more than the bill amount');
    // The latest KOT's details (table, waiter, cover, member type) go on the invoice.
    const last = kots[kots.length - 1];

    const id = await prisma.$transaction(async (tx) => {
      const now = new Date();
      const inv = { invs: invS, invno: await nextInvNo(tx), invdt: now };
      const ddate = dayOf(now);
      // Claim the KOTs only if still not billed: two counters billing the same KOT -> one wins.
      const claimed = await tx.kotTran.updateMany({ where: { kotno: { in: kotIds }, ...unbilledWhere }, data: inv });
      const rowCount = kots.reduce((s, k) => s + k.items.length, 0);
      if (claimed.count !== rowCount) {
        throw new ApiError(409, 'Some of these KOTs were billed or changed meanwhile. Reload and try again.', { code: 'KOT_NOT_OPEN' });
      }
      await tx.itemTran.createMany({
        data: lines.map(({ itemName: _n, ...l }) => ({ ...l, pcode: members[0] ?? null, ...inv, ddate })),
      });
      const t = await tx.saleTransaction.create({
        data: {
          pcode: members[0] ?? null,
          tables: tablesOf(kots),
          tableno: tablesOf(kots),
          cover: last.cover,
          waiter: last.waiterNo,
          ...inv,
          ddate,
          totamt: totals.totamt,
          st: totals.st,
          invamt: totals.invamt,
          cash: paymentMode ?? PAYMENT_MODES[0].value,
          disc: 0,
          discamt: totals.discamt,
          scharge: totals.scharge,
          prn: 0,
          advance: 0,
          servtax: 0,
          roundamt: totals.roundamt,
          extraamt: 0,
          memtype: last.memType,
          cessamt: 0,
          packrate: totals.packrate,
          packamt: totals.packamt,
        },
      });
      return t.id;
    });
    return getBill(id);
  },

  /** Only the payment mode (CASH column) can change after billing. */
  async update(id, { paymentMode }) {
    const t = await prisma.saleTransaction.findUnique({ where: { id }, select: { id: true } });
    if (!t) throw ApiError.notFound('Bill not found');
    if (paymentMode) await prisma.saleTransaction.update({ where: { id }, data: { cash: paymentMode } });
    return getBill(id);
  },

  /**
   * Cancel: the transaction and its item_tran rows are deleted (they have no status column) and
   * the KOTs are open again (their invoice No cleared), so they can be changed or billed again.
   */
  async cancel(id) {
    const bill = await getBill(id);
    const inv = { invs: bill.invS, invno: bill.invNo };
    await prisma.$transaction([
      prisma.kotTran.updateMany({ where: inv, data: { invno: null, invdt: null } }),
      prisma.itemTran.deleteMany({ where: inv }),
      prisma.saleTransaction.delete({ where: { id } }),
    ]);
    return { ...bill, status: 'Cancelled', kots: [] };
  },

  /** Record a print (prn + 1) and return the full bill to print. */
  async markPrinted(id) {
    const t = await prisma.saleTransaction.findUnique({ where: { id }, select: { id: true } });
    if (!t) throw ApiError.notFound('Bill not found');
    await prisma.saleTransaction.update({ where: { id }, data: { prn: { increment: 1 } } });
    return getBill(id);
  },
};
