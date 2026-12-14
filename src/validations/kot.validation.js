import { z } from 'zod';
import { idParamSchema, listQuerySchema } from './common.validation.js';
import { INVOICE_SERIES, KITCHENS, normalizeCode } from '../constants/kotOptions.js';

// kot_tran has no status column: Open / Billed come from the invoice No, and cancelling deletes rows.
const KotStatus = { Open: 'Open', Billed: 'Billed', Cancelled: 'Cancelled' };
const KotItemStatus = { Active: 'Active', Cancelled: 'Cancelled' };

export const enumOf = (values, label) => z.enum(values, { error: `${label} must be one of: ${Object.values(values).join(', ')}` });

// '' from HTML forms becomes null, so optional fields can be cleared.
export const emptyToNull = (value) => (typeof value === 'string' && value.trim() === '' ? null : value);

export const optionalText = (max, label) =>
  z.preprocess(emptyToNull, z.string().trim().max(max, `${label} must be at most ${max} characters`).nullable().optional());

/** Money / quantity: number or numeric text, at most 3 decimals, never negative. */
const amount = (label) =>
  z.coerce
    .number({ error: `${label} must be a number` })
    .min(0, `${label} can't be negative`)
    .max(99_999_999_999, `${label} is too large`)
    .refine((n) => Number.isInteger(Math.round(n * 1000)), `${label} can have at most 3 decimals`);

export const optionalAmount = (label) => z.preprocess(emptyToNull, amount(label).nullable().optional());

/** Required, one of a fixed list (case doesn't matter). */
export const requiredChoice = (values, label) =>
  z.preprocess(
    (v) => normalizeCode(emptyToNull(v)),
    z.enum(values, {
      error: (issue) =>
        issue.input === null || issue.input === undefined ? `${label} is required` : `${label} must be one of: ${values.join(', ')}`,
    }),
  );

const kotItemFields = z
  .object({
    icode: z.coerce.number({ error: 'Item is required' }).int('Item is required').positive('Item is required'),
    qty: amount('Quantity').refine((n) => n > 0, 'Quantity must be more than 0'),
    // Rate, discount and tax % aren't accepted: the server takes them from the item (see buildLines).
    // Remarks are accepted but not stored (kot_tran has no column for them); a Cancelled line is removed.
    remarks: optionalText(200, 'Remarks'),
    status: enumOf(KotItemStatus, 'Item status').optional(),
  })
  .strict();

/**
 * KOT No / date-time are not accepted: the server sets them when the KOT is created (see
 * kot.service.js). The invoice series is picked here; the invoice No is given on the bill.
 */
const kotFields = {
  invS: requiredChoice(INVOICE_SERIES, 'Invoice series'),
  // Waiter, table and cover are required unless the series is HD (see requireUnlessHd).
  waiterNo: optionalText(20, 'Waiter No'),
  memberId: z.preprocess(
    emptyToNull,
    z.string({ error: 'Member is required' }).trim().min(1, 'Member is required').max(30, 'Member ID must be at most 30 characters'),
  ),
  tableNo: optionalText(20, 'Table No'),
  cover: z.preprocess(
    emptyToNull,
    z.coerce
      .number({ error: 'Cover must be a number' })
      .int('Cover must be a whole number')
      .min(1, 'Cover must be at least 1')
      .max(999, 'Cover must be at most 999')
      .nullable()
      .optional(),
  ),
  // No longer stored (kot_tran has only a line discount); still accepted from old clients.
  discount: optionalAmount('Discount'),
  // No longer asked for in the form; still accepted if sent.
  kitchen: z.preprocess((v) => normalizeCode(emptyToNull(v)), z.enum(KITCHENS, { error: `Kitchen must be one of: ${KITCHENS.join(', ')}` }).nullable().optional()),
  // Left out -> the member's type.
  memType: optionalText(30, 'Member type'),
  // Billed is set by the bill. Cancelled deletes the KOT's rows.
  status: z.enum([KotStatus.Open, KotStatus.Cancelled], { error: 'Status must be Open or Cancelled' }).optional(),
  items: z.array(kotItemFields).min(1, 'Add at least one item').max(200, 'At most 200 items per KOT'),
};

/**
 * Invoice series HD (home delivery) needs only the member; any other series also needs the
 * waiter, table and cover. On an update this is checked when the series is sent.
 */
const HD_SERIES = 'HD';
const HD_OPTIONAL = [
  ['waiterNo', 'Waiter is required'],
  ['tableNo', 'Table No is required'],
  ['cover', 'Cover is required'],
];
const requireUnlessHd = (body, ctx) => {
  if (!body.invS || body.invS === HD_SERIES) return;
  for (const [field, message] of HD_OPTIONAL) {
    if (body[field] === null || body[field] === undefined) ctx.addIssue({ code: 'custom', path: [field], message });
  }
};

export const createKotSchema = { body: z.object(kotFields).strict().superRefine(requireUnlessHd) };

export const updateKotSchema = {
  params: idParamSchema,
  body: z
    .object(kotFields)
    .partial()
    .strict()
    .refine((b) => Object.keys(b).length > 0, { message: 'Send at least one field to update' })
    .superRefine(requireUnlessHd),
};

export const listKotsSchema = {
  query: listQuerySchema.extend({
    status: enumOf(KotStatus, 'Status').optional(),
    waiterNo: z.string().trim().max(20).optional(),
    kitchen: z.string().trim().max(50).optional(),
    // Calendar days, "YYYY-MM-DD", both inclusive.
    dateFrom: z.iso.date('Enter a valid from date').optional(),
    dateTo: z.iso.date('Enter a valid to date').optional(),
    sortBy: z.enum(['kotNo', 'kotDateTime', 'createdAt']).default('kotNo'),
    sortOrder: z.enum(['asc', 'desc']).default('desc'),
  }),
};

export const getKotSchema = { params: idParamSchema };
export const deleteKotSchema = { params: idParamSchema };

/** ?search= for the member / item pickers. */
export const lookupSchema = {
  query: z.object({ search: z.string().trim().max(100).optional() }),
};

/** Item picker: ?search=&exclude=12,45 (codes already in the cart are left out). */
export const lookupItemsSchema = {
  query: z.object({
    search: z.string().trim().max(100).optional(),
    exclude: z
      .string()
      .max(3000)
      .optional()
      .transform((s) =>
        (s ?? '')
          .split(',')
          .map((v) => Number(v.trim()))
          .filter((n) => Number.isInteger(n) && n > 0)
          .slice(0, 300),
      ),
  }),
};
