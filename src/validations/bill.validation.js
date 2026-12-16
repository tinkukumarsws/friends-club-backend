import { z } from 'zod';
import { idParamSchema, listQuerySchema } from './common.validation.js';
import { INVOICE_SERIES } from '../constants/kotOptions.js';
import { PAYMENT_MODE_CODES } from '../constants/billOptions.js';
import { optionalAmount, requiredChoice } from './kot.validation.js';

/** Payment code for transaction.CASH (CR = credit, CA = cash). */
const paymentMode = z.preprocess(
  (v) => (v === '' || v === null ? undefined : typeof v === 'string' ? v.trim().toUpperCase() : v),
  z.enum(PAYMENT_MODE_CODES, { error: `Payment must be one of: ${PAYMENT_MODE_CODES.join(', ')}` }).optional(),
);

/** The member's signature, drawn on screen: a PNG data URL (checked again in the service). */
const signature = z
  .string({ error: 'The signature is missing. Ask the member to sign.' })
  .startsWith('data:image/png;base64,', 'The signature must be a PNG image')
  .max(450_000, 'The signature image is too large');

const billFields = {
  kotIds: z
    .array(z.coerce.number().int().positive(), { error: 'Pick the KOTs to bill' })
    .min(1, 'Pick at least one KOT')
    .max(50, 'At most 50 KOTs on one bill')
    .transform((ids) => [...new Set(ids)]),
  invS: requiredChoice(INVOICE_SERIES, 'Invoice series'),
  discount: optionalAmount('Discount'),
  paymentMode,
  // Guest: Contri to Inc Sch at 5 % instead of 3 %.
  guest: z.boolean().optional(),
};

/**
 * One bill for the chosen KOTs (kotIds are KOT Nos). Invoice No and date/time are set by the
 * server; the member, table(s) and totals are taken from the KOTs (see bill.service.js).
 * With `signature` (the member signed the bill PDF before saving) the signed PDF is saved too.
 */
export const createBillSchema = {
  body: z.object({ ...billFields, signature: signature.optional() }).strict(),
};

/** The same fields: the bill as a PDF to sign, before it is saved. */
export const previewBillSchema = {
  body: z.object(billFields).strict(),
};

/** After billing only the payment can change. */
export const updateBillSchema = {
  params: idParamSchema,
  body: z
    .object({ paymentMode })
    .strict()
    .refine((b) => b.paymentMode, { message: 'Pick the payment' }),
};

export const listBillsSchema = {
  query: listQuerySchema.extend({
    paymentMode,
    dateFrom: z.iso.date('Enter a valid from date').optional(),
    dateTo: z.iso.date('Enter a valid to date').optional(),
    sortBy: z.enum(['billNo', 'billDateTime', 'total']).default('billNo'),
    sortOrder: z.enum(['asc', 'desc']).default('desc'),
  }),
};

/** Open KOTs to bill: a member's, a table's, or both (either matches). */
export const openKotsSchema = {
  query: z
    .object({
      memberId: z.string().trim().max(30).optional(),
      tableNo: z.string().trim().max(20).optional(),
    })
    .refine((q) => q.memberId || q.tableNo, { message: 'Pick a member or a table' }),
};

export const getBillSchema = { params: idParamSchema };

/** Sign a saved bill: the member's signature. */
export const signBillSchema = {
  params: idParamSchema,
  body: z.object({ signature }).strict(),
};
