/** Free-space ambient flights (S61, D-369; THM-1, THM-8). CSS only interpolates the waypoints. */
import type { AmbientDensity, AmbientMove } from '../shared/themePackage/schema.ts';
import { freeRects, intersects, SPRITE_CLEAR, spriteIsClear, type Rect, type Size } from './themePlacement.ts';

interface Point { x: number; y: number }
type Move = Exclude<AmbientMove, 'automatic'>;
// Rotation of a square reaches sqrt(2)/2; body motion adds at most 0.08 of its width.
// Hinged pieces never grow beyond the same envelope (including the Explorer bird's angled seam).
const REACH = 0.82;
const MIN_SIZE = 36;
const EMPTY_BOARD_SIZE = 32;
export const CLIP_CLEAR = 8;
const AUTO = ['drift', 'bob', 'sway', 'rise', 'fall', 'twinkle'] as const;
export const FLIGHT_RETRY_MS = 1200;
/** Centreline speed in CSS px/s, before modest per-flight variation. */
const SPEED = { drift: 37, flap: 44, swim: 39, fall: 20, rise: 20, pulse: 23, spin: 25, bob: 0, sway: 0, twinkle: 0 } as const satisfies Record<Move, number>;

export interface Flight {
  id: number;
  picture: number;
  move: Move;
  mirror: boolean;
  size: number;
  bounds: Rect;
  points: readonly Point[];
  delay: number;
  /** Start on the layer's running clock (excluding hidden time). */
  start: number;
  duration: number;
}

const pad = (r: Rect, by: number): Rect => ({ x: r.x - by, y: r.y - by, w: r.w + by * 2, h: r.h + by * 2 });
const transpose = (r: Rect): Rect => ({ x: r.y, y: r.x, w: r.h, h: r.w });

export function flightIsClear(flight: Flight, region: Size, solids: readonly Rect[]): boolean {
  const { x, y, w, h } = flight.bounds;
  return x >= 0 && y >= 0 && x + w <= region.w && y + h <= region.h && spriteIsClear(flight.bounds, solids);
}

export function wayLength(points: readonly Point[]): number {
  return points.slice(1).reduce((n, p, i) => n + Math.hypot(p.x - points[i]!.x, p.y - points[i]!.y), 0);
}

const segment = (a: Point, b: Point, reach: number) => pad({
  x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y),
}, reach);

/** Swept parts from two flights need only be disjoint while they can be occupied at the same time. */
export function flightsConflict(a: Flight, b: Flight): boolean {
  if (!intersects(pad(a.bounds, 12), b.bounds)) return false;
  const step = (f: Flight) => f.duration / (f.points.length - 1);
  const da = step(a), db = step(b);
  return a.points.slice(1).some((endA, i) => b.points.slice(1).some((endB, j) => {
    const t = a.start + i * da, u = b.start + j * db;
    // Budget half a second for CSS start vs. the planner clock, including a delayed paint.
    if (t >= u + db + 500 || u >= t + da + 500) return false;
    return intersects(segment(a.points[i]!, endA, a.size * REACH + 12), segment(b.points[j]!, endB, b.size * REACH));
  }));
}

/** Full art envelope over the next slice of the actual CSS playhead, or no art before/after the flight. */
export function flightSweep(f: Flight, from: number, through: number): Rect[] {
  if (through < 0 || from >= f.duration) return [];
  const step = f.duration / (f.points.length - 1);
  const at = (a: Point, b: Point, p: number) => ({
    x: a.x + (b.x - a.x) * p, y: a.y + (b.y - a.y) * p,
  });
  return f.points.slice(1).flatMap((b, i) => {
    const start = i * step, end = start + step;
    if (end < from || start > through) return [];
    const a = f.points[i]!;
    return [segment(at(a, b, Math.max(0, (from - start) / step)), at(a, b, Math.min(1, (through - start) / step)), f.size * REACH)];
  });
}

export function flightCap(region: Size, density: AmbientDensity, contained: boolean): number {
  if (contained) return density === 'many' ? 3 : density === 'normal' ? 2 : 1;
  if (region.w < 640) return density === 'many' ? 2 : 1;
  if (density === 'few') return 2;
  return density === 'many' && region.w >= 1200 ? 4 : 3;
}

