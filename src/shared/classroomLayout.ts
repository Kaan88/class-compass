/**
 * Classroom board layout (S14b, D-148). The lesson screen is tiled on a 12×12 snap grid: rows of
 * boxes (each row has a height in twelfths of the board, each box a width in twelfths of its row),
 * plus a dock of big buttons for the panels that are not shown as boxes. Tiling (instead of free x/y
 * placement) leaves no holes or overlaps and heals when a module is switched off: its box is dropped
 * and its neighbours take the space.
 *
 * - `BOX_CATALOGUE` lists every box the board knows. Module boxes use the module's dashboard slot key
 *   (`DashboardSlot.key`, test-enforced); core boxes start with `core.`.
 * - `layoutIssues()` validates a layout (shape, sums, minimum sizes, placements, 8 KB cap). The server
 *   refuses a layout with issues and never serves a stored one that has them.
 * - `effectiveLayout(stored | null, available)` is what the board shows: the stored layout (or the
 *   default) without the boxes that are not available in this class, plus newly available ones in
 *   their default place.
 *
 * Edit operations (move, resize, dock) are pure functions in `src/domain/classroomLayout.ts`.
 */
import { z } from 'zod';

export const LAYOUT_COLUMNS = 12;
export const LAYOUT_ROWS = 12;
export const MAX_LAYOUT_ROWS = 6;
export const MAX_BOXES_PER_ROW = 4;
/** A stored layout is at most this many bytes of JSON. */
export const MAX_LAYOUT_BYTES = 8192;

export const BOX_KEYS = ['core.timer', 'core.students', 'core.dock', 'routine', 'focus', 'counters', 'attendance', 'assistant', 'secret', 'groups', 'homework', 'achievements', 'lessonGoal', 'classPoints', 'classPointsBoard'] as const;
export type BoxKey = (typeof BOX_KEYS)[number];

export interface BoxSpec {
  key: BoxKey;
  /** Core boxes are always available; the others only while their dashboard slot is (module on). */
  core: boolean;
  /** May be a box in a row / may be a button in the dock. */
  row: boolean;
  dock: boolean;
  /** Where a newly available box goes. */
  defaultPlace: 'row' | 'dock';
  /** Must be in every layout. */
  required: boolean;
  /** The dock row: alone in the last row, full width, height 1; cannot be moved or resized. */
  fixed: boolean;
  /** Minimum width (columns) and height (rows of twelfths) as a box. */
  minW: number;
  minH: number;
  /**
   * S46 (D-245): the narrowest the board makes this box by itself (adding or moving boxes beside it, `ROW_SHAPES`
   * aside), when that is more than `minW`; the teacher may still resize it down to `minW`.
   */
  placeMinW?: number;
  /**
   * For a row box that is not in DEFAULT_LAYOUT (an opt-in module's box): the boxes it goes right after when
   * it becomes available, in order of preference (the first one that is in a row and has room), and its width
   * there. Without it, such a box gets a new row above the student grid (which costs the grid height).
   */
  nextTo?: readonly { key: BoxKey; w: number }[];
  /**
   * S46 (D-245): this box may give way. When a box added beside its partners (`nextTo`) finds no room in the
   * row this box shares with them, this box moves right after `after`, in that box's row, at its `placeMinW`
   * or, when that would make `after` narrower than `afterMinW`, at its `minW` (taking width from that row,
   * widest first, never `after` below `afterMinW`), and only if that row has the room; never into a new row.
   */
  movesTo?: { after: BoxKey; afterMinW?: number };
  /**
   * S38a (D-226): while this box is offered it stands in for that one (which is then not offered, see
   * the client's `dashboardSlotsFor`). A stored layout that docks the other box gets this one there.
   */
  takesPlaceOf?: BoxKey;
  /**
   * S45 (D-234): a box that is never a dock button. When the teacher takes it off the board it is parked: it
   * stays in the layout's `dock` list without being drawn, and the layout editor lists it there with
   * "Show as a box". (Every available box is always placed somewhere, so a box she removed is never added again.)
   */
  parked?: boolean;
}

const spec = (key: BoxKey, s: Partial<Omit<BoxSpec, 'key'>>): BoxSpec => ({ key, core: false, row: true, dock: true, defaultPlace: 'row', required: false, fixed: false, minW: 3, minH: 1, ...s });

