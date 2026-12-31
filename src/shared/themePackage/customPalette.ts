import { CONTRAST_PAIRS, HUE_PAIRS, contrastFailures, derivedContrastFailures, hueFailures, luminance, pairContrast, parseHex } from './contrast.ts';
import { blendHex, colorDistance, derivedOnlyColors, oklchToHex, toOklch } from './oklch.ts';
import type { ThemePackage } from './schema.ts';
import { packageColors } from './art.ts';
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
function closest(value: string, works: (value: string) => boolean, rotate = false): string | null {
  if (works(value)) return value;
  const { l, c, h } = toOklch(value);
  const alpha = value.slice(7);
  let best: string | null = null, distance = Infinity;
  const seen = new Set<string>();
  const tryColor = (hex: string) => {
    const candidate = hex + alpha;
    if (seen.has(candidate)) return;
    seen.add(candidate);
    const sample = toOklch(candidate);
    const tint2 = c ** 2 + sample.c ** 2 - 2 * c * sample.c * Math.cos((h - sample.h) * Math.PI / 180);
    const d = Math.sqrt((l - sample.l) ** 2 + Math.max(0, tint2));
    if (d < distance && works(candidate)) { distance = d; best = candidate; }
  };
  for (const hex of [black, white]) tryColor(hex);
  for (let i = 0; i <= 100; i++) {
    const lightness = i / 100;
    if (Math.abs(lightness - l) <= distance + 0.005) tryColor(oklchToHex({ l: lightness, c, h }));
  }
  if (rotate) {
    // A bounded coarse search, then refine around the best candidate. Confirm the rounded sRGB value, never the estimate.
    const lightnesses = [l, ...Array.from({ length: 13 }, (_, i) => i / 12)].sort((a, b) => Math.abs(a - l) - Math.abs(b - l));
    for (const lightness of lightnesses) {
      if (Math.abs(lightness - l) > distance + 0.005) continue;
      for (let shift = 0; shift < 360; shift += 20) {
        for (const chroma of [Math.max(c, 0.08), 0.16, 0.26]) tryColor(oklchToHex({ l: lightness, c: chroma, h: h + shift }));
      }
    }
    if (best) {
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
  const accent = closest(source('accent'), (value) => enough(onStrong, [value], 4.5)) ?? ink;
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
    accent, 'accent-strong': strong, 'accent-soft': accentSoft, 'accent-text': onStrong, 'on-strong': onStrong,
    border: blendHex(text, 0.22, surface), 'border-strong': ink,
    success, warning, danger, 'danger-strong': dangerStrong, 'success-soft': soft(success), 'warning-soft': soft(warning), 'danger-soft': soft(danger),
    focus: strong, 'icon-accent': strong, 'segment-on': strong, 'segment-off': soft(accent),
    'display-banner-bg': accent, 'display-banner-text': onStrong, 'display-banner-border': strong,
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
  for (const [open, rules] of requirements) {
    let ranges: [number, number][] = [[0, 1]];
    for (const { value, min } of rules) {
      const l = luminance(parseHex(value)) + 0.05;
      const below = l / min - 0.05, above = l * min - 0.05;
      ranges = ranges.flatMap(([lo, hi]) => {
        const next: [number, number][] = [];
        if (lo <= below) next.push([lo, Math.min(hi, below)]);
        if (hi >= above) next.push([Math.max(lo, above), hi]);
        return next;
      });
    }
    if (!ranges.length) failures.push({ kind: 'contrast', tokens: [...new Set(rules.map(({ pin }) => pin)), open],
      minimum: Math.max(...rules.map(({ min }) => min)) });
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

export function checkPalettePins(input: Input, pins: ColorOverrides, fixedAvatar: boolean) {
  const conflicts = pinConflicts(input, pins, fixedAvatar);
  // A suggestion for one pin need not resolve an independent conflict elsewhere in the form.
  const adjustments = PACKAGE_COLOR_TOKENS.flatMap((token) => {
    const requested = pins[token];
    if (requested === undefined) return [];
    const here = conflicts.filter(({ tokens }) => tokens.includes(token));
    if (!here.length) return [];
    const nearest = closest(requested, (value) => !pinConflicts(input, { ...pins, [token]: value }, fixedAvatar)
      .some(({ tokens }) => tokens.includes(token)), here.some(({ kind }) => kind === 'hue'));
    return [{ token, requested, nearest, issues: here }];
  });
  return { adjustments, issues: conflicts };
}

/** Fit user's pins to an existing design. Keep independent model colours, including the grounds.
 * First retint the accent family in the model's own lightness/chroma, then repair failing neighbours only.
 * If a model paints itself into a corner, its next round gets normal validator feedback, not dropped pins. */
export function fitPalettePins(input: Input, pins: ColorOverrides): Colors {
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
  if (!problems.length) return colors;
  for (const token of ordered) {
    if (!problems.some(({ tokens }) => tokens.includes(token))) continue;
    const checked = inspectPalette({ ...input, colors }, token);
    if (checked.nearest && checked.nearest !== colors[token]) {
      colors[token] = checked.nearest;
      problems = issues(colors, input.avatar);
      if (!problems.length) return colors;
    }
  }

  // A coupled change can have no path through individually valid steps. Try a complete witness then
  // restore model values wherever they fit, keeping the person's pins in both candidates.
  const witness = { ...deriveThemePalette(input, {}, pins).colors, ...pins };
  if (issues(witness, input.avatar).length) return colors;
  for (const token of [...ordered].reverse()) {
    const value = witness[token];
    if (Object.hasOwn(preferred, token)) witness[token] = preferred[token];
    else delete (witness as Partial<Colors>)[token];
    if (issues(witness, input.avatar, token).length) witness[token] = value;
  }
  return witness;
}
