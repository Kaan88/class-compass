/**
 * The outline geometry of the engine-drawn frames (S56b, D-324; THM-7): one closed path per box, the same
 * motifs at the same places at every inset, amplitudes inside the limits, ends that meet the corner arcs.
 */
import { describe, expect, it } from 'vitest';
import { accentBox, cornerPoint, DASH, edgeAmp, lobeCount, MAX_EDGE_AMP, maxAmp, outlinePath, profile, SMALL_BOX_HEIGHT, type OutlineShape } from '../../src/domain/themeOutline.ts';
import { OUTLINE_EDGES, OUTLINE_LIMITS, OUTLINE_TRIMS, type OutlineEdge } from '../../src/shared/themePackage/frame.ts';

const shape = (edge: OutlineEdge, o: Partial<OutlineShape> = {}): OutlineShape => ({ w: 600, h: 140, radius: 19, edge, amp: 5, ...o });
const SHAPED = OUTLINE_EDGES.filter((e) => e !== 'straight');
const INSETS = [0, 0.5, 1.5, 6];

type Point = { cmd: string; x: number; y: number; r?: number };
/** The end point of every command of a path (M, L and A only, plus the closing Z). */
function points(d: string): Point[] {
  return [...d.matchAll(/([MLA])([^MLAZ]*)/gu)].map((m) => {
    const n = m[2]!.trim().split(/[ ,]+/u).map(Number);
    return m[1] === 'A' ? { cmd: 'A', r: n[0]!, x: n[5]!, y: n[6]! } : { cmd: m[1]!, x: n[0]!, y: n[1]! };
  });
}
/** The points strictly between the two top corner arcs. */
const top = (s: OutlineShape, inset: number) => points(outlinePath(s, inset)).filter((p) => p.x > s.radius + 0.01 && p.x < s.w - s.radius - 0.01 && p.y < s.h / 2);

describe('outlinePath', () => {
  it.each(OUTLINE_EDGES)('%s is one closed path inside the box at every inset', (edge) => {
    for (const inset of INSETS) {
      const s = shape(edge);
      const d = outlinePath(s, inset);
      expect(d).toMatch(/^M[^MZ]*Z$/u);
      expect(d).not.toMatch(/NaN|Infinity|undefined/u);
      for (const p of points(d)) {
        expect(p.x).toBeGreaterThanOrEqual(inset);
        expect(p.x).toBeLessThanOrEqual(s.w - inset);
        expect(p.y).toBeGreaterThanOrEqual(inset);
        expect(p.y).toBeLessThanOrEqual(s.h - inset);
      }
      // The last arc ends at the foot of the left side; Z draws that side, straight up to where the path began.
      const all = points(d);
      expect(all.at(-1)!.x).toBe(all[0]!.x);
      expect(all.at(-1)!.y).toBeGreaterThan(all[0]!.y);
    }
  });

  it.each(OUTLINE_EDGES)('%s meets both corner arcs on the outline', (edge) => {
    for (const inset of INSETS) {
      const s = shape(edge);
      const p = points(outlinePath(s, inset));
      expect(p).toContainEqual(expect.objectContaining({ cmd: 'A', x: s.radius, y: inset }));
      expect(p).toContainEqual(expect.objectContaining({ x: s.w - s.radius, y: inset }));
    }
  });

  it.each(SHAPED)('%s keeps its teeth, waves and lobes at the same places at every inset', (edge) => {
    const at = (inset: number) => top(shape(edge), inset).map((p) => ({ x: p.x, dip: Math.round((p.y - inset) * 50) / 50 }));
    const outer = at(0);
    expect(outer.length).toBeGreaterThan(10);
    expect(Math.max(...outer.map((p) => p.dip))).toBeGreaterThan(3);
    for (const inset of INSETS.slice(1)) {
      const inner = at(inset);
      expect(inner.map((p) => p.x)).toEqual(outer.map((p) => p.x));
      inner.forEach((p, i) => expect(Math.abs(p.dip - outer[i]!.dip)).toBeLessThanOrEqual(0.021));
    }
  });

  it('is the same every time (no randomness)', () => {
    for (const edge of OUTLINE_EDGES) expect(outlinePath(shape(edge), 6)).toBe(outlinePath(shape(edge), 6));
  });

  it('shapes the top only: the sides and the bottom are straight', () => {
    for (const edge of OUTLINE_EDGES) {
      const low = points(outlinePath(shape(edge))).filter((p) => p.y > 19.01);
      expect(low.map((p) => [p.x, p.y])).toEqual([
        [600, 121],
        [581, 140],
        [19, 140],
        [0, 121],
      ]);
    }
  });

  it('stays valid for a box smaller than its corners, a zero radius and an inset larger than the box', () => {
    for (const edge of OUTLINE_EDGES) {
      expect(outlinePath(shape(edge, { w: 20, h: 16 }), 0.5)).toMatch(/^M[^NZ]*Z$/u);
      expect(outlinePath(shape(edge, { radius: 0 }), 6)).toMatch(/^M6 6L594 6L594 134L6 134Z$/u);
      expect(outlinePath(shape(edge, { w: 10, h: 10 }), 6)).toBe('');
    }
  });
});

