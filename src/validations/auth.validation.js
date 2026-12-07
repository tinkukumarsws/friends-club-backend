import { z } from 'zod';
import { fields } from './common.validation.js';

/**
 * POST /auth/login
 * Accepts { identifier } or { email } or { username } plus password, and
 * normalizes to { identifier, password } for the passport local strategy.
 */
export const loginSchema = {
  body: z
    .object({
      identifier: z.string().trim().optional(),
      email: z.string().trim().optional(),
      username: z.string().trim().optional(),
      password: z.string({ error: 'Password is required' }).min(1, 'Password is required'),
    })
    .refine((b) => b.identifier || b.email || b.username, {
      message: 'Email or username is required',
      path: ['identifier'],
    })
    .transform((b) => ({ identifier: b.identifier || b.email || b.username, password: b.password })),
};

/** PATCH /auth/me — a user updating their own profile (role / status not allowed here). */
export const updateProfileSchema = {
  body: z
    .object({
      name: fields.name,
      email: fields.optionalEmail,
      mobile: fields.optionalMobile,
    })
    .partial()
    .strict()
    .refine((b) => Object.keys(b).length > 0, { message: 'Send at least one field to update' }),
};

/** PATCH /auth/change-password */
export const changePasswordSchema = {
  body: z
    .object({
      currentPassword: z.string({ error: 'Current password is required' }).min(1, 'Current password is required'),
      newPassword: fields.password,
    })
    .refine((b) => b.currentPassword !== b.newPassword, {
      message: 'New password must be different from the current one',
      path: ['newPassword'],
    }),
};
