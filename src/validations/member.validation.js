import { z } from 'zod';
import { NamePrefix, MemberType, MemberStatus } from '../generated/prisma/client.ts';
import { fields, idParamSchema, listQuerySchema } from './common.validation.js';

// '' from HTML forms becomes null, so optional fields can be cleared.
const emptyToNull = (value) => (typeof value === 'string' && value.trim() === '' ? null : value);
const optional = (schema) => z.preprocess(emptyToNull, schema.nullable().optional());

const enumOf = (values, label) =>
  z.enum(values, { error: `${label} must be one of: ${Object.values(values).join(', ')}` });

/** "YYYY-MM-DD" -> Date at UTC midnight (columns are @db.Date). */
const isoDate = (label, { allowFuture = false } = {}) =>
  z.iso
    .date({ error: `${label} must be a valid date (YYYY-MM-DD)` })
    .transform((value) => new Date(`${value}T00:00:00.000Z`))
    .refine((date) => allowFuture || date <= new Date(), `${label} can't be in the future`);

const personName = (label, max = 50) =>
  z
    .string({ error: `${label} is required` })
    .trim()
    .min(1, `${label} is required`)
    .max(max, `${label} must be at most ${max} characters`);

const mobile = z
  .string({ error: 'Mobile is required' })
  .trim()
  .regex(/^[6-9]\d{9}$/, 'Enter a valid 10 digit mobile number');

// Landlines: digits with optional +, spaces, dashes or STD-code brackets.
const telephone = (label) => optional(z.string().trim().regex(/^\+?[\d\s()-]{6,20}$/, `Enter a valid ${label}`));
const pincode = optional(z.string().trim().regex(/^\d{6}$/, 'Pincode must be 6 digits'));
const address = optional(z.string().trim().max(200, 'Address must be at most 200 characters'));
const city = optional(z.string().trim().max(80, 'City must be at most 80 characters'));

const panNo = optional(
  z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{5}\d{4}[A-Z]$/, 'Enter a valid PAN (e.g. ABCDE1234F)'),
);

const dependent = z
  .object({
    name: personName('Dependent name', 80),
    dob: optional(isoDate('Dependent date of birth')),
  })
  .strict();

const SPOUSE_FIELDS = ['spousePrefix', 'spouseName', 'spouseDob', 'marriageDate', 'spouseMobile', 'spouseEmail'];

// No defaults here (Zod 4 applies defaults inside .partial() too); create adds them.
const memberFields = {
  // Personal
  prefix: enumOf(NamePrefix, 'Prefix'),
  firstName: personName('First name'),
  lastName: personName('Last name'),
  dob: optional(isoDate('Date of birth')),
  mobile,
  email: fields.optionalEmail,

  // Spouse
  hasSpouse: z.boolean(),
  spousePrefix: optional(enumOf(NamePrefix, 'Spouse prefix')),
  spouseName: optional(personName('Spouse name', 80)),
  spouseDob: optional(isoDate('Spouse date of birth')),
  marriageDate: optional(isoDate('Marriage date')),
  spouseMobile: fields.optionalMobile,
  spouseEmail: fields.optionalEmail,

  // Dependents (children). When sent, replaces the whole list.
  dependents: z.array(dependent).max(20, 'At most 20 dependents'),

  // Residential address
  resAddress1: address,
  resAddress2: address,
  resCity: city,
  resPincode: pincode,

  // Billing address
  billAddress1: address,
  billAddress2: address,
  billCity: city,
  billPincode: pincode,

  // Member info
  resTel1: telephone('residence telephone'),
  resTel2: telephone('residence telephone'),
  officeTel1: telephone('office telephone'),
  joinDate: isoDate('Join date', { allowFuture: true }),
  memberType: enumOf(MemberType, 'Member type'),
  panNo,
  email2: fields.optionalEmail,
  status: enumOf(MemberStatus, 'Status'),
};

/** No spouse -> wipe spouse details. With a spouse -> spouse name is required. */
const applySpouseRules = (body, ctx, missingName) => {
  if (body.hasSpouse === false) {
    for (const key of SPOUSE_FIELDS) body[key] = null;
  } else if (body.hasSpouse === true && missingName(body)) {
    ctx.addIssue({ code: 'custom', path: ['spouseName'], message: 'Spouse name is required' });
  }
  return body;
};

export const listMembersSchema = {
  query: listQuerySchema.extend({
    memberType: enumOf(MemberType, 'Member type').optional(),
    status: enumOf(MemberStatus, 'Status').optional(),
    sortBy: z.enum(['memberId', 'firstName', 'joinDate', 'createdAt']).default('createdAt'),
  }),
};

export const getMemberSchema = { params: idParamSchema };

export const createMemberSchema = {
  body: z
    .object({
      ...memberFields,
      hasSpouse: memberFields.hasSpouse.default(false),
      dependents: memberFields.dependents.default([]),
      status: memberFields.status.default('Active'),
    })
    .strict()
    .transform((body, ctx) => applySpouseRules(body, ctx, (b) => !b.spouseName)),
};

export const updateMemberSchema = {
  params: idParamSchema,
  body: z
    .object(memberFields)
    .partial()
    .strict()
    .refine((b) => Object.keys(b).length > 0, { message: 'Send at least one field to update' })
    // The stored spouse name may already exist, so only an explicit clear is rejected here;
    // the service checks the stored value when hasSpouse is turned on without a name.
    .transform((body, ctx) => applySpouseRules(body, ctx, (b) => b.spouseName === null)),
};

export const deleteMemberSchema = { params: idParamSchema };