export const BOX_CATALOGUE: Readonly<Record<BoxKey, BoxSpec>> = {
  'core.timer': spec('core.timer', { core: true, dock: false, minW: 3 }),
  'core.students': spec('core.students', { core: true, dock: false, required: true, minW: 6, minH: 3 }),
  'core.dock': spec('core.dock', { core: true, dock: false, required: true, fixed: true, minW: 12 }),
  routine: spec('routine', { minW: 5 }),
  focus: spec('focus', { minW: 3 }),
  /**
   * S46 (D-245): gives way to the timer row when today's goal and the Class Points box need the second row, where it
   * is 3 wide in a tall row (the timer keeps 4, also in a row the teacher resized: at 3 it stacks and the row grew
   * past its share, measured at 40 children). The board never makes it narrower than 4 by itself elsewhere (D-234:
   * 6 in a one-twelfth row).
   */
  counters: spec('counters', { minW: 3, placeMinW: 4, movesTo: { after: 'core.timer', afterMinW: 4 } }),
  attendance: spec('attendance', { row: false, defaultPlace: 'dock' }),
  assistant: spec('assistant', { defaultPlace: 'dock' }),
  secret: spec('secret', { defaultPlace: 'dock' }),
  groups: spec('groups', { defaultPlace: 'dock' }),
  homework: spec('homework', { defaultPlace: 'dock' }),
  achievements: spec('achievements', { defaultPlace: 'dock' }),
  /**
   * S25d (D-188): today's goal, in the second row right after today's focus when the class turns it on
   * (the counters give the width), so it never takes a row of height from the student grid.
   */
  lessonGoal: spec('lessonGoal', { minW: 3, nextTo: [{ key: 'focus', w: 4 }] }),
  /**
   * S38a (D-219, D-226): the Class Points give screen. In the dock it is the one "Points and achievements"
   * button; as a box it is that screen on the board, like every other panel. (Until S45 its box was a
   * strip with a Give button: see `migrateLayout`.)
   */
  classPoints: spec('classPoints', { defaultPlace: 'dock', minW: 4, takesPlaceOf: 'achievements' }),
  /**
   * S45 (D-234), S46 (D-245): the Class Points box the class reads (the last points given), separate from the
   * give button. On the board from the start (the owner, 2026-12-01), in the second row: after today's goal when
   * the class has one (focus 3, goal 6, box 3; the counters give way to the timer row, `movesTo`), else after the
   * counters (focus 3, counters 6, box 3: the width the counters need without wrapping), else after the focus.
   * No row changes height. Taken off by the teacher it is parked (`parked`).
   */
  classPointsBoard: spec('classPointsBoard', { minW: 3, parked: true, nextTo: [{ key: 'lessonGoal', w: 3 }, { key: 'counters', w: 3 }, { key: 'focus', w: 3 }] }),
};

export const isBoxKey = (k: string): k is BoxKey => (BOX_KEYS as readonly string[]).includes(k);

/**
 * S46 (D-245): the widths a row gets when boxes are added to it automatically and it then holds exactly
 * these boxes. Applied only while the row was at the widths the board gives by itself (the default board or
 * one of these shapes): a teacher's own widths are kept, and the widest box gives the room (D-234).
 */
export const ROW_SHAPES: readonly Readonly<Partial<Record<BoxKey, number>>>[] = [
  // Today's goal beside the focus (D-188).
  { focus: 3, lessonGoal: 4, counters: 5 },
  // The Class Points box beside the counters (D-234).
  { focus: 3, counters: 6, classPointsBoard: 3 },
  // Today's goal and the Class Points box together; the counters beside the timer (D-245).
  { focus: 3, lessonGoal: 6, classPointsBoard: 3 },
  { routine: 5, 'core.timer': 4, counters: 3 },
];

/** The narrowest the board makes a box by itself (`placeMinW`, else `minW`). */
const placeMin = (k: BoxKey) => BOX_CATALOGUE[k].placeMinW ?? BOX_CATALOGUE[k].minW;

/**
 * S46 review (D-245): `placeMin` for the boxes of one row. A box that gave way (`movesTo`) and stands in the row of its `after`
 * box is at its `minW` there (the counters 3 beside the timer), and that `after` box is never made narrower than `afterMinW`
 * (the timer keeps 4), whatever box the board adds to the row (the routine shown again beside timer and counters). `adding`
 * is the box about to go in, which counts as in the row already (the counters added to a teacher's row that holds the timer).
 */
function rowPlaceMin(row: LayoutRow, adding?: BoxKey): (k: BoxKey) => number {
  const keys = [...row.boxes.map((b) => b.key), ...(adding ? [adding] : [])];
  return (k) => {
    const move = BOX_CATALOGUE[k].movesTo;
    if (move && keys.includes(move.after)) return BOX_CATALOGUE[k].minW;
    const giver = keys.find((x) => BOX_CATALOGUE[x].movesTo?.after === k);
    return giver ? Math.max(placeMin(k), BOX_CATALOGUE[giver].movesTo!.afterMinW ?? 0) : placeMin(k);
  };
}

export const LayoutBox = z.object({ key: z.enum(BOX_KEYS), w: z.number().int().min(1).max(LAYOUT_COLUMNS) }).strict();
export const LayoutRow = z.object({ h: z.number().int().min(1).max(LAYOUT_ROWS), boxes: z.array(LayoutBox).min(1).max(MAX_BOXES_PER_ROW) }).strict();
/** Shape only; `layoutIssues` checks the sums, sizes and placements. */
export const ClassroomLayout = z
  .object({ version: z.literal(1), rows: z.array(LayoutRow).min(1).max(MAX_LAYOUT_ROWS), dock: z.array(z.enum(BOX_KEYS)).max(BOX_KEYS.length) })
  .strict();
export type ClassroomLayout = z.infer<typeof ClassroomLayout>;
export type LayoutRow = ClassroomLayout['rows'][number];

