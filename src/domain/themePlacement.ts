/**
 * Where a picture theme may put decoration (S56c, D-326, D-327; THM-8): pure geometry over the measured
 * boxes of everything that carries text or a control (`data-cc-solid`). Nothing here reads the page; the
 * client measures (`client/themes/placement.ts`) and draws. All numbers are CSS pixels of one region (the
 * screen, or a preview's box) whose top left corner is 0,0.
 */

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface Size {
  w: number;
  h: number;
}

export const intersects = (a: Rect, b: Rect): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const grow = (r: Rect, by: number): Rect => ({ x: r.x - by, y: r.y - by, w: r.w + 2 * by, h: r.h + 2 * by });

/** Small deterministic random numbers (mulberry32): the same screen gets the same burst. */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------- the top band
/**
 * The least free gap between two boxes of the bar that gets a band. The rule is "240 px of gap", raised to
 * the lowest round value that keeps the bar plain on the 1536 px classroom display: with every quote of the day in
 * a class like "3-A English" the widest gap there is 334 px (Explorer, whose borders are 1 px; D-326; a three-letter
 * subject leaves 30 px more). The picture in it is then 316 px wide, fades included.
 */
export const BAND_MIN_GAP = 340;
/** The picture fades in and out over this width at each end, inside the gap. */
export const BAND_FADE = 48;
/** Kept clear between the band and a text or control box. */
export const BAND_CLEAR = 12;

/**
 * The band's place: the widest stretch of the top bar that no text or control box touches, or null when it is
 * narrower than `BAND_MIN_GAP`. `boxes` are the horizontal extents of the boxes, in any order; a bar that
 * wraps onto more lines counts them all, so the band never runs over a second line either.
 */
export function bandGap(barWidth: number, boxes: ReadonlyArray<{ left: number; right: number }>): { left: number; width: number } | null {
  const sorted = boxes.filter((b) => b.right > b.left).sort((a, b) => a.left - b.left);
  let best = { from: 0, to: 0 };
  let at = 0;
  for (const b of [...sorted, { left: barWidth, right: barWidth }]) {
    const end = Math.min(b.left, barWidth);
    if (end - at > best.to - best.from) best = { from: at, to: end };
    at = Math.max(at, b.right);
  }
  if (best.to - best.from < BAND_MIN_GAP) return null;
  // The bar's own ends need no distance: the fade is enough there.
  const left = best.from > 0 ? best.from + BAND_CLEAR : 0;
  return { left, width: (best.to < barWidth ? best.to - BAND_CLEAR : barWidth) - left };
}

// ---------------------------------------------------------------- the celebration
export const GRID = 8;
/** The mascot is drawn at the largest of these sizes that fits; below the last one there is no free spot. */
export const MASCOT_MAX = 260;
export const MASCOT_MIN = 140;
const MASCOT_STEP = 20;
/** Room the mascot's own motion needs (hop, sway, wobble; `shared/themePackage/motion.ts`), as parts of its size. */
export interface MascotRoom { top: number; side: number; bottom: number }
export const MASCOT_ROOM = { top: 0.12, side: 0.05, bottom: 0.04 } as const;
export const BEAT_ROOMS = {
  doubleJump: { ...MASCOT_ROOM, top: 0.22 },
  dance: { ...MASCOT_ROOM, side: 0.19 },
  wiggle: { ...MASCOT_ROOM, side: 0.17 },
} as const satisfies Record<string, MascotRoom>;
export const BEAT_AMPLITUDES = [1, 0.85, 0.7, 0.55, 0.4, 0.35] as const;
export function scaleMascotRoom(room: MascotRoom, amplitude: number): MascotRoom {
  return { top: room.top * amplitude, side: room.side * amplitude, bottom: room.bottom * amplitude };
}
/** No larger beat can fit if the smallest cannot. Preserve the old hop's space before using a moment. */
export function pickBeatPlace<T>(fit: (room: MascotRoom) => T | null, room?: MascotRoom): { placed: T; amplitude: number; hop?: true } | null {
  if (!room) {
    const placed = fit(MASCOT_ROOM);
    return placed ? { placed, amplitude: 1 } : null;
  }
  const smallest = BEAT_AMPLITUDES.at(-1)!;
  const first = scaleMascotRoom(room, smallest);
  const compact = fit(first);
  if (!compact) {
    if (first.top <= MASCOT_ROOM.top && first.side <= MASCOT_ROOM.side && first.bottom <= MASCOT_ROOM.bottom) return null;
    const placed = fit(MASCOT_ROOM);
    return placed ? { placed, amplitude: 1, hop: true } : null;
  }
  for (const amplitude of BEAT_AMPLITUDES.slice(0, -1)) {
    const placed = fit(scaleMascotRoom(room, amplitude));
    if (placed) return { placed, amplitude };
  }
  return { placed: compact, amplitude: smallest };
}

