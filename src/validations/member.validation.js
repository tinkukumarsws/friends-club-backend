import { z } from 'zod';
import { NamePrefix, MemberType, MemberStatus, Gender } from '../generated/prisma/client.ts';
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

// Older records use 0 for "no mobile": '', null, 0 or "000" are all saved as null.
const zeroToNull = (value) => (/^\s*0*\s*$/.test(String(value ?? '')) ? null : value);
const mobile = z.preprocess(
  zeroToNull,
  z
    .string()
    .trim()
    .regex(/^[6-9]\d{9}$/, 'Enter a valid 10 digit mobile number')
    .nullable()
    .optional(),
);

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

// Aadhaar: 12 digits, can't start with 0 or 1. Spaces / dashes are allowed in input and stripped.
const aadhaarNo = optional(
  z
    .string()
    .transform((value) => value.replace(/[\s-]/g, ''))
    .pipe(z.string().regex(/^[2-9]\d{11}$/, 'Enter a valid 12 digit Aadhaar number')),
);

const dependent = z
  .object({
    name: personName('Dependent name', 80),
    dob: optional(isoDate('Dependent date of birth')),
    mobile,
  })
  .strict();

/**
 * Optional sections switched on by a flag (hasSpouse, hasNominee). Each needs a name when on,
 * and has all its fields cleared when off.
 */
export const TOGGLE_SECTIONS = [
  {
    flag: 'hasSpouse',
    nameField: 'spouseName',
    label: 'Spouse name',
    fields: ['spousePrefix', 'spouseName', 'spouseDob', 'marriageDate', 'spouseMobile', 'spouseEmail'],
  },
  {
    flag: 'hasNominee',
    nameField: 'nomineeName',
    label: 'Nominee name',
    fields: ['nomineePrefix', 'nomineeName', 'nomineeDob', 'nomineeMobile', 'nomineeEmail'],
  },
];

// No defaults here (Zod 4 applies defaults inside .partial() too); create adds them.
const memberFields = {
  // Personal
  prefix: optional(enumOf(NamePrefix, 'Prefix')),
  firstName: personName('First name'),
  lastName: optional(personName('Last name')),
  dob: optional(isoDate('Date of birth')),
  mobile,
  email: fields.optionalEmail,

  // Spouse
  hasSpouse: z.boolean(),
  spousePrefix: optional(enumOf(NamePrefix, 'Spouse prefix')),
  spouseName: optional(personName('Spouse name', 80)),
  spouseDob: optional(isoDate('Spouse date of birth')),
  marriageDate: optional(isoDate('Marriage date')),
  spouseMobile: mobile,
  spouseEmail: fields.optionalEmail,

  // Nominee
  hasNominee: z.boolean(),
  nomineePrefix: optional(enumOf(NamePrefix, 'Nominee prefix')),
  nomineeName: optional(personName('Nominee name', 80)),
  nomineeDob: optional(isoDate('Nominee date of birth')),
  nomineeMobile: mobile,
  nomineeEmail: fields.optionalEmail,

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
  officeTel2: telephone('office telephone'),
  fax: telephone('fax number'),
  sex: optional(enumOf(Gender, 'Sex')),
  aadhaarNo,
  joinDate: isoDate('Join date', { allowFuture: true }),
  memberType: optional(enumOf(MemberType, 'Member type')),
  panNo,
  email2: fields.optionalEmail,
  status: enumOf(MemberStatus, 'Status'),
};

/** Section off -> wipe its details. Section on -> its name is required. */
const applyToggleRules = (body, ctx, missingName) => {
  for (const { flag, nameField, label, fields: sectionFields } of TOGGLE_SECTIONS) {
    if (body[flag] === false) {
      for (const key of sectionFields) body[key] = null;
    } else if (body[flag] === true && missingName(body, nameField)) {
      ctx.addIssue({ code: 'custom', path: [nameField], message: `${label} is required` });
    }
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
      // Optional: an existing member code (e.g. PCODE from the old register). Left out, one is generated.
      // Only on create: the member id is permanent, so update doesn't accept it.
      memberId: optional(
        z
          .string()
          .trim()
          .max(30, 'Member ID must be at most 30 characters')
          .regex(/^[A-Za-z0-9/_-]+$/, 'Member ID can only have letters, digits, -, _ and /'),
      ),
      hasSpouse: memberFields.hasSpouse.default(false),
      hasNominee: memberFields.hasNominee.default(false),
      dependents: memberFields.dependents.default([]),
      status: memberFields.status.default('Active'),
    })
    .strict()
    .transform((body, ctx) => applyToggleRules(body, ctx, (b, nameField) => !b[nameField])),
};

export const updateMemberSchema = {
  params: idParamSchema,
  body: z
    .object(memberFields)
    .partial()
    .strict()
    .refine((b) => Object.keys(b).length > 0, { message: 'Send at least one field to update' })
    // The stored name may already exist, so only an explicit clear is rejected here;
    // the service checks the stored value when a section is turned on without a name.
    .transform((body, ctx) => applyToggleRules(body, ctx, (b, nameField) => b[nameField] === null)),
};

export const deleteMemberSchema = { params: idParamSchema };

/** Most rows one import request may carry; the client sends a big file in batches. */
export const IMPORT_BATCH_LIMIT = 100;

/**
 * Bulk import. Each row is checked with createMemberSchema in the service, so one bad row
 * doesn't reject the batch; here we only check the envelope.
 *   { members: [{ row: 2, data: { ...member } }, ...] }
 */
export const importMembersSchema = {
  body: z
    .object({
      members: z
        .array(
          z.object({
            row: z.number().int().positive(),
            data: z.record(z.string(), z.unknown()),
          }),
        )
        .min(1, 'Send at least one member')
        .max(IMPORT_BATCH_LIMIT, `At most ${IMPORT_BATCH_LIMIT} members per request`),
    })
    .strict(),
};