function planFlight(input: {
  region: Size; rooms: readonly Rect[]; solids: readonly Rect[]; active: readonly Flight[];
  previous?: Flight; picture: number; move: Move; facing?: 'left' | 'right'; id: number; delay: number; now: number;
  random: () => number; minSize: number;
}): Flight | null {
  const { region, rooms, solids, active, previous, picture, move, facing, id, delay, now, random, minSize } = input;
  const speed = SPEED[move];
  const hover = speed === 0;
  const travel = hover ? 0 : speed >= 30 ? 75 : 47; // minimum path after variation
  const rising = move === 'rise' || move === 'pulse';
  const falling = move === 'fall';
  const footprint = 2 * Math.ceil(minSize * REACH);
  const seen = new Set<string>();
  // Draw rooms by usable area, without replacement. A long path earns its length inside
  // the chosen room, not first claim on the board. Identical rooms get only one ticket.
  const choices = rooms.flatMap((room) => {
    const key = `${room.x}:${room.y}:${room.w}:${room.h}`;
    if (seen.has(key)) return [];
    seen.add(key);
    const vertical = rising || falling || (!facing && !hover && room.h > 1.8 * room.w);
    const edge = vertical ? room.y === 0 || room.y + room.h === region.h : room.x === 0 || room.x + room.w === region.w;
    // An edge flight starts at the edge and uses the entire safe span. Only the empty-board
    // fallback may budget the actual minimum there instead of slack for a shortened route.
    const reserve = !hover && edge && minSize === EMPTY_BOARD_SIZE ? (speed >= 30 ? 58 : 36) : travel;
    const width = room.w - (vertical ? 0 : reserve);
    const height = room.h - (vertical ? reserve : 0);
    const largest = Math.min(region.w < 640 ? 48 : 80, Math.floor((Math.min(width, height) - 2) / (2 * REACH)));
    if (largest < minSize) return [];
    const area = Math.max(1, width - footprint) * Math.max(1, height - footprint);
    const elsewhere = previous && intersects(room, previous.bounds) ? 0.75 : 1;
    return [{ room, vertical, largest, draw: -Math.log(1 - random()) / (area * elsewhere) }];
  }).sort((a, b) => a.draw - b.draw);
  for (const { room, vertical, largest } of choices) {
    const size = Math.round(Math.max(minSize, largest * (0.9 + random() * 0.1)));
    const reach = Math.ceil(size * REACH);
    const roomX = room.w - 2 * reach, roomY = room.h - 2 * reach;
    if (roomX < 0 || roomY < 0) continue;
    const span = vertical ? roomY : roomX;
    // Use the whole safe strip when it meets an edge; elsewhere vary the start and end.
    const lo = vertical ? room.y : room.x;
    const hi = lo + (vertical ? room.h : room.w);
    const atNearEdge = lo === 0;
    const atFarEdge = hi === (vertical ? region.h : region.w);
    const edge = !hover && (atNearEdge || atFarEdge);
    const distance = hover ? Math.min(28, span * 0.9) : span * (edge ? 1 : 0.78 + 0.2 * random());
    if (!hover && distance < (speed >= 30 ? 58 : 36)) continue;
    const bend = Math.min((vertical ? roomX : roomY) * 0.75, hover ? 12 : 32) * (random() < 0.5 ? -1 : 1);
    const dx = vertical ? bend : distance, dy = vertical ? distance : bend;
    const x = room.x + reach + (edge && !vertical ? 0 : random() * (roomX - Math.abs(dx)));
    const y = room.y + reach + (edge && vertical ? 0 : random() * (roomY - Math.abs(dy)));
    const sign = vertical && (rising || falling) ? (falling ? 1 : -1) : random() < 0.5 ? -1 : 1;
    const points = [0, 0.25, 0.5, 0.75, 1].map((p) => {
      const along = sign > 0 ? p : 1 - p;
      const across = bend < 0 ? (2 * p - 1) ** 2 : 4 * p * (1 - p);
      return { x: x + (vertical ? Math.abs(dx) * across : dx * along), y: y + (vertical ? dy * along : Math.abs(dy) * across) };
    });
    const bounds = pad({ x, y, w: Math.abs(dx), h: Math.abs(dy) }, reach);
    const duration = Math.round(hover ? 5300 + random() * 2200 :
      Math.max(3800, wayLength(points) * 1000 / (speed * (0.88 + random() * 0.24))));
    const departure = [delay, delay + 800, delay + 1800, delay + 3000].find((wait) =>
      !active.some((f) => flightsConflict(f, { id, picture, move, size, bounds, points, delay: wait, start: now + wait, duration, mirror: false })));
    if (departure === undefined) continue;
    const flight = {
      id, picture, move, size, bounds, points, delay: departure, start: now + departure,
      mirror: !vertical && facing !== undefined && (sign < 0) !== (facing === 'left'),
      duration,
    };
    // Check unrounded boxes as well. The expanded rectangle contains every interpolated point
    // (and the entire art envelope at that point), not just sampled animation frames.
    if (flightIsClear(flight, region, solids)) return flight;
  }
  return null;
}