export const mascotSideMargin = (size: number, side: boolean, room: MascotRoom) => side ? size * room.side : 0;
/** Between the mascot and its banner. */
export const GROUP_GAP = 12;
/** Kept clear around every solid box (along the region's edge it is one grid cell). */
export const SOLID_CLEAR = 6;

export interface Placement {
  /** Mascot (with room for its motion) and banner together, inside `area`. */
  group: Rect;
  /** Mascot size, or 0 when the theme draws none at this level: the banner stands alone. */
  mascot: number;
  /** Banner beside the mascot, for a wide low space; otherwise under it. */
  side: boolean;
  /** The free rectangle that was chosen, already `SOLID_CLEAR` away from every box. */
  area: Rect;
}

/** The largest mascot and layout that fit a free space of `w`×`h`, or null. */
function fitGroup(w: number, h: number, banner: Size, mascot: boolean, room: MascotRoom): { w: number; h: number; mascot: number; side: boolean } | null {
  if (!mascot) return banner.w <= w && banner.h <= h ? { ...banner, mascot: 0, side: false } : null;
  for (let m = MASCOT_MAX; m >= MASCOT_MIN; m -= MASCOT_STEP) {
    const mw = Math.ceil(m * (1 + 2 * room.side));
    const mh = Math.ceil(m * (1 + room.top + room.bottom));
    const under = { w: Math.max(mw, banner.w), h: mh + GROUP_GAP + banner.h };
    if (under.w <= w && under.h <= h) return { ...under, mascot: m, side: false };
    const beside = { w: mw + GROUP_GAP + banner.w, h: Math.max(mh, banner.h) };
    if (beside.w <= w && beside.h <= h) return { ...beside, mascot: m, side: true };
  }
  return null;
}

/**
 * The largest free rectangle (by area) that holds the mascot at 140 px or more with its banner, on an 8 px
 * grid; of equally large ones the most central. Null: no such space, so the celebration is the short moment
 * over the whole screen instead. Every maximal free rectangle is looked at once (a histogram per grid row),
 * so the largest is never missed for a nearer, smaller one.
 */
export function findFreeSpot(input: { region: Size; solids: readonly Rect[]; banner: Size; mascot: boolean; mascotRoom?: MascotRoom }): Placement | null {
  const { region, solids, banner, mascot, mascotRoom = MASCOT_ROOM } = input;
  const cols = Math.floor(region.w / GRID);
  const rows = Math.floor(region.h / GRID);
  if (cols < 1 || rows < 1) return null;
  const blocked = new Uint8Array(rows * cols);
  for (let x = 0; x < cols; x++) blocked[x] = blocked[(rows - 1) * cols + x] = 1;
  for (let y = 0; y < rows; y++) blocked[y * cols] = blocked[y * cols + cols - 1] = 1;
  for (const s of solids) {
    const r = grow(s, SOLID_CLEAR);
    const x0 = Math.max(0, Math.floor(r.x / GRID));
    const x1 = Math.min(cols, Math.ceil((r.x + r.w) / GRID));
    const y1 = Math.min(rows, Math.ceil((r.y + r.h) / GRID));
    for (let y = Math.max(0, Math.floor(r.y / GRID)); y < y1; y++) if (x1 > x0) blocked.fill(1, y * cols + x0, y * cols + x1);
  }
  const found: { best: (Rect & { off: number }) | null } = { best: null };
  const consider = (cx: number, cy: number, cw: number, ch: number) => {
    const w = cw * GRID;
    const h = ch * GRID;
    const x = cx * GRID;
    const y = cy * GRID;
    const best = found.best;
    if (best && w * h < best.w * best.h) return;
    const off = Math.hypot(x + w / 2 - region.w / 2, y + h / 2 - region.h / 2);
    if (best && w * h === best.w * best.h && off >= best.off) return;
    if (fitGroup(w, h, banner, mascot, mascotRoom)) found.best = { x, y, w, h, off };
  };
  // Free cells above and including this row, per column; the stack gives each maximal rectangle ending here.
  const height = new Int32Array(cols + 1);
  const stack: number[] = [];
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) height[x] = blocked[y * cols + x] ? 0 : height[x]! + 1;
    stack.length = 0;
    for (let x = 0; x <= cols; x++) {
      while (stack.length && height[stack[stack.length - 1]!]! >= height[x]!) {
        const h = height[stack.pop()!]!;
        const left = stack.length ? stack[stack.length - 1]! + 1 : 0;
        if (h > 0) consider(left, y - h + 1, x - left, h);
      }
      stack.push(x);
    }
  }
  if (!found.best) return null;
  const { x, y, w, h } = found.best;
  const g = fitGroup(w, h, banner, mascot, mascotRoom)!;
  return { group: { x: Math.round(x + (w - g.w) / 2), y: Math.round(y + (h - g.h) / 2), w: g.w, h: g.h }, mascot: g.mascot, side: g.side, area: { x, y, w, h } };
}