/**
 * The default board (D-148): the routine with every stage beside a big timer, today's focus and the
 * class counter, the full-width student grid, then the dock (Attendance, Assistant, Secret Students,
 * Groups, Homework, Achievements … End lesson).
 */
export const DEFAULT_LAYOUT: ClassroomLayout = {
  version: 1,
  rows: [
    { h: 3, boxes: [{ key: 'routine', w: 8 }, { key: 'core.timer', w: 4 }] },
    { h: 1, boxes: [{ key: 'focus', w: 4 }, { key: 'counters', w: 8 }] },
    { h: 7, boxes: [{ key: 'core.students', w: 12 }] },
    { h: 1, boxes: [{ key: 'core.dock', w: 12 }] },
  ],
  dock: ['attendance', 'assistant', 'secret', 'groups', 'homework', 'achievements'],
};

export const cloneLayout = (l: ClassroomLayout): ClassroomLayout => ({ version: 1, rows: l.rows.map((r) => ({ h: r.h, boxes: r.boxes.map((b) => ({ ...b })) })), dock: [...l.dock] });

const sum = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0);
const rowMinH = (r: LayoutRow) => Math.max(1, ...r.boxes.map((b) => BOX_CATALOGUE[b.key].minH));
const isDockRow = (r: LayoutRow) => r.boxes.some((b) => b.key === 'core.dock');

/** Every key placed in the layout (rows and dock). */
export const placedKeys = (l: ClassroomLayout): BoxKey[] => [...l.rows.flatMap((r) => r.boxes.map((b) => b.key)), ...l.dock];

/**
 * Problems with a layout (empty = valid). Codes, not prose: `SHAPE`, `TOO_LARGE`, `ROW_HEIGHTS`,
 * `ROW_WIDTHS:<row>`, `DUPLICATE:<key>`, `NOT_A_BOX:<key>`, `NOT_DOCKABLE:<key>`, `MIN_WIDTH:<key>`,
 * `MIN_HEIGHT:<key>`, `REQUIRED:<key>`, `DOCK_ROW`.
 */
export function layoutIssues(value: unknown): string[] {
  const parsed = ClassroomLayout.safeParse(value);
  if (!parsed.success) return ['SHAPE'];
  const l = parsed.data;
  const issues: string[] = [];
  if (JSON.stringify(l).length > MAX_LAYOUT_BYTES) issues.push('TOO_LARGE');
  if (sum(l.rows.map((r) => r.h)) !== LAYOUT_ROWS) issues.push('ROW_HEIGHTS');
  l.rows.forEach((r, i) => {
    if (sum(r.boxes.map((b) => b.w)) !== LAYOUT_COLUMNS) issues.push(`ROW_WIDTHS:${i}`);
    for (const b of r.boxes) {
      const s = BOX_CATALOGUE[b.key];
      if (!s.row) issues.push(`NOT_A_BOX:${b.key}`);
      if (b.w < s.minW) issues.push(`MIN_WIDTH:${b.key}`);
      if (r.h < s.minH) issues.push(`MIN_HEIGHT:${b.key}`);
    }
  });
  for (const k of l.dock) if (!BOX_CATALOGUE[k].dock) issues.push(`NOT_DOCKABLE:${k}`);
  const keys = placedKeys(l);
  for (const k of new Set(keys)) if (keys.filter((x) => x === k).length > 1) issues.push(`DUPLICATE:${k}`);
  for (const s of Object.values(BOX_CATALOGUE)) if (s.required && !keys.includes(s.key)) issues.push(`REQUIRED:${s.key}`);
  // The dock row is the last row, on its own, full width and one twelfth high.
  const last = l.rows[l.rows.length - 1];
  const dockRows = l.rows.filter(isDockRow);
  if (dockRows.length !== 1 || !last || !isDockRow(last) || last.boxes.length !== 1 || last.h !== 1) issues.push('DOCK_ROW');
  return issues;
}

export const isValidLayout = (value: unknown): value is ClassroomLayout => layoutIssues(value).length === 0;

/**
 * A layout stored before S45 (D-234) read as today's. Until then the key `classPoints` in a row was the
 * strip (the last change and a Give button); now the strip is the box `classPointsBoard` and `classPoints`
 * is the give screen. A layout that holds `classPoints` in a row and names `classPointsBoard` nowhere is
 * such an old one (a layout saved since S45 with Class Points on always places both): its box becomes
 * `classPointsBoard` in the same place with the same width and the give button goes to the end of the dock,
 * so the teacher keeps the box she placed and still has the button. Anything else is returned as it is
 * (the same object). Stored rows are not rewritten: every reader and the save path call this.
 */
export function migrateLayout(value: unknown): unknown {
  const parsed = ClassroomLayout.safeParse(value);
  if (!parsed.success) return value;
  const l = parsed.data;
  if (placedKeys(l).includes('classPointsBoard')) return value;
  // The give button is in the stored dock and the box nowhere: the teacher arranged her board herself (she docked the old strip, or placed
  // the give button), so the box is not added to it unasked; it waits parked in the dock list.
  if (l.dock.includes('classPoints')) return { ...l, dock: [...l.dock, 'classPointsBoard'] } satisfies ClassroomLayout;
  if (!l.rows.some((r) => r.boxes.some((b) => b.key === 'classPoints'))) return value;
  return {
    version: 1,
    rows: l.rows.map((r) => ({ h: r.h, boxes: r.boxes.map((b) => (b.key === 'classPoints' ? { key: 'classPointsBoard', w: b.w } : { ...b })) })),
    dock: l.dock.includes('classPoints') ? [...l.dock] : [...l.dock, 'classPoints'],
  } satisfies ClassroomLayout;
}

