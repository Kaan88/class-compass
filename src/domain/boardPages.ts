/**
 * Pages of tied names on the hall board (D-362). A place shared by many students shows them a few at a time in
 * large letters instead of all at once in tiny ones. Pure: no clock and no I/O.
 */

/**
 * Splits `items` into as few pages of at most `perPage` as possible, in order and as evenly as possible: the page
 * sizes differ by one at most, so the last page never holds one lonely name while the others are full.
 */
export function spreadPages<T>(items: readonly T[], perPage: number): T[][] {
  if (items.length === 0) return [];
  const count = Math.ceil(items.length / Math.max(1, Math.floor(perPage)));
  const base = Math.floor(items.length / count);
  const larger = items.length % count;
  const pages: T[][] = [];
  let from = 0;
  for (let i = 0; i < count; i++) {
    const to = from + base + (i < larger ? 1 : 0);
    pages.push(items.slice(from, to));
    from = to;
  }
  return pages;
}

/** The page a place shows at `tick`: places with fewer pages start again while a longer one goes on. */
export const pageAt = (tick: number, pages: number): number => (pages <= 1 ? 0 : ((tick % pages) + pages) % pages);
