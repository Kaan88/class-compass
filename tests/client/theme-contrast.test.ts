/**
 * Theming 2 colour rules (S56a, D-322; THM-1, THM-4):
 * - the accent hue rule: accent against danger and warning, and the pressed pair, at least
 *   `ACCENT_HUE_MIN` OKLCH degrees apart, checked on the six Theming 2 palettes (the art folders'
 *   accents, Strawberry Milk with the pair chosen in D-322; its source pair fails, 23°);
 * - the derived-only tokens `band` and `celebration-scrim` (formula, overrides) for every built-in and
 *   every example package, and their contrast pairs;
 * - the OKLCH maths against known values.
 * Fictional data only.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { THEME_LIST, THEMES } from '../../src/client/themes/registry.ts';
import { themeTokens } from '../../src/client/themes/css.ts';
import { packageColors } from '../../src/shared/themePackage/art.ts';
import { ACCENT_HUE_MIN, contrastFailures, derivedContrastFailures, hueDistance, hueFailures, oklchToHex, pairContrast, toOklch } from '../../src/shared/themePackage/contrast.ts';
import { deriveThemePalette } from '../../src/shared/themePackage/customPalette.ts';
import { derivedOnlyColors } from '../../src/shared/themePackage/oklch.ts';
import { CELEBRATION_SCRIM, COLOR_TOKENS, COUNTER_FILLS, DERIVED_ONLY_TOKENS, PACKAGE_COLOR_TOKENS } from '../../src/shared/themePackage/tokens.ts';

const ROOT = join(import.meta.dirname, '..', '..');
const EXAMPLES = join(ROOT, 'docs', 'examples');

/** The six palettes' hue-relevant colours (brief 4.1 accents; danger/warning from the art folders). */
const PALETTES = {
  explorer: { accent: '#305F4D', 'accent-strong': '#244a3c', danger: '#b3261e', 'danger-strong': '#8c1d17', warning: '#8a5100' },
  deepsea: { accent: '#14647B', 'accent-strong': '#0e4b5d', danger: '#A13649', 'danger-strong': '#7e2a39', warning: '#80571B' },
  football: { accent: '#1855A1', 'accent-strong': '#123D78', danger: '#A13649', 'danger-strong': '#7e2a39', warning: '#855114' },
  arena: { accent: '#3045B8', 'accent-strong': '#25358D', danger: '#A13649', 'danger-strong': '#7e2a39', warning: '#805015' },
  popstage: { accent: '#5044A4', 'accent-strong': '#37307A', danger: '#A13649', 'danger-strong': '#7e2a39', warning: '#805311' },
  /** D-322, option (a), candidate D: accent toward magenta (OKLCH 344°), danger toward brick red (35°, chroma 0.16). */
  'strawberry-milk': { accent: '#b52488', 'accent-strong': '#911c6d', danger: '#ab3516', 'danger-strong': '#892407', warning: '#8a5100' },
} as const;
const STRAWBERRY_SOURCE = { accent: '#c2185b', 'accent-strong': '#9c1249', danger: '#b3261e', 'danger-strong': '#8c1d17', warning: '#8a5100' };

const hue = (hex: string) => toOklch(hex).h;

describe('accent hue rule (S56a, D-322)', () => {
  it('passes for the six Theming 2 palettes, the five art palettes with a wide margin', () => {
    for (const [key, p] of Object.entries(PALETTES)) expect(hueFailures(p), key).toEqual([]);
    for (const key of ['explorer', 'deepsea', 'football', 'arena', 'popstage'] as const) {
      const p = PALETTES[key];
      expect(hueDistance(hue(p.accent), hue(p.danger)), key).toBeGreaterThanOrEqual(ACCENT_HUE_MIN + 35);
    }
  });

  it('the Theming 2 themes carry exactly these colours (S56g, D-321)', () => {
    for (const key of ['deepsea', 'football', 'arena', 'popstage', 'strawberry-milk'] as const) {
      const c = THEMES[key].colors;
      for (const [token, value] of Object.entries(PALETTES[key])) expect(c[token as keyof typeof c], `${key} ${token}`).toBe(value.toLowerCase());
    }
  });

  it('measures the gaps the brief measured (accent vs danger)', () => {
    const gap = (p: { accent: string; danger: string }) => Math.round(hueDistance(hue(p.accent), hue(p.danger)));
    expect(gap(PALETTES.explorer)).toBe(138);
    expect(gap(PALETTES.deepsea)).toBe(151);
    expect(gap(PALETTES.football)).toBe(117);
    expect(gap(PALETTES.arena)).toBe(104);
    expect(gap(PALETTES.popstage)).toBe(89);
    expect(gap(STRAWBERRY_SOURCE)).toBe(23);
  });

  it('refuses Strawberry Milk’s source pair and accepts the D-322 pair, which keeps the look close', () => {
    expect(hueFailures(STRAWBERRY_SOURCE).map((f) => `${f.a}/${f.b}`)).toEqual(['accent/danger', 'accent-strong/danger-strong']);
    const chosen = PALETTES['strawberry-milk'];
    expect(hueDistance(hue(chosen.accent), hue(chosen.danger))).toBeGreaterThanOrEqual(ACCENT_HUE_MIN);
    // Still a raspberry pink (hue within 25° of the source, same lightness band) and white text passes AA on both.
    expect(hueDistance(hue(chosen.accent), hue(STRAWBERRY_SOURCE.accent))).toBeLessThanOrEqual(25);
    expect(Math.abs(toOklch(chosen.accent).l - toOklch(STRAWBERRY_SOURCE.accent).l)).toBeLessThan(0.03);
    expect(pairContrast('#ffffff', chosen.accent)).toBeGreaterThanOrEqual(4.5);
    expect(pairContrast('#ffffff', chosen.danger)).toBeGreaterThanOrEqual(4.5);
    expect(pairContrast('#ffffff', chosen['accent-strong'])).toBeGreaterThanOrEqual(7);
    // Danger stays a red, clearly apart from warning (30°; Explorer's own pair is 36°; both are shape-coded anyway).
    expect(hueDistance(hue(chosen.danger), hue(chosen.warning))).toBeGreaterThanOrEqual(28);
  });

  it('sets the threshold between the brief’s option (a) range and the narrowest art palette', () => {
    expect(ACCENT_HUE_MIN).toBe(50);
  });
});

