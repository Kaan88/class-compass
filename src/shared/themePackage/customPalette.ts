import { AA, AA_LARGE, CONTRAST_PAIRS, HUE_PAIRS, avatarFeatureFailures, hslToRgb, contrastFailures, derivedContrastFailures, hueFailures, luminance, pairContrast, parseHex } from './contrast.ts';
import { blendHex, colorDistance, derivedOnlyColors, oklchToHex, toOklch } from './oklch.ts';
import type { ThemePackage } from './schema.ts';
import { packageColors } from './art.ts';
import { STYLE_LIMITS } from './limits.ts';
import { contrastWitness } from './paletteWitness.ts';
import { readableInk } from './wcag.ts';
import { PACKAGE_COLOR_TOKENS, type PackageColorToken, type ThemeColors } from './tokens.ts';

export const MAIN_COLORS = ['bg', 'surface', 'text', 'accent', 'deco-1', 'deco-2'] as const;
export type MainColors = Partial<Record<typeof MAIN_COLORS[number], string>>;
export type ColorOverrides = Partial<Record<PackageColorToken, string>>;
type Scheme = 'light' | 'dark';
type Colors = ThemePackage['colors'];
type Avatar = ThemePackage['avatar'];
type Input = Pick<ThemePackage, 'colors' | 'avatar' | 'scheme'>;
export type PaletteIssue = { kind: 'contrast' | 'hue'; tokens: string[]; actual?: number; minimum: number; tint?: boolean };
const black = '#000000', white = '#ffffff';

const derivedNeighbors = new Set(['bg', 'surface', 'border-strong', 'text', 'text-muted', 'accent-strong']);
const hueNeighbors = new Set(HUE_PAIRS.flatMap(({ a, b }) => [a, b]));
function issues(colors: Colors, avatar: Avatar, token?: PackageColorToken, full: ThemeColors = packageColors({ colors })): PaletteIssue[] {
  const derived = !token || derivedNeighbors.has(token) ? derivedContrastFailures(full, derivedOnlyColors(full), true) : [];
  return [
    ...contrastFailures(full, avatar, token).concat(derived)
      .map(({ fg, bg, or, ratio, min }): PaletteIssue => ({ kind: 'contrast',
        tokens: [fg, bg, ...(or ? [or] : []), ...(bg === 'celebration-scrim' ? ['bg']
          : bg === 'band' || (bg === 'scene-scrim' && colors['scene-scrim'] === undefined) ? ['surface'] : [])],
        actual: ratio, minimum: min })),
    ...(!token || hueNeighbors.has(token) ? hueFailures(full) : [])
      .map(({ a, b, degrees, min, grey }): PaletteIssue => ({ kind: 'hue', tokens: [a, b],
        actual: grey ? colorDistance(full[a], full[b]).tint : degrees, minimum: grey ? 0.06 : min, tint: grey })),
  ].filter((issue) => !token || issue.tokens.includes(token));
}
/** Approximate nearest in OKLab: search the requested hue first, then the sRGB alternatives.
 * Never offer an untested colour. Preserve alpha for editable translucent layers. */
function closest(value: string, works: (value: string) => boolean, rotate = false, more: () => boolean = () => true): string | null {
  if (works(value)) return value;
  const { l, c, h } = toOklch(value);
  const alpha = value.slice(7);
  let best: string | null = null, distance = Infinity;
  const seen = new Set<string>();
  const tryColor = (hex: string) => {
    const candidate = hex + alpha;
    if (seen.has(candidate) || !more()) return;
    seen.add(candidate);
    const sample = toOklch(candidate);
    const tint2 = c ** 2 + sample.c ** 2 - 2 * c * sample.c * Math.cos((h - sample.h) * Math.PI / 180);
    const d = Math.sqrt((l - sample.l) ** 2 + Math.max(0, tint2));
    if (d < distance && works(candidate)) { distance = d; best = candidate; }
  };
  for (const hex of [black, white]) tryColor(hex);
  for (let i = 0; i <= 100 && more(); i++) {
    const lightness = i / 100;
    if (Math.abs(lightness - l) <= distance + 0.005) tryColor(oklchToHex({ l: lightness, c, h }));
  }
  if (rotate && more()) {
    // A bounded coarse search, then refine around the best candidate. Confirm the rounded sRGB value, never the estimate.
    const lightnesses = [l, ...Array.from({ length: 13 }, (_, i) => i / 12)].sort((a, b) => Math.abs(a - l) - Math.abs(b - l));
    for (const lightness of lightnesses) {
      if (Math.abs(lightness - l) > distance + 0.005) continue;
      for (let shift = 0; shift < 360 && more(); shift += 20) {
        for (const chroma of [Math.max(c, 0.08), 0.16, 0.26]) tryColor(oklchToHex({ l: lightness, c: chroma, h: h + shift }));
      }
      if (!more()) break;
    }
    if (best && more()) {
      const sample = toOklch(best);
      for (const dl of [-0.04, -0.02, 0, 0.02, 0.04]) {
        for (const dh of [-10, -5, 0, 5, 10]) tryColor(oklchToHex({ ...sample, l: sample.l + dl, h: sample.h + dh }));
      }
    }
  }
  return best;
}