// ---------------------------------------------------------------- healing helpers (shared with the edit operations)
/** Index of the student grid's row (the row that gives and takes height first). */
export const studentsRowIndex = (l: ClassroomLayout) => l.rows.findIndex((r) => r.boxes.some((b) => b.key === 'core.students'));
/** Index of the dock row (always the last row of a valid layout). */
export const dockRowIndex = (l: ClassroomLayout) => l.rows.findIndex(isDockRow);

/** Height a row could give away without going below what its boxes need. */
export const rowSlack = (r: LayoutRow) => (isDockRow(r) ? 0 : r.h - rowMinH(r));

/**
 * Take `amount` twelfths of height from other rows (the student grid first, then the tallest), never
 * below their minimum. Returns false (and changes nothing) when there is not enough slack.
 */
export function takeHeight(l: ClassroomLayout, amount: number, except: number = -1): boolean {
  const donors = l.rows.map((r, i) => ({ i, slack: i === except ? 0 : rowSlack(r) }));
  if (sum(donors.map((d) => d.slack)) < amount) return false;
  const si = studentsRowIndex(l);
  let left = amount;
  while (left > 0) {
    const preferred = donors.find((d) => d.i === si && d.slack > 0) ?? [...donors].sort((a, b) => b.slack - a.slack || a.i - b.i)[0]!;
    preferred.slack -= 1;
    l.rows[preferred.i]!.h -= 1;
    left -= 1;
  }
  return true;
}

/** Give `amount` twelfths of height to the student grid (or, without one, to the first other row). */
function giveHeight(l: ClassroomLayout, amount: number) {
  const si = studentsRowIndex(l);
  const target = si >= 0 ? si : l.rows.findIndex((r) => !isDockRow(r));
  if (target >= 0) l.rows[target]!.h += amount;
}

/**
 * Take `amount` columns from the other boxes of a row (most spare width first), never below their
 * minimum widths. Returns false (and changes nothing) when there is not enough spare width.
 */
function takeWidth(row: LayoutRow, amount: number, exceptIndex: number, minOf: (k: BoxKey) => number = placeMin): boolean {
  const slack = row.boxes.map((b, i) => (i === exceptIndex ? 0 : Math.max(0, b.w - minOf(b.key))));
  if (sum(slack) < amount) return false;
  for (let left = amount; left > 0; left -= 1) {
    let best = -1;
    for (let i = 0; i < slack.length; i += 1) if (slack[i]! > 0 && (best < 0 || slack[i]! > slack[best]!)) best = i;
    slack[best]! -= 1;
    row.boxes[best]!.w -= 1;
  }
  return true;
}

/**
 * Remove a box from the rows in place: its width goes to its left neighbour (or the right one), and
 * an emptied row gives its height to the student grid. Returns whether the box was in a row.
 */
export function removeFromRows(l: ClassroomLayout, key: BoxKey): boolean {
  const ri = l.rows.findIndex((r) => r.boxes.some((b) => b.key === key));
  if (ri < 0) return false;
  const row = l.rows[ri]!;
  const bi = row.boxes.findIndex((b) => b.key === key);
  const [gone] = row.boxes.splice(bi, 1);
  if (row.boxes.length) {
    const heir = row.boxes[Math.max(0, bi - 1)]!;
    heir.w += gone!.w;
    return true;
  }
  l.rows.splice(ri, 1);
  giveHeight(l, row.h);
  return true;
}

/**
 * Put a box into row `ri` at `index` with (about) width `w`, taking width from the row's other boxes.
 * `minOf` is the narrowest the board makes each box here (default `placeMin`).
 * Returns false (and changes nothing) when the row is full, too low or has no room.
 */
export function insertIntoRow(l: ClassroomLayout, ri: number, index: number, key: BoxKey, w: number, minOf: (k: BoxKey) => number = placeMin): boolean {
  const row = l.rows[ri];
  const s = BOX_CATALOGUE[key];
  if (!row || isDockRow(row) || !s.row || row.boxes.length >= MAX_BOXES_PER_ROW || row.h < s.minH) return false;
  const room = LAYOUT_COLUMNS - sum(row.boxes.map((b) => Math.min(b.w, minOf(b.key))));
  if (room < minOf(key)) return false;
  const width = Math.max(minOf(key), Math.min(w, room));
  const at = Math.max(0, Math.min(index, row.boxes.length));
  row.boxes.splice(at, 0, { key, w: width });
  if (!takeWidth(row, width, at, minOf)) {
    row.boxes.splice(at, 1);
    return false;
  }
  return true;
}

/**
 * Put a box into a new full-width row at position `at` (before the dock row at the latest), taking its
 * height from the other rows. Returns false (and changes nothing) when there is no room.
 */
