import { Prisma } from '../generated/prisma/client.ts';
import { prisma } from '../lib/prisma.js';
import { ApiError } from '../utils/ApiError.js';
import { buildMeta } from '../utils/pagination.js';
import { INVOICE_SERIES, KITCHENS } from '../constants/kotOptions.js';
import { rankBySearch } from '../utils/searchRank.js';
import { MEMBER_SEARCH_RANK } from './member.service.js';

/**
 * KOTs live in kot_tran: one row per item, all rows of a KOT share its KOTNO and the order's
 * details (table, waiter, member, series...). A KOT has no row of its own, so the API builds one
 * from its rows (see toKot) and uses the KOT No as its id.
 *
 * Column meanings follow the old system:
 *   pcode = member code (members.member_id), waiter = waiters.waiter_no, tables = tableno,
 *   kitchen = the item's category, disc = line discount (amount), taxamt = the item's tax %,
 *   invno empty (null, '' or '0') = not billed yet; the bill sets invs / invno / invdt.
 *   kotdt / invdt are date-time: there's no separate time column.
 * kot_tran has no status column: cancelling a KOT (or a line) deletes its rows.
 */

/** Round to 3 decimals (the columns are Decimal(14, 3)). */
export const round3 = (n) => Math.round(n * 1000) / 1000;
export const num = (v) => (v === null || v === undefined ? 0 : Number(v));

export const memberSelect = { memberId: true, prefix: true, firstName: true, lastName: true, memberType: true, mobile: true };
export const waiterSelect = { waiterNo: true, name: true };
const itemSelect = { icode: true, name: true, category: true, shop: true, uom: true, taxType: true };

export const dayStart = (d) => new Date(`${d}T00:00:00`);
export const dayEnd = (d) => new Date(`${d}T23:59:59.999`);

const invalid = (field, message) => new ApiError(422, message, { code: 'VALIDATION_ERROR', errors: [{ field, message }] });

/** Not billed yet: no invoice No on the row. */
const isBilled = (row) => Boolean(row.invno && row.invno.trim() !== '' && row.invno.trim() !== '0');
const UNBILLED = { OR: [{ invno: null }, { invno: { in: ['', '0'] } }] };
const UNBILLED_SQL = Prisma.sql`(k.invno IS NULL OR k.invno IN ('', '0'))`;


/* ------------------------------ rows -> KOT ------------------------------ */

/** Members, waiters and items the rows point at, looked up once. */
async function lookups(rows) {
  const pcodes = [...new Set(rows.map((r) => r.pcode).filter(Boolean))];
  const waiterNos = [...new Set(rows.map((r) => r.waiter).filter(Boolean))];
  const icodes = [...new Set(rows.map((r) => r.icode).filter((c) => c !== null))];
  const [members, waiters, items] = await Promise.all([
    pcodes.length ? prisma.member.findMany({ where: { memberId: { in: pcodes } }, select: memberSelect }) : [],
    waiterNos.length ? prisma.waiter.findMany({ where: { waiterNo: { in: waiterNos } }, select: waiterSelect }) : [],
    icodes.length ? prisma.item.findMany({ where: { icode: { in: icodes } }, select: itemSelect }) : [],
  ]);
  return {
    members: new Map(members.map((m) => [m.memberId, m])),
    waiters: new Map(waiters.map((w) => [w.waiterNo, w])),
    items: new Map(items.map((i) => [i.icode, i])),
  };
}

/** One kot_tran row -> a KOT line as the API gives it. */
const toLine = (row, items) => {
  const item = items.get(row.icode) ?? null;
  const amount = num(row.amt);
  const discount = num(row.disc);
  const taxPer = num(row.taxamt);
  return {
    id: row.id,
    icode: row.icode,
    itemName: item?.name ?? `Item ${row.icode}`,
    qty: num(row.qty),
    rate: num(row.rate),
    amount,
    discount,
    taxPer,
    taxAmt: round3(((amount - discount) * taxPer) / 100),
    kitchen: row.kitchen,
    remarks: null,
    status: 'Active',
    item: item && { category: item.category, shop: item.shop, uom: item.uom, taxType: item.taxType },
  };
};

