import { z } from 'zod';
import { ItemStatus } from '../generated/prisma/client.ts';
import { idParamSchema, listQuerySchema } from './common.validation.js';

const status = z.enum(ItemStatus, { error: `Status must be one of: ${Object.values(ItemStatus).join(', ')}` });

// '' from HTML forms becomes null, so optional fields can be cleared.
const emptyToNull = (value) => (typeof value === 'string' && value.trim() === '' ? null : value);

/** Optional number ("12.5" or 12.5); '' or null clears it. */
const num = (label) =>
  z.preprocess(
    emptyToNull,
    z.coerce
      .number({ error: `${label} must be a number` })
      .refine(Number.isFinite, `${label} must be a number`)
      .refine((n) => Math.abs(n) < 1e11, `${label} is too large`)
      .nullable()
      .optional(),
  );

/** Optional short text (dropdown values, codes). */
const text = (label, max = 50) =>
  z.preprocess(emptyToNull, z.string().trim().max(max, `${label} must be at most ${max} characters`).nullable().optional());

/** Field -> label, also used for messages. Numbers unless listed in TEXT_FIELDS. */
export const ITEM_FIELDS = {
  rate: 'Rate',
  shop: 'Shop',
  disc: 'Disc',
  uom: 'UOM',
  tax: 'Tax',
  taxType: 'Tax type',
  cogo: 'COGO',
  cogi: 'COGI',
  serEx: 'SerEx',
  packing: 'Packing',
  category: 'Category',
  cess: 'Cess',
  gtype: 'Group type',
  subcat: 'Sub category',
  cuisine: 'Cuisine',
  menu: 'Menu',
  ingredients: 'Ingredients',
};
const TEXT_FIELDS = new Set(['shop', 'uom', 'taxType', 'category', 'gtype', 'subcat', 'cuisine', 'menu', 'ingredients']);
const TEXT_MAX = { category: 80, subcat: 80, menu: 80, ingredients: 1000 };

const itemFields = {
  icode: z.coerce
    .number({ error: (iss) => (iss.input == null || iss.input === '' ? 'Item code is required' : 'Item code must be a number') })
    .int('Item code must be a whole number')
    .positive('Item code must be a positive number'),
  name: z.string({ error: 'Name is required' }).trim().min(1, 'Name is required').max(120, 'Name must be at most 120 characters'),
  ...Object.fromEntries(
    Object.entries(ITEM_FIELDS).map(([field, label]) => {
      if (TEXT_FIELDS.has(field)) return [field, text(label, TEXT_MAX[field] ?? 50)];
      return [field, num(label)];
    }),
  ),
  // No default here: left out on create the database sets Active, and an import that has no
  // status column must not reset items someone marked Inactive.
  status: status.optional(),
};

export const createItemSchema = { body: z.object(itemFields).strict() };

export const updateItemSchema = {
  params: idParamSchema,
  body: z
    .object(itemFields)
    .partial()
    .strict()
    .refine((b) => Object.keys(b).length > 0, { message: 'Send at least one field to update' }),
};

export const listItemsSchema = {
  query: listQuerySchema.extend({
    shop: z.string().trim().max(50).optional(),
    category: z.string().trim().max(80).optional(),
    status: status.optional(),
    sortBy: z.enum(['icode', 'name', 'rate', 'createdAt']).default('icode'),
    sortOrder: z.enum(['asc', 'desc']).default('asc'),
  }),
};

export const getItemSchema = { params: idParamSchema };
export const deleteItemSchema = { params: idParamSchema };

export const IMPORT_BATCH_LIMIT = 100;

/**
 * Bulk import. Each row is checked with createItemSchema in the service, so one bad row
 * doesn't reject the batch; here we only check the envelope.
 *   { items: [{ row: 2, data: { ...item } }, ...] }
 */
export const importItemsSchema = {
  body: z
    .object({
      items: z
        .array(z.object({ row: z.number().int().positive(), data: z.record(z.string(), z.unknown()) }))
        .min(1, 'Send at least one item')
        .max(IMPORT_BATCH_LIMIT, `At most ${IMPORT_BATCH_LIMIT} items per request`),
    })
    .strict(),
};
