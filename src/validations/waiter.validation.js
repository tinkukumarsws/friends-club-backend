import { z } from 'zod';
import { WaiterStatus } from '../generated/prisma/client.ts';
import { idParamSchema, listQuerySchema } from './common.validation.js';
import { WAITER_POSTS, normalizeWaiterPost } from '../constants/waiterPosts.js';

const status = z.enum(WaiterStatus, { error: `Status must be one of: ${Object.values(WaiterStatus).join(', ')}` });

// '' from HTML forms becomes null, so optional fields can be cleared.
const emptyToNull = (value) => (typeof value === 'string' && value.trim() === '' ? null : value);

const waiterFields = {
  // Numbers are accepted too (e.g. 105 from a spreadsheet) and stored as text.
  waiterNo: z.preprocess(
    (v) => (typeof v === 'number' ? String(v) : v),
    z
      .string({ error: 'Waiter No is required' })
      .trim()
      .min(1, 'Waiter No is required')
      .max(20, 'Waiter No must be at most 20 characters')
      .regex(/^[A-Za-z0-9/_-]+$/, 'Waiter No can only have letters, digits, -, _ and /'),
  ),
  name: z.string({ error: 'Name is required' }).trim().min(1, 'Name is required').max(80, 'Name must be at most 80 characters'),
  // One of the fixed posts (case and old spellings like "STEWORD" are accepted).
  post: z.preprocess(
    (v) => {
      const value = emptyToNull(v);
      return typeof value === 'string' ? normalizeWaiterPost(value) : value;
    },
    z
      .enum(WAITER_POSTS, { error: `Post must be one of: ${WAITER_POSTS.join(', ')}` })
      .nullable()
      .optional(),
  ),
  // No default here: left out on create the database sets Active, and an import without a
  // status column must not reset waiters someone marked Inactive.
  status: status.optional(),
};

export const createWaiterSchema = { body: z.object(waiterFields).strict() };

export const updateWaiterSchema = {
  params: idParamSchema,
  body: z
    .object(waiterFields)
    .partial()
    .strict()
    .refine((b) => Object.keys(b).length > 0, { message: 'Send at least one field to update' }),
};

export const listWaitersSchema = {
  query: listQuerySchema.extend({
    post: z.string().trim().max(50).optional(),
    status: status.optional(),
    sortBy: z.enum(['waiterNo', 'name', 'createdAt']).default('waiterNo'),
    sortOrder: z.enum(['asc', 'desc']).default('asc'),
  }),
};

export const getWaiterSchema = { params: idParamSchema };
export const deleteWaiterSchema = { params: idParamSchema };

export const IMPORT_BATCH_LIMIT = 100;

/**
 * Bulk import. Each row is checked with createWaiterSchema in the service, so one bad row
 * doesn't reject the batch; here we only check the envelope.
 *   { waiters: [{ row: 2, data: { ...waiter } }, ...] }
 */
export const importWaitersSchema = {
  body: z
    .object({
      waiters: z
        .array(z.object({ row: z.number().int().positive(), data: z.record(z.string(), z.unknown()) }))
        .min(1, 'Send at least one waiter')
        .max(IMPORT_BATCH_LIMIT, `At most ${IMPORT_BATCH_LIMIT} waiters per request`),
    })
    .strict(),
};