describe('amplitude', () => {
  it('is at most 5 px and half the radius', () => {
    expect(MAX_EDGE_AMP).toBe(OUTLINE_LIMITS.amp.max);
    expect([0, 4, 10, 19, 28].map(maxAmp)).toEqual([0, 2, 5, 5, 5]);
    for (const edge of SHAPED) {
      const dip = (o: Partial<OutlineShape>) => Math.max(...top(shape(edge, o), 0).map((p) => p.y));
      expect(dip({ amp: 40 })).toBeLessThanOrEqual(5);
      expect(dip({ amp: 40, radius: 6 })).toBeLessThanOrEqual(3);
      expect(dip({ amp: 3 })).toBeLessThanOrEqual(3);
      expect(dip({ amp: 3 })).toBeGreaterThan(2);
    }
  });

  it('takes ampSmall on a shallow box and nothing on a straight edge', () => {
    const o = { edge: 'scallop', amp: 3, ampSmall: 2, radius: 22 } as const;
    expect(edgeAmp(o, SMALL_BOX_HEIGHT)).toBe(3);
    expect(edgeAmp(o, SMALL_BOX_HEIGHT - 1)).toBe(2);
    expect(edgeAmp({ ...o, ampSmall: 0 }, 40)).toBe(0);
    expect(edgeAmp({ ...o, edge: 'straight' }, 200)).toBe(0);
    expect(edgeAmp({ ...o, amp: 5, radius: 6 }, 200)).toBe(3);
  });

  it('dips between 0 and the amplitude, and is 0 at both ends', () => {
    for (const edge of OUTLINE_EDGES)
      for (const length of [40, 333, 562, 1800]) {
        expect(profile(edge, 5, 0, length)).toBeCloseTo(0, 6);
        expect(profile(edge, 5, 1, length)).toBeCloseTo(0, 6);
        for (let i = 0; i <= 500; i++) {
          const y = profile(edge, 5, i / 500, length);
          expect(y).toBeGreaterThanOrEqual(0);
          expect(y).toBeLessThanOrEqual(5 + 1e-9);
        }
      }
  });
});

describe('scallop', () => {
  it('has a lobe about every 19 px, at least two', () => {
    expect([10, 38, 190, 562, 1862].map(lobeCount)).toEqual([2, 2, 10, 30, 98]);
  });

  it('is one arc per lobe between cusps at the amplitude, with a crown at both ends', () => {
    const s = shape('scallop', { amp: 3, radius: 22 });
    const length = s.w - 2 * s.radius;
    const n = lobeCount(length);
    const cusps = top(s, 0);
    // n cusps: a half lobe at each end (its crown is where the corner arc ends) and n − 1 whole lobes between.
    expect(cusps).toHaveLength(n);
    expect(new Set(cusps.map((p) => p.cmd))).toEqual(new Set(['A']));
    expect(new Set(cusps.map((p) => p.y))).toEqual(new Set([3]));
    cusps.forEach((p, k) => expect(p.x).toBeCloseTo(s.radius + ((k + 0.5) * length) / n, 1));
    expect(cusps[0]!.x - s.radius).toBeCloseTo(length / n / 2, 1);
    // The crowns: on the outline at the ends, and the arc of a lobe rises back to it between two cusps.
    for (let k = 0; k <= n; k++) expect(profile('scallop', 3, k / n, length)).toBeCloseTo(0, 6);
    const lobe = length / n;
    const r = cusps[1]!.r!;
    expect(r - Math.sqrt(r * r - (lobe / 2) ** 2)).toBeCloseTo(3, 1);
  });
});

describe('trims and the corner accent', () => {
  it('has a line style for every trim preset', () => {
    expect(Object.keys(DASH).sort()).toEqual([...OUTLINE_TRIMS].sort());
  });

  it('centres the accent on the corner arc, mirrored for the left side; negative offsets go outwards', () => {
    const d = 19 * (1 - Math.SQRT1_2);
    expect(cornerPoint(600, 19, 'right')).toEqual({ x: 600 - d, y: d });
    expect(cornerPoint(600, 19, 'left')).toEqual({ x: d, y: d });
    const right = accentBox({ side: 'right', size: 44, dx: 0, dy: 0 }, 600, 19);
    const left = accentBox({ side: 'left', size: 44, dx: 0, dy: 0 }, 600, 19);
    expect(right.top).toBe(left.top);
    expect(right.left + right.size).toBeCloseTo(600 - left.left, 1);
    const out = { size: 27, dx: -6, dy: -4 };
    expect(accentBox({ ...out, side: 'right' }, 600, 19).left).toBeCloseTo(600 - d + 6 - 13.5, 1);
    expect(accentBox({ ...out, side: 'left' }, 600, 19).left).toBeCloseTo(d - 6 - 13.5, 1);
    expect(accentBox({ ...out, side: 'left' }, 600, 19).top).toBeCloseTo(d - 4 - 13.5, 1);
  });
});
