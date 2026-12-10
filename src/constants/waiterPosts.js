/**
 * The posts a waiter can have (w_post). The app shows exactly these in the Post dropdown,
 * and the API accepts only these. To add a post, add it here.
 */
export const WAITER_POSTS = Object.freeze([
  'BARTENDER',
  'CAPTAIN',
  'CAPT.TRENY',
  'CASHIER',
  'COHOMA',
  'HC',
  'HOME DELIVERY',
  'NIRULA WAITER',
  'PICKUP',
  'STEWARD',
  'TRAINEE STEWARD',
  'TRENY STEWARD',
  'WAITER',
  'WAITER TRAINEE',
]);

/** Spellings found in the old sheet, mapped to the post they mean. */
export const WAITER_POST_ALIASES = Object.freeze({
  'BAR TENDER': 'BARTENDER',
  STEWORD: 'STEWARD',
  STERWERD: 'STEWARD',
  STEWERD: 'STEWARD',
  'TRAINEE STEWERD': 'TRAINEE STEWARD',
});

/** "  steword " -> "STEWARD"; a value that isn't a post comes back upper-cased (and fails validation). */
export const normalizeWaiterPost = (value) => {
  const key = String(value).trim().toUpperCase().replace(/\s+/g, ' ');
  return WAITER_POST_ALIASES[key] ?? key;
};
