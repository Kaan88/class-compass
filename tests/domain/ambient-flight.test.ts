import { describe, expect, it } from 'vitest';
import { fillFlights, flightCap, flightIsClear, flightsConflict, flightSweep, wayLength, type Flight } from '../../src/domain/ambientFlight.ts';
import { seededRandom, type Rect } from '../../src/domain/themePlacement.ts';

const pictures = [{ move: 'flap', facing: 'right' }, { move: 'rise' }, { move: 'spin' }, { move: 'automatic' }] as const;
const sizes = [{ w: 1536, h: 703 }, { w: 1920, h: 1080 }, { w: 390, h: 844 }];

describe('S61 ambient flights (THM-1, THM-8)', () => {
  it('reserves the full motion envelope, clear between waypoints as well as at them, across changing layouts', () => {
    let planned = 0;
    for (const region of sizes) for (let seed = 1; seed <= 80; seed++) {
      const random = seededRandom(seed);
      const solids = Array.from({ length: 16 }, (): Rect => ({
        x: random() * region.w - 20, y: random() * region.h - 20, w: 40 + random() * 260, h: 24 + random() * 140,
      }));
      const flights = fillFlights({ region, solids, density: 'many', contained: false, pictures, active: [], nextId: 0, random });
      planned += flights.length;
      expect(flights.length).toBeLessThanOrEqual(flightCap(region, 'many', false));
      for (const [i, f] of flights.entries()) {
        expect(flightIsClear(f, region, solids)).toBe(true);
        expect(flights.slice(0, i).some((g) => flightsConflict(f, g))).toBe(false);
        for (const [j, a] of f.points.slice(0, -1).entries()) {
          const b = f.points[j + 1]!;
          for (let p = 0; p <= 1; p += 0.1) {
            const x = a.x + (b.x - a.x) * p, y = a.y + (b.y - a.y) * p;
            const reach = f.size * 0.82;
            expect(x - reach + 1e-8).toBeGreaterThanOrEqual(f.bounds.x);
            expect(y - reach + 1e-8).toBeGreaterThanOrEqual(f.bounds.y);
            expect(x + reach - 1e-8).toBeLessThanOrEqual(f.bounds.x + f.bounds.w);
            expect(y + reach - 1e-8).toBeLessThanOrEqual(f.bounds.y + f.bounds.h);
          }
        }
      }
    }
    expect(planned).toBeGreaterThan(250);
  });

  it('staggered starts, no needless repeats, new places and speeds; same seed makes the same run', () => {
    const show = (seed: number) => {
      const random = seededRandom(seed);
      const run = (active: readonly Flight[], previous?: Flight) => fillFlights({
        region: sizes[0]!, solids: [], density: 'normal', contained: false, pictures, active, previous, nextId: 3, random,
      });
      const first = run([]);
      const [done, ...keep] = first;
      return { first, next: run(keep, done).at(-1)! };
    };
    const { first, next } = show(42);
    expect(first).toHaveLength(3);
    expect(new Set(first.map((f) => f.picture)).size).toBe(3);
    expect(first[1]!.delay - first[0]!.delay).toBeGreaterThan(400);
    expect(first[2]!.delay - first[1]!.delay).toBeGreaterThan(400);
    expect(first.some((f) => f.picture === next.picture)).toBe(false);
    expect(first.some((f) => JSON.stringify(f.points) === JSON.stringify(next.points))).toBe(false);
    expect(new Set([...first, next].map((f) => f.duration)).size).toBe(4);
    expect(show(42)).toEqual({ first, next });
    expect(show(43)).not.toEqual({ first, next });
  });

  it('crosses a long strip at travel speed, starts at a free edge and can time-share a swept corridor', () => {
    const region = { w: 1040, h: 186 };
    const [first] = fillFlights({ region, solids: [], density: 'few', contained: true, active: [],
      pictures: [{ move: 'flap', facing: 'right' }], random: seededRandom(91), nextId: 0 });
    expect(first).toBeDefined();
    const way = wayLength(first!.points);
    expect(way).toBeGreaterThan(880);
    expect(first!.bounds.x).toBe(0);
    expect(way / first!.duration * 1000).toBeGreaterThanOrEqual(37);
    expect(way / first!.duration * 1000).toBeLessThanOrEqual(50);
    expect(flightsConflict(first!, { ...first!, start: first!.start + first!.duration + 501 })).toBe(false);
    expect(flightsConflict(first!, first!)).toBe(true);
    expect(flightSweep(first!, -500, -1)).toEqual([]);
    expect(flightSweep(first!, 0, 400)).toHaveLength(1);
    expect(flightSweep(first!, 0, first!.duration)).toHaveLength(4);
  });

  it.each(['rise', 'fall'] as const)('S61 gives a broad opening a fair share of %s, not just the tallest strip', (move) => {
    const region = sizes[1]!;
    // Based on the hidden-roster board: tall side strips beside the short wide opening over the dock.
    const solids = [
      [0, 0, 640, 30], [6, 35, 320, 18], [6, 58, 416, 74], [426, 58, 208, 74],
      [107, 136, 55, 32], [165, 136, 310, 32], [478, 136, 156, 32],
      [6, 172, 623, 23], [58, 330, 524, 26],
    ].map(([x, y, w, h]) => ({ x: x! * 3, y: y! * 3, w: w! * 3, h: h! * 3 }));
    let middle = 0;
    for (let seed = 1; seed <= 200; seed++) {
      const [f] = fillFlights({ region, solids, pictures: [{ move }], density: 'few', contained: true,
        active: [], nextId: 0, random: seededRandom(seed) });
      expect(f).toBeDefined();
      expect(flightIsClear(f!, region, solids)).toBe(true);
      const x = f!.bounds.x + f!.bounds.w / 2, y = f!.bounds.y + f!.bounds.h / 2;
      if (x >= 390 && x <= 1530 && y >= 585 && y <= 990) middle++;
    }
    expect(middle).toBeGreaterThanOrEqual(85);
    expect(middle).toBeLessThan(190);
  });

  it('S61 prefers the clearer unused cutout and uses large free space rather than drawing specks', () => {
    const planned = fillFlights({ region: sizes[1]!, solids: [], density: 'few', contained: true,
      pictures: [{ move: 'bob' }, { move: 'twinkle', priority: 2 }], active: [], nextId: 0, random: () => 0.99 });
    expect(planned).toHaveLength(1);
    expect(planned[0]).toMatchObject({ picture: 1, size: 80, move: 'twinkle' });
    expect(flightIsClear(planned[0]!, sizes[1]!, [])).toBe(true);
  });

  it('tries another picture and a non-travel move when the first cannot traverse the only gap', () => {
    const region = { w: 80, h: 80 };
    const plan = (random: () => number) => fillFlights({ region, solids: [], density: 'normal', contained: false,
      pictures: [{ move: 'flap', facing: 'right' }, { move: 'automatic' }], random, active: [], nextId: 0 });
    const [flight] = plan(() => 0);
    expect(flight?.picture).toBe(1);
    expect(['twinkle', 'bob', 'sway']).toContain(flight?.move);
    expect(flight?.duration).toBeLessThan(8000);
  });

  it('S61 uses one smaller, whole sprite only when a full-size flight cannot fit (THM-1, THM-8)', () => {
    const region = { w: 1536, h: 90 };
    const plan = (solids: Rect[]) => fillFlights({
      region, solids, density: 'many', contained: false, pictures: [{ move: 'twinkle' }],
      active: [], nextId: 0, random: seededRandom(19),
    });
    // The only open strip is 56 px wide after clearance. A 36 px envelope needs 61 px.
    const solids = [{ x: 0, y: 0, w: region.w - 84, h: region.h }];
    const flights = plan(solids);
    expect(flights).toHaveLength(1);
    expect(flights[0]?.size).toBe(32);
    expect(flightIsClear(flights[0]!, region, solids)).toBe(true);
    const regular = plan([{ ...solids[0]!, w: region.w - 92 }]);
    expect(regular).toHaveLength(1);
    expect(regular[0]?.size).toBeGreaterThanOrEqual(36);
    expect(plan([{ ...solids[0]!, w: region.w - 78 }])).toEqual([]);
  });

  it('S61 the empty-board fallback can swim the full span of the expired timer’s narrow edge room', () => {
    const region = sizes[0]!;
    // The real 114 × 62 px corner after applying the unchanged 28 px clearance.
    const solids = [{ x: 0, y: 0, w: region.w, h: 613 }, { x: 0, y: 0, w: 1394, h: region.h }];
    const [flight, ...extra] = fillFlights({ region, solids, pictures: [{ move: 'swim', facing: 'right' }],
      density: 'normal', contained: false, random: seededRandom(19), active: [], nextId: 0 });
    expect(extra).toEqual([]);
    expect(flight).toMatchObject({ move: 'swim', size: 32 });
    expect(flightIsClear(flight!, region, solids)).toBe(true);
    expect(wayLength(flight!.points)).toBeGreaterThanOrEqual(58);
  });

  it('nothing with no room; small gaps get fewer, wholly contained flights', () => {
    const region = sizes[0]!;
    const plan = (solids: Rect[]) => fillFlights({
      region, solids, density: 'many', contained: false, pictures, active: [], nextId: 0, random: seededRandom(7),
    });
    expect(plan([{ x: 0, y: 0, ...region }])).toEqual([]);
    const gap = (width: number) => plan([{ x: 0, y: 0, w: region.w - width, h: region.h }, { x: 0, y: 110, w: region.w, h: region.h }]);
    expect(gap(78)).toEqual([]); // No tiny sprite just to fill the gap.
    const [fit, ...others] = gap(91);
    expect(others).toEqual([]);
    expect(fit?.size).toBeGreaterThanOrEqual(36);
    expect(flightCap(region, 'few', false)).toBeLessThan(flightCap(region, 'normal', false));
    expect(flightCap(region, 'many', false)).toBeGreaterThan(flightCap(region, 'normal', false));
    expect(flightCap(sizes[2]!, 'normal', false)).toBe(1);
    expect(['few', 'normal', 'many'].map((d) => flightCap(region, d as 'few' | 'normal' | 'many', true))).toEqual([1, 2, 3]);
  });
});
