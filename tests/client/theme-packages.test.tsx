// @vitest-environment jsdom
/**
 * Theme packages on the client and the shared validators (S14g, D-158; S58a, D-338; THM-2..5):
 * - the package validator: schema, contrast and sound rules; the worked example passes;
 * - a package becomes a complete ThemeDefinition whose generated CSS cannot be injected;
 * - every built-in theme exports to a package that validates (only its key must change) and builds
 *   back to the same tokens, pictures, motions and sounds.
 * What a package takes from its base theme: theme-recolour.test.tsx.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { allThemesCss, safeValue, themeCss, themeTokens } from '../../src/client/themes/css.ts';
import { definitionFromPackage, loadThemePackage, packageFromDefinition, previewKey, registerThemePackage, resetThemeLoader, THEME_RECHECK_MS, useAvailableThemes, AVAILABLE_THEMES_KEY } from '../../src/client/themes/custom.tsx';
import { getCustomTheme, pickerThemes, removeCustomTheme, THEME_LIST, THEMES, themeOf } from '../../src/client/themes/registry.ts';
import { translate } from '../../src/shared/i18n/index.ts';
import { DEFAULT_THEME } from '../../src/shared/themes.ts';
import { ThemePackage } from '../../src/shared/themePackage/schema.ts';
import { contrastFailures, CONTRAST_PAIRS, pairContrast } from '../../src/shared/themePackage/contrast.ts';
import { isDerivedPackageToken, PACKAGE_COLOR_TOKENS, TRANSLUCENT_COLOR_TOKENS } from '../../src/shared/themePackage/tokens.ts';
import { PATTERN_LIMITS } from '../../src/shared/themePackage/limits.ts';
import { validateThemeManifest, validateThemePackage } from '../../src/shared/themePackage/validate.ts';
import { SOUND_LIMITS } from '../../src/shared/themePackage/limits.ts';
import { soundPackProblems } from '../../src/shared/themePackage/sound.ts';
import { isThemeSlug } from '../../src/shared/themes.ts';

const HARBOUR = readFileSync(join(import.meta.dirname, '..', '..', 'docs', 'examples', 'harbour.theme.json'), 'utf8');
const harbour = () => JSON.parse(HARBOUR) as Record<string, any>;

afterEach(() => {
  for (const k of ['harbour', previewKey('harbour'), 'evil', 'cc-preview-harbour']) removeCustomTheme(k);
});

describe('picture bundle definitions (THM-7)', () => {
  it('keeps the bar on the surface without topBand and validates the custom ground when supplied', () => {
    const theme = packageFromDefinition(THEMES.explorer, { key: 'harbour', copyOf: (_locale, label) => label });
    const plain = definitionFromPackage({ ...theme, bandColor: '#000000', pictures: {} }, 'preview');
    expect(plain?.pictures.topBand).toBeUndefined();
    expect(plain?.derivedTokens?.band).toBeUndefined();
    const withBand = { ...theme, bandColor: theme.colors.text, pictures: { topBand: { file: 'assets/topBand.webp' } } };
    expect(validateThemeManifest(withBand).report.errors).toContainEqual(expect.objectContaining({ code: 'CONTRAST', path: 'bandColor' }));
    expect(definitionFromPackage({ ...withBand, bandColor: '#ffffff00' }, 'preview')).toBeNull();
    // The subject beside the class name is accent-strong: dark text alone does not make a bar colour readable.
    const subject = { ...withBand, bandColor: '#f7a8c8', colors: { ...theme.colors, text: '#101010', 'text-muted': '#303030', 'accent-strong': '#5060c0' } };
    expect(validateThemeManifest(subject).report.errors.filter((e) => e.path === 'bandColor').map((e) => e.params?.fg)).toEqual(['accent-strong']);
  });

  it('accepts only bounded scene edge geometry and labels an uploaded mascot in both languages', () => {
    const invalidEdges = { left: [[-1, 0], [40, 879]], right: [[1200, 0], [1200, 879]] };
    expect(validateThemeManifest({ ...harbour(), version: 2, sceneEdges: invalidEdges }).report.errors).toContainEqual(
      expect.objectContaining({ code: 'SCHEMA', path: 'sceneEdges.left.0.0' }),
    );
    const slots = Object.fromEntries(['idle', 'cheer', 'thinking', 'celebrate', 'sleepy'].map((pose) => [`mascot.${pose}`, { file: `assets/mascot.${pose}.webp` }]));
    const mascot = definitionFromPackage({ ...harbour(), version: 2, pictures: slots }, 'preview')!.mascotNameKey;
    expect(translate('en', mascot)).toBe('Theme mascot');
    expect(translate('tr', mascot)).toBe('Temanın maskotu');
    expect(definitionFromPackage(harbour(), 'preview')?.mascotNameKey).toBe(THEMES.deepsea.mascotNameKey);
  });
});

describe('package validator', () => {
  it.each([1, 2])('S61 imports a v%i JSON package with the full retired ambient drawing shape', (version) => {
    const { pkg, report } = validateThemePackage(JSON.stringify({
      ...harbour(), version, ambient: { preset: 'bubbles', density: 20, speed: 'slow', size: 'medium', color: 'accent' },
    }));
    expect(report.errors).toEqual([]);
    expect(report.warnings).toContainEqual({
      code: 'AMBIENT_DROPPED', path: 'ambient', message: 'ambient is left out: the background animation is the base theme’s.',
    });
    expect(pkg).toMatchObject({ version: 2 });
    expect(pkg).not.toHaveProperty('ambient');
  });

  it('the worked example "harbour" has no errors and no warnings', () => {
    const { report, pkg } = validateThemePackage(HARBOUR);
    expect(report.errors).toEqual([]);
    expect(pkg?.key).toBe('harbour');
    expect(report.warnings).toEqual([]);
  });

  it('every colour token is required, printed colours are not part of a package, unknown fields are refused', () => {
    const p = harbour();
    delete p.colors.accent;
    expect(validateThemePackage(p).report.errors[0]).toMatchObject({ code: 'SCHEMA', path: 'colors.accent' });
    const q = harbour();
    q.colors['print-ink'] = '#ff0000';
    expect(validateThemePackage(q).report.errors[0]?.code).toBe('SCHEMA');
    // S17a (D-166): optional tokens (scene-scrim) may be left out; the example has them all.
    expect(Object.keys(harbour().colors).sort()).toEqual([...PACKAGE_COLOR_TOKENS].sort());
    const r = harbour();
    for (const token of PACKAGE_COLOR_TOKENS.filter(isDerivedPackageToken)) delete r.colors[token];
    expect(validateThemePackage(r).report.errors).toEqual([]);
  });

  it('only the translucent layers may have an alpha channel: transparent text, surfaces, focus or accent text are refused (UX-6, review fix)', () => {
    const p = harbour();
    p.key = 'ghost';
    Object.assign(p.colors, { text: '#0f243000', surface: '#ffffff00', focus: '#0b6e8a00', 'accent-text': '#ffffff80' });
    const { report, pkg } = validateThemePackage(JSON.stringify(p));
    expect(report.ok).toBe(false);
    expect(pkg).toBeNull();
    expect(report.errors.filter((e) => e.code === 'SCHEMA').map((e) => e.path).sort()).toEqual(['colors.accent-text', 'colors.focus', 'colors.surface', 'colors.text']);
    // The dim layer, shadows and avatar outlines stay translucent (as in every built-in theme).
    const q = harbour();
    Object.assign(q.colors, { overlay: '#0f24308c', 'shadow-color': '#0f24301f', 'avatar-outline': '#0f243040' });
    expect(validateThemePackage(q).report.errors).toEqual([]);
    // No translucent token takes part in a contrast pair or the avatar check.
    for (const t of TRANSLUCENT_COLOR_TOKENS) {
      expect(CONTRAST_PAIRS.some((c) => c.fg === t || c.bg === t), t).toBe(false);
      expect(t).not.toBe('avatar-text');
    }
    // The contrast maths itself never passes a translucent colour (defence in depth, admin contrast table).
    expect(pairContrast('#0f243000', '#ffffff')).toBe(1);
    expect(pairContrast('#0f2430ff', '#ffffff')).toBeGreaterThan(7);
    const colors = { ...themeOf(DEFAULT_THEME).colors, text: '#0f243000' };
    expect(contrastFailures(colors, themeOf(DEFAULT_THEME).avatar).some((f) => f.fg === 'text' && f.ratio === 1)).toBe(true);
    // A stored package with a translucent text colour (imported before this check) does not build.
    expect(definitionFromPackage({ ...harbour(), colors: { ...harbour().colors, text: '#0f243000' } }, 'enabled')).toBeNull();
  });

  it('refuses a file over 512 KB before parsing it', () => {
    const big = JSON.stringify({ ...harbour(), pad: 'x'.repeat(530 * 1024) });
    expect(validateThemePackage(big).report.errors.map((e) => e.code)).toEqual(['TOO_LARGE']);
  });

  it('audit finding: a sound override cue is capped at maxNotesPerCue by the schema, before the loudness checks run', () => {
    const note = { freq: 600, at: 0, dur: 100, type: 'sine', gain: 0.05 };
    const atCap = harbour();
    atCap.sounds.overrides = { tap: Array.from({ length: SOUND_LIMITS.maxNotesPerCue }, () => ({ ...note })) };
    expect(validateThemePackage(atCap).report.errors.map((e) => e.code)).not.toContain('SCHEMA');
    const over = harbour();
    over.sounds.overrides = { tap: Array.from({ length: 5000 }, () => ({ ...note })) };
    const { report } = validateThemePackage(over);
    expect(report.errors.map((e) => e.code)).toEqual(['SCHEMA']);
    expect(report.errors[0]!.path).toBe('sounds.overrides.tap');
    // Called directly (built-in packs), too many notes is reported and the quadratic overlap check is skipped.
    const loud = Array.from({ length: SOUND_LIMITS.maxNotesPerCue + 1 }, () => ({ freq: 600, at: 0, dur: 100, type: 'sine' as const, gain: 0.3 }));
    const kinds = soundPackProblems({ tap: loud }).filter((p) => p.event === 'tap').map((p) => p.kind);
    expect(kinds).toContain('tooManyNotes');
    expect(kinds).not.toContain('clips');
  });

  it('a silent theme is allowed with a note', () => {
    const p = harbour();
    p.sounds = null;
    const { report } = validateThemePackage(p);
    expect(report.ok).toBe(true);
    expect(report.warnings.map((w) => w.code)).toContain('SILENT');
  });

  it('S61 preserves legacy ambient behaviour and custom indexed overrides; uploaded art defaults to non-folding motion', () => {
    const raw = { ...harbour(), base: 'explorer' };
    const legacy = validateThemePackage({ ...raw, ambient: { behaviour: 'fall' } });
    expect(legacy.report.errors).toEqual([]);
    expect(definitionFromPackage(legacy.pkg, 'enabled')?.ambientPaths).toEqual(['fall', 'fall', 'fall']);
    const ambient = { behaviour: 'rise', density: 'many', moves: ['automatic', 'spin'] };
    const custom = validateThemePackage({ ...raw, ambient });
    expect(custom.report.errors).toEqual([]);
    expect(custom.pkg?.ambient).toEqual(ambient);
    expect(definitionFromPackage(custom.pkg, 'enabled')).toMatchObject({
      ambientDensity: 'many', ambientPaths: ['drift', 'spin', 'rise'],
    });
    const own = { ...raw, pictures: { 'ambient.sprites': [{ file: 'assets/ambient.sprites.0.webp' }, { from: 'explorer' }] } };
    expect(definitionFromPackage({ ...own, assetHashes: { 'ambient.sprites.0': 'a'.repeat(64) } }, 'enabled'))
      .toMatchObject({ ambientPaths: ['automatic', 'sway'], ambientArt: [null, null] });
    expect(definitionFromPackage(own, 'enabled')?.ambientPaths).toEqual(['sway']);
  });

  it('S61 uses a saved file flap only as Automatic and keeps a named move over replacement artwork', () => {
    const raw = harbour();
    const assetHashes = { 'ambient.sprites.0': 'a'.repeat(64) };
    const def = (ref: unknown, ambient?: unknown) => definitionFromPackage({
      ...raw, assetHashes, pictures: { 'ambient.sprites': [ref] }, ambient,
    }, 'enabled')?.ambientPaths;
    const wing = { file: 'assets/ambient.sprites.0.webp', autoMove: 'flap' };
    expect(def(wing)).toEqual(['flap']);
    expect(def(wing, { moves: ['automatic'] })).toEqual(['flap']);
    expect(def(wing, { moves: ['spin'] })).toEqual(['spin']);
    const replacement = { from: 'deepsea' };
    expect(def(replacement)).toEqual(['rise']);
    expect(def(replacement, { moves: ['spin'] })).toEqual(['spin']);
  });

  it('S61 rejects unknown ambient choices and a fifth move', () => {
    const raw = harbour();
    for (const invalid of [{ density: 30 }, { moves: ['url(x)'] }, { moves: Array(5).fill('bob') }, { rule: 'anything' }]) {
      expect(validateThemePackage({ ...raw, ambient: invalid }).report.errors[0]?.code).toBe('SCHEMA');
    }
  });

  it('every built-in theme exported as a package validates once it has its own key, and builds back to the same theme', () => {
    for (const def of THEME_LIST) {
      const pkg = packageFromDefinition(def, { key: `${def.key}-copy`, copyOf: (l, name) => translate(l, 'themes.export.copyName', { name }) });
      const { report } = validateThemePackage(JSON.stringify(pkg));
      expect(report.errors, def.key).toEqual([]);
      expect(pkg.name.tr).toContain('(kopya)');
      const back = definitionFromPackage(pkg, 'preview')!;
      expect(back.colors).toEqual(def.colors);
      expect(themeTokens(back).slice(0, 5)).toEqual(themeTokens({ ...def, key: back.key }).slice(0, 5));
      // Package version 1 has no field for the button and student radii, so they fall back (S56g). The band comes back with its picture (S58a).
      const own = new Set(['--cc-radius-button', '--cc-radius-button-big', '--cc-radius-student'].filter(() => def.shape.radiusButton !== undefined || def.derivedTokens !== undefined));
      const kept = (d: typeof def) => themeTokens(d).filter(([n]) => !own.has(n));
      // The tile of a built-in picture theme may be stronger than a package's pattern (S57b): it leaves at the package's limit.
      expect(pkg.patternOpacity).toBeLessThanOrEqual(PATTERN_LIMITS.opacityMax);
      expect(kept(back)).toEqual(kept({ ...def, key: back.key, patternOpacity: Math.min(def.patternOpacity, PATTERN_LIMITS.opacityMax) }));
      // S58a: a theme comes back as itself, with every picture, its level, frame and picture placement.
      for (const field of ['pictures', 'level', 'outline', 'stripStrength', 'stripPosition', 'sceneEdges', 'ambientPaths'] as const) expect(back[field], `${def.key} ${field}`).toEqual(def[field]);
      expect(back.motion).toEqual(def.motion);
      expect(back.sounds).toEqual(def.sounds);
      // A built-in key is never accepted in a package.
      expect(validateThemePackage(JSON.stringify({ ...pkg, key: def.key })).report.errors.map((e) => e.code)).toContain('KEY_BUILTIN');
    }
  });
});

describe('export of Theming 2 themes (S56g, D-321)', () => {
  const copyOf = (_l: string, name: string) => name;

  it('a theme exports a valid package with its level and outline (S58a), radii in rem', () => {
    const explorer = themeOf('explorer');
    const def = {
      ...explorer,
      level: 'full' as const,
      pictures: { pattern: '/assets/p.webp' },
      shape: { ...explorer.shape, radius: '19px', radiusSm: '12px', radiusButton: '999px', borderWidth: '1px' },
      outline: { radius: 19, edge: 'softWave', amp: 5, ampSmall: 0, border: { weight: 1, token: 'border' }, shadow: 'soft', shadowDialog: 'floating', trim: null, trimOn: [], cornerAccent: null } as const,
    };
    const pkg = packageFromDefinition(def, { key: 'explorer-copy', copyOf });
    expect(validateThemePackage(JSON.stringify(pkg)).report.errors).toEqual([]);
    expect(pkg.level).toBe('full');
    expect(pkg.outline).toEqual(def.outline);
    // Picture addresses never leave the app.
    expect(JSON.stringify(pkg)).not.toContain('.webp');
    expect(pkg.base).toBe('explorer');
    expect(pkg.shape).toMatchObject({ radiusRem: 1.1875, radiusSmRem: 0.75, borderPx: 1 });
  });
});

describe('imported themes on the client', () => {
  it('a package becomes a complete theme: its own tokens and names, the base theme’s pictures', () => {
    const def = definitionFromPackage(harbour(), 'enabled')!;
    expect(def.key).toBe('harbour');
    expect(def.colors.bg).toBe('#f4f0e6');
    expect(def.colors['print-ink']).toBe(themeOf(DEFAULT_THEME).colors['print-ink']);
    expect(def.custom?.labels.name.tr).toBe('Liman');
    expect(def.pictures).toEqual(THEMES.deepsea.pictures);
  });

  it('registering makes it findable, listed for pickers only when enabled, and adds its CSS block; unknown keys fall back', () => {
    expect(themeOf('harbour').key).toBe(DEFAULT_THEME);
    registerThemePackage(harbour(), 'preview', previewKey('harbour'));
    expect(themeOf(previewKey('harbour')).custom?.status).toBe('preview');
    expect(pickerThemes().map((d) => d.key)).not.toContain(previewKey('harbour'));
    registerThemePackage(harbour(), 'enabled');
    expect(pickerThemes().map((d) => d.key)).toContain('harbour');
    expect(allThemesCss()).toContain(`[data-theme='harbour'] {`);
    expect(allThemesCss()).toContain('@keyframes cc-harbour-celebrate {');
  });

  it('an older package without a newer colour token still builds (the token comes from the base theme)', () => {
    const p = harbour();
    delete p.colors['badge-shine'];
    expect(ThemePackage.safeParse(p).success).toBe(false);
    expect(definitionFromPackage(p, 'enabled')?.colors['badge-shine']).toBe(THEMES.deepsea.colors['badge-shine']);
  });

  it('audit finding: preview keys can never be a theme key, so a preview never replaces an enabled theme', () => {
    expect(isThemeSlug(previewKey('harbour'))).toBe(false);
    // An enabled package whose own key looks like the old preview key ("cc-preview-harbour").
    registerThemePackage({ ...harbour(), key: 'cc-preview-harbour' }, 'enabled');
    registerThemePackage(harbour(), 'preview', previewKey('harbour'));
    expect(getCustomTheme('cc-preview-harbour')?.custom?.status).toBe('enabled');
    expect(getCustomTheme(previewKey('harbour'))?.custom?.status).toBe('preview');
    // A preview is drawn only under a preview key, an enabled theme never under one.
    expect(definitionFromPackage(harbour(), 'preview', 'cc-preview-harbour')).toBeNull();
    expect(definitionFromPackage(harbour(), 'enabled', previewKey('harbour'))).toBeNull();
    expect(definitionFromPackage(harbour(), 'preview')?.key).toBe(previewKey('harbour'));
  });

  it('generated CSS cannot be injected: hostile values never reach the stylesheet', () => {
    const hostile = ['red; } body { background: url(https://example.org/x) } .x {', '#fff</style><script>', 'expression(alert(1))', '@import "x"', '#fff /* x */'];
    for (const v of hostile) expect(safeValue(v), v).toBe(false);
    // A package with a hostile colour or key is refused before any CSS is made.
    expect(definitionFromPackage({ ...harbour(), colors: { ...harbour().colors, bg: 'red;}body{color:red' } }, 'enabled')).toBeNull();
    expect(definitionFromPackage({ ...harbour(), key: "x'] {" }, 'enabled')).toBeNull();
    expect(definitionFromPackage(harbour(), 'preview', "evil'] {")).toBeNull();
    // Even a definition built by hand with hostile values only emits safe declarations.
    const good = definitionFromPackage(harbour(), 'enabled')!;
    const evil = { ...good, key: 'evil', colors: { ...good.colors, bg: 'red; } body { background: url(x)' }, motion: { ...good.motion, celebrate: { ...good.motion.celebrate, full: { ...good.motion.celebrate.full, keyframes: '} body { background: url(x) } @keyframes y {' } } } };
    const css = themeCss(evil);
    // The only addresses are the base theme's own pictures.
    expect(css.replace(/url\("\/src\/client\/themes\/deepsea\/pictures\/[\w.]+\.webp"\)/gu, '')).not.toMatch(/url\(|body \{/u);
    expect(css).not.toContain('--cc-bg:');
    expect(css).not.toContain('@keyframes cc-evil-celebrate {');
    expect(themeCss({ ...good, key: "x'] , body" })).toBe('');
  });
});