export interface FlightPlanner {
  region: Size;
  solids: readonly Rect[];
  density: AmbientDensity;
  contained: boolean;
  pictures: readonly { move?: AmbientMove; facing?: 'left' | 'right'; priority?: number }[];
  random: () => number;
  active: readonly Flight[];
  previous?: Flight;
  nextId: number;
  now?: number;
}

/** Fill only the available places. Try every eligible picture and Automatic move before giving up. */
export function fillFlights(input: FlightPlanner): Flight[] {
  const { region, solids, density, contained, pictures, random, previous } = input;
  const active = [...input.active];
  if (!pictures.length || active.length >= flightCap(region, density, contained)) return active;
  const protectedBoxes = solids.map((box) => pad(box, SPRITE_CLEAR));
  // Decompose in both directions: one alone can miss a long strip alongside a box.
  const roomsFor = (blocked: Rect[]) => [
    ...freeRects(region, blocked),
    ...freeRects({ w: region.h, h: region.w }, blocked.map(transpose)).map(transpose),
  ];
  const open = roomsFor(protectedBoxes);
  const cap = flightCap(region, density, contained);
  for (let i = active.length; i < cap; i++) {
    const adjacent = new Set(active.map((f) => f.picture));
    const choices = pictures.map((_, k) => ({ k, order: random() }))
      .sort((a, b) => Number(adjacent.has(a.k)) - Number(adjacent.has(b.k)) ||
        Number(a.k === previous?.picture) - Number(b.k === previous?.picture) ||
        (pictures[b.k]?.priority ?? 0) - (pictures[a.k]?.priority ?? 0) || a.order - b.order);
    const rooms = active.length ? [...open, ...roomsFor([...protectedBoxes, ...active.map((f) => pad(f.bounds, 12))])] : open;
    const base = Math.round((previous ? 400 : 60) + (i - input.active.length) * 720 + random() * (previous ? 1100 : 210));
    const delay = Math.max(base, (active.at(-1)?.start ?? -Infinity) + 450 - (input.now ?? 0));
    const choose = (minSize: number) => {
      for (const { k } of choices) {
        const spec = pictures[k]!;
        const moves = !spec.move || spec.move === 'automatic'
          ? AUTO.map((move) => ({ move, order: random() })).sort((a, b) => a.order - b.order).map(({ move }) => move)
          : [spec.move];
        for (const move of moves) {
          const flight = planFlight({
            region, rooms, solids, active, previous, move, picture: k, facing: spec.facing, random, minSize,
            id: input.nextId + i - input.active.length, delay, now: input.now ?? 0,
          });
          if (flight) return flight;
        }
      }
      return null;
    };
    const flight = choose(MIN_SIZE);
    if (!flight) {
      // One modestly smaller sprite is better than a bare board, but never at the cost of clearance.
      if (active.length === 0 && region.w >= 640 && !contained) {
        const small = choose(EMPTY_BOARD_SIZE);
        if (small) active.push(small);
      }
      break;
    }
    active.push(flight);
  }
  return active;
}
