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

/** The most a sheet may take of the screen's height beside a control: between 46 % and 70 %. */
export const sheetHeight = (target: number, view: number) => Math.round(Math.max(view * 0.46, Math.min(view - target - 40, view * 0.7)));

/** At the bottom edge (a phone, or no room beside the control); at the top edge when the bottom would cover the control. */
export function atEdge(target: Box, note: Size, view: Size, inset: number): Spot {
  const left = Math.max(inset, (view.width - note.width) / 2);
  const low = { left, top: view.height - note.height - inset };
  const high = { left, top: inset };
  const covers = (s: Spot) => overlaps({ ...s, width: note.width, height: note.height }, target);
  return covers(low) && !covers(high) ? high : low;
}
