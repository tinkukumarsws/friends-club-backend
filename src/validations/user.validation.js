import { z } from 'zod';
import { Role, Module } from '../generated/prisma/client.ts';
import { fields, idParamSchema, listQuerySchema } from './common.validation.js';

const username = z
  .string({ error: 'User name is required' })
  .trim()
  .min(3, 'User name must be at least 3 characters')
  .max(30, 'User name must be at most 30 characters')
  .regex(/^[a-zA-Z0-9._]+$/, 'Only letters, numbers, dot and underscore');

const userType = z.enum(Role, { error: `User type must be one of: ${Object.values(Role).join(', ')}` });

/** One module's access. create / update / delete imply view. */
const permission = z
  .object({
    module: z.enum(Module, { error: `Module must be one of: ${Object.values(Module).join(', ')}` }),
    canView: z.boolean().default(false),
    canCreate: z.boolean().default(false),
    canUpdate: z.boolean().default(false),
    canDelete: z.boolean().default(false),
  })
  .strict()
  .transform((p) => ({ ...p, canView: p.canView || p.canCreate || p.canUpdate || p.canDelete }));

/** Full set of a user's permissions; replaces the existing set when sent. One entry per module. */
const permissions = z
  .array(permission)
  .max(Object.keys(Module).length)
  .refine((list) => new Set(list.map((p) => p.module)).size === list.length, {
    message: 'Each module can appear only once',
  });

// No defaults here: in Zod 4 defaults also fire inside .partial(), which would
// silently overwrite fields on update. Defaults are added only for create.
const userFields = {
  name: fields.name,
  username,
  email: fields.optionalEmail,
  mobile: fields.optionalMobile,
  password: fields.password,
  userType,
  isActive: z.boolean(),
  permissions,
};

export const listUsersSchema = {
  query: listQuerySchema.extend({
    userType: userType.optional(),
    sortBy: z.enum(['name', 'username', 'createdAt']).default('createdAt'),
  }),
};

export const getUserSchema = { params: idParamSchema };

export const createUserSchema = {
  body: z
    .object({
      ...userFields,
      userType: userType.default('EMP'),
      isActive: z.boolean().default(true),
      permissions: permissions.default([]),
    })
    .strict(),
};

export const updateUserSchema = {
  params: idParamSchema,
  // Every field optional; password only changes when sent. Unknown fields rejected.
  body: z
    .object(userFields)
    .partial()
    .strict()
    .refine((b) => Object.keys(b).length > 0, { message: 'Send at least one field to update' }),
};

export const deleteUserSchema = { params: idParamSchema };

/**
 * One row of a users import, matched by user name. Permissions aren't imported (set them on the
 * Users screen). Password is required only for a new user; blank keeps an existing one's.
 */
export const importUserSchema = z
  .object({
    username,
    name: fields.name.optional(),
    email: fields.optionalEmail,
    mobile: fields.optionalMobile,
    password: fields.password.optional(),
    userType: userType.optional(),
    isActive: z.boolean().optional(),
  })
  .strict();

export const importUsersSchema = {
  body: z
    .object({
      users: z
        .array(z.object({ row: z.number().int().positive(), data: z.record(z.string(), z.unknown()) }))
        .min(1, 'Send at least one user')
        .max(100, 'At most 100 users per request'),
    })
    .strict(),
};
