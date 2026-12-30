/**
 * Pages of tied names on the hall board (D-365). A place shared by many students shows them a few at a time in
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

/** How the hall board stands: a wide screen, an upright one, or a phone held upright. */
export type BoardShape = 'wide' | 'portrait' | 'phone';
export const boardShape = (width: number, height: number): BoardShape => (width > height ? 'wide' : width < 660 ? 'phone' : 'portrait');

/** Names on one page of a shared place. `panel`: a shared first place has the large panel; places 2 and 3 keep their plate. */
export const namesPerPage = (shape: BoardShape, panel: boolean): number => (panel ? (shape === 'wide' ? 4 : 3) : shape === 'phone' ? 1 : 2);

/**
 * The class totals as pages of large tiles: at most two rows (three on an upright screen), fewer tiles in a row when
 * the class names are long. `columns` is the same on every page, so a tile keeps its size.
 */
export function classPages<T extends { name: string }>(classes: readonly T[], shape: BoardShape): { pages: T[][]; columns: number; rows: number; long: boolean } {
  const longest = Math.max(0, ...classes.map((c) => [...c.name].length));
  const perRow = shape !== 'wide' ? (longest <= 7 ? 3 : 2) : longest <= 4 ? 8 : longest <= 7 ? 6 : 4;
  const maxRows = shape === 'portrait' ? 3 : 2;
  const pages = spreadPages(classes, perRow * maxRows);
  const largest = Math.max(1, ...pages.map((p) => p.length));
  const rows = Math.min(maxRows, Math.ceil(largest / perRow));
  return { pages, columns: Math.ceil(largest / rows), rows, long: longest > 4 };
}