const enough = (fg: string, bgs: string[], min: number) => bgs.every((bg) => pairContrast(fg, bg) >= min);

/** Inspect an all-settings edit without changing any of its other values. */
export function inspectPalette(input: Input, token: PackageColorToken) {
  const full = packageColors(input);
  const here = issues(input.colors, input.avatar, token, full);
  const original = full[token];
  const fallback = token === 'surface' && input.colors['scene-scrim'] === undefined;
  return { issues: here, nearest: here.length ? closest(original, (value) => {
    full[token] = value;
    if (fallback) full['scene-scrim'] = value;
    return !issues(input.colors, input.avatar, token, full).length;
  }, here.some((issue) => issue.kind === 'hue')) : original };
}

/** Simple controls generate a complete palette. Advanced overrides are considered together first (e.g.
 * both colours of a button). A conflict is reported; an override is not silently replaced. */
export function deriveThemePalette(input: Input, main: MainColors, overrides: ColorOverrides = {}, scheme: Scheme = input.scheme ?? 'light') {
  return derive(input, main, overrides, scheme, true);
}

function derive(input: Input, main: MainColors, overrides: ColorOverrides, scheme: Scheme, tryExact: boolean):
  { colors: Colors; adjustments: Array<{ token: PackageColorToken; requested: string; nearest: string | null; issues: PaletteIssue[] }>; issues: PaletteIssue[] } {
  const dark = scheme === 'dark';
  const inputColors = packageColors(input);
  const desired = { ...main, ...overrides };
  const source = (token: keyof MainColors) => desired[token] ?? inputColors[token];
  const ink = dark ? white : black, onStrong = dark ? black : white;
  // Leave room for 7:1 text and a further family of interactive colours using the opposite ink.
  const ground = (color: string) => closest(color, (value) => enough(ink, [value], dark ? 8 : 11.5)) ?? onStrong;
  const bg = ground(source('bg')), surface = ground(source('surface'));
  const bgs = [surface, bg];
  const text = closest(source('text'), (value) => enough(value, bgs, 7)) ?? ink;
  const soft = (tint: string) => {
    const value = blendHex(tint, 0.09, surface);
    return enough(text, [value], 4.5) ? value : surface;
  };
  const vivid = (color: string, grounds = bgs, also: (value: string) => boolean = () => true) =>
    closest(color, (value) => enough(value, grounds, 4.5) && enough(onStrong, [value], 4.5) && also(value), true);
  const accent = source('accent');
  const accentText = readableInk(onStrong, accent);
  const accentSoft = soft(accent);
  const strong = vivid(blendHex(accent, 0.78, ink), [...bgs, accentSoft]) ?? ink;
  const separated = (a: string, b: string) =>
    !hueFailures({ accent: a, 'accent-strong': a, danger: b, 'danger-strong': b, warning: b }).length;
  const status = (preferred: string, apart: (value: string) => boolean = () => true) =>
    vivid(preferred, [surface, soft(preferred)], (value) => apart(value) && enough(value, [soft(value)], 4.5)) ?? ink;
  const success = status(dark ? '#62df95' : '#217349');
  const warning = status(dark ? '#ffd35c' : '#855300', (value) => separated(accent, value));
  const danger = status(dark ? '#ff8580' : '#ac312b', (value) => separated(accent, value));
  const dangerStrong = closest(danger, (value) => separated(strong, value) && enough(onStrong, [value], 4.5), true) ?? danger;
  const deco1 = source('deco-1'), deco2 = source('deco-2');
  const deco3 = blendHex(deco1, 0.5, deco2);
  const base: Colors = { ...input.colors, bg, surface, 'surface-2': surface, 'scene-scrim': surface,
    text, 'text-muted': closest(blendHex(text, 0.8, surface), (value) => enough(value, bgs, 4.5)) ?? ink,
    accent, 'accent-strong': strong, 'accent-soft': accentSoft, 'accent-text': accentText, 'on-strong': onStrong,
    border: blendHex(text, 0.22, surface), 'border-strong': ink,
    success, warning, danger, 'danger-strong': dangerStrong, 'success-soft': soft(success), 'warning-soft': soft(warning), 'danger-soft': soft(danger),
    focus: strong, 'icon-accent': strong, 'segment-on': strong, 'segment-off': soft(accent),
    'display-banner-bg': accent, 'display-banner-text': accentText, 'display-banner-border': strong,
    'counter-accent': strong, 'counter-accent-edge': strong,
    'deco-1': deco1, 'deco-2': deco2, 'deco-3': deco3, pattern: deco3,
    'art-sky': soft(deco1), 'art-ground': soft(deco2), 'art-light': surface,
    'mascot-body': deco1, 'mascot-belly': surface, 'mascot-accent': deco2, 'mascot-ink': ink, 'mascot-cheek': deco3,
    'avatar-ink': black, 'avatar-white': white,
  };
  // The scrim can be brighter than a dark card or darker than a light card, independently of the scheme.
  if (derivedContrastFailures(packageColors({ colors: base }), derivedOnlyColors(base), true).some(({ bg }) => bg === 'celebration-scrim')) {
    base['border-strong'] = closest(ink, (value) => enough(value, [surface], 3) &&
      derivedContrastFailures(packageColors({ colors: { ...base, 'border-strong': value } }), derivedOnlyColors(base), true)
        .every(({ bg }) => bg !== 'celebration-scrim')) ?? ink;
  }
  for (const [i, tone] of [deco1, warning, deco2, danger].entries()) {
    base[`level-${i}` as PackageColorToken] = soft(tone);
    base[`level-edge-${i}` as PackageColorToken] = tone;
  }
  for (const [key, h] of [['teal', 185], ['plum', 315], ['rust', 42], ['leaf', 133], ['berry', 350]] as const) {
    const tone = oklchToHex({ l: dark ? 0.73 : 0.49, c: 0.13, h });
    base[`counter-${key}`] = closest(tone, (value) => enough(value, [surface], 3)) ?? ink;
    base[`counter-${key}-edge`] = base[`counter-${key}`];
  }
  const initialsPass = (color: string) => !contrastFailures(packageColors({ colors: { ...base, 'avatar-text': color } }), input.avatar)
    .some(({ avatar }) => avatar);
  base['avatar-text'] = [inputColors['avatar-text'], white, black].find(initialsPass) ?? inputColors['avatar-text'];
  // Surface normalization is only a construction aid. Restore desired simple values if the
  // completed palette actually passes with them, including mutually dependent colours.
  const colors = { ...base };
  const pins = PACKAGE_COLOR_TOKENS.filter((token) => desired[token] !== undefined);
  const apply = (token: PackageColorToken) => { colors[token] = desired[token]!; };
  pins.forEach(apply);
  let problems = issues(colors, input.avatar);
  const removed: PackageColorToken[] = [];
  // Release simple controls before advanced pins. Avoid touching any pin not involved in a failure.
  for (const token of [...pins.filter((key) => overrides[key] === undefined), ...pins.filter((key) => overrides[key] !== undefined)]) {
    if (!problems.some(({ tokens }) => tokens.includes(token)) || colors[token] === base[token]) continue;
    colors[token] = base[token];
    removed.push(token);
    problems = issues(colors, input.avatar);
  }
  // A second pass restores compatible pins that were initially part of a chain of conflicts.
  for (const token of [...removed].reverse()) {
    apply(token);
    if (issues(colors, input.avatar).some(({ tokens }) => tokens.includes(token))) colors[token] = base[token];
  }
  if (tryExact && (pins.some((token) => desired[token] !== colors[token]) || issues(colors, input.avatar).length)) {
    const start = { ...input, colors: base, scheme };
    if (!pinConflicts(start, desired, true).length) {
      const coherent = paletteWitness(start, desired, true, true);
      if (coherent) return { colors: coherent.colors, adjustments: [], issues: [] };
      const alternate = { ...start, colors: derive(input, {}, {}, dark ? 'light' : 'dark', false).colors };
      const exact = paletteWitness(alternate, desired, true, true) ?? paletteWitness(start, desired) ??
        paletteWitness(alternate, desired);
      if (exact) return { colors: exact.colors, adjustments: [], issues: [] };
    }
  }
  const adjustments = pins.filter((token) => desired[token] !== colors[token]).map((token) => {
    const checked = inspectPalette({ ...input, colors: { ...colors, [token]: desired[token]! } }, token);
    const nearest = checked.nearest ?? (issues(colors, input.avatar, token).length ? null : colors[token]);
    return { token, requested: desired[token]!, nearest, issues: checked.issues };
  });
  return { colors, adjustments, issues: issues(colors, input.avatar) };
}