export function insertNewRow(l: ClassroomLayout, at: number, key: BoxKey, h: number = 1): boolean {
  const s = BOX_CATALOGUE[key];
  if (!s.row || l.rows.length >= MAX_LAYOUT_ROWS) return false;
  const di = dockRowIndex(l);
  const pos = Math.max(0, Math.min(at, di < 0 ? l.rows.length : di));
  for (let height = Math.max(h, s.minH); height >= s.minH; height -= 1) {
    const snapshot = l.rows.map((r) => r.h);
    if (takeHeight(l, height)) {
      l.rows.splice(pos, 0, { h: height, boxes: [{ key, w: LAYOUT_COLUMNS }] });
      return true;
    }
    snapshot.forEach((v, i) => (l.rows[i]!.h = v));
  }
  return false;
}

/**
 * Where the default layout puts a row box: its row's other boxes (partners), index and size. A box that
 * is not in the default layout goes right after its `near` box (one of its `nextTo` boxes), in that box's row.
 */
function defaultPlacement(key: BoxKey, near?: { key: BoxKey; w: number }) {
  const ri = DEFAULT_LAYOUT.rows.findIndex((r) => r.boxes.some((b) => b.key === key));
  if (ri < 0) {
    if (!near) return null;
    const nri = DEFAULT_LAYOUT.rows.findIndex((r) => r.boxes.some((b) => b.key === near.key));
    return { ri: nri, index: 1, w: near.w, h: nri >= 0 ? DEFAULT_LAYOUT.rows[nri]!.h : 1, partners: [near.key], after: near.key };
  }
  const row = DEFAULT_LAYOUT.rows[ri]!;
  const index = row.boxes.findIndex((b) => b.key === key);
  return { ri, index, w: row.boxes[index]!.w, h: row.h, partners: row.boxes.filter((b) => b.key !== key).map((b) => b.key), after: null };
}

/** The boxes whose `nextTo` names this box: they go right after it when they are added. */
const followersOf = (key: BoxKey) => BOX_KEYS.filter((k) => BOX_CATALOGUE[k].nextTo?.some((n) => n.key === key));

/**
 * S46 review (D-245): a box that gave way stands in the row of its `movesTo.after` box (the counters beside the timer). It is then
 * nobody's partner: a box added beside it would land in the timer row, not in the row it left.
 */
function gaveWay(l: ClassroomLayout, k: BoxKey): boolean {
  const move = BOX_CATALOGUE[k].movesTo;
  return !!move && l.rows.some((r) => r.boxes.some((b) => b.key === k) && r.boxes.some((b) => b.key === move.after));
}

/**
 * The places a box may be added beside in `l`, in order: its partners from the default layout, else its `nextTo` boxes. A partner
 * that gave way does not count (S46 review). A first box of a default row (today's focus) goes before the boxes that follow it
 * (`followers`, whose `nextTo` names it), and beside them when none of its partners is still in its row: before today's goal and
 * the Class Points box once the counters moved beside the timer. Any other box goes before its followers in its partners' row
 * (the counters between the focus and the Class Points box).
 */
function placements(l: ClassroomLayout, key: BoxKey) {
  const inDefault = DEFAULT_LAYOUT.rows.some((r) => r.boxes.some((b) => b.key === key));
  const all = inDefault ? [defaultPlacement(key)] : (BOX_CATALOGUE[key].nextTo ?? []).map((n) => defaultPlacement(key, n));
  const onBoard = (k: BoxKey) => l.rows.some((r) => r.boxes.some((b) => b.key === k));
  const followers = followersOf(key).filter(onBoard);
  return all
    .filter((c): c is NonNullable<typeof c> => c !== null)
    .map((c) => {
      const own = c.partners.filter((k) => onBoard(k) && !gaveWay(l, k));
      const byFollowers = inDefault && !own.length && followers.length > 0 && c.index === 0;
      return { ...c, partners: byFollowers ? followers : own, followers, byFollowers };
    });
}

type Widths = readonly { key: BoxKey; w: number }[];
const defaultWidth = (k: BoxKey) => DEFAULT_LAYOUT.rows.flatMap((r) => r.boxes).find((b) => b.key === k)?.w;
const shapeHolds = (boxes: Widths, shape: Partial<Record<BoxKey, number>>) => boxes.length === Object.keys(shape).length && boxes.every((b) => shape[b.key] !== undefined);
/**
 * One of the `ROW_SHAPES` with one box taken off the board the way `removeFromRows` does it (its width to its left neighbour, the
 * first box's to its right one): focus 3 | goal 6 | box 3 without the focus is goal 9 | box 3 (S46 review). Adding that box back
 * gives the shape again, so a round trip through the dock changes nothing.
 */
const shapeLessOne = (boxes: Widths, shape: Partial<Record<BoxKey, number>>) => {
  const keys = Object.keys(shape) as BoxKey[];
  if (boxes.length !== keys.length - 1) return false;
  return keys.some((gone, at) => {
    const rest = keys.filter((k) => k !== gone);
    const widths = rest.map((k) => shape[k]!);
    widths[Math.max(0, at - 1)]! += shape[gone]!;
    return boxes.every((b) => rest.includes(b.key) && widths[rest.indexOf(b.key)] === b.w);
  });
};
/** Widths the board gives a row by itself: every box at its default-board width, exactly one of the `ROW_SHAPES`, or one of them less a box. */
const automaticWidths = (boxes: Widths) =>
  boxes.every((b) => defaultWidth(b.key) === b.w) || ROW_SHAPES.some((s) => (shapeHolds(boxes, s) && boxes.every((b) => s[b.key] === b.w)) || shapeLessOne(boxes, s));

