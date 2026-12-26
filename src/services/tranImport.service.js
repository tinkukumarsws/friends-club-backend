import { prisma } from '../lib/prisma.js';
import { toApiError } from '../middlewares/errorHandler.js';
import { logger } from '../utils/logger.js';
import { issueMessages } from '../validations/import.validation.js';
import { itemTranImportSchema, kotImportSchema, transactionImportSchema } from '../validations/tranImport.validation.js';

/**
 * Excel imports of the old system's transaction tables (kot_tran, item_tran, transaction).
 * Rows are stored as given. Each record (a KOT or an invoice) is saved on its own, in one
 * transaction, so good records go in even when others fail, and importing the same file again
 * replaces what the first import saved instead of duplicating it.
 */

/**
 * Check and save each record with `save(tx, data) -> 'created' | 'updated'`.
 * @returns {{ created, updated, results: Array<{ row, success, action?, errors? }> }}
 */
async function importEach(records, schema, label, save) {
  const results = [];
  for (const { row, data } of records) {
    const parsed = await schema.safeParseAsync(data);
    if (!parsed.success) {
      results.push({ row, success: false, errors: issueMessages(parsed.error) });
      continue;
    }
    try {
      const action = await prisma.$transaction((tx) => save(tx, parsed.data));
      results.push({ row, success: true, action });
    } catch (error) {
      const apiError = toApiError(error);
      if (!apiError) logger.error(`${label} import row ${row}`, error);
      // Database down: every remaining record would fail the same way.
      if (apiError?.statusCode === 503) throw apiError;
      results.push({ row, success: false, errors: [apiError?.message ?? `Could not save this ${label}`] });
    }
  }
  return {
    created: results.filter((r) => r.action === 'created').length,
    updated: results.filter((r) => r.action === 'updated').length,
    results,
  };
}

/** The invoice's rows: same series (blank = none) and number. */
const invoiceWhere = ({ invS, invNo }) => ({ invs: invS ?? null, invno: invNo });

/** Two imports of the same invoice at once wait for each other. */
const lockInvoice = (tx, table, { invS, invNo }) =>
  tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`${table}:${invS ?? ''}/${invNo}`}))`;

export const tranImportService = {
  /** kot_tran, one KOT at a time: a KOT No already here has its rows replaced. */
  kotTran(kots) {
    return importEach(kots, kotImportSchema, 'KOT', async (tx, { kotNo, lines }) => {
      // Same lock as a new KOT's number (kot.service nextKotNo), so one taken meanwhile can't clash.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('kot-no'))`;
      const { count } = await tx.kotTran.deleteMany({ where: { kotno: kotNo } });
      await tx.kotTran.createMany({
        data: lines.map((l) => ({ ...l, kotno: kotNo, prn: l.prn ?? 0 })),
      });
      return count > 0 ? 'updated' : 'created';
    });
  },

  /** item_tran, one invoice at a time: an invoice (INVS + INVNO) already here has its rows replaced. */
  itemTran(invoices) {
    return importEach(invoices, itemTranImportSchema, 'invoice', async (tx, { invS, invNo, lines }) => {
      await lockInvoice(tx, 'item_tran', { invS, invNo });
      const where = invoiceWhere({ invS, invNo });
      const { count } = await tx.itemTran.deleteMany({ where });
      await tx.itemTran.createMany({ data: lines.map((l) => ({ ...l, ...where })) });
      return count > 0 ? 'updated' : 'created';
    });
  },

  /**
   * transaction (invoice headers): an invoice (INVS + INVNO) already here is updated in place,
   * so its signed bill stays with it; a new one is added.
   */
  transactions(invoices) {
    return importEach(invoices, transactionImportSchema, 'invoice', async (tx, { invS, invNo, tables, tableno, ...rest }) => {
      await lockInvoice(tx, 'transaction', { invS, invNo });
      const where = invoiceWhere({ invS, invNo });
      // TABLES blank or missing from the sheet: same as TABLENO, as the app saves it.
      const data = { ...rest, tableno: tableno ?? null, tables: tables ?? tableno ?? null };
      const { count } = await tx.saleTransaction.updateMany({ where, data });
      if (count > 0) return 'updated';
      await tx.saleTransaction.create({ data: { ...data, ...where } });
      return 'created';
    });
  },
};
