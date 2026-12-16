import { prisma } from '../lib/prisma.js';
import { ApiError } from '../utils/ApiError.js';
import { fileExists, removeFile, saveFile, storedPath } from '../utils/fileStorage.js';
import { logger } from '../utils/logger.js';
import { buildSignedBillPdf } from './billPdf.js';
import { toApiError } from '../middlewares/errorHandler.js';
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

/* --------------------------- signed copy --------------------------- */

/**
 * The signed bill: the member signs on screen, and the server makes the bill's PDF (from the
 * invoice's item lines, i.e. what the KOTs ordered) with that signature on it. The PDF is kept
 * on disk (UPLOAD_DIR); bill_signed_copy holds its path.
 */
export const SIGNATURE_MAX_BYTES = 300 * 1024;
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** "data:image/png;base64,..." -> the PNG, or a 422. */
function signaturePng(dataUrl) {
  const match = /^data:image\/png;base64,([A-Za-z0-9+/]+={0,2})$/.exec(String(dataUrl ?? '').trim());
  const png = match ? Buffer.from(match[1], 'base64') : null;
  if (!png?.length || !png.subarray(0, 8).equals(PNG_MAGIC)) throw invalid('signature', 'The signature is missing. Ask the member to sign.');
  if (png.length > SIGNATURE_MAX_BYTES) throw invalid('signature', 'The signature image is too large');
  return png;
}

const signedCopyMeta = {
  fileName: true,
  mimeType: true,
  size: true,
  uploadedAt: true,
  uploadedBy: { select: { id: true, name: true } },
};

/** Signed-copy details (no file) of these transactions, by transaction id. */
async function signedCopiesOf(rows, db = prisma) {
  if (!rows.length) return new Map();
  const copies = await db.billSignedCopy.findMany({
    where: { transactionId: { in: rows.map((r) => r.id) } },
    select: { transactionId: true, ...signedCopyMeta },
  });
  return new Map(copies.map(({ transactionId, ...c }) => [transactionId, c]));
}

/** "Invoice HD-70705 signed.pdf": a safe file name for the download. */
const signedFileName = (t, ext) => `Invoice ${[t.invs, t.invno].filter(Boolean).join('-')} signed.${ext}`.replace(/[^\w .-]/g, '_');

/** Where the file is stored, under UPLOAD_DIR: "bills/2026/12/70705-HD-1765790000000.pdf" (a month per folder). */
const signedCopyPath = (t, ext, when) => {
  const month = `${when.getFullYear()}/${String(when.getMonth() + 1).padStart(2, '0')}`;
  const name = `${[t.invno, t.invs].filter(Boolean).join('-') || `bill${t.id}`}-${when.getTime()}`.replace(/[^\w-]/g, '_');
  return `bills/${month}/${name}.${ext}`;
};

/** A transaction row -> the bill as the API gives it. */
const toBill = (t, { members, kotNos, items, kots, waiter, signedCopies }) => {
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
    // The member's signed copy (file details only; GET /bills/:id/signed-copy gives the file).
    signedCopy: signedCopies?.get(t.id) ?? null,
    ...(items && { items: items.map((i) => ({ ...i, qty: num(i.qty), rate: num(i.rate), amt: num(i.amt) })) }),
    ...(kots && { kots }),
  };
};

async function getBill(id, db = prisma) {
  const t = await db.saleTransaction.findUnique({ where: { id } });
  if (!t) throw ApiError.notFound('Bill not found');
  const inv = { invs: t.invs, invno: t.invno };
  const [members, kotNos, items, kots, waiter, signedCopies] = await Promise.all([
    membersOf([t]),
    kotNosOf([t]),
    db.itemTran.findMany({ where: inv, orderBy: { sno: 'asc' } }),
    findKots(inv, db),
    t.waiter ? db.waiter.findUnique({ where: { waiterNo: t.waiter }, select: waiterSelect }) : null,
    signedCopiesOf([t], db),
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
    signedCopies,
  });
}