/** Check only contradictions imposed by the pins themselves, not by an arbitrary example theme.
 * WCAG contrast with a fixed colour admits at most two luminance intervals. An empty intersection
 * proves that no choice of hue, scheme or chroma for the open partner could work. */
function pinConflicts(input: Input, pins: ColorOverrides, fixedAvatar: boolean): PaletteIssue[] {
  const requirements = new Map<string, { value: string; pin: string; min: number }[]>();
  const failures: PaletteIssue[] = [];
  const fixed = pins as Partial<ThemeColors>;
  for (const { fg, bg, min } of CONTRAST_PAIRS) {
    const a = fixed[fg], b = fixed[bg];
    if (a && b) {
      const actual = pairContrast(a, b);
      if (actual < min) failures.push({ kind: 'contrast', tokens: [fg, bg], actual, minimum: min });
    } else if (a || b) {
      const open = a ? bg : fg;
      const rule = { value: (a ?? b)!, pin: a ? fg : bg, min };
      requirements.set(open, [...requirements.get(open) ?? [], rule]);
    }
  }
  const rangesByOpen = new Map<string, [number, number][]>();
  for (const [open, rules] of requirements) {
    let ranges: [number, number][] = [[0, 1]];
    for (const { value, min, pin } of rules) {
      const l = luminance(parseHex(value)) + 0.05;
      const below = l / min - 0.05, above = l * min - 0.05;
      if (below < 0 && above > 1)
        failures.push({ kind: 'contrast', tokens: [pin, open],
          actual: Math.max(l / 0.05, 1.05 / l), minimum: min });
      ranges = ranges.flatMap(([lo, hi]) => {
        const next: [number, number][] = [];
        if (lo <= below) next.push([lo, Math.min(hi, below)]);
        if (hi >= above) next.push([Math.max(lo, above), hi]);
        return next;
      });
    }
    rangesByOpen.set(open, ranges);
    if (!ranges.length) failures.push({ kind: 'contrast', tokens: [...new Set(rules.map(({ pin }) => pin)), open],
      minimum: Math.max(...rules.map(({ min }) => min)) });
  }
  // Two open partners can both have nonempty ranges, yet never contrast with each other.
  for (const { fg, bg, min } of CONTRAST_PAIRS) {
    const a = rangesByOpen.get(fg), b = rangesByOpen.get(bg);
    if (!a?.length || !b?.length) continue;
    const best = Math.max(...a.flatMap(([alo, ahi]) => b.map(([blo, bhi]) =>
      Math.max((ahi + 0.05) / (blo + 0.05), (bhi + 0.05) / (alo + 0.05)))));
    if (best + 1e-10 < min) failures.push({ kind: 'contrast',
      tokens: [...new Set([...requirements.get(fg)!, ...requirements.get(bg)!].map(({ pin }) => pin)), fg, bg],
      actual: best, minimum: min });
  }
  const pinned = (token: string) => Object.hasOwn(pins, token);
  const colors = { ...input.colors, ...pins };
  const full = packageColors({ colors });
  for (const { a, b, degrees, min, grey } of hueFailures(full)) {
    if (pinned(a) && pinned(b)) failures.push({ kind: 'hue', tokens: [a, b], minimum: grey ? 0.06 : min,
      actual: grey ? colorDistance(full[a], full[b]).tint : degrees, tint: grey });
  }
  if (pinned('avatar-ink') && pinned('avatar-white')) {
    failures.push(...issues(colors, input.avatar, 'avatar-ink', full).filter(({ tokens }) => tokens.every(pinned)));
  }
  if (fixedAvatar && pinned('avatar-text')) {
    const worst = issues(colors, input.avatar, 'avatar-text', full)[0];
    if (worst) failures.push(worst);
  }
  if (pinned('bg') && pinned('surface') && pinned('border-strong')) {
    failures.push(...issues(colors, input.avatar, 'border-strong', full)
      .filter(({ tokens }) => tokens.includes('celebration-scrim')));
  }
  return failures;
}

