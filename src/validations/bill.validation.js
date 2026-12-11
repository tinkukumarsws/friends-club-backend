import { z } from 'zod';
import { BillStatus, PaymentMode, PaymentStatus } from '../generated/prisma/client.ts';
import { idParamSchema, listQuerySchema } from './common.validation.js';
import { INVOICE_SERIES } from '../constants/kotOptions.js';
import { enumOf, optionalAmount, optionalText, requiredChoice } from './kot.validation.js';

/** Payment: Paid needs a mode; Unpaid may leave it out (e.g. charged to the member later). */
const paymentFields = {
  paymentMode: z.preprocess((v) => (v === '' ? null : v), enumOf(PaymentMode, 'Payment mode').nullable().optional()),
  paymentStatus: z.enum([PaymentStatus.Unpaid, PaymentStatus.Paid], { error: 'Payment status must be Unpaid or Paid' }).optional(),
};

const needsModeWhenPaid = (b) => b.paymentStatus !== PaymentStatus.Paid || Boolean(b.paymentMode);
const modeError = { message: 'Pick a payment mode for a paid bill', path: ['paymentMode'] };

/**
 * One bill for the chosen KOTs. Bill No, invoice No and date/time are set by the server; the
 * member, table(s) and totals are taken from the KOTs (see bill.service.js).
 */
export const createBillSchema = {
  body: z
    .object({
      kotIds: z
        .array(z.coerce.number().int().positive(), { error: 'Pick the KOTs to bill' })
        .min(1, 'Pick at least one KOT')
        .max(50, 'At most 50 KOTs on one bill')
        .transform((ids) => [...new Set(ids)]),
      invS: requiredChoice(INVOICE_SERIES, 'Invoice series'),
      discount: optionalAmount('Discount'),
      remarks: optionalText(200, 'Remarks'),
      ...paymentFields,
    })
    .strict()
    .refine(needsModeWhenPaid, modeError),
};

/** After billing only the payment and remarks can change. */
export const updateBillSchema = {
  params: idParamSchema,
  body: z
    .object({ ...paymentFields, remarks: optionalText(200, 'Remarks') })
    .strict()
    .refine((b) => Object.keys(b).length > 0, { message: 'Send at least one field to update' }),
};

export const listBillsSchema = {
  query: listQuerySchema.extend({
    status: enumOf(BillStatus, 'Status').optional(),
    paymentStatus: enumOf(PaymentStatus, 'Payment status').optional(),
    paymentMode: enumOf(PaymentMode, 'Payment mode').optional(),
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
