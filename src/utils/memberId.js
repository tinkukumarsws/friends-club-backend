/**
 * Member ID = first 3 letters of the name + last 4 digits of the mobile.
 *   "Deepak Joshi", "+91 98450 11223"  ->  "DEE1223"
 * If that's taken, a counter is added: "DEE1223-2", "DEE1223-3", ...
 */

const PREFIX_LENGTH = 3;
const DIGITS_LENGTH = 4;

/** The base id before any collision suffix. Pure function. */
export const buildMemberIdBase = (name, phone) => {
  const letters = String(name ?? '').toUpperCase().replace(/[^A-Z]/g, '');
  const prefix = letters.slice(0, PREFIX_LENGTH).padEnd(PREFIX_LENGTH, 'X');
  const digits = String(phone ?? '').replace(/\D/g, '');
  const suffix = digits.slice(-DIGITS_LENGTH).padStart(DIGITS_LENGTH, '0');
  return `${prefix}${suffix}`;
};

/**
 * A member id that's free right now. Pass the Prisma client (or a transaction).
 * The unique constraint on member_id is the final guard; callers retry on conflict.
 */
export const nextMemberId = async (db, name, phone) => {
  const base = buildMemberIdBase(name, phone);
  const taken = await db.member.findMany({
    where: { memberId: { startsWith: base } },
    select: { memberId: true },
  });
  const used = new Set(taken.map((m) => m.memberId));
  if (!used.has(base)) return base;

  let n = 2;
  while (used.has(`${base}-${n}`)) n += 1;
  return `${base}-${n}`;
};