type PaletteWitness = { colors: Colors; avatar: Avatar };

function initialsInk(colors: Colors, avatar: Avatar, pinned?: string) {
  const full = packageColors({ colors });
  const fits = (ink: string) => !contrastFailures({ ...full, 'avatar-text': ink }, avatar, 'avatar-text').length;
  if (pinned !== undefined) return fits(pinned) ? pinned : undefined;
  for (const ink of [full['avatar-text'], white, black]) if (fits(ink)) return ink;
  // Each circle admits two intervals. Intersect them before searching sRGB.
  let intervals: [number, number][] = [[0.05, 1.05]];
  for (let hue = 0; hue < 360 && intervals.length; hue += 5) {
    for (const [lightness, min] of [[avatar.lightness, AA_LARGE], [avatar.lightnessSmall, AA]] as const) {
      const l = luminance(hslToRgb(hue, avatar.saturation, lightness)) + 0.05;
      intervals = intervals.flatMap(([a, b]) => {
        const out: [number, number][] = [];
        if (a <= l / min) out.push([a, Math.min(b, l / min)]);
        if (b >= l * min) out.push([Math.max(a, l * min), b]);
        return out;
      });
    }
  }
  return intervals.length ? closest(full['avatar-text'], (ink) => {
    const l = luminance(parseHex(ink)) + 0.05;
    return intervals.some(([a, b]) => a <= l && l <= b) && fits(ink);
  }, true) ?? undefined : undefined;
}

