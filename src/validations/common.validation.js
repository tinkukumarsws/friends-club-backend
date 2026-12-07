import { z } from 'zod';

/** Reusable field rules shared by all validation schemas. */

// '' from HTML forms becomes null, so optional fields can be cleared.
const emptyToNull = (value) => (typeof value === 'string' && value.trim() === '' ? null : value);

export const fields = {
  // Auto-increment ids arrive as strings in the URL ("/users/12"), so coerce.
  id: z.coerce.number({ error: 'Invalid id' }).int('Invalid id').positive('Invalid id'),

  name: z
    .string({ error: 'Name is required' })
    .trim()
    .min(2, 'Name must be at least 2 characters')
    .max(80, 'Name must be at most 80 characters'),

  /** Required, lower-cased email. */
  email: z.string({ error: 'Email is required' }).trim().toLowerCase().pipe(z.email('Enter a valid email address')),

  /** Optional email; '' or null clears it. */
  optionalEmail: z.preprocess(
    emptyToNull,
    z.string().trim().toLowerCase().pipe(z.email('Enter a valid email address')).nullable().optional(),
  ),

  /** Optional Indian 10-digit mobile; '' or null clears it. */
  optionalMobile: z.preprocess(
    emptyToNull,
    z
      .string()
      .trim()
      .regex(/^[6-9]\d{9}$/, 'Enter a valid 10 digit mobile number')
      .nullable()
      .optional(),
  ),

  phone: z
    .string({ error: 'Phone is required' })
    .trim()
    .regex(/^\+?[\d\s-]{7,15}$/, 'Enter a valid phone number'),

  password: z
    .string({ error: 'Password is required' })
    .min(8, 'Password must be at least 8 characters')
    .max(72, 'Password must be at most 72 characters') // bcrypt limit
    .regex(/[A-Za-z]/, 'Password must contain a letter')
    .regex(/\d/, 'Password must contain a number'),
};

/** `:id` route param. */
export const idParamSchema = z.object({ id: fields.id });

/** Standard list query: ?page=1&limit=10&search=abc&sortOrder=desc */
export const listQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(10),
  search: z.string().trim().max(100).optional(),
  sortOrder: z.enum(['asc', 'desc']).default('desc'),
});
