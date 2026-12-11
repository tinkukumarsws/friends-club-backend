/**
 * Best-match-first ordering for search results.
 *
 * rankBySearch(rows, search, rules) sorts rows so better matches come first; rows that match
 * equally keep their original order (the list's normal sort). Each rule is [field, kind]:
 *   'exact'  the field equals the search (case ignored)
 *   'prefix' the field starts with the search
 * A row's rank is the position of the first rule it meets; rows meeting none go last.
 *
 *   rankBySearch(members, '105', [['memberId', 'exact'], ['memberId', 'prefix'], ['mobile', 'exact']])
 */
export function rankBySearch(rows, search, rules) {
  const q = String(search ?? '').trim().toLowerCase();
  if (!q) return rows;

  const rankOf = (row) => {
    const index = rules.findIndex(([field, kind]) => {
      const value = String(row[field] ?? '').toLowerCase();
      if (!value) return false;
      return kind === 'exact' ? value === q : value.startsWith(q);
    });
    return index === -1 ? rules.length : index;
  };

  return rows
    .map((row, position) => ({ row, position, rank: rankOf(row) }))
    .sort((a, b) => a.rank - b.rank || a.position - b.position)
    .map((x) => x.row);
}