/** Retain exact pins; model colours and avatar settings not selected by the person are free. */
export function paletteWitness(input: Input, pins: ColorOverrides, fixedAvatar = true, coherentOnly = false): PaletteWitness | null {
  if (pinConflicts(input, pins, fixedAvatar).length) return null;
  const { avatar } = input;
  const [dim, bright] = STYLE_LIMITS.avatarLightness;
  const profiles = fixedAvatar ? [avatar] : [avatar, ...[dim, bright].map((lightness) =>
    ({ saturation: 0, lightness, lightnessSmall: lightness }))];
  let profile: { avatar: Avatar; ink: string } | undefined;
  for (const avatar of profiles) {
    const ink = initialsInk(input.colors, avatar, pins['avatar-text']);
    if (ink !== undefined) { profile = { avatar, ink }; break; }
  }
  if (!profile) return null;
  const initial = { ...input.colors, ...pins, 'avatar-text': profile.ink };
  // Let an unconstrained avatar rim/ink go all the way to either extreme when necessary.
  for (const token of ['avatar-ink', 'avatar-white'] as const) {
    if (pins[token] !== undefined) continue;
    const full = packageColors({ colors: initial });
    const other = token === 'avatar-ink' ? 'avatar-white' : 'avatar-ink';
    const colors = [initial[token], white, black];
    if (pins[other] === undefined && issues(initial, profile.avatar, token, full).length) {
      initial['avatar-ink'] = black; initial['avatar-white'] = white;
    } else {
      const found = colors.find((ink) => !issues({ ...initial, [token]: ink }, profile.avatar, token).length);
      if (found) initial[token] = found;
    }
  }
  // These colours are not assigned by the contrast graph. Trying graph layouts cannot fix them.
  if (avatarFeatureFailures(packageColors({ colors: initial })).length) return null;
  const accept = (colors: Colors) => {
    if (pins['border-strong'] === undefined && issues(colors, profile.avatar, 'border-strong').length) {
      const candidate = [black, white].find((value) => !issues({ ...colors, 'border-strong': value }, profile.avatar, 'border-strong').length);
      if (candidate) colors['border-strong'] = candidate;
    }
    return !issues(colors, profile.avatar).length;
  };
  const direct = { ...initial };
  const model = { ...input.colors, 'avatar-text': initial['avatar-text'], 'avatar-ink': initial['avatar-ink'], 'avatar-white': initial['avatar-white'] };
  const colors = accept(direct) ? direct : contrastWitness(model, pins, accept, coherentOnly);
  return colors ? { colors, avatar: profile.avatar } : null;
}