// ---------------------------------------------------------------- the words
/**
 * Celebration words are never written smaller than this (CSS px). The largest size that fits is always taken,
 * so only a whole class's names on a small phone get here; on the classroom display they stay far above it.
 */
export const WORDS_MIN_FONT = 12;
const FONT_STEP = 0.9;
/** Kept clear between the moment's words or mascot and the edge of the screen. */
export const MOMENT_EDGE = 12;
/** With less height left than this the moment has no mascot: the words come first. */
export const MOMENT_MASCOT_MIN = 96;

/** How to write the words, and the box they then fill. `broken`: a word does not fit on a line of its own. */
export interface WordsStyle {
  font: number;
  maxWidth: number;
}
export type MeasureWords = (style: WordsStyle) => Size & { broken: boolean };

/** Font sizes to try, from `font` down in steps of a tenth, ending exactly at `min`. */
export function fontSteps(font: number, min: number): number[] {
  const out: number[] = [];
  for (let f = font; f > min; f *= FONT_STEP) out.push(Math.round(f * 10) / 10);
  return [...out, Math.min(font, min)];
}

/**
 * The moment's words and mascot in a region: the words whole, inside the region and at the largest font that
 * allows it (wider lines before smaller letters); the mascot gets the height that is left, or is left out.
 */
export function fitMoment(input: { region: Size; font: number; lineWidth: number; measure: MeasureWords; mascot: boolean; mascotRoom?: MascotRoom }): WordsStyle & { mascot: number } {
  const { region, font, lineWidth, measure, mascot, mascotRoom = MASCOT_ROOM } = input;
  const room = { w: Math.max(1, region.w - 2 * MOMENT_EDGE), h: region.h - 2 * MOMENT_EDGE };
  const mascotFor = (words: number) => {
    const size = Math.floor(Math.min(MASCOT_MAX, region.w * 0.6, region.h * 0.45, (room.h - GROUP_GAP - words) / (1 + mascotRoom.top + mascotRoom.bottom), room.w / (1 + 2 * mascotRoom.side)));
    return mascot && size >= MOMENT_MASCOT_MIN ? size : 0;
  };
  const widths = [...new Set([Math.min(lineWidth, room.w), room.w])];
  for (const f of fontSteps(font, Math.min(font, WORDS_MIN_FONT))) {
    const fits = widths.flatMap((maxWidth) => {
      const box = measure({ font: f, maxWidth });
      return !box.broken && box.w <= room.w && box.h <= room.h ? [{ font: f, maxWidth, mascot: mascotFor(box.h) }] : [];
    });
    if (fits.length) return fits.reduce((a, b) => (b.mascot > a.mascot ? b : a));
  }
  // One endless word: it breaks inside, at the smallest size.
  return { font: Math.min(font, WORDS_MIN_FONT), maxWidth: room.w, mascot: 0 };
}

/**
 * A free place for the words and the mascot: as short lines first, then longer ones, then a little smaller
 * (never below `minFont`, so that a placed celebration stays easy to read from the back). Null: the moment.
 */
export function fitPlace(input: { region: Size; solids: readonly Rect[]; font: number; minFont: number; lineWidths: readonly number[]; measure: MeasureWords; mascot: boolean; mascotRoom?: MascotRoom }): (WordsStyle & { place: Placement }) | null {
  const { region, solids, font, minFont, lineWidths, measure, mascot, mascotRoom } = input;
  const widths = [...new Set(lineWidths.map((w) => Math.min(w, region.w - 2 * GRID)))].filter((w) => w > 0);
  for (const f of fontSteps(font, minFont))
    for (const maxWidth of widths) {
      const box = measure({ font: f, maxWidth });
      const place = box.broken ? null : findFreeSpot({ region, solids, banner: { w: box.w, h: box.h }, mascot, mascotRoom });
      if (place) return { font: f, maxWidth, place };
    }
  return null;
}

