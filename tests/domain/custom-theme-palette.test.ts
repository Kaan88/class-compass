import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { deriveThemePalette, inspectPalette } from '../../src/shared/themePackage/customPalette.ts';
import { oklchToHex } from '../../src/shared/themePackage/oklch.ts';
import { LookSettings, lookChanges, lookSettings, scopedLook } from '../../src/shared/themePackage/customLook.ts';
import { PACKAGE_COLOR_TOKENS } from '../../src/shared/themePackage/tokens.ts';
import { validateThemeManifest } from '../../src/shared/themePackage/validate.ts';
import type { ThemePackage } from '../../src/shared/themePackage/schema.ts';

const pkg = JSON.parse(readFileSync(new URL('../../docs/examples/harbour.theme.json', import.meta.url), 'utf8')) as ThemePackage;
const color = (l: number, c: number, h: number) => oklchToHex({ l, c, h });

describe('THM-15 custom theme palette', () => {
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

  it('retains independent and coupled pins; offers a checked nearest colour for an impossible pin', () => {
    const pins = { 'deco-3': '#a82c6a', 'display-banner-bg': '#000000', 'display-banner-text': '#ffffff' };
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

  it('only projects scoped leaves, never changes a pinned field, and ignores unknown top-level fields', () => {
    const current = lookSettings(pkg);
    const next = LookSettings.parse(scopedLook(current, { typography: { display: 'book', weightBody: 900, body: 'friendly' },
      name: { en: 'Other title' }, pictures: { topBand: 'not-a-file' } }, ['typography'], ['typography.weightBody']));
    expect(lookChanges(current, next)).toEqual(['typography.body', 'typography.display']);
    expect(next.typography).toMatchObject({ body: 'friendly', display: 'book', weightBody: current.typography.weightBody });
    expect(next.name).toEqual(current.name);
  });
});
