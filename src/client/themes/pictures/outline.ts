/**
 * SPIKE: the frame engine. ONE outline path per box, computed from the box size, the theme's radius and an
 * edge preset with an amplitude limit. The same path (offset inward) is the card's clip, its border stroke,
 * its shadow (a filter on the wrapper follows the clip) and the inset trim, so they cannot disagree.
 * The edge preset moves the TOP edge only; sides and bottom stay straight.
 */
export type EdgePreset = 'straight' | 'softWave' | 'deckled';
export type TrimPreset = 'none' | 'solid' | 'dashed' | 'stitched' | 'dotted';

export interface FrameSpec {
  radius: number;
  /** Radius of the small student cards (they get no frame pieces, only this radius). */
  studentRadius?: number;
  edge: { preset: EdgePreset; amp: number };
  border: { weight: number; token: string };
  trim: { preset: TrimPreset; offset: number; weight: number; token: string; opacity: number };
  /** CSS drop-shadow arguments, e.g. `0 3px 8px`; the colour is var(--cc-shadow-color). */
  shadow: string;
  /** Box keys (data-box) that get the corner picture. */
  cornerOn: readonly string[];
  cornerSide?: 'left' | 'right';
  /** Box keys that get the trim (all board boxes with a card when left out). */
  trimOn?: readonly string[];
}

/** The most the edge may move: 5 px, and at most half the radius (so it never reaches the trim). */
export const maxAmp = (radius: number) => Math.min(5, radius / 2);

function rnd(i: number): number {
  let t = (i * 2654435761) >>> 0;
  t ^= t >>> 15;
  t = Math.imul(t, 2246822519) >>> 0;
  t ^= t >>> 13;
  return (t >>> 0) / 4294967296;
}

/** Height of the top edge at fraction t (0..1) along it; always >= 0 and 0 at both ends. */
function profile(preset: EdgePreset, amp: number, t: number, length: number): number {
  if (preset === 'straight' || amp <= 0) return 0;
  const fade = Math.min(1, 5 * Math.min(t, 1 - t));
  if (preset === 'softWave') {
    const n = Math.max(1, Math.round(length / 70));
    return amp * fade * (1 - Math.cos(2 * Math.PI * n * t)) * 0.5;
  }
  // deckled: small uneven teeth about every 7 px (the same count and seed for every offset, so the trim follows the edge)
  const m = Math.max(4, Math.round(length / 7));
  const k = t * m;
  const i = Math.floor(k);
  const f = k - i;
  const a = rnd(i + 1);
  const b = rnd(i + 2);
  const s = f * f * (3 - 2 * f);
  return amp * fade * (a + (b - a) * s);
}

const r1 = (n: number) => Math.round(n * 10) / 10;

/**
 * Clockwise outline of a w×h box shrunk by `inset` px on every side: corner arcs of radius `radius - inset`
 * and a top edge shaped by the preset (pushed down by `inset` as well, so offsets stay parallel).
 */
export function outlinePath(w: number, h: number, radius: number, inset: number, preset: EdgePreset, amp: number): string {
  const x0 = inset;
  const y0 = inset;
  const x1 = w - inset;
  const y1 = h - inset;
  const r = Math.max(1, radius - inset);
  const a = Math.min(amp, maxAmp(radius));
  const L = Math.max(1, x1 - x0 - 2 * r);
  const steps = preset === 'straight' ? 1 : Math.max(8, Math.round(L / 2));
  let d = `M${r1(x0)} ${r1(y0 + r)}A${r1(r)} ${r1(r)} 0 0 1 ${r1(x0 + r)} ${r1(y0)}`;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    d += `L${r1(x0 + r + L * t)} ${r1(y0 + profile(preset, a, t, L))}`;
  }
  d += `A${r1(r)} ${r1(r)} 0 0 1 ${r1(x1)} ${r1(y0 + r)}`;
  d += `L${r1(x1)} ${r1(y1 - r)}A${r1(r)} ${r1(r)} 0 0 1 ${r1(x1 - r)} ${r1(y1)}`;
  d += `L${r1(x0 + r)} ${r1(y1)}A${r1(r)} ${r1(r)} 0 0 1 ${r1(x0)} ${r1(y1 - r)}Z`;
  return d;
}

export const DASH: Record<TrimPreset, { dash: string; cap: 'butt' | 'round' }> = {
  none: { dash: 'none', cap: 'butt' },
  solid: { dash: 'none', cap: 'butt' },
  dashed: { dash: '7 5', cap: 'butt' },
  stitched: { dash: '4 3', cap: 'butt' },
  dotted: { dash: '0.1 5', cap: 'round' },
};

/** The top corner arc's midpoint (where the corner picture is centred): on the border line. */
export function cornerPoint(w: number, radius: number, side: 'left' | 'right'): { x: number; y: number } {
  const k = 1 - Math.SQRT1_2;
  return { x: side === 'right' ? w - radius * k : radius * k, y: radius * k };
}
