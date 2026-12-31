// @vitest-environment jsdom
/**
 * Theme packages recolour a built-in theme (S58a, D-338, THM-3, THM-7): a package is drawn as its base theme in its
 * own colours. Checked here: the measured tile table against the committed pictures, the tiles that are left out
 * where the package's text would not read, the top bar's band, the `level` and `outline` fields, the fields of older
 * packages that are left out with a warning, a removed base, the accent rule for greys, the celebration banner of a
 * dark palette, the issue codes in English and Turkish, and what the admin preview says. Fictional data only.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cleanup, render, screen, within } from '@testing-library/react';
import { createElement } from 'react';
import sharp from 'sharp';
import { afterEach, describe, expect, it } from 'vitest';
import { I18nProvider } from '../../src/client/lib/i18n.tsx';
import { IssueText, ThemePackagePreview } from '../../src/client/routes/admin/Themes.tsx';
import { pictureVars, themeCss, themeTokens } from '../../src/client/themes/css.ts';
import { definitionFromPackage, packageFromDefinition, previewKey } from '../../src/client/themes/custom.tsx';
import { removeCustomTheme, setCustomTheme, THEMES, themeOf } from '../../src/client/themes/registry.ts';
import { PATTERN_LIMITS } from '../../src/shared/themePackage/limits.ts';
import { CONTRAST_PAIRS, contrastFailures, DERIVED_CONTRAST_PAIRS, hueFailures, patternContrastFailures, textureContrastFailures } from '../../src/shared/themePackage/contrast.ts';
import { ON_BAR, ON_TILE, PICTURE_BASES, RECOLOUR_TILES, tilesLeftOut } from '../../src/shared/themePackage/recolour.ts';
import { RecolourThemePackage, ThemePackage } from '../../src/shared/themePackage/schema.ts';
import { THEME_KEYS } from '../../src/shared/themes.ts';
import type { ThemeColors } from '../../src/shared/themePackage/tokens.ts';
import { validateThemePackage, type ThemeIssue } from '../../src/shared/themePackage/validate.ts';

const ROOT = join(import.meta.dirname, '..', '..');
const BASES = THEME_KEYS;
const example = (key: string) => JSON.parse(readFileSync(join(ROOT, 'docs', 'examples', `${key}.theme.json`), 'utf8')) as Record<string, any>;

/** The example package on any base, without its own level and outline. */
function harbour(base: string = 'deepsea', more: Record<string, unknown> = {}): Record<string, any> {
  const pkg = example('harbour');
  delete pkg.level;
  delete pkg.outline;
  return { ...pkg, base, ...more };
}
/** A complete dark palette on the example's fields: light text, dark page and cards. */
const DARK = {
  bg: '#101820', surface: '#1b2a36', 'surface-2': '#22333f', 'scene-scrim': '#1b2a36', text: '#ffffff', 'text-muted': '#c9d6df', border: '#3b5162', 'border-strong': '#8fa9bb',
  accent: '#8fd0ff', 'accent-strong': '#a9dbff', 'accent-soft': '#1f3a4d', 'accent-text': '#0b1720', focus: '#ffffff', success: '#8fdc9f', 'success-soft': '#16301f', warning: '#ffc266', 'warning-soft': '#3a2a10',
  danger: '#ff9d94', 'danger-strong': '#ffb3ab', 'danger-soft': '#3d1a18', 'on-strong': '#101820', 'display-banner-bg': '#0b1720', 'display-banner-text': '#ffffff',
  'level-0': '#22333f', 'level-1': '#4a3a12', 'level-2': '#5a3512', 'level-3': '#5c2320', 'icon-accent': '#8fd0ff', 'segment-on': '#8fd0ff',
  'counter-teal': '#5fd0c5', 'counter-plum': '#d5a6e6', 'counter-rust': '#f0a27a', 'counter-leaf': '#9bd67f', 'counter-berry': '#f29bbd',
};
const recoloured = (base: string, colors: Record<string, string>) => {
  const pkg = harbour(base);
  Object.assign(pkg.colors, colors);
  return pkg;
};
const report = (pkg: unknown) => validateThemePackage(JSON.stringify(pkg)).report;
const codes = (issues: readonly ThemeIssue[]) => issues.map((i) => i.code);

