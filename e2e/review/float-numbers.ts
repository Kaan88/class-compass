/**
 * S61 ambient numbers from the real demo board, without sitting through five minutes per layout.
 * Visibility means opacity above 0.05 and a bitmap somewhere within the viewport. A place is a
 * 100×100 CSS pixel grid cell containing a visible sprite's centre in any sampled frame.
 */
import { fillFlights, FLIGHT_RETRY_MS, wayLength, type Flight } from '../../src/domain/ambientFlight.ts';
import { intersects, seededRandom, spriteIsClear, type Rect, type Size } from '../../src/domain/themePlacement.ts';
import type { ThemeAcceptance } from '../../src/client/themes/acceptance.ts';
import type { BuiltinThemeKey } from '../../src/shared/themes.ts';

const OLD = {
  arena: ['drift', 'drift', 'drift'], deepsea: ['rise', 'drift', 'rise'],
  explorer: ['drift', 'drift', 'drift'], football: ['drift', 'drift', 'drift'],
  popstage: ['drift', 'rise', 'drift'], 'strawberry-milk': ['drift', 'rise', 'drift'],
} as const;
export const OLD_LANES = [
  [0.14, 0.09, 60, 74], [0.58, 0.88, 48, 91], [0.34, 0.62, 54, 83], [0.76, 0.30, 42, 102],
] as const;
export const OLD_ACROSS = [[-0.10, 0, -4], [0.22, -0.025, 3], [0.51, 0.015, -3], [0.8, -0.02, 3], [1.10, 0, -4]];
export const OLD_UP = [[0, 0.2, 0], [0.025, -0.26, 0], [-0.025, -0.73, 0], [0, -1.2, 0]];
type Centre = { x: number; y: number };
const mix = (a: number, b: number, by: number) => a + (b - a) * by;

