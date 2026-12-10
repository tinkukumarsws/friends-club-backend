/** Fixed dropdown values for KOTs, taken from the old system's data. Add new ones here. */

/** Invoice series (INVS). */
export const INVOICE_SERIES = Object.freeze(['AC', 'AT', 'BR', 'CS', 'F1', 'HD']);

/** Kitchens / counters a KOT goes to. */
export const KITCHENS = Object.freeze([
  'BAR',
  'CHINESE',
  'COHOMA',
  'CONTINENTAL',
  'GUEST',
  'IGLUIZZA',
  'INDIAN',
  'SINDIAN',
  'SPORTS',
  'SUSHI',
  'TANDOOR',
]);

/** "  bar " -> "BAR", so case and spaces don't matter. */
export const normalizeCode = (value) => (typeof value === 'string' ? value.trim().toUpperCase() : value);
