/**
 * Where the tour's note goes (D-359), in viewport pixels: beside its control, never over it. Pure, so the
 * rules are tested without a browser.
 */
export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}
export interface Size {
  width: number;
  height: number;
}
export interface Spot {
  left: number;
  top: number;
}

/** Between the control and the note: the ring (14 px) and a little air. */
export const GAP = 18;
const EDGE = 12;

const clamp = (v: number, size: number, room: number) => Math.max(EDGE, Math.min(v, room - size - EDGE));

export const overlaps = (a: Box, b: Box) => a.left < b.left + b.width && b.left < a.left + a.width && a.top < b.top + b.height && b.top < a.top + a.height;

/** Under the control, above it, or at its side: the first place with room for the whole note; null = nowhere. */
export function besideTarget(target: Box, note: Size, view: Size): Spot | null {
  const bottom = target.top + target.height;
  const right = target.left + target.width;
  if (bottom <= 0 || target.top >= view.height || note.height + 2 * EDGE > view.height) return null;
  const left = clamp(target.left, note.width, view.width);
  if (bottom + GAP + note.height <= view.height - EDGE) return { left, top: Math.max(EDGE, bottom + GAP) };
  if (target.top - GAP - note.height >= EDGE) return { left, top: Math.min(target.top - GAP, view.height - EDGE) - note.height };
  const top = clamp(target.top, note.height, view.height);
  if (right + GAP + note.width <= view.width - EDGE) return { left: right + GAP, top };
  if (target.left - GAP - note.width >= EDGE) return { left: target.left - GAP - note.width, top };
  return null;
}

/** Air above a control that is brought to the top of its free space: the ring and a little more. */
export const AIR = 10;

/** How many pixels of the control's height a person cannot see: off the screen, or under the note. */
export function hiddenOf(target: Box, note: Box, view: Size): number {
  const top = Math.max(target.top, 0);
  const bottom = Math.min(target.top + target.height, view.height);
  const beside = note.left >= target.left + target.width || target.left >= note.left + note.width;
  const under = beside ? 0 : Math.max(0, Math.min(bottom, note.top + note.height) - Math.max(top, note.top));
  return target.height - Math.max(0, bottom - top) + under;
}

/**
 * The most the note may take of the screen's height: what the control leaves free, but never less than its
 * title and three lines of its words (`least`), and never more than 70 % of the screen.
 */
export const noteHeight = (target: number, least: number, view: number) => Math.round(Math.min(view * 0.7, Math.max(view - target - 32, least)));

/** The room at the wider side of the control, for a note that fits neither under nor above it (a phone turned round). */
export const sideRoom = (target: Box, view: Size) => Math.max(target.left, view.width - target.left - target.width) - GAP - EDGE;

/** At the bottom edge (a phone, or no room beside the control); at the top edge when that hides less of the control. */
export function atEdge(target: Box, note: Size, view: Size, inset: number): Spot {
  const { width, height } = note; // read one by one: a DOMRect cannot be spread
  const left = Math.max(inset, (view.width - width) / 2);
  const low = { left, top: view.height - height - inset };
  const high = { left, top: inset };
  // A control taller than the room beside the note: both edges hide about as much, and its top part is what a person knows it by.
  const tall = target.height > view.height - height - 2 * inset && target.top >= 0;
  return hiddenOf(target, { ...high, width, height }, view) + (tall ? height / 2 : 0) < hiddenOf(target, { ...low, width, height }, view) ? high : low;
}

/**
 * Where the control's top should stand so that the note leaves it free: in the middle of the space above a
 * note at the bottom (`low`), or below a note at the top. A control taller than that space shows its top part.
 */
export function wantedTop(target: number, note: number, view: number, low: boolean): number {
  const free = view - note - 8;
  return (low ? 0 : note + 8) + Math.max(AIR, (free - target) / 2);
}