type PaletteAdjustment = { token: PackageColorToken; requested: string; nearest: string; issues: PaletteIssue[] };
type PaletteAlternative = {
  replacement: ColorOverrides;
  adjustments: PaletteAdjustment[];
  avatarAdjustment: { requested: Avatar; nearest: Avatar } | null;
};

/** Search outwards, then narrow the first checked interval down to the rounded sRGB boundary.
 * Sampling in both directions matters: contrast can have a dark and a light solution. */
function alongLightness(requested: string, end: number, chroma: number, fit: (value: string) => PaletteWitness | null, more: () => boolean) {
  const { l, h } = toOklch(requested);
  const seen = new Map<string, PaletteWitness | null>();
  const probe = (part: number) => {
    const value = oklchToHex({ l: l + part * (end - l), c: chroma, h }) + requested.slice(7);
    if (!seen.has(value)) seen.set(value, value === requested ? null : fit(value));
    return seen.get(value);
  };
  const steps = Math.max(1, Math.ceil(Math.abs(end - l) / 0.025));
  for (let i = 0; i <= steps && more(); i++) {
    let hi = i / steps;
    let found = probe(hi);
    if (!found) continue;
    let lo = Math.max(0, (i - 1) / steps);
    for (let j = 0; j < 6 && more(); j++) {
      const mid = (lo + hi) / 2;
      const next = probe(mid);
      if (next) { hi = mid; found = next; }
      else lo = mid;
    }
    return found;
  }
  return null;
}

