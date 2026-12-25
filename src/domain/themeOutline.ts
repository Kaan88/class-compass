/**
 * Outline geometry of the engine-drawn frames (S56b, D-324). Pure: numbers in, an SVG path out. One
 * outline per big box and per dialog, from its size, the theme's radius and an edge preset. The same
 * outline is the clip of the surface, the shadow, the border stroke and, moved inward, the trim, so they
 * cannot disagree. Only the TOP edge is shaped; the sides and the bottom are straight.
 *
 * The straight run between the two top corner arcs has the same start and length at every inset (an arc
 * shrinks by exactly the inset), so the waves, teeth and lobes stand at the same places on every stroke.
 *
 * Only types come from `shared/themePackage/frame.ts`: that file carries the zod schema, and dialogs (so
 * this file too) are in the student page's bundle.
 */
import type { OutlineCornerAccent, OutlineEdge, OutlineTrim, ThemeOutline } from '../shared/themePackage/frame.ts';

/** The most the top edge may move, px (`OUTLINE_LIMITS.amp.max`, test-enforced). */
export const MAX_EDGE_AMP = 5;
/**
 * Boxes lower than this (px) are shallow: their edge moves by `ampSmall` instead of `amp`. The board's
 * second row (the class counter, about 76 px at 1536×703) keeps the full edge, as in the mockups; a row
 * with one line of text gets the small one.
 */
export const SMALL_BOX_HEIGHT = 64;
/** The length of one motif along the top edge, px (a whole number of them always fits). */
const WAVE = 70;
const TOOTH = 7;
const LOBE = 19;

/** The most the edge may move for a radius: 5 px, and at most half the radius, so it never reaches the trim. */
export const maxAmp = (radius: number): number => Math.max(0, Math.min(MAX_EDGE_AMP, radius / 2));

/** The amplitude of a theme's edge on a box of this height. */
export function edgeAmp(o: Pick<ThemeOutline, 'edge' | 'amp' | 'ampSmall' | 'radius'>, height: number): number {
  if (o.edge === 'straight') return 0;
  return Math.min(maxAmp(o.radius), height < SMALL_BOX_HEIGHT ? o.ampSmall : o.amp);
}

/** A fixed pseudo-random number 0..1 for tooth `i` (the same teeth on every render and at every inset). */
function tooth(i: number): number {
  let t = (i * 2654435761) >>> 0;
  t ^= t >>> 15;
  t = Math.imul(t, 2246822519) >>> 0;
  t ^= t >>> 13;
  return (t >>> 0) / 4294967296;
}

/** How many icing lobes stand on a top edge of this length: about one every 19 px, at least two. */
export const lobeCount = (length: number): number => Math.max(2, Math.round(length / LOBE));

/** The radius of a lobe's arc: chord = one lobe, height = the amplitude. */
const lobeRadius = (lobe: number, amp: number): number => (lobe * lobe * 0.25 + amp * amp) / (2 * amp);

/**
 * How far the top edge dips at `t` (0..1) along a run of `length` px: 0 on the outline, at most `amp`, and
 * always 0 at both ends, so the edge meets the corner arcs. The wave and the teeth fade in over the first
 * and last fifth; the scallop needs no fade, because it starts and ends on the crown of a lobe.
 */
export function profile(edge: OutlineEdge, amp: number, t: number, length: number): number {
  if (edge === 'straight' || amp <= 0) return 0;
  if (edge === 'scallop') {
    const n = lobeCount(length);
    const lobe = length / n;
    const r = lobeRadius(lobe, amp);
    const fromCrown = Math.abs(t * n - Math.round(t * n)) * lobe;
    return r - Math.sqrt(Math.max(0, r * r - fromCrown * fromCrown));
  }
  const fade = Math.min(1, 5 * Math.min(t, 1 - t));
  if (edge === 'softWave') {
    const n = Math.max(1, Math.round(length / WAVE));
    return amp * fade * (1 - Math.cos(2 * Math.PI * n * t)) * 0.5;
  }
  const at = t * Math.max(4, Math.round(length / TOOTH));
  const i = Math.floor(at);
  const f = at - i;
  const a = tooth(i + 1);
  return amp * fade * (a + (tooth(i + 2) - a) * f * f * (3 - 2 * f));
}

