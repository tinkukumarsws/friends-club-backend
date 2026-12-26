import { z } from 'zod';

/**
 * Column rules for Excel imports of the old system's tables (kot_tran, item_tran, transaction):
 * values are stored as given, so these only check that a value fits its column. Blank = null.
 */

// '' from a spreadsheet becomes null.
const emptyToNull = (value) => (typeof value === 'string' && value.trim() === '' ? null : value);

/** Any number (old data can have returns, so negatives are allowed), rounded to 3 decimals. */
export const importNumber = (label) =>
  z.preprocess(
    emptyToNull,
    z.coerce
      .number({ error: `${label} must be a number` })
      .refine(Number.isFinite, `${label} must be a number`)
      .refine((n) => Math.abs(n) <= 99_999_999_999, `${label} is too large`)
      .transform((n) => Math.round(n * 1000) / 1000)
      .nullable()
      .optional(),
  );

export const importInt = (label, { min = 0, max = 2_147_483_647 } = {}) =>
  z.preprocess(
    emptyToNull,
    z.coerce
      .number({ error: `${label} must be a whole number` })
      .int(`${label} must be a whole number`)
      .min(min, `${label} must be at least ${min}`)
      .max(max, `${label} is too large`)
      .nullable()
      .optional(),
  );

/** Text; numbers from a spreadsheet (e.g. waiter 23) are stored as text, like the old system did. */
export const importText = (max, label) =>
  z.preprocess(
    (v) => emptyToNull(typeof v === 'number' ? String(v) : v),
    z.string().trim().max(max, `${label} must be at most ${max} characters`).nullable().optional(),
  );

/** Date and time (ISO text). */
export const importDateTime = (label) =>
  z.preprocess(emptyToNull, z.coerce.date({ error: `${label} is not a valid date / time` }).nullable().optional());

/** Calendar day, "YYYY-MM-DD" (stored in a date column). */
export const importDay = (label) =>
  z.preprocess(emptyToNull, z.iso.date(`${label} is not a valid date`).pipe(z.coerce.date()).nullable().optional());

export const IMPORT_BATCH_LIMIT = 100;

/**
 * The request envelope of a bulk import: { [key]: [{ row, data }] }, at most 100 per request.
 * Each record is checked in the service, so one bad record doesn't reject the batch.
 */
export const importBatchSchema = (key, noun) => ({
  body: z
    .object({
      [key]: z
        .array(z.object({ row: z.number().int().positive(), data: z.record(z.string(), z.unknown()) }))
        .min(1, `Send at least one ${noun}`)
        .max(IMPORT_BATCH_LIMIT, `At most ${IMPORT_BATCH_LIMIT} ${noun}s per request`),
    })
    .strict(),
});

/** Zod issues -> messages, "Line 3: ..." for an issue inside lines[]. */
export const issueMessages = (error) =>
  error.issues.map((i) => (i.path[0] === 'lines' && typeof i.path[1] === 'number' ? `Line ${i.path[1] + 1}: ${i.message}` : i.message));