/**
 * The rows of one KOT -> the KOT: its details from the first row, its lines, and totals:
 *   subTotal = sum(amount - discount); total = subTotal + tax.
 */
const toKot = (rows, maps) => {
  const [first] = rows;
  const items = rows.map((r) => toLine(r, maps.items));
  const billed = isBilled(first);
  const subTotal = round3(items.reduce((s, i) => s + i.amount - i.discount, 0));
  const taxAmt = round3(items.reduce((s, i) => s + i.taxAmt, 0));
  return {
    id: first.kotno,
    kotNo: first.kotno,
    kotDateTime: first.kotdt,
    tableNo: first.tableno,
    cover: first.cover,
    invS: first.invs,
    waiterNo: first.waiter,
    waiter: maps.waiters.get(first.waiter) ?? (first.waiter ? { waiterNo: first.waiter, name: null } : null),
    memberId: first.pcode,
    member: maps.members.get(first.pcode) ?? (first.pcode ? { memberId: first.pcode, firstName: first.pcode } : null),
    memType: first.memtype,
    prn: Math.max(...rows.map((r) => r.prn ?? 0)),
    status: billed ? 'Billed' : 'Open',
    bill: billed ? { billNo: first.invno, invS: first.invs, invNo: first.invno, invDateTime: first.invdt } : null,
    discount: 0,
    taxAmt,
    subTotal,
    total: round3(subTotal + taxAmt),
    itemCount: items.length,
    items,
  };
};

/** kot_tran rows (any KOTs) -> KOTs, in the order of `kotNos` (or by KOT No). */
async function toKots(rows, kotNos) {
  const maps = await lookups(rows);
  const byKot = new Map();
  for (const r of rows) {
    if (!byKot.has(r.kotno)) byKot.set(r.kotno, []);
    byKot.get(r.kotno).push(r);
  }
  const order = kotNos ?? [...byKot.keys()].sort((a, b) => a - b);
  return order.filter((n) => byKot.has(n)).map((n) => toKot(byKot.get(n), maps));
}

/** KOTs whose rows match `where` (any kot_tran filter), oldest first. */
export async function findKots(where, db = prisma) {
  const rows = await db.kotTran.findMany({ where: { kotno: { not: null }, ...where }, orderBy: { id: 'asc' } });
  return toKots(rows);
}

/** Not billed yet (for other services). */
export const unbilledWhere = UNBILLED;
export { isBilled };

const rowsOf = (db, kotno) => db.kotTran.findMany({ where: { kotno }, orderBy: { id: 'asc' } });

async function getKot(kotno) {
  const rows = await rowsOf(prisma, kotno);
  if (!rows.length) throw ApiError.notFound('KOT not found');
  return (await toKots(rows))[0];
}

const billedError = (kot) =>
  new ApiError(409, `KOT ${kot.kotno} is billed (invoice ${kot.invs ?? ''}/${kot.invno}). It can't be changed.`, {
    code: 'KOT_BILLED',
  });

/* ------------------------------- saving ------------------------------- */

/**
 * Item lines -> the per-line columns of kot_tran. Rate, discount and tax % can't be typed: they
 * come from the item master (discount = the item's disc % of the line amount), and are stored on
 * the row so later item changes don't alter old KOTs.
 * Cancelled lines are left out (kot_tran has no status: a cancelled line is removed).
 * @param {Array} saved  the KOT's current rows (editing): an item already on it keeps its saved
 *   rate, discount % and tax %, so re-saving an old KOT doesn't reprice it.
 */
async function buildLines(db, items, saved = []) {
  const active = items.filter((l) => l.status !== 'Cancelled');
  if (!active.length) throw invalid('items', 'Add at least one item');
  const codes = [...new Set(active.map((i) => i.icode))];
  const found = await db.item.findMany({
    where: { icode: { in: codes } },
    select: { icode: true, rate: true, tax: true, disc: true, category: true },
  });
  const byCode = new Map(found.map((i) => [i.icode, i]));
  const savedByCode = new Map();
  for (const r of saved) if (!savedByCode.has(r.icode)) savedByCode.set(r.icode, r);

  return active.map((line) => {
    const item = byCode.get(line.icode);
    if (!item) {
      const index = items.indexOf(line);
      throw invalid(`items.${index}.icode`, `Item ${line.icode} (line ${index + 1}) doesn't exist`);
    }
    const old = savedByCode.get(line.icode);
    const rate = old ? num(old.rate) : num(item.rate);
    const amt = round3(line.qty * rate);
    // Discount: the item's disc %; a saved line keeps its own % (so it follows a qty change).
    const discPer = old ? (num(old.amt) ? (num(old.disc) * 100) / num(old.amt) : 0) : num(item.disc);
    return {
      icode: item.icode,
      qty: line.qty,
      rate,
      amt,
      disc: Math.min(round3((amt * discPer) / 100), amt),
      taxamt: old ? num(old.taxamt) : num(item.tax),
      kitchen: old ? old.kitchen : item.category,
    };
  });
}