export interface OutlineShape {
  w: number;
  h: number;
  radius: number;
  edge: OutlineEdge;
  /** The wanted amplitude (`edgeAmp`); clamped to `maxAmp(radius)` here too. */
  amp: number;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

/** The top edge from the left corner arc to the right one, as path commands (`y0` = the outline's top). */
function topEdge(s: OutlineShape, radius: number, inset: number): string {
  const length = Math.max(0, s.w - 2 * radius);
  const amp = Math.min(s.amp, maxAmp(s.radius));
  // Where the arcs of this inset end: `radius`, or the inset itself once it is larger than the radius.
  const from = Math.max(radius, inset);
  const to = s.w - from;
  const end = `L${r2(to)} ${r2(inset)}`;
  if (s.edge === 'straight' || amp <= 0 || length <= 0) return end;
  if (s.edge === 'scallop') {
    const n = lobeCount(length);
    const lobe = length / n;
    const r = r2(lobeRadius(lobe, amp));
    // From the crown of the first (half) lobe over n cusps to the crown of the last one; one arc per lobe.
    let d = '';
    for (let k = 0; k < n; k++) {
      const x = radius + (k + 0.5) * lobe;
      if (x > from && x < to) d += `A${r} ${r} 0 0 1 ${r2(x)} ${r2(inset + amp)}`;
    }
    return `${d}A${r} ${r} 0 0 1 ${r2(to)} ${r2(inset)}`;
  }
  const steps = Math.max(8, Math.round(length / (s.edge === 'softWave' ? 4 : 2)));
  let d = '';
  for (let i = 1; i < steps; i++) {
    const x = radius + (length * i) / steps;
    if (x > from && x < to) d += `L${r2(x)} ${r2(inset + profile(s.edge, amp, i / steps, length))}`;
  }
  return d + end;
}

/**
 * The closed outline of a `w`×`h` box moved inward by `inset` px, clockwise from the end of the left side.
 * Empty when nothing is left of the box.
 */
export function outlinePath(s: OutlineShape, inset = 0): string {
  const x1 = s.w - inset;
  const y1 = s.h - inset;
  if (!(x1 > inset && y1 > inset)) return '';
  const radius = Math.max(0, Math.min(s.radius, s.w / 2, s.h / 2));
  const r = Math.max(0, radius - inset);
  const arc = (x: number, y: number) => (r > 0 ? `A${r2(r)} ${r2(r)} 0 0 1 ${r2(x)} ${r2(y)}` : '');
  return [
    `M${r2(inset)} ${r2(inset + r)}`,
    arc(inset + r, inset),
    topEdge(s, radius, inset),
    arc(x1, inset + r),
    `L${r2(x1)} ${r2(y1 - r)}`,
    arc(x1 - r, y1),
    `L${r2(inset + r)} ${r2(y1)}`,
    arc(inset, y1 - r),
    'Z',
  ].join('');
}

/** Dash pattern and line cap of each trim (`candyStripe` is a full line painted with a striped pattern). */
export const DASH: Readonly<Record<OutlineTrim, { dash?: string; cap: 'butt' | 'round' }>> = {
  none: { cap: 'butt' },
  solid: { cap: 'butt' },
  dashed: { dash: '7 5', cap: 'butt' },
  stitched: { dash: '4 3', cap: 'butt' },
  dotted: { dash: '0.1 5', cap: 'round' },
  candyStripe: { cap: 'butt' },
};

/** The middle of a top corner arc, on the outline: where the corner accent is centred. */
export function cornerPoint(w: number, radius: number, side: 'left' | 'right'): { x: number; y: number } {
  const d = radius * (1 - Math.SQRT1_2);
  return { x: side === 'right' ? w - d : d, y: d };
}

/** The accent's box: centred on the corner point, moved by `dx`, `dy` (negative = away from the box). */
export function accentBox(a: Pick<OutlineCornerAccent, 'side' | 'size' | 'dx' | 'dy'>, w: number, radius: number): { left: number; top: number; size: number } {
  const p = cornerPoint(w, radius, a.side);
  const x = a.side === 'right' ? p.x - a.dx : p.x + a.dx;
  return { left: r2(x - a.size / 2), top: r2(p.y + a.dy - a.size / 2), size: a.size };
}