/** Preflight offers checked sets of pins, not individually plausible but incompatible changes. */
export function checkPalettePins(input: Input, pins: ColorOverrides, fixedAvatar: boolean, alternate?: Colors) {
  const fit = (trial: ColorOverrides, fixed: boolean, seed?: PaletteWitness, coherentOnly = false) =>
    (seed ? paletteWitness({ ...input, ...seed }, trial, true, true) : null) ??
    paletteWitness(input, trial, fixed, true) ??
    (alternate ? paletteWitness({ ...input, colors: alternate }, trial, fixed, true) : null) ??
    (coherentOnly ? null : paletteWitness(input, trial, fixed) ??
      (alternate ? paletteWitness({ ...input, colors: alternate }, trial, fixed) : null));
  const conflicts = pinConflicts(input, pins, fixedAvatar);
  const witness = conflicts.length ? null : fit(pins, fixedAvatar);
  if (witness) return { witness, adjustments: [], issues: [], replacement: null, avatarAdjustment: null, alternatives: [] };
  const pinned = PACKAGE_COLOR_TOKENS.filter((token) => pins[token] !== undefined);
  const avatarImpossible = fixedAvatar && !initialsInk(input.colors, input.avatar);
  const reasons: PaletteIssue[] = conflicts.length ? conflicts : avatarImpossible ? [{
    kind: 'contrast', tokens: ['avatar-text', 'avatar'], minimum: AA,
  }] : [{ kind: 'contrast', tokens: pinned, minimum: AA }];
  const fixed = fixedAvatar && !avatarImpossible;
  const ranked = new Map<string, { alternative: PaletteAlternative; distance: number }>();
  // Preserve the exact-fit search above. Bound only the optional optimization of replacement sets.
  // A whole-palette fit costs more than one local RGB/contrast probe, so count them separately.
  const simple = pinned.every((token) => (MAIN_COLORS as readonly string[]).includes(token));
  let samples = simple ? 900 : 220;
  let searches = simple ? 38 : 12;
  const trialFit = (trial: ColorOverrides, seed?: PaletteWitness) => {
    if (searches <= 0 || pinConflicts(input, trial, fixed).length) return null;
    searches--;
    return fit(trial, fixed, seed, true);
  };
  const consider = (candidate: PaletteWitness) => {
    const replacement = Object.fromEntries(pinned.map((token) => [token, candidate.colors[token]]));
    const adjustments = pinned.filter((token) => pins[token] !== candidate.colors[token]).map((token) =>
      ({ token, requested: pins[token]!, nearest: candidate.colors[token], issues: reasons.filter(({ tokens }) => tokens.includes(token)) }));
    const distance = adjustments.reduce((sum, { requested, nearest }) => sum + colorDistance(requested, nearest).all, 0);
    const avatarAdjustment = avatarImpossible ? { requested: input.avatar, nearest: candidate.avatar } : null;
    if (adjustments.length || avatarAdjustment) ranked.set(JSON.stringify(replacement),
      { alternative: { replacement, adjustments, avatarAdjustment }, distance });
  };

  const repair = (kept: ColorOverrides, token: PackageColorToken, seed: PaletteWitness, localOnly = false) => {
    const requested = pins[token]!;
    const { c } = toOklch(requested);
    const found: PaletteWitness[] = [];
    const more = () => samples > 0 && (localOnly || searches > 0);
    const fits = (value: string) => {
      if (!more()) return null;
      samples -= token.startsWith('avatar-') ? 4 : 1;
      const trial = { ...kept, [token]: value };
      if (localOnly) {
        const colors = { ...seed.colors, [token]: value };
        return issues(colors, seed.avatar, token).length ? null : { ...seed, colors };
      }
      return trialFit(trial, seed);
    };
    for (const strength of [1, 0.75, 0.5, 0.25, 0]) {
      for (const end of [0, 1]) {
        const candidate = alongLightness(requested, end, c * strength, fits, more);
        if (candidate) found.push(candidate);
      }
      if (found.length || c < 0.001) break;
    }
    if (more() && !found.length && conflicts.some(({ kind, tokens }) => kind === 'hue' && tokens.includes(token))) {
      const checked = new Map<string, PaletteWitness>();
      const value = closest(requested, (sample) => {
        const candidate = fits(sample);
        if (candidate) checked.set(sample, candidate);
        return candidate !== null;
      }, true, more);
      const candidate = value && checked.get(value);
      if (candidate) found.push(candidate);
    }
    return found;
  };

  // Compare both directions for each pin independently; do not prefer the first token in a conflict.
  for (const token of pinned) {
    if (conflicts.some(({ tokens }) => !tokens.includes(token))) continue;
    const kept = { ...pins };
    delete kept[token];
    const seed = trialFit(kept);
    if (seed) repair(kept, token, seed).forEach(consider);
  }
  const nearestRepair = (kept: ColorOverrides, token: PackageColorToken, seed: PaletteWitness) => {
    const local = repair(kept, token, seed, true).filter(({ colors, avatar }) => !issues(colors, avatar).length);
    const candidates = local.length ? local : repair(kept, token, seed);
    return candidates.sort((a, b) =>
      colorDistance(pins[token]!, a.colors[token]).all - colorDistance(pins[token]!, b.colors[token]).all)[0];
  };
  if (!ranked.size) {
    // Multiple incompatible pins: accumulate a checked set. Repair each rejected pin against the
    // whole set so even the fallback cannot quietly replace a chosen hue with a template colour.
    const initial = fit({}, fixed);
    for (const order of [pinned, [...pinned].reverse()]) {
      if (!initial) break;
      const kept: ColorOverrides = {};
      let candidate: PaletteWitness = initial;
      for (const token of order) {
        const exact = { ...candidate.colors, [token]: pins[token]! };
        const next = !issues(exact, candidate.avatar, token).length ? { ...candidate, colors: exact } :
          trialFit({ ...kept, [token]: pins[token]! }, candidate) ?? nearestRepair(kept, token, candidate);
        if (next) candidate = next;
        // Once considered, constrain this token in subsequent searches even if we hit the budget.
        kept[token] = candidate.colors[token];
      }
      if (!issues(candidate.colors, candidate.avatar).length) consider(candidate);
    }
  }
  const alternatives = [...ranked.values()].sort((a, b) => a.distance - b.distance).slice(0, 3).map(({ alternative }) => alternative);
  const first = alternatives[0];
  return { witness: null, adjustments: first?.adjustments ?? [], issues: reasons, replacement: first?.replacement ?? null,
    avatarAdjustment: first?.avatarAdjustment ?? null, alternatives };
}

