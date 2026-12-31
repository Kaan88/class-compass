/** Find a contrast witness with fixed colours. Bounds use WCAG luminance + .05, so
 * a choice of polarity on each pair gives two monotone bounds, not a search over RGB.
 * Every returned witness still passes the existing contrast, hue and scrim checks. */
import { CONTRAST_PAIRS, HUE_PAIRS, hueFailures, luminance, parseHex } from './contrast.ts';
import { blendHex } from './oklch.ts';
import { FIXED_COLORS, packageColors } from './art.ts';
import type { ThemePackage } from './schema.ts';
import type { ColorToken, PackageColorToken } from './tokens.ts';

type Colors = ThemePackage['colors'];
type Pins = Partial<Record<PackageColorToken, string>>;
type Edge = { lo: number; hi: number; ratio: number };
const fixed = FIXED_COLORS as Partial<Record<ColorToken, string>>;
const tokens = [...new Set(CONTRAST_PAIRS.flatMap(({ fg, bg }) => [fg, bg]))];
const pairs = CONTRAST_PAIRS.map(({ fg, bg, min }) => ({
  lo: tokens.indexOf(fg), hi: tokens.indexOf(bg), ratio: min,
}));
const hues = new Set(HUE_PAIRS.flatMap(({ a, b }) => [a, b]));
const y = (hex: string) => luminance(parseHex(hex)) + 0.05;
const gray = Array.from({ length: 256 }, (_, i) => {
  const hex = '#' + i.toString(16).padStart(2, '0').repeat(3);
  return { hex, y: y(hex) };
});
const rays = ['#ff0000', '#ff5c00', '#ffc400', '#ffff00', '#aaff00', '#00ff00', '#00ffaa',
  '#00ffff', '#008dff', '#0000ff', '#7700ff', '#ff00ff', '#ff0077'];
const black = '#000000', white = '#ffffff';

/** Sample a ray towards black or white at the requested luminance, keeping the hue if possible. */
function onRay(tone: string, target: number) {
  const light = y(tone) <= target, end = light ? white : black;
  let lo = 0, hi = 255;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if ((y(blendHex(end, mid / 255, tone)) < target) === light) lo = mid + 1;
    else hi = mid;
  }
  return [Math.max(0, lo - 1), lo].map((i) => blendHex(end, i / 255, tone));
}