export function visibilityNumbers(key: BuiltinThemeKey, acceptance: ThemeAcceptance, region: Size, solids: Rect[]) {
  type Live = Flight & { born: number };
  const oldShown = [0, 0, 0, 0], oldLastOpacity = [0, 0, 0, 0];
  const oldGoal = [0, 0, 0, 0];
  const oldToggleAt = [0, 0, 0, 0];
  const oldOpacity = (i: number, t: number) =>
    mix(oldLastOpacity[i]!, oldGoal[i]!, Math.min(1, (t - oldToggleAt[i]!) / 600));
  const random = seededRandom(369);
  const art = acceptance.ambientPaths!.map((move, i) => ({ move, facing: acceptance.ambientArt?.[i]?.facing, priority: acceptance.ambientArt?.[i]?.priority }));
  let nextId = 0, live: Live[] = [];
  const times: number[] = [];
  const byMove = () => new Map<string, { way: number; speed: number }[]>();
  const oldMoves = byMove(), newMoves = byMove();
  const add = (out: ReturnType<typeof byMove>, move: string, way: number, duration: number) => {
    const list = out.get(move) ?? [];
    list.push({ way, speed: way * 1000 / duration });
    out.set(move, list);
  };
  OLD_LANES.forEach(([, , , seconds], i) => {
    const move = OLD[key][i % OLD[key].length]!;
    const points = (move === 'drift' ? OLD_ACROSS : OLD_UP).map(([x, y]) => ({ x: x! * region.w, y: y! * region.h }));
    add(oldMoves, move, wayLength(points), seconds * 1000);
  });
  let retry = Infinity;
  const next = (born: number, previous?: Flight) => {
    const start = performance.now();
    const all = fillFlights({ active: live, region, solids, random, pictures: art, density: 'normal', contained: false, nextId, previous, now: born });
    times.push(performance.now() - start);
    for (const f of all.slice(live.length)) {
      live.push({ ...f, born });
      add(newMoves, f.move, wayLength(f.points), f.duration);
      nextId++;
    }
    retry = live.length ? Infinity : born + FLIGHT_RETRY_MS;
  };
  const snapshot = (model: (t: number) => Centre[]) => {
    const counts = [0, 0, 0, 0];
    const used = new Set<string>();
    for (let t = 0; t < 300_000; t += 50) {
      const seen = model(t);
      counts[Math.min(3, seen.length)]!++;
      for (const { x, y } of seen) used.add(`${Math.floor(x / 100)}:${Math.floor(y / 100)}`);
    }
    return { percent: counts.map((n) => Math.round(n / 60 * 10) / 10), places: used.size };
  };
  const old = snapshot((t) => OLD_LANES.flatMap(([across, up, size, seconds], i) => {
    const drift = OLD[key][i % OLD[key].length] === 'drift';
    const phase = ((t / 1000 + 12 + 23 * i) % seconds) / seconds;
    const offsets = drift ? [0, 0.25, 0.5, 0.75, 1] : [0, 0.33, 0.66, 1];
    const j = offsets.findIndex((x) => x > phase) - 1;
    const p = (phase - offsets[j]!) / (offsets[j + 1]! - offsets[j]!);
    const a = (drift ? OLD_ACROSS : OLD_UP)[j]!, b = (drift ? OLD_ACROSS : OLD_UP)[j + 1]!;
    const x = region.w * ((drift ? 0 : up) + mix(a[0]!, b[0]!, p)) + size / 2;
    const y = region.h * ((drift ? across : 1) + mix(a[1]!, b[1]!, p)) + (drift ? size / 2 : -size / 2);
    const rotation = mix(a[2]!, b[2]!, p) * Math.PI / 180;
    const reach = (Math.abs(Math.sin(rotation)) + Math.abs(Math.cos(rotation))) * size / 2;
    const bounds = { x: x - reach, y: y - reach, w: 2 * reach, h: 2 * reach };
    if (t % 250 === 0) {
      const show = Number(spriteIsClear(bounds, solids));
      if (show !== oldShown[i]) {
        oldShown[i] = show;
        oldLastOpacity[i] = oldOpacity(i, t);
        oldGoal[i] = show * 0.9;
        oldToggleAt[i] = t;
      }
    }
    return oldOpacity(i, t) > 0.05 && intersects(bounds, { x: 0, y: 0, ...region }) ? [{ x, y }] : [];
  }));
  next(0);
  const modern = snapshot((t) => {
    while (retry <= t) next(retry);
    for (;;) {
      const done = [...live].sort((a, b) => (a.born + a.delay + a.duration) - (b.born + b.delay + b.duration))[0];
      if (!done || done.born + done.delay + done.duration > t) break;
      live = live.filter((f) => f !== done);
      next(done.born + done.delay + done.duration, done);
    }
    return live.flatMap((f) => {
      const p = (t - f.born - f.delay) / f.duration;
      if (p < 0.004 || p >= 0.996) return [];
      const j = Math.min(3, Math.floor(4 * p)), frac = p * 4 - j;
      const a = f.points[j]!, b = f.points[j + 1]!;
      return [{ x: mix(a.x, b.x, frac), y: mix(a.y, b.y, frac) }];
    });
  });
  const stats = (moves: ReturnType<typeof byMove>) => Object.fromEntries([...moves].map(([move, values]) => {
    const summary = (k: 'way' | 'speed') => {
      const ns = values.map((v) => v[k]);
      const round = (v: number) => Math.round(v * 10) / 10;
      return { min: round(Math.min(...ns)), mean: round(ns.reduce((a, b) => a + b, 0) / ns.length), max: round(Math.max(...ns)) };
    };
    return [move, { count: values.length, wayPx: summary('way'), pxPerSec: summary('speed') }];
  }));
  return {
    key, width: region.w, height: region.h, solids: solids.length, old, modern,
    moves: { old: stats(oldMoves), modern: stats(newMoves) },
    planning: { calls: times.length, totalMs: times.reduce((a, b) => a + b, 0), maxMs: Math.max(...times) },
  };
}
