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

/** The page a place shows: its number, what stands on it, what comes after it (round and round), and its turn. */
export interface PageTurn {
  index: number;
  ids: readonly string[];
  next: readonly string[];
  tick: number;
}
/**
 * The page to show now. `pages` holds the ids page by page, `last` what was shown before (null: nothing yet). When the
 * list has changed, the board stays with what it was showing: the page that holds most of it, the nearest one if two
 * hold as much. A turn goes on to the page of whoever came next, and so does a list in which nobody shown is left. A
 * page number alone would not do: with one name more there can be one page more, and the same number is then a page of
 * other names; in a busy break some would never be shown.
 */
export function turnPages(pages: ReadonlyArray<readonly string[]>, last: PageTurn | null, tick: number): PageTurn {
  if (pages.length === 0) return { index: 0, ids: [], next: [], tick };
  let index = 0;
  if (last) {
    const turns = Math.max(0, tick - last.tick);
    const pageOf = new Map(pages.flatMap((page, i) => page.map((id) => [id, i] as const)));
    const shown = new Set(last.ids);
    const kept = pages.map((page) => page.filter((id) => shown.has(id)).length);
    const most = Math.max(...kept);
    const follower = last.next.find((id) => pageOf.has(id));
    if (most > 0 && (turns === 0 || follower === undefined)) index = kept.flatMap((n, i) => (n === most ? [i] : [])).reduce((best, i) => (Math.abs(i - last.index) < Math.abs(best - last.index) ? i : best));
    else if (follower !== undefined) index = (pageOf.get(follower)! + Math.max(0, turns - 1)) % pages.length;
  }
  return { index, ids: pages[index]!, next: [...pages.slice(index + 1), ...pages.slice(0, index)].flat(), tick };
}

/** How the hall board stands: a wide screen, an upright one, or a phone held upright. */
export type BoardShape = 'wide' | 'portrait' | 'phone';
export const boardShape = (width: number, height: number): BoardShape => (width > height ? 'wide' : width < 660 ? 'phone' : 'portrait');

/** Names on one page of a shared place. `panel`: a shared first place has the large panel; places 2 and 3 keep their plate. */
export const namesPerPage = (shape: BoardShape, panel: boolean): number => (panel ? (shape === 'wide' ? 4 : 3) : shape === 'phone' ? 1 : 2);

/**
 * The class totals as pages of large tiles: at most two rows (three on an upright screen), fewer tiles in a row when
 * the class names are long. Names over 15 characters may take two or three lines (`wrap`), so there are fewer rows, and one
 * tile in a row on a phone. `columns` is the same on every page, so a tile keeps its size.
 */
export function classPages<T extends { name: string }>(classes: readonly T[], shape: BoardShape): { pages: T[][]; columns: number; rows: number; long: boolean; wrap: boolean } {
  const longest = Math.max(0, ...classes.map((c) => [...c.name].length));
  const wrap = longest > 15;
  const perRow = shape === 'wide' ? (longest <= 4 ? 8 : longest <= 7 ? 6 : 4) : longest <= 7 ? 3 : wrap && shape === 'phone' ? 1 : 2;
  const maxRows = shape === 'wide' ? (wrap ? 1 : 2) : shape === 'portrait' && !wrap ? 3 : 2;
  const pages = spreadPages(classes, perRow * maxRows);
  const largest = Math.max(1, ...pages.map((p) => p.length));
  const rows = Math.min(maxRows, Math.ceil(largest / perRow));
  return { pages, columns: Math.ceil(largest / rows), rows, long: longest > 4, wrap };
}
