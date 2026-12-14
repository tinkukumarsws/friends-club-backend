/**
 * Payment, kept in transaction.CASH as in the old data. The first one is the default.
 * Add more codes here if the old system used others.
 */
export const PAYMENT_MODES = Object.freeze([
  Object.freeze({ value: 'CR', label: 'Credit (member account)' }),
  Object.freeze({ value: 'CA', label: 'Cash' }),
]);

export const PAYMENT_MODE_CODES = PAYMENT_MODES.map((m) => m.value);
