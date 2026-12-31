import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { checkPalettePins, deriveThemePalette, fitPalettePins, inspectPalette, type MainColors } from '../../src/shared/themePackage/customPalette.ts';
import { colorDistance, oklchToHex } from '../../src/shared/themePackage/oklch.ts';
import { luminance, pairContrast, parseHex } from '../../src/shared/themePackage/contrast.ts';
import { LookSettings, lookChanges, lookSettings, scopedLook } from '../../src/shared/themePackage/customLook.ts';
import { PACKAGE_COLOR_TOKENS } from '../../src/shared/themePackage/tokens.ts';
import * as paletteSearch from '../../src/shared/themePackage/paletteWitness.ts';
import { validateThemeManifest } from '../../src/shared/themePackage/validate.ts';
import type { ThemePackage } from '../../src/shared/themePackage/schema.ts';

const pkg = JSON.parse(readFileSync(new URL('../../docs/examples/harbour.theme.json', import.meta.url), 'utf8')) as ThemePackage;
const color = (l: number, c: number, h: number) => oklchToHex({ l, c, h });

const probes: [string, MainColors, boolean][] = [
  ['orange on cream', { accent: '#f28a1e', bg: '#fff4dc' }, true],
  ['orange on yellow', { accent: '#f28a1e', bg: '#ffe08a' }, true],
  ['pink on pink', { accent: '#e0558f', bg: '#ffd9e8' }, true],
  ['red on white', { accent: '#d92b2b', bg: '#ffffff' }, true],
  ['navy on sky', { accent: '#1d3f8a', bg: '#9fd4ff' }, true],
  ['brown on green', { accent: '#7a4a1e', bg: '#cfeeb0' }, true],
  ['middle grey text', { text: '#777777', bg: '#ffffff' }, false],
  ['yellow on dark blue', { accent: '#ffd23f', bg: '#10203f' }, true],
  ['purple on black', { accent: '#7b3fe4', bg: '#0c0c12' }, true],
  ['orange on purple', { accent: '#ff8a1f', bg: '#3b1d66' }, true],
  ['orange with white cards', { bg: '#ffa64d', surface: '#ffffff' }, true],
  ['cream with navy cards', { bg: '#fff4dc', surface: '#22314f' }, false],
  ['middle green with white cards and red buttons', { bg: '#2f8f46', surface: '#ffffff', accent: '#c62828' }, false],
];