export function contrastWitness(base: Colors, pins: Pins, validate: (colors: Colors) => boolean, coherentOnly = false): Colors | null {
  const full = packageColors({ colors: base });
  const lock = (token: ColorToken) => fixed[token] ?? pins[token as PackageColorToken];
  const lower = tokens.map((token) => lock(token) ? y(lock(token)!) : 0.05);
  const upper = tokens.map((token) => lock(token) ? y(lock(token)!) : 1.05);
  const wanted = tokens.map((token) => y(full[token]));
  const eps = 1e-10;
  let branches = 0;

  function propagate(low: number[], high: number[], edges: Edge[]) {
    for (let pass = 0; pass <= tokens.length; pass++) {
      let changed = false;
      for (const { lo, hi, ratio } of edges) {
        const floor = low[lo]! * ratio, ceiling = high[hi]! / ratio;
        if (floor > high[hi]! + eps || ceiling + eps < low[lo]!) return false;
        if (floor > low[hi]! + eps) { low[hi] = floor; changed = true; }
        if (ceiling + eps < high[lo]!) { high[lo] = ceiling; changed = true; }
      }
      if (!changed) return true;
    }
    return false;
  }

  function materialize(low: number[], high: number[], edges: Edge[], lean: 'model' | 'low' | 'high') {
    const colors = { ...base, ...pins };
    const current = packageColors({ colors });
    const placed = new Set<ColorToken>(Object.keys(pins) as PackageColorToken[]);
    const apart = (token: ColorToken) => !hueFailures(current).some(({ a, b }) =>
      (a === token && placed.has(b)) || (b === token && placed.has(a)));
    const order = tokens.map((_, i) => i).sort((a, b) => lean === 'high' ? high[b]! - high[a]! : low[a]! - low[b]!);
    for (const i of order) {
      const token = tokens[i]!;
      if (lock(token)) continue;
      const a = low[i]!, b = high[i]!;
      const preferred = full[token];
      const target = lean === 'low' ? a : lean === 'high' ? b : Math.min(b, Math.max(a, wanted[i]!));
      let chosen: string | undefined;
      const tryTone = (tone: string, l = y(tone)) => {
        if (l + eps < a || l > b + eps) return false;
        current[token] = tone;
        if (hues.has(token) && !apart(token)) return false;
        chosen = tone;
        return true;
      };
      if (!(lean === 'model' && tryTone(preferred)) &&
          ![target, (a + b) / 2, a, b].some((sample) => onRay(preferred, sample).some((tone) => tryTone(tone)))) {
        let candidate: { hex: string; y: number } | undefined;
        for (const tone of gray) if (tone.y + eps >= a && tone.y <= b + eps &&
            (!candidate || Math.abs(tone.y - target) < Math.abs(candidate.y - target))) candidate = tone;
        if (!(candidate && tryTone(candidate.hex, candidate.y))) {
          for (const tone of rays) {
            if ([target, (a + b) / 2, a, b].some((sample) => onRay(tone, sample).some((hex) => tryTone(hex)))) break;
          }
        }
      }
      if (!chosen) return null;
      colors[token as PackageColorToken] = chosen;
      placed.add(token);
      low[i] = high[i] = y(chosen);
      if (!propagate(low, high, edges)) return null;
    }
    return colors;
  }

  const direction = (edge: Edge) => wanted[edge.lo]! <= wanted[edge.hi]!;
  const flip = ({ lo, hi, ratio }: Edge): Edge => ({ lo: hi, hi: lo, ratio });
  // Sister designs often use the opposite polarity throughout. Try both coherent layouts first,
  // then branch only when a mixture of polarities is needed.
  for (const reverse of [false, true]) {
    const result = search([...lower], [...upper], [], pairs, reverse ? 'reverse' : 'model');
    if (result) return result;
  }
  if (coherentOnly) return null;
  branches = 0;

  function search(low: number[], high: number[], edges: Edge[], undecided: Edge[], coherent?: 'model' | 'reverse'): Colors | null {
    if (++branches > 52 || !propagate(low, high, edges)) return null;
    let rest = undecided;
    while (rest.length) {
      const forced: Edge[] = [];
      const open: Edge[] = [];
      for (const edge of rest) {
        const { lo, hi, ratio } = edge;
        const up = low[lo]! * ratio <= high[hi]! + eps;
        const down = low[hi]! * ratio <= high[lo]! + eps;
        if (!up && !down) return null;
        if (up && down) open.push(edge);
        else forced.push(up ? edge : { lo: hi, hi: lo, ratio });
      }
      rest = open;
      if (!forced.length) break;
      edges = [...edges, ...forced];
      if (!propagate(low, high, edges)) return null;
    }
    if (coherent && rest.length) {
      // Fixed/forced edges (including print ink) keep their polarity even when the open layout is reversed.
      edges = [...edges, ...rest.map((edge) => direction(edge) === (coherent === 'model') ? edge : flip(edge))];
      if (!propagate(low, high, edges)) return null;
      rest = [];
    }
    if (!rest.length) {
      for (const lean of ['model', 'low', 'high'] as const) {
        const result = materialize([...low], [...high], edges, lean);
        if (!result) continue;
        // These hue tokens have no WCAG edges: place them after their contrasting partner.
        for (const [a, b] of HUE_PAIRS.map(({ a, b }) => [a, b] as const)) {
          if (tokens.includes(b) || lock(b)) continue;
          const current = packageColors({ colors: result });
          const candidates = [current[b], ...rays, black, white];
          for (const tone of candidates) {
            current[b] = tone;
            if (!hueFailures(current).some((f) => f.a === a && f.b === b)) {
              result[b as PackageColorToken] = tone;
              break;
            }
          }
        }
        if (validate(result)) return result;
      }
      return null;
    }
    const slack = ({ lo, hi, ratio }: Edge) => Math.min(high[hi]! / low[lo]!, high[lo]! / low[hi]!) / ratio;
    const edge = rest.reduce((best, next) => slack(next) < slack(best) ? next : best);
    const reversed = flip(edge);
    const first = direction(edge) ? edge : reversed;
    const remaining = rest.filter((item) => item !== edge);
    return search([...low], [...high], [...edges, first], remaining) ??
      search(low, high, [...edges, first === edge ? reversed : edge], remaining);
  }

  return search(lower, upper, [], pairs);
}