afterEach(cleanup);

it('every built-in theme can be recoloured, and nothing else', () => {
  expect(Object.keys(PICTURE_BASES).sort()).toEqual([...THEME_KEYS].sort());
});

describe('the tiles under text', () => {
  it('the table holds the darkest and lightest channel values of every committed tile', async () => {
    for (const base of BASES)
      for (const tile of RECOLOUR_TILES) {
        const { data } = await sharp(join(ROOT, 'src/client/themes', base, 'pictures', `${tile}.webp`)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
        const lo = [255, 255, 255];
        const hi = [0, 0, 0];
        let alpha = 255;
        for (let i = 0; i < data.length; i += 4) {
          for (let c = 0; c < 3; c++) {
            lo[c] = Math.min(lo[c]!, data[i + c]!);
            hi[c] = Math.max(hi[c]!, data[i + c]!);
          }
          alpha = Math.min(alpha, data[i + 3]!);
        }
        const hex = (v: number[]) => `#${v.map((x) => x.toString(16).padStart(2, '0')).join('')}`;
        expect([hex(lo), hex(hi)], `${base} ${tile}`).toEqual([...PICTURE_BASES[base][tile]]);
        expect(alpha, `${base} ${tile} is opaque`).toBe(255);
      }
  });

  it('checks the same colours and limits as the contrast pairs on the page and on a card', () => {
    for (const tile of RECOLOUR_TILES) {
      const { under, tokens } = ON_TILE[tile];
      const want = new Map<string, number>();
      for (const p of CONTRAST_PAIRS) if (p.bg === under) want.set(p.fg, Math.max(p.min, want.get(p.fg) ?? 0));
      expect(Object.fromEntries(tokens), tile).toEqual(Object.fromEntries(want));
    }
    expect(ON_BAR).toEqual(DERIVED_CONTRAST_PAIRS.filter((p) => p.bg === 'band').map((p) => [p.fg, p.min]));
  });

  it('a built-in keeps both tiles in its own colours', () => {
    for (const base of BASES) expect(tilesLeftOut(base, THEMES[base].colors, Math.min(THEMES[base].patternOpacity, PATTERN_LIMITS.opacityMax)), base).toEqual([]);
  });

  it('agrees with the pixel checks of contrast.ts at both ends of each tile', () => {
    const colours: ThemeColors[] = [THEMES.explorer.colors, { ...THEMES.explorer.colors, 'text-muted': '#767676' }, { ...THEMES.explorer.colors, bg: '#14202a', surface: '#1b2a36', text: '#f2f7fa' }];
    for (const base of BASES)
      for (const [i, colors] of colours.entries()) {
        const { pattern, texture } = PICTURE_BASES[base];
        const want = [...(pattern.some((px) => patternContrastFailures(colors, px, 0.12).length) ? ['pattern'] : []), ...(texture.some((px) => textureContrastFailures(colors, px).length) ? ['texture'] : [])];
        expect(tilesLeftOut(base, colors, 0.12), `${base} ${i}`).toEqual(want);
      }
  });
});

describe('a recolour package on the client', () => {
  it.each(BASES)('%s: its pictures, level, frame and placement, in the package’s own colours', (base) => {
    const pkg = harbour(base);
    expect(report(pkg).errors).toEqual([]);
    const def = definitionFromPackage(pkg, 'enabled')!;
    const from = THEMES[base];
    expect(def.pictures).toEqual(from.pictures);
    for (const field of ['level', 'outline', 'stripStrength', 'stripPosition', 'sceneEdges', 'ambientPaths'] as const) expect(def[field], field).toEqual(from[field]);
    expect(def.colors.accent).toBe(pkg.colors.accent);
    expect(def.colors.bg).toBe(pkg.colors.bg);
    // Its stylesheet block names the base's picture files; nothing in the package can add an address.
    expect(pictureVars(def)).toEqual(pictureVars(from));
    expect(themeCss(def)).toContain(`--cc-accent: ${pkg.colors.accent};`);
  });

  it('its own level and outline win over the base’s', () => {
    const { outline } = example('arena');
    const pkg = harbour('strawberry-milk', { level: 'calm', outline: { ...outline, radius: 8, cornerAccent: null } });
    const r = report(pkg);
    expect(r.errors).toEqual([]);
    const def = definitionFromPackage(pkg, 'enabled')!;
    expect(def.level).toBe('calm');
    expect(def.outline).toEqual(pkg.outline);
    expect(THEMES['strawberry-milk'].level).toBe('full');
  });

  it('a tile its text would not read on is left out, with a warning, and the base keeps it', () => {
    // Muted text that only just passes on the package's plain page and card (so not on the base's top bar either).
    const pkg = harbour('explorer', { patternOpacity: PATTERN_LIMITS.opacityMax });
    pkg.colors.bg = '#ffffff';
    pkg.colors['surface-2'] = '#ffffff';
    pkg.colors['text-muted'] = '#757575';
    const r = report(pkg);
    expect(r.errors).toEqual([]);
    expect(r.warnings.filter((w) => w.code === 'TILE_LEFT_OUT').map((w) => w.params?.tile)).toEqual(['pattern', 'texture', 'topBand']);
    const def = definitionFromPackage(pkg, 'enabled')!;
    expect(def.pictures).not.toHaveProperty('pattern');
    expect(def.pictures).not.toHaveProperty('texture');
    expect(def.pictures['scene.back']).toBe(THEMES.explorer.pictures['scene.back']);
    expect(Object.fromEntries(pictureVars(def))).toMatchObject({ '--cc-pic-pattern': 'none', '--cc-pic-texture': 'none' });
    expect(THEMES.explorer.pictures).toHaveProperty('pattern');
    expect(THEMES.explorer.pictures).toHaveProperty('texture');
  });
});

describe('the picture in the top bar', () => {
  const band = (def: NonNullable<ReturnType<typeof definitionFromPackage>>) => new Map(themeTokens(def)).get('--cc-band');

  it.each(BASES)('%s: the picture’s plain ground is opaque and has the colour of the bar', async (base) => {
    const file = join(ROOT, 'src/client/themes', base, 'pictures/topBand.webp');
    expect((await sharp(file).metadata()).hasAlpha).toBe(false);
    const pixel = await sharp(file).removeAlpha().extract({ left: 256, top: 90, width: 1, height: 1 }).raw().toBuffer();
    const token = band(THEMES[base])!;
    // Lossy WebP moves the colour by a level.
    [1, 3, 5].forEach((at, c) => expect(Math.abs(Number.parseInt(token.slice(at, at + 2), 16) - pixel[c]!), `${base} ${token}`).toBeLessThanOrEqual(3));
    expect(PICTURE_BASES[base].bar).toEqual({ surface: THEMES[base].colors.surface, band: token });
  });

  it.each(BASES)('%s: a copy keeps the picture and the bar in its ground’s colour', (base) => {
    const pkg = { ...packageFromDefinition(THEMES[base], { key: 'plain-copy', copyOf: (_l, name) => name }) };
    expect(report(pkg).warnings.map((w) => w.params?.tile)).not.toContain('topBand');
    const def = definitionFromPackage(pkg, 'enabled')!;
    expect(def.pictures.topBand).toBe(THEMES[base].pictures.topBand);
    expect(band(def)).toBe(band(THEMES[base]));
  });

  it.each([['pale blue', '#eaf2ff'], ['pale green', '#e8f5e9']])('cards in %s: no block in another colour in the bar, which has the package’s own surface, and a warning says so', (_name, surface) => {
    for (const base of BASES) {
      const pkg = recoloured(base, { surface });
      const r = report(pkg);
      expect(r.errors, base).toEqual([]);
      expect(r.warnings.filter((w) => w.params?.tile === 'topBand'), base).toEqual([expect.objectContaining({ code: 'TILE_LEFT_OUT', params: { tile: 'topBand', base } })]);
      const def = definitionFromPackage(pkg, 'enabled')!;
      expect(def.pictures, base).not.toHaveProperty('topBand');
      expect(band(def), base).toBe(surface);
      expect(THEMES[base].pictures).toHaveProperty('topBand');
    }
  });

  it('text that reads on the package’s own cards but not on the bar’s colour: no picture either', () => {
    // 4.6:1 on white, 4.1:1 on Football's yellow bar.
    const pkg = recoloured('football', { bg: '#ffffff', surface: '#ffffff', 'surface-2': '#ffffff', 'text-muted': '#757575' });
    expect(report(pkg).errors).toEqual([]);
    const def = definitionFromPackage(pkg, 'enabled')!;
    expect(def.pictures).not.toHaveProperty('topBand');
    expect(band(def)).toBe('#ffffff');
  });
});

describe('the admin preview of a recolour', () => {
  /** A preview whose pictures have the addresses of a built page (the test server's are not trusted). */
  function preview(more: Record<string, unknown>, locale: 'en' | 'tr' = 'en') {
    const def = definitionFromPackage(harbour('strawberry-milk', more), 'preview')!;
    setCustomTheme({ ...def, pictures: { ...def.pictures, 'scene.back': '/assets/scene-1.webp' } });
    render(createElement(I18nProvider, { locale, children: createElement(ThemePackagePreview, { themeKey: previewKey('harbour') }) }));
  }
  afterEach(() => removeCustomTheme(previewKey('harbour')));
  const block = (id: string) => within(screen.getByTestId(`theme-engine-${id}`)).getAllByRole('definition').map((d) => d.textContent);

  it('says its level, its own frame and whose pictures it shows, and the heading on the scene gets its panel', () => {
    const { outline } = example('football');
    preview({ level: 'full', outline: { ...outline, edge: 'deckled', amp: 4, trimOn: ['routine'], cornerAccent: { ...outline.cornerAccent, boxes: ['core.timer'], dialogs: [] } } });
    expect(block('scene')).toEqual(['Full', 'Strawberry Milk']);
    expect(block('frame')).toEqual(['Torn paper edge', 'Stitched trim (Routine)', 'Corner picture (Timer)']);
    expect(block('ambient')).toEqual(['Drifting pictures']);
    expect(screen.getByTestId('theme-sample-classroom').hasAttribute('data-scene')).toBe(true);
  });

  it('at Calm: no scene, so no panel, no frame and nothing drifts; in Turkish too', () => {
    preview({ level: 'calm' }, 'tr');
    expect(block('scene')).toEqual(['Sakin', 'Çilekli Süt']);
    // useOutline draws no edge, trim or corner picture at Calm, so the facts name none.
    expect(block('frame')).toEqual(['Yok']);
    expect(block('ambient')).toEqual(['Yok']);
    expect(screen.getByTestId('theme-sample-classroom').hasAttribute('data-scene')).toBe(false);
  });
});

describe('the validator', () => {
  it('an accent too close to danger is an error (D-322)', () => {
    // A red accent beside the usual red.
    const { ok, errors } = report(recoloured('explorer', { accent: '#b3261e', 'accent-strong': '#8c1d17' }));
    expect(ok).toBe(false);
    expect(errors.filter((e) => e.code === 'HUE').map((e) => e.path)).toContain('colors.accent');
  });

  it('two greys are too alike whatever hue the maths gives them; a grey is apart from a clear colour (D-322)', () => {
    const greys = { accent: '#505052', 'accent-strong': '#3c3c3e', danger: '#525050', 'danger-strong': '#3e3c3c' };
    const alike = report(recoloured('explorer', greys)).errors.filter((e) => e.code === 'HUE');
    expect(alike.map((e) => [e.params?.a, e.params?.b])).toEqual([['accent', 'danger'], ['accent-strong', 'danger-strong']]);
    // Also far apart in lightness, and beside a danger that is only faintly coloured.
    const base = { warning: '#8a5100', 'accent-strong': '#222222', 'danger-strong': '#8c1d17' };
    expect(hueFailures({ ...base, accent: '#222222', danger: '#707070' }).map((f) => f.b)).toEqual(['danger']);
    expect(hueFailures({ ...base, accent: '#444444', danger: '#6b5350' }).map((f) => f.b)).toEqual(['danger']);
    // Grey buttons with a real amber and a real red.
    const grey = { accent: '#444444', 'accent-strong': '#222222', warning: '#8a5100', danger: '#b3261e', 'danger-strong': '#8c1d17' };
    expect(hueFailures(grey)).toEqual([]);
    expect(report(recoloured('explorer', grey)).errors).toEqual([]);
  });

  it('a complete dark palette is accepted: the light border of its celebration banner stands out on the dimmed screen', () => {
    for (const base of BASES) expect(report(recoloured(base, DARK)).errors, base).toEqual([]);
    // The rule rests on this border.
    const css = readFileSync(join(ROOT, 'src/client/styles/app.css'), 'utf8');
    expect(/\n\.cc-celebration__message \{[^}]*\}/u.exec(css)![0]).toContain('border: var(--cc-border-width) solid var(--cc-border-strong);');
  });

  it('a banner that stands out neither by its surface nor by its border is the only error', () => {
    // Grey cards with a middle grey border on a white page.
    const lost = { bg: '#ffffff', surface: '#d0d0d0', 'surface-2': '#ffffff', 'scene-scrim': '#ffffff', 'border-strong': '#6a6a6a', text: '#000000', 'text-muted': '#303030', success: '#0f4a20', warning: '#5c3600', danger: '#8c1d17', 'danger-strong': '#6a120d' };
    const darker = Object.fromEntries(['accent', 'accent-strong', 'focus', 'icon-accent', 'segment-on', 'counter-teal', 'counter-plum', 'counter-rust', 'counter-leaf', 'counter-berry'].map((t) => [t, '#0b3a5c']));
    const { errors } = report(recoloured('explorer', { ...lost, ...darker }));
    expect(errors.map((e) => [e.code, e.path, e.params])).toEqual([['CONTRAST', 'colors.surface', { fg: 'surface', or: 'border-strong', bg: 'celebration-scrim', ratio: 2.49, min: 3 }]]);
    expect(errors[0]!.message).toMatch(/celebration-scrim is made from bg/u);
  });

  it('an unknown level and an outline outside the limits are refused by the schema', () => {
    const { outline } = example('arena');
    expect(report(harbour('arena', { level: 'loud' })).errors[0]).toMatchObject({ code: 'SCHEMA', path: 'level' });
    for (const wrong of [{ radius: 99 }, { picture: 'https://example.org/x.webp' }]) {
      const { ok, errors } = report(harbour('arena', { outline: { ...outline, ...wrong } }));
      expect(ok).toBe(false);
      expect(errors.every((e) => e.code === 'SCHEMA' && e.path.startsWith('outline')), JSON.stringify(errors)).toBe(true);
    }
    expect(definitionFromPackage(harbour('arena', { outline: { ...outline, radius: 99 } }), 'enabled')).toBeNull();
  });

  it('keeps the other contrast rules', () => {
    const pkg = harbour();
    pkg.colors.text = '#8a8a8a';
    expect(codes(report(pkg).errors)).toContain('CONTRAST');
    expect(contrastFailures(definitionFromPackage(harbour(), 'enabled')!.colors, harbour().avatar)).toEqual([]);
  });

  it('words the new issues in English and Turkish', () => {
    const words = (locale: 'en' | 'tr', issue: ThemeIssue) => {
      const text = render(createElement(I18nProvider, { locale, children: createElement(IssueText, { issue }) })).container.textContent ?? '';
      cleanup();
      return text;
    };
    const hue = { code: 'HUE' as const, path: 'colors.accent', message: 'x', params: { a: 'accent', b: 'danger', degrees: 20, min: 50 } };
    expect(words('en', hue)).toContain('accent and danger are too alike: 20° apart');
    expect(words('tr', hue)).toContain('accent ile danger renkleri birbirine çok benziyor');
    const tile = (name: string) => ({ code: 'TILE_LEFT_OUT' as const, path: 'colors', message: 'x', params: { tile: name, base: 'explorer' } });
    expect(words('en', tile('pattern'))).toContain('The page pattern of "explorer" is left out');
    expect(words('en', tile('texture'))).toContain('The card texture of "explorer" is left out');
    expect(words('tr', tile('pattern'))).toContain('"explorer" temasının sayfa deseni kullanılmıyor');
    expect(words('tr', tile('texture'))).toContain('"explorer" temasının kart dokusu kullanılmıyor');
    expect(words('en', tile('topBand'))).toContain('The top bar picture of "explorer" is left out');
    expect(words('tr', tile('topBand'))).toContain('"explorer" temasının üst çubuk resmi kullanılmıyor');
    const [greys] = report(recoloured('explorer', { accent: '#505052', danger: '#525050' })).errors.filter((e) => e.code === 'HUE');
    expect(words('en', greys!)).toContain('accent and danger are too alike: both are grey or nearly grey');
    expect(words('tr', greys!)).toContain('accent ile danger renkleri birbirine çok benziyor: ikisi de gri ya da griye yakın');
    const scrim = { code: 'CONTRAST' as const, path: 'colors.surface', message: 'x', params: { fg: 'surface', or: 'border-strong', bg: 'celebration-scrim', ratio: 2.49, min: 3 } };
    expect(words('en', scrim)).toContain('neither surface nor border-strong stands out on the dimmed screen behind a celebration (a dark shade of bg)');
    expect(words('tr', scrim)).toContain('kutlamanın arkasında karartılan ekran (bg renginin koyu tonu) üzerinde ne surface ne de border-strong yeterince belirgin');
    expect(words('tr', scrim)).not.toContain('celebration-scrim');
  });

  const words = (locale: 'en' | 'tr', issue: ThemeIssue) => {
    const text = render(createElement(I18nProvider, { locale, children: createElement(IssueText, { issue }) })).container.textContent ?? '';
    cleanup();
    return text;
  };

  it('the fields that stay: a package keeps every one exactly as written; only sets, level and outline may be left out (S58a, D-338)', () => {
    const FIELDS = ['format', 'version', 'key', 'name', 'description', 'base', 'colors', 'typography', 'shape', 'avatar', 'icons', 'patternOpacity', 'motion', 'sounds', 'celebration', 'sets', 'level', 'outline'];
    expect(Object.keys(RecolourThemePackage.shape).toSorted()).toEqual([...FIELDS, 'scheme', 'ambient'].toSorted());
    expect(Object.keys(ThemePackage.shape).toSorted()).toEqual([...FIELDS, 'scheme', 'pictures', 'bandColor', 'sceneEdges', 'stickerRim', 'artPalette', 'ambient', 'illustrationMascots'].toSorted());
    const full = example('harbour') as Record<string, unknown>;
    expect(Object.keys(full).toSorted()).toEqual(FIELDS.toSorted());
    const { report: r, pkg } = validateThemePackage(JSON.stringify(full));
    expect(r.errors).toEqual([]);
    expect(pkg).toEqual(full);
    for (const field of FIELDS) {
      const rest = Object.fromEntries(Object.entries(full).filter(([k]) => k !== field));
      expect(validateThemePackage(rest).report.ok, field).toBe(['sets', 'level', 'outline'].includes(field));
    }
    expect(validateThemePackage({ ...full, bandColor: '#f9f1e1' }).report.ok).toBe(false);
    expect(validateThemePackage({ ...full, sceneEdges: { left: [[50, 0], [50, 879]], right: [[1800, 0], [1800, 879]] } }).report.ok).toBe(false);
  });

  /** What a package from before the theme update still has. */
  const OLD: ReadonlyArray<readonly [field: string, value: unknown, code: string]> = [
    ['art', { mascot: { idle: '<circle r="4"/>' } }, 'ART_DROPPED'],
    ['scene', { layers: [] }, 'ART_DROPPED'],
    ['frame', { edge: 'snowDrift' }, 'FRAME_DROPPED'],
    ['ambient', { preset: 'snowfall' }, 'AMBIENT_DROPPED'],
    ['mascotName', { en: 'Pearl', tr: 'İnci' }, 'MASCOT_FROM_BASE'],
    ['decoOpacity', 0.1, 'DECO_DROPPED'],
  ];

  it.each(OLD)('an older package with %s is still read: the field is left out with a warning (S58a, D-338)', (field, value, code) => {
    const { report: r, pkg } = validateThemePackage(JSON.stringify(harbour('deepsea', { [field]: value })));
    expect(r.errors).toEqual([]);
    expect(r.warnings.filter((w) => w.path === field).map((w) => w.code)).toEqual([code]);
    // The stored package never has it, so it is a package like any other.
    expect(pkg).not.toHaveProperty(field);
    expect(validateThemePackage(pkg).report.warnings.map((w) => w.path)).not.toContain(field);
    const [issue] = r.warnings.filter((w) => w.path === field);
    const [en, tr] = [words('en', issue!), words('tr', issue!)];
    expect(en).not.toBe(tr);
    for (const text of [en, tr]) {
      expect(text.length).toBeGreaterThan(20);
      expect(text).not.toMatch(/\{\w+\}|themes\.issue/u);
    }
  });

  it('sets.mascotFrom is left out too, with one warning beside mascotName', () => {
    const sets = { achievementFrame: 'classic', avatarFamiliesFirst: [], mascotFrom: 'animals' };
    const alone = validateThemePackage(harbour('deepsea', { sets }));
    expect(alone.report.errors).toEqual([]);
    expect(alone.report.warnings.filter((w) => w.code === 'MASCOT_FROM_BASE').map((w) => w.path)).toEqual(['sets.mascotFrom']);
    expect(alone.pkg?.sets).toEqual({ achievementFrame: 'classic', avatarFamiliesFirst: [] });
    expect(codes(report(harbour('deepsea', { sets, mascotName: { en: 'Pearl', tr: 'İnci' } })).warnings).filter((c) => c === 'MASCOT_FROM_BASE')).toHaveLength(1);
  });

  it.each(['animals', 'classroom', 'toString', 'nope'])('the base "%s" is refused; the message names the six themes in English and Turkish (BASE_REMOVED)', (base) => {
    const { ok, errors } = report(harbour(base));
    expect(ok).toBe(false);
    expect(errors.map((e) => [e.code, e.path])).toEqual([['BASE_REMOVED', 'base']]);
    for (const text of [errors[0]!.message, words('en', errors[0]!), words('tr', errors[0]!)]) {
      expect(text).toContain(base);
      for (const key of THEME_KEYS) expect(text).toContain(key);
    }
    expect(definitionFromPackage(harbour(base), 'enabled')).toBeNull();
  });

  it('one report names a removed base and everything else there is to fix', () => {
    const pkg = harbour('animals', { art: {}, level: 'loud' });
    const r = report(pkg);
    expect(r.errors.map((e) => e.code)).toEqual(['BASE_REMOVED', 'SCHEMA']);
    expect(codes(r.warnings)).toContain('ART_DROPPED');
  });

  it('any other unknown field is still an error', () => {
    expect(report(harbour('deepsea', { pictures: {} })).errors.map((e) => e.code)).toEqual(['SCHEMA']);
  });
});

describe('a copy cached by an older build', () => {
  it('draws the default: no theme is made from a package on a removed base or with the old drawings (S58a, D-337)', () => {
    const old = { mascotName: { en: 'Pearl', tr: 'İnci' }, decoOpacity: 0.1 };
    for (const pkg of [harbour('animals', old), harbour('explorer', { ...old, art: {} }), harbour('explorer', { scene: { layers: [] } })]) {
      expect(definitionFromPackage(pkg, 'enabled')).toBeNull();
      expect(themeOf('harbour')).toBe(THEMES.explorer);
    }
  });
});