/** Clear 422s for an unknown waiter / member, and the member's type for memtype. */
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
 * One waiter per table: while a table has KOTs not billed yet it belongs to their waiter, and
 * another waiter can't take an order for it. Run inside the saving transaction: the advisory
 * lock makes two counters saving for the same table at once wait for each other.
 * @param {number} [exceptKotNo]  the KOT being edited (its own rows don't count)
 */
async function checkTableWaiter(tx, { tableNo, waiterNo }, exceptKotNo) {
  if (!tableNo || !waiterNo) return;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`kot-table:${tableNo.toUpperCase()}`}))`;
  const other = await tx.kotTran.findFirst({
    where: {
      tableno: { equals: tableNo, mode: 'insensitive' },
      waiter: { not: waiterNo },
      ...UNBILLED,
      ...(exceptKotNo && { kotno: { not: exceptKotNo } }),
    },
    select: { kotno: true, waiter: true },
    orderBy: { kotno: 'asc' },
  });
  if (!other) return;
  const w = other.waiter && (await tx.waiter.findUnique({ where: { waiterNo: other.waiter }, select: waiterSelect }));
  const who = w ? `${w.waiterNo} · ${w.name}` : (other.waiter ?? 'another waiter');
  throw new ApiError(409, `Table ${tableNo} is with waiter ${who} (KOT ${other.kotno}) until it's billed.`, {
    code: 'TABLE_TAKEN',
    errors: [{ field: 'waiterNo', message: `Table ${tableNo} is with waiter ${who} until it's billed` }],
  });
}

/**
 * Next KOT No: one after the highest. KOTNO isn't unique in kot_tran (it repeats per line), so a
 * lock (held until the transaction ends) stops two KOTs saved at once from taking the same number.
 */