/** A row that held automatic widths `before` a box was added gets the `ROW_SHAPES` widths for its boxes now (a teacher's own widths are kept). */
function applyRowShape(row: LayoutRow, before: Widths) {
  if (!automaticWidths(before)) return;
  const shape = ROW_SHAPES.find((s) => shapeHolds(row.boxes, s) && row.boxes.every((b) => s[b.key]! >= BOX_CATALOGUE[b.key].minW));
  if (shape) for (const b of row.boxes) b.w = shape[b.key]!;
}

/**
 * Add a box to the rows: beside its partners from the default layout (or after the first of its `nextTo` boxes that is in a
 * row with room) when they are there, else (unless `onlyBesidePartners`) in a new row above the student grid, else in any
 * row with room. `beforeRows` are the rows to judge "automatic widths" by (the rows before a make-room step moved a box).
 * Returns false when it fits nowhere.
 */
export function addRowBox(l: ClassroomLayout, key: BoxKey, preferredH = 1, onlyBesidePartners = false, beforeRows: readonly LayoutRow[] = l.rows): boolean {
  const candidates = placements(l, key);
  const d = candidates[0];
  for (const c of candidates) {
    const ri = l.rows.findIndex((r) => r.boxes.some((b) => c.partners.includes(b.key)));
    if (ri < 0) continue;
    const row = l.rows[ri]!;
    // Same side of its partners as in the default layout (or right after its `nextTo` box), and before the boxes that follow it
    // (the counters back between the focus and the Class Points box, S46 review).
    const firstPartner = row.boxes.findIndex((b) => c.partners.includes(b.key) || (c.index === 0 && c.followers.includes(b.key)));
    const follower = row.boxes.findIndex((b, i) => i > firstPartner && c.followers.includes(b.key));
    const index = c.after ? row.boxes.findIndex((b) => b.key === c.after) + 1 : c.index === 0 ? firstPartner : follower >= 0 ? follower : row.boxes.length;
    const before = (beforeRows[ri] ?? row).boxes.map((b) => ({ key: b.key, w: b.w }));
    if (!insertIntoRow(l, ri, index, key, c.w, rowPlaceMin(row, key))) continue;
    applyRowShape(row, before);
    return true;
  }
  const si = studentsRowIndex(l);
  if (onlyBesidePartners) return false;
  if (insertNewRow(l, si >= 0 ? si : 0, key, d?.h ?? preferredH)) return true;
  for (let ri = 0; ri < l.rows.length; ri += 1) {
    const minOf = rowPlaceMin(l.rows[ri]!, key);
    if (insertIntoRow(l, ri, l.rows[ri]!.boxes.length, key, minOf(key), minOf)) return true;
  }
  return false;
}

/**
 * S46 (D-245): move a box that may give way right after `after`, in that box's row (false: changed nothing usable). It goes in
 * at its `placeMinW`, else at its `minW`, and never makes `after` narrower than `afterMinW` (a row the teacher resized too, where
 * `ROW_SHAPES` does not apply; an `after` box she already made narrower keeps her width).
 */
function moveAfter(l: ClassroomLayout, key: BoxKey, move: { after: BoxKey; afterMinW?: number }): boolean {
  const { after } = move;
  const rowOf = (k: BoxKey) => l.rows.findIndex((r) => r.boxes.some((b) => b.key === k));
  const from = rowOf(key);
  if (from < 0 || rowOf(after) < 0 || rowOf(after) === from) return false;
  removeFromRows(l, key);
  return insertAfter(l, key, move);
}

/**
 * S46 (D-245): put a box that is not in the rows right after its `movesTo.after` box (in that box's row) the way `moveAfter` does:
 * at its `placeMinW`, else at its `minW`, never making `after` narrower than `afterMinW`. "Show as a box" uses it before a new row,
 * so the counters docked from beside the timer come back there instead of taking a row of height from the student grid. Returns
 * false (and changes nothing) when the box has no `movesTo`, is in the rows already, or that row has no room.
 */
export function addAfterMovesTo(l: ClassroomLayout, key: BoxKey): boolean {
  const move = BOX_CATALOGUE[key].movesTo;
  if (!move || l.rows.some((r) => r.boxes.some((b) => b.key === key))) return false;
  return insertAfter(l, key, move);
}