/** The spots that still touch none of these boxes (a dialog opened, the page scrolled). */
export function freeSpots<T extends BurstSpot>(spots: readonly T[], solids: readonly Rect[]): readonly T[] {
  const free = spots.filter((s) => !solids.some((b) => intersects(grow({ x: s.x, y: s.y, w: s.size, h: s.size }, BURST_CLEAR), b)));
  return free.length === spots.length ? spots : free;
}
export interface BurstSpot {
  x: number;
  y: number;
  size: number;
}
const BURST_SIZES = [44, 54, 64] as const;
/** Kept clear around a sprite: what its pop (a little larger, a few pixels up) can reach. */
export const BURST_CLEAR = 10;

/** Up to `count` spots for celebration sprites, none touching a blocked box, the region's edge or another. */
export function burstSpots(input: { region: Size; blocked: readonly Rect[]; count: number; seed: number }): BurstSpot[] {
  const { region, blocked, count, seed } = input;
  const rnd = seededRandom(seed);
  const out: BurstSpot[] = [];
  for (let i = 0; i < 600 && out.length < count; i++) {
    const size = BURST_SIZES[Math.floor(rnd() * BURST_SIZES.length)]!;
    const x = Math.round(rnd() * (region.w - size));
    const y = Math.round(rnd() * (region.h - size));
    const room = grow({ x, y, w: size, h: size }, BURST_CLEAR);
    if (room.x < 0 || room.y < 0 || room.x + room.w > region.w || room.y + room.h > region.h) continue;
    if (blocked.some((b) => intersects(room, b)) || out.some((o) => intersects(room, { x: o.x, y: o.y, w: o.size, h: o.size }))) continue;
    out.push({ x, y, size });
  }
  return out;
}

// ---------------------------------------------------------------- ambient
/** Minimum clearance between an ambient picture’s full motion envelope and a solid box. */
export const SPRITE_CLEAR = 28;
/** Whether a drifting sprite is far enough from every box to be shown (whole, never a slice between two boxes). */
export const spriteIsClear = (sprite: Rect, solids: readonly Rect[]): boolean => !solids.some((s) => intersects(grow(sprite, SPRITE_CLEAR), s));

/**
 * The region without the solid boxes, as rectangles that never overlap (they may touch). The ambient layer
 * is clipped to them, so a drifting sprite passes behind a box also where the box itself is see-through (a
 * heading on the page). Edges are whole pixels, rounded so that a box is never cut into.
 */
export function freeRects(region: Size, solids: readonly Rect[]): Rect[] {
  const W = Math.round(region.w);
  const H = Math.round(region.h);
  const boxes = solids
    .map((s) => ({ l: Math.max(0, Math.floor(s.x)), t: Math.max(0, Math.floor(s.y)), r: Math.min(W, Math.ceil(s.x + s.w)), b: Math.min(H, Math.ceil(s.y + s.h)) }))
    .filter((s) => s.r > s.l && s.b > s.t);
  const ys = [...new Set([0, H, ...boxes.flatMap((s) => [s.t, s.b])])].sort((a, b) => a - b);
  const out: Rect[] = [];
  // Rectangles that reach the current band, by their horizontal extent: the next band makes them taller.
  let open = new Map<string, Rect>();
  for (let i = 0; i + 1 < ys.length; i++) {
    const top = ys[i]!;
    const bottom = ys[i + 1]!;
    const next = new Map<string, Rect>();
    const free = (l: number, r: number) => {
      if (r <= l) return;
      const key = `${l}:${r}`;
      const above = open.get(key);
      const rect = above ?? { x: l, y: top, w: r - l, h: 0 };
      rect.h = bottom - rect.y;
      if (!above) out.push(rect);
      next.set(key, rect);
    };
    let at = 0;
    for (const s of boxes.filter((b) => b.t < bottom && b.b > top).sort((a, b) => a.l - b.l)) {
      free(at, s.l);
      at = Math.max(at, s.r);
    }
    free(at, W);
    open = next;
  }
  return out;
}