async function nextKotNo(tx) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('kot-no'))`;
  return ((await tx.kotTran.aggregate({ _max: { kotno: true } }))._max.kotno ?? 0) + 1;
}

/** The order's details, the same on every row of a KOT. */
const headerColumns = (d) => ({
  pcode: d.memberId ?? null,
  tables: d.tableNo ?? null,
  tableno: d.tableNo ?? null,
  cover: d.cover ?? null,
  waiter: d.waiterNo ?? null,
  invs: d.invS ?? null,
  memtype: d.memType ?? null,
});

/** Header fields sent in an update -> columns (fields not sent stay as they are). */
const sentHeader = (data) => {
  const map = {
    memberId: ['pcode'],
    tableNo: ['tables', 'tableno'],
    cover: ['cover'],
    waiterNo: ['waiter'],
    invS: ['invs'],
    memType: ['memtype'],
  };
  const out = {};
  for (const [field, cols] of Object.entries(map)) {
    if (field in data) for (const c of cols) out[c] = data[field] ?? null;
  }
  return out;
};

/* ------------------------------- list ------------------------------- */

/** WHERE for the list, on kot_tran rows (k); a KOT matches if any of its rows does. */
function listWhere({ search, status, waiterNo, kitchen, dateFrom, dateTo }) {
  const cond = [Prisma.sql`k.kotno IS NOT NULL`];
  if (status === 'Open') cond.push(UNBILLED_SQL);
  if (status === 'Billed') cond.push(Prisma.sql`NOT ${UNBILLED_SQL}`);
  // Cancelled KOTs are deleted: none to list.
  if (status === 'Cancelled') cond.push(Prisma.sql`FALSE`);
  if (waiterNo) cond.push(Prisma.sql`k.waiter = ${waiterNo}`);
  if (kitchen) cond.push(Prisma.sql`k.kitchen ILIKE ${kitchen}`);
  if (dateFrom) cond.push(Prisma.sql`k.kotdt >= ${dayStart(dateFrom)}`);
  if (dateTo) cond.push(Prisma.sql`k.kotdt <= ${dayEnd(dateTo)}`);
  if (search) {
    const like = `%${search}%`;
    const or = [
      Prisma.sql`k.tableno ILIKE ${like}`,
      Prisma.sql`k.pcode ILIKE ${like}`,
      Prisma.sql`k.waiter ILIKE ${like}`,
      Prisma.sql`k.invno ILIKE ${like}`,
      Prisma.sql`EXISTS (SELECT 1 FROM members m WHERE m.member_id = k.pcode AND (m."firstName" ILIKE ${like} OR m."lastName" ILIKE ${like}))`,
      Prisma.sql`EXISTS (SELECT 1 FROM waiters w WHERE w.waiter_no = k.waiter AND w.w_name ILIKE ${like})`,
    ];
    if (/^\d{1,9}$/.test(search)) or.unshift(Prisma.sql`k.kotno = ${Number(search)}`);
    cond.push(Prisma.sql`(${Prisma.join(or, ' OR ')})`);
  }
  return Prisma.join(cond, ' AND ');
}

/* ------------------------------- service ------------------------------- */

export const kotService = {
  async list(query) {
    const where = listWhere(query);
    const dir = query.sortOrder === 'asc' ? Prisma.sql`ASC` : Prisma.sql`DESC`;
    const orderBy = query.sortBy === 'kotNo' ? Prisma.sql`k.kotno ${dir}` : Prisma.sql`MIN(k.kotdt) ${dir} NULLS LAST, k.kotno ${dir}`;
    const limit = query.limit;
    const offset = (query.page - 1) * query.limit;

    const [page, [{ count }]] = await Promise.all([
      prisma.$queryRaw`SELECT k.kotno FROM kot_tran k WHERE ${where} GROUP BY k.kotno ORDER BY ${orderBy} LIMIT ${limit} OFFSET ${offset}`,
      prisma.$queryRaw`SELECT COUNT(DISTINCT k.kotno)::int AS count FROM kot_tran k WHERE ${where}`,
    ]);
    const kotNos = page.map((p) => p.kotno);
    const rows = kotNos.length
      ? await prisma.kotTran.findMany({ where: { kotno: { in: kotNos } }, orderBy: { id: 'asc' } })
      : [];
    const kots = await toKots(rows, kotNos);
    // List rows only need the totals, not every line.
    return { items: kots.map(({ items: _items, ...k }) => k), meta: buildMeta(query, count) };
  },

  getById: (kotNo) => getKot(kotNo),

  /**
   * One row per item, all with the new KOT No and the same date/time (now). The invoice No is
   * given later, by the bill.
   */
  async create({ items, ...data }) {
    const member = await checkLinks(prisma, data);
    const lines = await buildLines(prisma, items);

    const kotNo = await prisma.$transaction(async (tx) => {
      await checkTableWaiter(tx, data);
      const kotno = await nextKotNo(tx);
      const now = new Date();
      const header = headerColumns({ ...data, memType: data.memType ?? member?.memberType ?? null });
      await tx.kotTran.createMany({
        data: lines.map((l) => ({ ...header, ...l, kotno, kotdt: now, prn: 0 })),
      });
      return kotno;
    });
    return getKot(kotNo);
  },

  /**
   * Sending items replaces all rows of the KOT (KOT No, date/time and print count kept).
   * Status Cancelled deletes the KOT's rows. A billed KOT can't be changed.
   */
  async update(kotNo, { items, status, discount: _discount, kitchen: _kitchen, ...data }) {
    const existing = await rowsOf(prisma, kotNo);
    if (!existing.length) throw ApiError.notFound('KOT not found');
    const [first] = existing;
    if (isBilled(first)) throw billedError(first);

    if (status === 'Cancelled') {
      const kot = (await toKots(existing))[0];
      await prisma.kotTran.deleteMany({ where: { kotno: kotNo } });
      return { ...kot, status: 'Cancelled' };
    }

    const member = await checkLinks(prisma, data);
    // A new member and no memType sent: take the new member's type.
    if ('memberId' in data && data.memberId !== first.pcode && data.memType === undefined) {
      data.memType = member?.memberType ?? null;
    }
    const lines = items ? await buildLines(prisma, items, existing) : null;

    await prisma.$transaction(async (tx) => {
      // The KOT as it will be after this change (fields not sent stay as they are).
      await checkTableWaiter(
        tx,
        {
          tableNo: 'tableNo' in data ? data.tableNo : first.tableno,
          waiterNo: 'waiterNo' in data ? data.waiterNo : first.waiter,
        },
        kotNo,
      );
      const changed = sentHeader(data);
      if (!lines) {
        if (Object.keys(changed).length) await tx.kotTran.updateMany({ where: { kotno: kotNo }, data: changed });
        return;
      }
      const keep = {
        pcode: first.pcode,
        tables: first.tables,
        tableno: first.tableno,
        cover: first.cover,
        waiter: first.waiter,
        invs: first.invs,
        memtype: first.memtype,
        kotno: kotNo,
        kotdt: first.kotdt,
        prn: Math.max(...existing.map((r) => r.prn ?? 0)),
        ...changed,
      };
      await tx.kotTran.deleteMany({ where: { kotno: kotNo } });
      await tx.kotTran.createMany({ data: lines.map((l) => ({ ...keep, ...l })) });
    });
    return getKot(kotNo);
  },

  /**
   * Record a print: adds 1 to prn on every row of the KOT and returns the KOT to print. The client
   * prints it; this can't know whether paper came out.
   */
  async markPrinted(kotNo) {
    const rows = await rowsOf(prisma, kotNo);
    if (!rows.length) throw ApiError.notFound('KOT not found');
    const prn = Math.max(...rows.map((r) => r.prn ?? 0)) + 1;
    await prisma.kotTran.updateMany({ where: { kotno: kotNo }, data: { prn } });
    return getKot(kotNo);
  },

  /** Deleting = cancelling: the KOT's rows are removed (not allowed once billed). */
  async remove(kotNo) {
    return this.update(kotNo, { status: 'Cancelled' });
  },

  /**
   * For the form and filters: active waiters, the fixed kitchens and invoice series
   * (constants/kotOptions.js), tables already used, and the busy (running) tables, i.e. those
   * with KOTs not billed yet, so a new order for the same table can start from them:
   *   busyTables: [{ tableNo, waiter, member, cover, invS, kotNos, total,
   *                  kots: [{ id, kotNo, kotDateTime, itemCount, total, prn,
   *                           items: [{ icode, itemName, category, taxType, qty, rate, amount,
   *                                     discount, taxPer, taxAmt, status }] }] }]
   * waiter / member / cover / invS are from the table's latest open KOT; total is all of them.
   */
  async options() {
    const [waiters, tables, open] = await Promise.all([
      prisma.waiter.findMany({ where: { status: 'Active' }, select: waiterSelect }),
      prisma.kotTran.findMany({ where: { tableno: { not: null } }, distinct: ['tableno'], select: { tableno: true } }),
      prisma.kotTran.findMany({ where: { tableno: { not: null }, kotno: { not: null }, ...UNBILLED }, orderBy: { id: 'asc' } }),
    ]);
    // Natural order, so "2" comes before "10".
    const natural = (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });

    const busy = new Map();
    for (const kot of await toKots(open)) {
      const key = kot.tableNo.toUpperCase();
      const prev = busy.get(key);
      const entry = {
        id: kot.id,
        kotNo: kot.kotNo,
        kotDateTime: kot.kotDateTime,
        itemCount: kot.itemCount,
        total: kot.total,
        prn: kot.prn,
        items: kot.items.map(({ id: _id, item, kitchen, remarks: _r, ...i }) => ({
          ...i,
          category: kitchen ?? item?.category ?? null,
          taxType: item?.taxType ?? null,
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
        total: round3((prev?.total ?? 0) + kot.total),
      });
    }

    return {
      waiters: waiters.sort((a, b) => natural(a.waiterNo, b.waiterNo)),
      kitchens: [...KITCHENS],
      invoiceSeries: [...INVOICE_SERIES],
      tables: tables.map((t) => t.tableno).sort(natural),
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