/** Fit user's pins to an existing design. Keep independent model colours, including the grounds.
 * First retint the accent family in the model's own lightness/chroma, then repair failing neighbours only.
 * If a model paints itself into a corner, its next round gets normal validator feedback, not dropped pins. */
export function fitPalettePins(input: Input, pins: ColorOverrides, fallback?: PaletteWitness | null): PaletteWitness | null {
  const colors = { ...input.colors, ...pins };
  if (pins.accent !== undefined && pins.accent !== input.colors.accent) {
    const { h, c } = toOklch(pins.accent);
    const family: readonly PackageColorToken[] = ['accent-strong', 'accent-soft', 'counter-accent', 'counter-accent-edge'];
    for (const token of family) {
      if (pins[token] !== undefined) continue;
      const current = toOklch(colors[token]);
      colors[token] = oklchToHex({ l: current.l, c: Math.min(current.c, c), h });
    }
  }
  const preferred = { ...colors };
  const open = PACKAGE_COLOR_TOKENS.filter((token) => pins[token] === undefined);
  // Settle ink and closely related tints before considering a background change.
  const primary = new Set<PackageColorToken>(MAIN_COLORS);
  const ordered = [...open.filter((token) => !primary.has(token)), ...open.filter((token) => primary.has(token))];
  let problems = issues(colors, input.avatar);
  if (!problems.length) return { colors, avatar: input.avatar };
  for (const token of ordered) {
    if (!problems.some(({ tokens }) => tokens.includes(token))) continue;
    const checked = inspectPalette({ ...input, colors }, token);
    if (checked.nearest && checked.nearest !== colors[token]) {
      colors[token] = checked.nearest;
      problems = issues(colors, input.avatar);
      if (!problems.length) return { colors, avatar: input.avatar };
    }
  }

  // A coupled change can have no path through individually valid steps. Try a complete witness then
  // restore model values wherever they fit, keeping the person's pins in both candidates.
  const fallbackInk = fallback && initialsInk(fallback.colors, input.avatar, pins['avatar-text']);
  const model = { ...input, colors: preferred };
  const modelFit = paletteWitness(model, pins) ??
    (fallback ? paletteWitness({ ...model, avatar: fallback.avatar }, pins) : null);
  const best = modelFit ?? (fallback && fallbackInk ?
    { colors: { ...fallback.colors, 'avatar-text': fallbackInk }, avatar: input.avatar } : fallback);
  if (!best) return null;
  let witness = { ...best.colors };
  // Some of the model's original colours (e.g. both grounds and ink) must move together.
  const modelGround = { ...witness, ...Object.fromEntries(
    (['bg', 'surface', 'scene-scrim', 'surface-2', 'text', 'text-muted'] as const)
      .filter((token) => preferred[token] !== undefined).map((token) => [token, preferred[token]])) };
  if (!issues(modelGround, best.avatar).length) witness = modelGround;
  for (const token of [...ordered].reverse()) {
    const value = witness[token];
    if (Object.hasOwn(preferred, token)) witness[token] = preferred[token];
    else delete (witness as Partial<Colors>)[token];
    if (issues(witness, best.avatar, token).length) witness[token] = value;
  }
  return { colors: witness, avatar: best.avatar };
}
