import { z } from 'zod';
import { MemberPlan, MemberStatus } from '../generated/prisma/client.ts';
import { fields, idParamSchema, listQuerySchema } from './common.validation.js';

const plan = z.enum(MemberPlan, { error: `Plan must be one of: ${Object.values(MemberPlan).join(', ')}` });
const status = z.enum(MemberStatus, { error: `Status must be one of: ${Object.values(MemberStatus).join(', ')}` });

// No defaults here (Zod 4 applies defaults inside .partial()); added only for create.
const memberFields = {
  name: fields.name,
  email: fields.email,
  phone: fields.phone,
  plan,
  status,
};

export const listMembersSchema = {
  query: listQuerySchema.extend({
    plan: plan.optional(),
    status: status.optional(),
    sortBy: z.enum(['name', 'createdAt', 'plan', 'status']).default('createdAt'),
  }),
};

export const getMemberSchema = { params: idParamSchema };

export const createMemberSchema = {
  body: z.object({ ...memberFields, plan: plan.default('Basic'), status: status.default('Active') }).strict(),
};

export const updateMemberSchema = {
  params: idParamSchema,
  body: z
    .object(memberFields)
    .partial()
    .strict()
    .refine((b) => Object.keys(b).length > 0, { message: 'Send at least one field to update' }),
};

export const deleteMemberSchema = { params: idParamSchema };