function insertAfter(l: ClassroomLayout, key: BoxKey, move: { after: BoxKey; afterMinW?: number }): boolean {
  const { after } = move;
  const to = l.rows.findIndex((r) => r.boxes.some((b) => b.key === after));
  if (to < 0) return false;
  const row = l.rows[to]!;
  const before = row.boxes.map((b) => ({ key: b.key, w: b.w }));
  const index = row.boxes.findIndex((b) => b.key === after) + 1;
  for (const own of [placeMin(key), BOX_CATALOGUE[key].minW]) {
    const minOf = (k: BoxKey) => (k === key ? own : k === after ? Math.max(placeMin(k), move.afterMinW ?? 0) : placeMin(k));
    if (!insertIntoRow(l, to, index, key, own, minOf)) continue;
    applyRowShape(row, before);
    return true;
  }
  return false;
}

/**
 * S46 (D-245): add a box beside its partners without a new row. When the row of the first partner that is on the board has
 * no room, the boxes of that row that may give way (`movesTo`; never the partner itself) move first, on a copy that is kept
 * only when the box then fits. The same in whatever order the boxes become available. Returns false (and changes nothing)
 * when it does not fit.
 */
export function addBesidePartners(l: ClassroomLayout, key: BoxKey): boolean {
  if (addRowBox(l, key, 1, true)) return true;
  const first = placements(l, key).find((c) => l.rows.some((r) => r.boxes.some((b) => c.partners.includes(b.key))));
  if (!first) return false;
  const ri = l.rows.findIndex((r) => r.boxes.some((b) => first.partners.includes(b.key)));
  const movers = l.rows[ri]!.boxes.map((b) => b.key).filter((k) => BOX_CATALOGUE[k].movesTo && !first.partners.includes(k));
  if (!movers.length) return false;
  const c = cloneLayout(l);
  for (const m of movers) if (!moveAfter(c, m, BOX_CATALOGUE[m].movesTo!)) return false;
  // Moving a box out of a row it shares with a partner never removes or adds a row, so the row indices still match `l`.
  if (!addRowBox(c, key, 1, true, l.rows)) return false;
  l.rows = c.rows;
  l.dock = c.dock;
  return true;
}

/**
 * Swap the row box `old` for `key` where it stands (S38a, D-226). The new box keeps the width, widened to
 * its own minimum from the row's other boxes; when that does not fit, nothing changes (the old box is
 * then removed like any unavailable one and the new box is added in its default place).
 */
function takePlaceInRow(l: ClassroomLayout, old: BoxKey, key: BoxKey): boolean {
  const ri = l.rows.findIndex((r) => r.boxes.some((b) => b.key === old));
  if (ri < 0 || !BOX_CATALOGUE[key].row) return false;
  const row = l.rows[ri]!;
  const bi = row.boxes.findIndex((b) => b.key === old);
  const was = row.boxes[bi]!;
  const min = placeMin(key);
  if (row.h < BOX_CATALOGUE[key].minH) return false;
  row.boxes[bi] = { key, w: was.w };
  if (was.w < min) {
    const snapshot = row.boxes.map((b) => b.w);
    if (!takeWidth(row, min - was.w, bi, rowPlaceMin(row))) {
      row.boxes[bi] = was;
      snapshot.forEach((w, i) => (row.boxes[i]!.w = w));
      return false;
    }
    row.boxes[bi]!.w = min;
  }
  return true;
}

/** Keys that are available in a class: the core boxes plus the module boxes whose slot is on. */
export const availableBoxes = (moduleBoxes: Iterable<string>): Set<BoxKey> => {
  const out = new Set<BoxKey>(BOX_KEYS.filter((k) => BOX_CATALOGUE[k].core));
  for (const k of moduleBoxes) if (isBoxKey(k)) out.add(k);
  return out;
};

/**
 * What the board shows: the stored layout when it is valid (else the default), without the boxes that
 * are not available here (their width and height go to their neighbours) and with newly available
 * boxes added in their default place. The result is always valid.
 */
export function effectiveLayout(storedRaw: unknown, available: ReadonlySet<BoxKey>): ClassroomLayout {
  const stored = migrateLayout(storedRaw);
  const l = cloneLayout(isValidLayout(stored) ? stored : DEFAULT_LAYOUT);
  const isAvailable = (k: BoxKey) => BOX_CATALOGUE[k].core || available.has(k);
  // A box that stands in for another (D-226) takes its place, in the dock (the button does not move) or in
  // the row it was in (same index and width, widened to its own minimum from its neighbours).
  for (const k of BOX_KEYS) {
    const old = BOX_CATALOGUE[k].takesPlaceOf;
    if (!old || !isAvailable(k) || isAvailable(old) || placedKeys(l).includes(k)) continue;
    const at = l.dock.indexOf(old);
    if (at >= 0) l.dock[at] = k;
    else takePlaceInRow(l, old, k);
  }
  for (const k of placedKeys(l)) if (!isAvailable(k) && !l.dock.includes(k)) removeFromRows(l, k);
  l.dock = l.dock.filter(isAvailable);
  const placed = new Set(placedKeys(l));
  for (const k of BOX_KEYS) {
    if (!isAvailable(k) || placed.has(k)) continue;
    const s = BOX_CATALOGUE[k];
    if (s.defaultPlace === 'row') {
      // Beside its partners, the boxes that may give way moving first (D-245), so no row changes height.
      if (addBesidePartners(l, k)) continue;
      // Else right after its `movesTo` box (the counters beside the timer, D-245), before anything is parked or a row is added: the
      // counters switched on again under focus | goal | Class Points box go beside the timer and leave that row as it is (S46 review).
      if (addAfterMovesTo(l, k)) continue;
      if (!s.parked) {
        // The last resort before a new row: a parked-kind box (the Class Points box) in the rows is parked so this one fits
        // (Today's goal wins, D-188: the student grid keeps its height).
        const c = cloneLayout(l);
        const evicted = c.rows.flatMap((r) => r.boxes.map((b) => b.key)).filter((x) => BOX_CATALOGUE[x].parked);
        for (const x of evicted) {
          removeFromRows(c, x);
          c.dock.push(x);
        }
        if (evicted.length && addBesidePartners(c, k)) {
          l.rows = c.rows;
          l.dock = c.dock;
          continue;
        }
        if (addRowBox(l, k)) continue;
      }
      // A parked box never takes a row of height from the student grid (40 children must fit): no room beside its partners, it is parked.
    }
    if (s.dock) l.dock.push(k);
  }
  return l;
}