describe('loading the imported theme a screen shows (review fix)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    resetThemeLoader();
  });

  it('re-checks a shown package with its ETag, picks up a replaced package, and retries a key that was not found', async () => {
    let version = 1;
    let status = 404;
    const calls: Array<string | null> = [];
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      const sent = (init.headers as Record<string, string>)['if-none-match'] ?? null;
      if (url === '/api/themes/custom/harbour?pair=1') calls.push(sent);
      const etag = `"harbour-${version}"`;
      if (status === 404 || url !== '/api/themes/custom/harbour?pair=1') return new Response(JSON.stringify({ error: { code: 'NOT_FOUND', message: 'Theme not found' } }), { status: 404 });
      if (sent === etag) return new Response(null, { status: 304 });
      const p = harbour();
      p.name.en = version === 1 ? 'Harbour' : 'Deep harbour';
      return new Response(JSON.stringify(p), { status: 200, headers: { etag, 'content-type': 'application/json' } });
    });
    const t0 = 1_000_000;
    // Not enabled yet: 404, the screen keeps the default theme; no new request inside the interval.
    await loadThemePackage('harbour', t0);
    await loadThemePackage('harbour', t0 + 1000);
    expect(calls).toHaveLength(1);
    expect(themeOf('harbour').key).toBe(DEFAULT_THEME);
    // S58a: asked for once while the display stays on it (a removed theme's key is not asked for every 30 s).
    status = 200;
    await loadThemePackage('harbour', t0 + THEME_RECHECK_MS + 1);
    expect(calls).toHaveLength(1);
    // Enabled now: the server changes the display's key from the default theme's to this one, and it is registered.
    await loadThemePackage(DEFAULT_THEME, t0 + THEME_RECHECK_MS + 2);
    await loadThemePackage('harbour', t0 + THEME_RECHECK_MS + 3);
    expect(getCustomTheme('harbour')?.custom?.labels.name.en).toBe('Harbour');
    // Unchanged: a conditional request answered 304.
    await loadThemePackage('harbour', t0 + 2 * THEME_RECHECK_MS + 4);
    expect(calls.at(-1)).toBe('"harbour-1"');
    // Replaced on the server: the next check registers the new package.
    version = 2;
    await loadThemePackage('harbour', t0 + 3 * THEME_RECHECK_MS + 5);
    expect(getCustomTheme('harbour')?.custom?.labels.name.en).toBe('Deep harbour');
    // A key that was not found is tried again at once when the display moves to another theme and back
    // (a disabled theme reads as the default; enabled again, the class shows it again).
    removeCustomTheme('harbour');
    status = 404;
    const t1 = t0 + 4 * THEME_RECHECK_MS + 6;
    await loadThemePackage('harbour', t1);
    status = 200;
    await loadThemePackage('harbour', t1 + 10);
    expect(getCustomTheme('harbour')).toBeUndefined();
    const before = calls.length;
    await loadThemePackage(DEFAULT_THEME, t1 + 20);
    await loadThemePackage('harbour', t1 + 40);
    expect(calls.length).toBe(before + 1);
    expect(getCustomTheme('harbour')?.custom?.labels.name.en).toBe('Deep harbour');
  });

  it('keeps the current theme if replacement pictures fail and retries on the next check (D-343)', async () => {
    const known = registerThemePackage(harbour(), 'enabled');
    let fail = true;
    vi.stubGlobal('Image', class {
      async decode() { if (fail) throw new Error('picture unavailable'); }
    });
    const sha = 'a'.repeat(64);
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({
      ...harbour(), version: 2, revision: 2,
      pictures: { 'scene.back': { file: 'assets/scene.back.webp' } }, assetHashes: { 'scene.back': sha },
    }), { headers: { etag: '"harbour-2"', 'content-type': 'application/json' } }));
    await loadThemePackage('harbour', 1_000_000);
    expect(getCustomTheme('harbour')).toBe(known);
    fail = false;
    await loadThemePackage('harbour', 1_000_001 + THEME_RECHECK_MS);
    expect(getCustomTheme('harbour')?.pictures['scene.back']).toBe(`/theme-assets/harbour/${sha}.webp`);
  });

  it('D6 drops a disabled theme from picker membership after a successful refresh', async () => {
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(Response.json({ themes: [harbour()] }))
      .mockResolvedValueOnce(Response.json({ themes: [] })));
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
    const hook = renderHook(() => useAvailableThemes(), { wrapper });
    await waitFor(() => expect(hook.result.current.has('harbour')).toBe(true));
    await qc.invalidateQueries({ queryKey: AVAILABLE_THEMES_KEY });
    await waitFor(() => expect(hook.result.current.has('harbour')).toBe(false));
    hook.unmount();
    qc.clear();
  });

  it('asks the worker to prune only after a successful available-themes response (D-343)', async () => {
    const postMessage = vi.fn();
    const controller = vi.spyOn(globalThis, 'navigator', 'get')
      .mockReturnValue({ serviceWorker: { controller: { postMessage } } } as unknown as Navigator);
    const fetchList = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(
      new Response(JSON.stringify({ themes: [harbour()] }), { headers: { 'content-type': 'application/json' } }),
    );
    vi.stubGlobal('fetch', fetchList);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
    const hook = renderHook(() => useAvailableThemes(), { wrapper });
    try {
      await waitFor(() => expect(qc.getQueryState(AVAILABLE_THEMES_KEY)?.status).toBe('error'));
      expect(postMessage).not.toHaveBeenCalled();
      await qc.invalidateQueries({ queryKey: AVAILABLE_THEMES_KEY });
      expect(postMessage).toHaveBeenCalledExactlyOnceWith({ type: 'THEME_ASSET_KEYS', keep: ['harbour'] });
    } finally {
      hook.unmount();
      controller.mockRestore();
      qc.clear();
    }
  });

  it('the default theme has no pictures while a package is on its way for the first time, and keeps them through later tries (S58a review)', async () => {
    const answers: Array<(r: Response | Error) => void> = [];
    vi.stubGlobal('fetch', () => new Promise<Response>((done, fail) => answers.push((r) => (r instanceof Error ? fail(r) : done(r)))));
    const drawn = () => Object.keys(themeOf('harbour').pictures).length > 0;
    expect(drawn()).toBe(true); // nobody asked for it: the plain fallback of an unknown key
    const first = loadThemePackage('harbour', 1_000_000);
    expect([themeOf('harbour').key, drawn()]).toEqual([DEFAULT_THEME, false]);
    expect(themeOf('harbour')).toBe(themeOf('harbour'));
    expect(Object.keys(themeOf(DEFAULT_THEME).pictures)).not.toEqual([]);
    answers.shift()!(new TypeError('Failed to fetch'));
    await first;
    expect(drawn()).toBe(true);
    // The next try, after the interval: nothing goes away meanwhile.
    const second = loadThemePackage('harbour', 1_000_000 + THEME_RECHECK_MS + 1);
    expect(answers).toHaveLength(1);
    expect(drawn()).toBe(true);
    // A package that cannot be drawn: the default stays.
    answers.shift()!(new Response(JSON.stringify({ ...harbour(), base: 'animals' }), { status: 200, headers: { 'content-type': 'application/json' } }));
    await second;
    expect([themeOf('harbour').key, drawn()]).toEqual([DEFAULT_THEME, true]);
  });

  it('a lost connection is not an answer: the key is asked for again after the interval (S58a)', async () => {
    let calls = 0;
    vi.stubGlobal('fetch', async () => {
      calls += 1;
      if (calls === 1) throw new TypeError('Failed to fetch');
      if (calls === 2) return new Response(JSON.stringify({ error: { code: 'X', message: 'down' } }), { status: 503 });
      return new Response(JSON.stringify({ error: { code: 'NOT_FOUND', message: 'Theme not found' } }), { status: 404 });
    });
    for (let i = 0; i < 6; i += 1) await loadThemePackage('gone-theme', 1_000_000 + i * (THEME_RECHECK_MS + 1));
    expect(calls).toBe(3);
    expect(themeOf('gone-theme').key).toBe(DEFAULT_THEME);
  });
});