describe('THM-15 custom theme palette', () => {
  const darkColors = deriveThemePalette(pkg, {}, {}, 'dark').colors;
  for (const scheme of ['light', 'dark'] as const) {
    const input = { ...pkg, scheme, colors: scheme === 'light' ? pkg.colors : darkColors };
    const alternate = scheme === 'light' ? darkColors : pkg.colors;
    it.each(probes)(`${scheme}: %s preserves all feasible pins and rejects only a proven clash`, (_name, pins, feasible) => {
      const output = checkPalettePins(input, pins, false, alternate);
      if (feasible) {
        expect(output.witness?.colors).toMatchObject(pins);
        expect(validateThemeManifest({ ...input, ...output.witness }).report.errors).toEqual([]);
        expect(output.alternatives).toEqual([]);
      } else {
        expect(output.witness).toBeNull();
        expect(output.issues).toContainEqual(expect.objectContaining({ kind: 'contrast', minimum: 7 }));
        expect(output.alternatives.length).toBeGreaterThan(0);
        expect(output.alternatives.length).toBeLessThanOrEqual(3);
        expect(output.replacement).toEqual(output.alternatives[0]!.replacement);
        expect(output.adjustments).toEqual(output.alternatives[0]!.adjustments);
        const distances = output.alternatives.map(({ replacement, adjustments }) => {
          expect(Object.keys(replacement).sort()).toEqual(Object.keys(pins).sort());
          const fit = checkPalettePins(input, replacement, false, alternate);
          expect(fit.witness?.colors).toMatchObject(replacement);
          expect(validateThemeManifest({ ...input, ...fit.witness }).report.errors).toEqual([]);
          return adjustments.reduce((sum, { requested, nearest }) => sum + colorDistance(requested, nearest).all, 0);
        });
        expect(distances).toEqual([...distances].sort((a, b) => a - b));
      }
    });

    it(`${scheme}: considers both sides of a page/card clash and ranks by total change`, () => {
      const pins = { bg: '#fff4dc', surface: '#22314f' };
      const { alternatives } = checkPalettePins(input, pins, false, alternate);
      expect(alternatives.map((a) => a.adjustments.map(({ token }) => token))).toEqual([['surface'], ['bg']]);
      expect(colorDistance(pins.surface, alternatives[0]!.replacement.surface!).all).toBeLessThan(0.38);
    });

    it(`${scheme}: finds small lightness corrections without trading another chosen colour`, () => {
      const subtle = checkPalettePins(input, { 'deco-2': '#a2dfa4', surface: '#635865' }, false, alternate);
      const darker = checkPalettePins(input, { 'deco-1': '#3fdbd0', surface: '#51754c' }, false, alternate);
      for (const [result, bound] of [[subtle, 0.025], [darker, 0.090]] as const) {
        expect(result.adjustments.map(({ token }) => token)).toEqual(['surface']);
        const { requested, nearest } = result.adjustments[0]!;
        expect(colorDistance(requested, nearest).all).toBeLessThan(bound);
      }
    });
  }

  it('valid fallback avatar settings do not replace the model’s coupled grounds and ink', () => {
    const model = deriveThemePalette(pkg, { surface: '#22314f', bg: '#181225', 'deco-1': '#c02570' }, {}, 'dark');
    const pins = { 'deco-2': '#dc791f' };
    const fallback = checkPalettePins(pkg, pins, false, darkColors).witness;
    const unusableAvatar = { saturation: 80, lightness: 50, lightnessSmall: 50 };
    const fitted = fitPalettePins({ ...pkg, colors: model.colors, avatar: unusableAvatar }, pins, fallback);
    expect(fitted?.avatar).not.toEqual(unusableAvatar);
    const { bg, surface, text, 'deco-1': firstDecoration } = model.colors;
    expect(fitted?.colors).toMatchObject({ bg, surface, text, 'deco-1': firstDecoration, ...pins });
    expect(validateThemeManifest({ ...pkg, ...fitted }).report.errors).toEqual([]);
  });

  it.each([
    {
      pins: { 'deco-1': '#2900ef', border: '#fc8991', warning: '#ab9beb',
        'avatar-ink': '#896ae0', 'avatar-green': '#c7b939', 'avatar-skin-3': '#518db2' },
      unchanged: { 'deco-1': '#2900ef', border: '#fc8991' },
    },
    {
      pins: { 'counter-teal': '#9a3524', 'counter-teal-edge': '#16d3ec', 'deco-2': '#b3343b',
        'deco-3': '#2a1a28', 'mascot-body': '#1b470d', 'counter-plum': '#d5c2be' },
      unchanged: { 'counter-teal': '#9a3524', 'counter-teal-edge': '#16d3ec', 'deco-2': '#b3343b',
        'deco-3': '#2a1a28', 'mascot-body': '#1b470d' },
    },
  ])('bounds replacement search for contradictory exact colours and still returns a checked set ($pins)', ({ pins, unchanged }) => {
    const graph = vi.spyOn(paletteSearch, 'contrastWitness');
    try {
      const result = checkPalettePins(pkg, pins, false, darkColors);
      expect(result.witness).toBeNull();
      expect(graph.mock.calls.length).toBeGreaterThan(0);
      expect(graph.mock.calls.length).toBeLessThanOrEqual(36);
      expect(result.replacement).not.toBeNull();
      expect(result.replacement).toMatchObject(unchanged);
      const witness = checkPalettePins(pkg, result.replacement!, false, darkColors).witness;
      expect(witness).not.toBeNull();
      expect(validateThemeManifest({ ...pkg, ...witness }).report.errors).toEqual([]);
    } finally { graph.mockRestore(); }
  });

  it('has numerical 7:1 impossibility bounds for the three refused probe palettes', () => {
    for (const [value, bound] of [['#777777', 4.70], ['#2f8f46', 5.14]] as const) {
      const best = Math.max(pairContrast(value, '#ffffff'), pairContrast(value, '#000000'));
      expect(best).toBeLessThan(bound);
      expect(bound).toBeLessThan(7);
    }
    const cream = luminance(parseHex('#fff4dc')), navy = luminance(parseHex('#22314f'));
    const maxInk = (cream + 0.05) / 7 - 0.05;
    const minInk = (navy + 0.05) * 7 - 0.05;
    expect(maxInk).toBeCloseTo(0.087, 3);
    expect(minInk).toBeCloseTo(0.517, 3);
    expect(maxInk).toBeLessThan(minInk);
  });

  for (const scheme of ['light', 'dark'] as const) {
    it(`builds a valid complete ${scheme} palette from 120 hue combinations`, () => {
      const deriveTimes: number[] = [], inspectTimes: number[] = [];
      let withoutSuggestion = 0;
      const stats = (times: number[]) => {
        const sorted = [...times].sort((a, b) => a - b);
        return { medianMs: sorted[Math.floor(sorted.length / 2)]!, worstMs: sorted.at(-1)! };
      };
      for (let hue = 0; hue < 360; hue += 3) {
        const dark = scheme === 'dark';
        const main = {
          bg: color(dark ? 0.23 : 0.95, 0.045, hue),
          surface: color(dark ? 0.29 : 0.91, 0.06, hue + 74),
          text: color(dark ? 0.99 : 0.16, 0.025, hue + 37),
          accent: color(dark ? 0.76 : 0.49, 0.16, hue + 17),
          'deco-1': color(0.58, 0.24, hue + 123), 'deco-2': color(0.65, 0.12, hue + 213),
        };
        const start = performance.now();
        const a = deriveThemePalette(pkg, main, {}, scheme);
        deriveTimes.push(performance.now() - start);
        if (!a.adjustments.length) {
          expect(a.colors).toMatchObject(main);
          withoutSuggestion++;
        }
        const invalid = { ...a.colors, accent: a.colors.danger };
        const inspectStart = performance.now();
        const check = inspectPalette({ ...pkg, colors: invalid }, 'accent');
        inspectTimes.push(performance.now() - inspectStart);
        if (check.nearest) {
          expect(inspectPalette({ ...pkg, colors: { ...invalid, accent: check.nearest } }, 'accent').issues).toEqual([]);
        }
        expect(Object.keys(a.colors)).toEqual(expect.arrayContaining(PACKAGE_COLOR_TOKENS));
        expect(validateThemeManifest({ ...pkg, colors: a.colors, scheme }).report.errors, String(hue)).toEqual([]);
        expect(a.issues, String(hue)).toEqual([]);
      }
      console.info(`THM-15 ${scheme} palette timings (120 cases)`, { withoutSuggestion, derive: stats(deriveTimes), inspect: stats(inspectTimes) });
    }, 30_000);
  }

  it.each(['light', 'dark'] as const)('keeps a chosen bright orange in a valid %s palette by moving open colours', (scheme) => {
    const output = deriveThemePalette(pkg, { accent: '#f28a1e' }, {}, scheme);
    expect(output.colors.accent).toBe('#f28a1e');
    expect(output.adjustments).toEqual([]);
    expect(validateThemeManifest({ ...pkg, scheme, colors: output.colors }).report.errors).toEqual([]);
  });

  it('retains independent and coupled pins; offers a checked nearest colour for an impossible pin', () => {
    // Fix the light card as well: near-white muted text is valid if the solver can darken all grounds.
    const pins = { surface: pkg.colors.surface, 'deco-3': '#a82c6a', 'display-banner-bg': '#000000', 'display-banner-text': '#ffffff' };
    const output = deriveThemePalette(pkg, { accent: '#204060' }, { ...pins, 'text-muted': '#eeeeee' });
    expect(output.colors).toMatchObject(pins);
    const warning = output.adjustments.find(({ token }) => token === 'text-muted');
    expect(warning?.issues).toEqual(expect.arrayContaining([expect.objectContaining({ kind: 'contrast' })]));
    expect(warning?.nearest).toEqual(expect.any(String));
    const colors = { ...output.colors, 'text-muted': warning!.nearest! };
    expect(validateThemeManifest({ ...pkg, colors }).report.errors).toEqual([]);
    expect(inspectPalette({ ...pkg, colors: { ...colors, text: colors.bg } }, 'text').nearest).not.toBe(colors.bg);
  });

  it('lets a scoped child introduce an optional group without accepting its unselected siblings', () => {
    const current = { ...lookSettings(pkg), ambient: undefined };
    const patch = { ambient: { behaviour: 'rise', ignored: 'out of scope' } };
    expect(LookSettings.parse(scopedLook(current, patch, ['ambient.behaviour'], [])).ambient).toMatchObject({ behaviour: 'rise' });
    expect(LookSettings.parse(scopedLook(current, patch, ['ambient.behaviour'], ['ambient'])).ambient).toBeUndefined();
  });

  it('keeps only pinned custom cues when an Assistant replaces sounds without overrides', () => {
    const current = lookSettings(pkg);
    const { overrides, ...sounds } = current.sounds!;
    const next = LookSettings.parse(scopedLook(current, { sounds }, ['sounds'], ['sounds.overrides.lessonStart'], true));
    expect(next.sounds?.overrides).toEqual({ lessonStart: overrides!.lessonStart });
  });

  it('only projects scoped leaves, never changes a pinned field, and ignores unknown top-level fields', () => {
    const current = lookSettings(pkg);
    const next = LookSettings.parse(scopedLook(current, { typography: { display: 'book', weightBody: 900, body: 'friendly' },
      name: { en: 'Other title' }, pictures: { topBand: 'not-a-file' } }, ['typography'], ['typography.weightBody']));
    expect(lookChanges(current, next)).toEqual(['typography.body', 'typography.display']);
    expect(next.typography).toMatchObject({ body: 'friendly', display: 'book', weightBody: current.typography.weightBody });
    expect(next.name).toEqual(current.name);
  });
});