/**
 * The layout to STORE after the teacher edited what `effectiveLayout` showed. A box that stands in for another (D-226:
 * Class Points for Achievements) is a display substitution only: saving an unrelated edit must not turn it into the
 * teacher's own choice, or switching Class Points off later would leave her without the Achievements box where she
 * had it. `touched` are the boxes the teacher herself moved or resized (the editor records them as she edits; a box
 * another edit merely pushed along is not in it). A stand-in she did not touch goes back to the key the stored layout
 * had, wherever it ended up in the edited layout (found by key, never by its absolute dock index or row place, which an
 * unrelated edit may shift); in a row it gets the width the stored layout had when nothing in that row was touched, else
 * the width she sees. A stand-in she touched is kept as she placed it, and so is it whenever the swap back would not
 * make a valid layout (Astra review 2026-11-30, third pass 2026-11-30).
 */
export function storableLayout(edited: ClassroomLayout, storedRaw: unknown, shown: ClassroomLayout, available: ReadonlySet<BoxKey>, touched: ReadonlySet<BoxKey>): ClassroomLayout {
  const stored = migrateLayout(storedRaw);
  // What `effectiveLayout` started from: the stored layout, or the default board while nothing valid is stored.
  const base = isValidLayout(stored) ? stored : DEFAULT_LAYOUT;
  const isAvailable = (k: BoxKey) => BOX_CATALOGUE[k].core || available.has(k);
  const baseKeys = placedKeys(base);
  let out = edited;
  for (const k of BOX_KEYS) {
    const old = BOX_CATALOGUE[k].takesPlaceOf;
    // The substitution applies only when the stored layout has the old box but not the new one and the old one is not available here.
    if (!old || !isAvailable(k) || isAvailable(old) || baseKeys.includes(k) || !baseKeys.includes(old)) continue;
    if (touched.has(k) || (!findShown(shown, k) && !shown.dock.includes(k))) continue; // hers now (or never shown)
    const next = cloneLayout(out);
    const dockAt = next.dock.indexOf(k);
    if (dockAt >= 0) next.dock[dockAt] = old;
    else {
      const at = findShown(next, k);
      if (!at) continue;
      const row = next.rows[at.row]!;
      const keys = row.boxes.map((b) => b.key);
      const wanted = keys.map((x) => (x === k ? old : x));
      // The stored row with exactly these boxes keeps its widths when nobody in it was touched; otherwise she keeps the width she sees.
      const baseRow = keys.some((x) => touched.has(x)) ? undefined : base.rows.find((r) => r.boxes.length === wanted.length && r.boxes.every((b) => wanted.includes(b.key)));
      row.boxes = row.boxes.map((b) => {
        const key = b.key === k ? old : b.key;
        return { key, w: baseRow?.boxes.find((x) => x.key === key)?.w ?? b.w };
      });
    }
    if (isValidLayout(next)) out = next;
  }
  // A parked box the teacher took off the board is remembered while its module is off here: the edited layout was built from
  // what is available, so it has dropped the parked key; the stored one still holds it (also for "all my classes").
  const kept = base.dock.filter((k) => BOX_CATALOGUE[k].parked && !isAvailable(k) && !placedKeys(out).includes(k));
  if (kept.length) out = { ...cloneLayout(out), dock: [...out.dock, ...kept] };
  // A parked-kind box the board parked by itself (no room beside its partners, or the last resort for Today's goal, D-245) is not
  // stored as parked: she did not take it off. Saving an unrelated edit leaves it unplaced, so the board places it again where
  // there is room. A park she made (touched) or one already stored stays (S49, D-294).
  const autoParked = out.dock.filter((k) => BOX_CATALOGUE[k].parked && isAvailable(k) && !touched.has(k) && !base.dock.includes(k));
  if (autoParked.length) out = { ...cloneLayout(out), dock: out.dock.filter((k) => !autoParked.includes(k)) };
  return out;
}

function findShown(l: ClassroomLayout, key: BoxKey): { row: number; index: number } | null {
  for (let row = 0; row < l.rows.length; row += 1) {
    const index = l.rows[row]!.boxes.findIndex((b) => b.key === key);
    if (index >= 0) return { row, index };
  }
  return null;
}