const inkPair = { ...THEMES.explorer.colors, 'accent-text': '#ffffff', 'accent-strong': '#123d78' };

describe('derived-only tokens (S56a, D-322; S61, D-368)', () => {
  it('are not package tokens: no package or example becomes invalid', () => {
    for (const t of DERIVED_ONLY_TOKENS) {
      expect(COLOR_TOKENS as readonly string[]).not.toContain(t);
      expect(PACKAGE_COLOR_TOKENS as readonly string[]).not.toContain(t);
    }
  });

  it('band is the surface colour and the scrim a dark shade of the theme’s own bg at 0.55 opacity', () => {
    const d = derivedOnlyColors({ ...inkPair, bg: '#eaf6f8', surface: '#fafdfd' });
    expect(d.band).toBe('#fafdfd');
    expect(d['celebration-scrim']).toMatch(/^#[0-9a-f]{6}8c$/u);
    const shade = toOklch(d['celebration-scrim'].slice(0, 7));
    expect(shade.l).toBeCloseTo(CELEBRATION_SCRIM.lightness, 2);
    expect(shade.c).toBeLessThanOrEqual(CELEBRATION_SCRIM.maxChroma + 0.005);
    expect(hueDistance(shade.h, toOklch('#eaf6f8').h)).toBeLessThan(8);
    // Not the grey `overlay`: a grey bg gives a grey shade, a tinted bg a tinted one.
    expect(toOklch(derivedOnlyColors({ ...inkPair, bg: '#808080', surface: '#ffffff' })['celebration-scrim'].slice(0, 7)).c).toBeLessThan(0.002);
  });

  it('uses readable pressed ink without changing the ordinary button ink', () => {
    const colors = { ...inkPair, bg: '#fff4dc', surface: '#fffdf8', 'accent-text': '#3a3a3a', 'accent-strong': '#73410b' };
    const pressed = derivedOnlyColors(colors)['accent-strong-text'];
    expect(pairContrast(colors['accent-text'], colors['accent-strong'])).toBeLessThan(4.5);
    expect(pressed).toBe('#ffffff');
    expect(pairContrast(pressed, colors['accent-strong'])).toBeGreaterThanOrEqual(4.5);
    const bright = { ...colors, 'accent-text': '#ffffff', 'accent-strong': '#ffe08a' };
    expect(derivedOnlyColors(bright)['accent-strong-text']).toBe('#000000');
    expect(pairContrast('#000000', bright['accent-strong'])).toBeGreaterThanOrEqual(4.5);
  });

  it('takes a built-in’s overrides', () => {
    expect(derivedOnlyColors({ ...inkPair, bg: '#ffffff', surface: '#ffffff' }, { band: '#eeeeee' }).band).toBe('#eeeeee');
    expect(derivedOnlyColors({ ...inkPair, bg: '#ffffff', surface: '#ffffff' }, { 'celebration-scrim': '#10203080' })['celebration-scrim']).toBe('#10203080');
  });

  it('every built-in emits the derived tokens, retaining the same primary ink and passing their contrast pairs', () => {
    for (const def of THEME_LIST) {
      const tokens = new Map(themeTokens(def));
      expect(tokens.get('--cc-accent-strong-text'), def.key).toBe(def.colors['accent-text']);
      expect(def.colors['on-strong'], def.key).toBe(def.colors['accent-text']);
      expect(tokens.get('--cc-counter-icon-ink'), def.key).toBe(def.colors['on-strong']);
      expect(tokens.get('--cc-band'), def.key).toMatch(/^#[0-9a-f]{6}$/u);
      expect(tokens.get('--cc-celebration-scrim'), def.key).toMatch(/^#[0-9a-f]{8}$/u);
      expect(derivedContrastFailures(def.colors, derivedOnlyColors(def.colors, def.derivedTokens)), def.key).toEqual([]);
    }
  });

  it('every example package passes the derived pairs (and still every WCAG pair)', () => {
    const files = readdirSync(EXAMPLES).filter((f) => f.endsWith('.theme.json'));
    expect(files.length).toBeGreaterThanOrEqual(5);
    for (const f of files) {
      const pkg = JSON.parse(readFileSync(join(EXAMPLES, f), 'utf8'));
      const colors = packageColors(pkg);
      expect(contrastFailures(colors, pkg.avatar), f).toEqual([]);
      const derived = derivedOnlyColors(colors);
      expect(derived['accent-strong-text'], f).toBe(colors['accent-text']);
      expect(derivedContrastFailures(colors, derived), f).toEqual([]);
    }
  });
});

it('THM-15: all five student counter fills have readable icon ink with navy cards in a light theme', () => {
  const pkg = JSON.parse(readFileSync(join(EXAMPLES, 'harbour.theme.json'), 'utf8'));
  const output = deriveThemePalette(pkg, { surface: '#22314f' }, {}, 'light');
  expect(output.adjustments).toEqual([]);
  expect(output.issues).toEqual([]);
  expect(output.colors.surface).toBe('#22314f');
  const colors = packageColors(output);
  expect(Math.min(...COUNTER_FILLS.map((fill) => pairContrast(colors['on-strong'], colors[fill])))).toBeLessThan(3);
  const css = new Map(themeTokens({ ...THEMES.explorer, colors }));
  const ink = css.get('--cc-counter-icon-ink')!;
  expect(ink).toBe(colors.surface);
  for (const fill of COUNTER_FILLS) expect(pairContrast(ink, colors[fill]), fill).toBeGreaterThanOrEqual(3);
  const home = readFileSync(join(ROOT, 'src/client/styles/app.css'), 'utf8');
  for (const fill of COUNTER_FILLS) expect(home).toContain(`background: var(--cc-${fill});\n  color: var(--cc-counter-icon-ink);`);
  const simple = readFileSync(join(ROOT, 'src/client/student/simple/simple.css'), 'utf8');
  expect(simple).toMatch(/\.cc-simple-way \.cc-student-tile__icon:is\([^)]*\) svg \{\s+color: var\(--cc-counter-icon-ink\)/u);
});

it('THM-15: pressed labels and student accent icons use the ink checked for their fill', () => {
  const style = (path: string) => readFileSync(join(ROOT, 'src/client', path), 'utf8');
  expect(style('styles/app.css')).toMatch(/\.cc-btn--primary\[data-pressed\]\s*\{\s*background: var\(--cc-accent-strong\);\s*color: var\(--cc-accent-strong-text\)/u);
  expect(style('styles/app.css')).toMatch(/\.cc-student-tile__icon[^}]*background: var\(--cc-accent\);\s*color: var\(--cc-accent-text\)/u);
  expect(style('student/simple/simple.css')).toMatch(/\.cc-simple-way \.cc-student-tile__icon svg\s*\{[^}]*color: var\(--cc-accent-text\)/u);
  const board = style('board/board.css');
  for (const selector of ['title', 'subtitle'])
    expect(board).toMatch(new RegExp(`\\.cc-board__${selector}\\s*\\{[^}]*color: var\\(--cc-accent-strong-text\\);\\s*background: var\\(--cc-accent-strong\\)`, 'u'));
});

describe('OKLCH maths (S56a)', () => {
  it('matches known values and round-trips', () => {
    expect(toOklch('#ffffff').l).toBeCloseTo(1, 3);
    expect(toOklch('#000000').l).toBeCloseTo(0, 3);
    const red = toOklch('#ff0000');
    expect(red.l).toBeCloseTo(0.628, 2);
    expect(red.c).toBeCloseTo(0.2577, 2);
    expect(red.h).toBeCloseTo(29.23, 0);
    for (const hex of ['#305f4d', '#14647b', '#c2185b', '#8a5100', '#fafdfd']) expect(oklchToHex(toOklch(hex))).toBe(hex);
    expect(hueDistance(350, 10)).toBe(20);
    expect(hueDistance(10, 350)).toBe(20);
  });

  it('never loops on a colour that did not parse (the stylesheet computes the scrim for every package)', () => {
    expect(oklchToHex({ l: Number.NaN, c: Number.NaN, h: Number.NaN })).toBe('#000000');
    expect(oklchToHex({ l: 0.5, c: Number.POSITIVE_INFINITY, h: 10 })).toBe('#000000');
    const d = derivedOnlyColors({ ...inkPair, bg: 'not-a-colour', surface: '#ffffff' });
    expect(d['celebration-scrim']).toMatch(/^#[0-9a-f]{8}$/u);
  });
});
