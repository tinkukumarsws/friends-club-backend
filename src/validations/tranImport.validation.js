import { z } from 'zod';
import { importBatchSchema, importDateTime, importDay, importInt, importNumber, importText } from './import.validation.js';

/**
 * Excel imports of the old system's transaction tables, column for column. Values are stored as
 * given (no repricing, no checks against members / items / waiters).
 *   kot_tran    grouped by KOTNO        -> { kotNo, lines }
 *   item_tran   grouped by INVS + INVNO -> { invS, invNo, lines }
 *   transaction one row per INVS + INVNO
 */

const invNo = z.preprocess(
  (v) => (typeof v === 'number' ? String(v) : v),
  z.string({ error: 'INVNO is required' }).trim().min(1, 'INVNO is required').max(20, 'INVNO must be at most 20 characters'),
);
const invS = importText(10, 'INVS');

/* ------------------------------ kot_tran ------------------------------ */

/** One kot_tran row. */
const kotLine = z
  .object({
    kotdt: importDateTime('KOTDT'),
    pcode: importText(30, 'PCODE'),
    icode: importInt('ICODE', { min: 1 }),
    qty: importNumber('QTY'),
    rate: importNumber('RATE'),
    amt: importNumber('AMT'),
    tableno: importText(20, 'TABLENO'),
    cover: importInt('COVER', { max: 9999 }),
    waiter: importText(20, 'WAITER'),
    invs: importText(10, 'INVS'),
    invno: importText(20, 'INVNO'),
    invdt: importDateTime('INVDT'),
    disc: importNumber('DISC'),
    taxamt: importNumber('TAXAMT'),
    kitchen: importText(50, 'kitchen'),
    prn: importInt('prn', { max: 9999 }),
    memtype: importText(30, 'memtype'),
  })
  .strict();

/** One KOT of the file: its KOT No and all its rows. */
export const kotImportSchema = z
  .object({
    kotNo: z.coerce.number({ error: 'KOTNO is required' }).int('KOTNO must be a whole number').positive('KOTNO must be more than 0'),
    lines: z.array(kotLine).min(1, 'The KOT has no rows').max(500, 'At most 500 rows per KOT'),
  })
  .strict();

export const importKotsSchema = importBatchSchema('kots', 'KOT');

/* ------------------------------ item_tran ------------------------------ */

/** One item_tran row (its invoice is set from the group). */
const itemTranLine = z
  .object({
    pcode: importText(30, 'PCODE'),
    icode: importInt('ICODE', { min: 1 }),
    qty: importNumber('QTY'),
    rate: importNumber('RATE'),
    amt: importNumber('AMT'),
    invdt: importDateTime('INVDT'),
    ddate: importDay('DDATE'),
    taxamt: importNumber('TAXAMT'),
    taxtype: importText(30, 'TAXTYPE'),
    tax: importNumber('TAX'),
    sgstamt: importNumber('SGSTAMT'),
    cgstamt: importNumber('CGSTAMT'),
    cessamt: importNumber('CESSAMT'),
    disc: importNumber('DISC'),
    discamt: importNumber('DISCAMT'),
    pack: importNumber('PACK'),
    packamt: importNumber('PACKAMT'),
    cis: importNumber('CIS'),
    cisamt: importNumber('CISAMT'),
    cess: importNumber('CESS'),
    othamt: importNumber('OTHAMT'),
    sno: importInt('SNO'),
  })
  .strict();

/** One invoice's item rows. */
export const itemTranImportSchema = z
  .object({
    invS,
    invNo,
    lines: z.array(itemTranLine).min(1, 'The invoice has no rows').max(500, 'At most 500 rows per invoice'),
  })
  .strict();

export const importItemTranSchema = importBatchSchema('invoices', 'invoice');

/* ----------------------------- transaction ----------------------------- */

/** One invoice header (transaction row). */
export const transactionImportSchema = z
  .object({
    invS,
    invNo,
    pcode: importText(30, 'PCODE'),
    tables: importText(20, 'TABLES'),
    tableno: importText(20, 'TABLENO'),
    cover: importInt('COVER', { max: 9999 }),
    waiter: importText(20, 'WAITER'),
    invdt: importDateTime('INVDT'),
    totamt: importNumber('TOTAMT'),
    st: importNumber('ST'),
    invamt: importNumber('INVAMT'),
    cash: importText(10, 'CASH'),
    disc: importNumber('DISC'),
    discamt: importNumber('DISCAMT'),
    ddate: importDay('DDATE'),
    scharge: importNumber('SCHARGE'),
    prn: importInt('PRN', { max: 9999 }),
    advance: importNumber('ADVANCE'),
    servtax: importNumber('SERVTAX'),
    roundamt: importNumber('ROUNDAMT'),
    extraamt: importNumber('EXTRAAMT'),
    memtype: importText(30, 'MEMTYPE'),
    cessamt: importNumber('CESSAMT'),
    packrate: importNumber('PACKRATE'),
    packamt: importNumber('PACKAMT'),
  })
  .strict();

export const importTransactionsSchema = importBatchSchema('invoices', 'invoice');