/**
 * The KOTs to bill, checked (all exist, all open, one member) and priced. Used to save a bill
 * and to show it as a PDF before saving, so both have the same figures.
 */
async function prepareBill({ kotIds, invS, discount, guest = false }) {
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
  return { kots, members, lines, totals, last: kots[kots.length - 1] };
}

/** A bill not saved yet, in the shape getBill gives (for its PDF). The invoice No is set on saving. */
const draftBill = ({ kots, members, lines, totals, last }, { invS, paymentMode }) => ({
  id: null,
  invS,
  invNo: null,
  billDateTime: new Date(),
  memberId: members[0] ?? null,
  member: kots.find((k) => k.member)?.member ?? null,
  memType: last.memType,
  tableNo: tablesOf(kots),
  cover: last.cover,
  waiter: last.waiter ?? null,
  kotNos: kots.map((k) => k.kotNo).sort((a, b) => a - b),
  items: lines,
  grossTotal: totals.totamt,
  lineDiscount: totals.lineDiscount,
  discount: totals.billDiscount,
  contri: totals.scharge,
  contriGst: round2(totals.st - totals.itemTax),
  taxAmt: totals.st,
  packRate: totals.packrate,
  packing: totals.packamt,
  roundOff: totals.roundamt,
  total: totals.invamt,
  paymentMode: paymentMode ?? PAYMENT_MODES[0].value,
});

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
    const [members, kotNos, signedCopies] = await Promise.all([membersOf(rows), kotNosOf(rows), signedCopiesOf(rows)]);
    return { items: rows.map((t) => toBill(t, { members, kotNos, signedCopies })), meta: buildMeta(page, total) };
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
  async create({ kotIds, invS, discount, paymentMode, guest = false, signature }, { userId } = {}) {
    // Signed while billing: a bad signature stops the bill before anything is saved.
    if (signature) signaturePng(signature);
    const { kots, members, lines, totals, last } = await prepareBill({ kotIds, invS, discount, guest });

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
    if (!signature) return getBill(id);
    // The bill is saved; now its signed PDF (with the real invoice No). If that fails the bill
    // stays saved, unsigned, and the client is told so it can be signed from Bills.
    try {
      return await billService.signBill(id, { signature, userId });
    } catch (error) {
      logger.warn(`Bill #${id} saved but its signed PDF failed`, error);
      return { ...(await getBill(id)), signError: toApiError(error)?.message ?? "The signed PDF couldn't be saved" };
    }
  },

  /** The bill these KOTs would make, as the PDF the member signs before it is saved (no invoice No yet). */
  async previewPdf({ kotIds, invS, discount, paymentMode, guest = false }) {
    const prepared = await prepareBill({ kotIds, invS, discount, guest });
    return buildSignedBillPdf(draftBill(prepared, { invS, paymentMode }));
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
    // Its signed copy's row goes with the transaction (cascade); the file is deleted after.
    const signed = await prisma.billSignedCopy.findUnique({ where: { transactionId: id }, select: { path: true } });
    await prisma.$transaction([
      prisma.kotTran.updateMany({ where: inv, data: { invno: null, invdt: null } }),
      prisma.itemTran.deleteMany({ where: inv }),
      prisma.saleTransaction.delete({ where: { id } }),
    ]);
    if (signed) await removeFile(signed.path).catch((e) => logger.warn(`Couldn't delete ${signed.path}`, e));
    return { ...bill, status: 'Cancelled', signedCopy: null, kots: [] };
  },

  /** Record a print (prn + 1) and return the full bill to print. */
  async markPrinted(id) {
    const t = await prisma.saleTransaction.findUnique({ where: { id }, select: { id: true } });
    if (!t) throw ApiError.notFound('Bill not found');
    await prisma.saleTransaction.update({ where: { id }, data: { prn: { increment: 1 } } });
    return getBill(id);
  },

  /**
   * The member signed the bill on screen: make the signed bill PDF from the saved invoice (its
   * item lines and totals; nothing about the bill comes from the client), store it, point the
   * bill at it.
   * @param {string}  signature   the drawing as "data:image/png;base64,..."
   * @param {boolean} canReplace  a bill already signed may be signed again (it replaces the PDF)
   */
  async signBill(id, { signature, userId, canReplace = false }) {
    const png = signaturePng(signature);
    const bill = await getBill(id);
    if (bill.signedCopy && !canReplace) {
      throw ApiError.conflict(`Invoice ${bill.invS} / ${bill.invNo} is already signed`, { code: 'ALREADY_SIGNED' });
    }

    const now = new Date();
    let pdf;
    try {
      pdf = await buildSignedBillPdf(bill, { signature: png, signedAt: now });
    } catch (error) {
      // pdfkit couldn't read the PNG.
      logger.warn(`Signed bill PDF for #${id} failed`, error);
      throw invalid('signature', "The signature couldn't be read. Ask the member to sign again.");
    }

    // The file goes on disk first; the row then points at it. Each signing gets a new file name,
    // so a replaced PDF is never overwritten before the row has moved on.
    const t = { id, invs: bill.invS, invno: bill.invNo };
    const relPath = signedCopyPath(t, 'pdf', now);
    await saveFile(relPath, pdf);

    let oldPath = null;
    try {
      await prisma.$transaction(async (tx) => {
        // One signing per bill at a time, so the replaced file is always the one deleted.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('bill-signed-copy'), ${id})`;
        oldPath = (await tx.billSignedCopy.findUnique({ where: { transactionId: id }, select: { path: true } }))?.path ?? null;
        if (oldPath && !canReplace) {
          throw ApiError.conflict(`Invoice ${bill.invS} / ${bill.invNo} is already signed`, { code: 'ALREADY_SIGNED' });
        }
        const row = {
          path: relPath,
          fileName: signedFileName(t, 'pdf'),
          mimeType: 'application/pdf',
          size: pdf.length,
          uploadedById: userId ?? null,
          uploadedAt: now,
        };
        await tx.billSignedCopy.upsert({ where: { transactionId: id }, create: { transactionId: id, ...row }, update: row });
      });
    } catch (error) {
      await removeFile(relPath).catch(() => {});
      throw error;
    }
    if (oldPath && oldPath !== relPath) await removeFile(oldPath).catch((e) => logger.warn(`Couldn't delete ${oldPath}`, e));
    return getBill(id);
  },

  /** The bill as the PDF the member signs (same layout, empty signature space). Not stored. */
  async billPdf(id) {
    const bill = await getBill(id);
    const pdf = await buildSignedBillPdf(bill);
    return { pdf, fileName: signedFileName({ invs: bill.invS, invno: bill.invNo }, 'pdf').replace(' signed', '') };
  },

  /** The signed copy: { fileName, mimeType, size, filePath } (filePath: absolute, on disk). */
  async getSignedCopy(id) {
    const copy = await prisma.billSignedCopy.findUnique({
      where: { transactionId: id },
      select: { path: true, fileName: true, mimeType: true, size: true },
    });
    if (!copy) throw ApiError.notFound('This bill has not been signed yet');
    if (!(await fileExists(copy.path))) {
      throw ApiError.notFound('The signed bill PDF is missing on the server. Ask the member to sign again.', { code: 'FILE_MISSING' });
    }
    return { fileName: copy.fileName, mimeType: copy.mimeType, size: copy.size, filePath: storedPath(copy.path) };
  },

  /** Delete the signed bill: its row, then its PDF. */
  async removeSignedCopy(id) {
    const copy = await prisma.billSignedCopy.findUnique({ where: { transactionId: id }, select: { id: true, path: true } });
    if (!copy) throw ApiError.notFound('This bill has not been signed yet');
    await prisma.billSignedCopy.delete({ where: { id: copy.id } });
    await removeFile(copy.path).catch((e) => logger.warn(`Couldn't delete ${copy.path}`, e));
    return getBill(id);
  },
};
