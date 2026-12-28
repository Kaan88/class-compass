// @vitest-environment jsdom
/**
 * Theme packages on the client and the shared validators (S14g, D-158; THM-2..5):
 * - the SVG sanitiser: an allow-list, property-tested with random input (fast-check) and a list of
 *   known injection payloads; what it accepts renders through `SvgTree` with allow-listed props only;
 * - the package validator: schema, contrast, sound and art rules; the worked example passes;
 * - a package becomes a complete ThemeDefinition whose generated CSS cannot be injected;
 * - every built-in theme exports to a package that validates (only its key must change) and builds
 *   back to the same tokens, motions and sounds.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import fc from 'fast-check';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { allThemesCss, safeValue, themeCss, themeTokens } from '../../src/client/themes/css.ts';
import { definitionFromPackage, loadThemePackage, packageFromDefinition, previewKey, registerThemePackage, resetThemeLoader, THEME_RECHECK_MS } from '../../src/client/themes/custom.tsx';
import { getCustomTheme, pickerThemes, removeCustomTheme, THEME_LIST, THEMES, themeOf } from '../../src/client/themes/registry.ts';
import { SvgTree } from '../../src/client/themes/SvgTree.tsx';
import { MASCOT_POSES } from '../../src/client/themes/types.ts';
import { translate } from '../../src/shared/i18n/index.ts';
import { DEFAULT_THEME, SKELETON_KEYS } from '../../src/shared/themes.ts';
import { ThemePackage } from '../../src/shared/themePackage/schema.ts';
import { parseSvg, SVG_ATTRIBUTES, SVG_ELEMENTS, svgToString, type SvgNode } from '../../src/shared/themePackage/svg.ts';
import { contrastFailures, CONTRAST_PAIRS, pairContrast } from '../../src/shared/themePackage/contrast.ts';
import { isDerivedPackageToken, PACKAGE_COLOR_TOKENS, TRANSLUCENT_COLOR_TOKENS } from '../../src/shared/themePackage/tokens.ts';
import { ART_LIMITS } from '../../src/shared/themePackage/limits.ts';
import { validateThemePackage } from '../../src/shared/themePackage/validate.ts';
import { SOUND_LIMITS } from '../../src/shared/themePackage/limits.ts';
import { soundPackProblems } from '../../src/shared/themePackage/sound.ts';
import { isThemeSlug } from '../../src/shared/themes.ts';

const OCEAN = readFileSync(join(import.meta.dirname, '..', '..', 'docs', 'examples', 'ocean.theme.json'), 'utf8');
const ocean = () => JSON.parse(OCEAN) as Record<string, any>;
const render = (nodes: readonly SvgNode[]) => renderToStaticMarkup(createElement('svg', null, createElement(SvgTree, { nodes })));

afterEach(() => {
  for (const k of ['ocean', previewKey('ocean'), 'evil', 'cc-preview-ocean']) removeCustomTheme(k);
});

describe('SVG sanitiser (allow-list)', () => {
  it('accepts the allowed elements, geometry, transforms and token paints', () => {
    const r = parseSvg(
      `<g fill='var(--cc-accent)' transform='translate(2 3) rotate(10 50 50)'><path d="M0 0 L10 10 Z" stroke="currentColor" stroke-width="2"/><circle cx="5" cy="5" r="4"/><ellipse cx="1" cy="1" rx="2" ry="1"/><rect x="0" y="0" width="5" height="5" rx="1"/><line x1="0" y1="0" x2="4" y2="4"/><polyline points="0,0 1,1 2,0"/><polygon points="0 0 1 1 2 0" fill="none" opacity="0.5"/></g>`,
    );
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.count).toBe(8);
  });

  it.each([
    ['<script>alert(1)</script>', 'element'],
    ['<image href="x.png"/>', 'element'],
    ['<use href="#a"/>', 'element'],
    ['<foreignObject></foreignObject>', 'element'],
    ['<text x="1">Hi</text>', 'element'],
    ['<style>*{}</style>', 'element'],
    ['<a href="javascript:alert(1)"><circle r="1"/></a>', 'element'],
    ['<svg><circle r="1"/></svg>', 'element'],
    ['<circle r="1" onload="alert(1)"/>', 'attribute'],
    ['<circle r="1" id="x"/>', 'attribute'],
    ['<circle r="1" class="x"/>', 'attribute'],
    ['<circle r="1" style="fill:red"/>', 'attribute'],
    ['<circle r="1" filter="url(#f)"/>', 'attribute'],
    ['<circle r="1" mask="url(#m)"/>', 'attribute'],
    ['<circle r="1" xlink:href="x"/>', 'attribute'],
    ['<circle r="1" fill="url(#g)"/>', 'value'],
    ['<circle r="1" fill="#ff0000"/>', 'value'],
    ['<circle r="1" fill="red"/>', 'value'],
    ['<circle r="1" fill="var(--cc-nope)"/>', 'value'],
    ['<circle r="1" fill="var(--cc-accent);background:url(x)"/>', 'value'],
    ['<circle r="1" transform="translate(1) url(x)"/>', 'value'],
    ['<path d="M0 0 L1 1 javascript"/>', 'value'],
    ['<circle r="-1"/>', 'value'],
    ['<circle r="1" opacity="2"/>', 'value'],
    ['<!-- hi --><circle r="1"/>', 'markup'],
    ['<![CDATA[x]]>', 'markup'],
    ['<?xml version="1.0"?>', 'markup'],
    ['<circle r="1" fill="&amp;"/>', 'entity'],
    ['hello', 'text'],
    ['<circle r="1">x</circle>', 'text'],
    ['<circle r="1"><circle r="2"/></circle>', 'children'],
    ['<g><circle r="1"/>', 'unclosed'],
    ['<g></circle>', 'syntax'],
    ['<circle r="1" r="2"/>', 'duplicateAttribute'],
    ['<circle r=1/>', 'syntax'],
    ['', 'empty'],
  ])('refuses %s (%s)', (src, reason) => {
    const r = parseSvg(src);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.reason).toBe(reason);
  });

  it('enforces the node, size and depth limits', () => {
    expect(parseSvg('<circle r="1"/>'.repeat(401))).toMatchObject({ ok: false, error: { reason: 'tooManyNodes' } });
    expect(parseSvg(`<path d="M0 0 ${'L1 1 '.repeat(5000)}"/>`)).toMatchObject({ ok: false, error: { reason: 'tooLarge' } });
    expect(parseSvg(`${'<g>'.repeat(13)}${'</g>'.repeat(13)}`)).toMatchObject({ ok: false, error: { reason: 'tooDeep' } });
  });

  it('never throws, and anything it accepts holds only allowed elements, attributes and characters (fast-check)', () => {
    const piece = fc.oneof(
      fc.constantFrom(...SVG_ELEMENTS, 'script', 'image', 'use', 'a', 'style', 'text'),
      fc.constantFrom(...SVG_ATTRIBUTES, 'href', 'onload', 'style', 'id', 'class', 'xlink:href'),
      fc.constantFrom('<', '>', '/>', '</', '="', "='", '"', "'", ' ', '=', 'var(--cc-accent)', 'url(', 'javascript:', '#f00', '&lt;', '<!--', 'M0 0', '1', 'translate(1 2)'),
      fc.string({ maxLength: 6 }),
    );
    fc.assert(
      fc.property(fc.array(piece, { maxLength: 40 }), (parts) => {
        const r = parseSvg(parts.join(''));
        if (!r.ok) return true;
        const walk = (nodes: readonly SvgNode[]): boolean =>
          nodes.every(
            (n) =>
              (SVG_ELEMENTS as readonly string[]).includes(n.tag) &&
              Object.entries(n.attrs).every(([k, v]) => SVG_ATTRIBUTES.includes(k) && /^[A-Za-z0-9 .,+\-()]*$/u.test(v) && !/url\(|javascript/iu.test(v)) &&
              walk(n.children ?? []),
          );
        const html = render(r.nodes);
        return walk(r.nodes) && !/on[a-z]+=|href|style=|<script|url\(/iu.test(html);
      }),
      { numRuns: 3000 },
    );
  });

  it('a parsed tree round-trips through its canonical text, and SvgTree draws it with React props', () => {
    fc.assert(
      fc.property(fc.array(fc.tuple(fc.integer({ min: 0, max: 100 }), fc.integer({ min: 0, max: 100 }), fc.integer({ min: 1, max: 40 })), { minLength: 1, maxLength: 20 }), (circles) => {
        const src = `<g stroke-width="2">${circles.map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="var(--cc-deco-1)"/>`).join('')}</g>`;
        const r = parseSvg(src);
        if (!r.ok) return false;
        const again = parseSvg(svgToString(r.nodes));
        return again.ok && svgToString(again.nodes) === svgToString(r.nodes);
      }),
    );
    const r = parseSvg('<path d="M0 0 L2 2" stroke-width="2" stroke-linecap="round" fill-rule="evenodd"/>');
    expect(r.ok && render(r.nodes)).toContain('stroke-width="2"');
  });

  it('SvgTree drops anything that is not allow-listed even in a hand-made tree (defence in depth)', () => {
    const html = render([{ tag: 'script' as never, attrs: {} }, { tag: 'circle', attrs: { r: '1', onclick: 'x', href: 'y', style: 'z' } as Record<string, string> }]);
    expect(html).toBe('<svg><circle r="1"></circle></svg>');
  });
});

describe('package validator', () => {
  it('the worked example "ocean" has no errors; its pictures are counted', () => {
    const { report, pkg } = validateThemePackage(OCEAN);
    expect(report.errors).toEqual([]);
    expect(pkg?.key).toBe('ocean');
    expect(report.stats.pictures).toBe(10);
  });

  it('every colour token is required, printed colours are not part of a package, unknown fields are refused', () => {
    const p = ocean();
    delete p.colors.accent;
    expect(validateThemePackage(p).report.errors[0]).toMatchObject({ code: 'SCHEMA', path: 'colors.accent' });
    const q = ocean();
    q.colors['print-ink'] = '#ff0000';
    expect(validateThemePackage(q).report.errors[0]?.code).toBe('SCHEMA');
    // S17a (D-166): optional tokens (scene-scrim) may be left out; ocean predates them.
    expect(Object.keys(ocean().colors).sort()).toEqual(PACKAGE_COLOR_TOKENS.filter((t) => !isDerivedPackageToken(t)).sort());
  });

  it('only the translucent layers may have an alpha channel: transparent text, surfaces, focus or accent text are refused (UX-6, review fix)', () => {
    const p = ocean();
    p.key = 'ghost';
    Object.assign(p.colors, { text: '#0f243000', surface: '#ffffff00', focus: '#0b6e8a00', 'accent-text': '#ffffff80' });
    const { report, pkg } = validateThemePackage(JSON.stringify(p));
    expect(report.ok).toBe(false);
    expect(pkg).toBeNull();
    expect(report.errors.filter((e) => e.code === 'SCHEMA').map((e) => e.path).sort()).toEqual(['colors.accent-text', 'colors.focus', 'colors.surface', 'colors.text']);
    // The dim layer, shadows and avatar outlines stay translucent (as in every built-in theme).
    const q = ocean();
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
    expect(definitionFromPackage({ ...ocean(), colors: { ...ocean().colors, text: '#0f243000' } }, 'enabled')).toBeNull();
  });

  it('refuses a file over 512 KB before parsing it', () => {
    const big = JSON.stringify({ ...ocean(), pad: 'x'.repeat(530 * 1024) });
    expect(validateThemePackage(big).report.errors.map((e) => e.code)).toEqual(['TOO_LARGE']);
  });

  it('audit finding: a sound override cue is capped at maxNotesPerCue by the schema, before the loudness checks run', () => {
    const note = { freq: 600, at: 0, dur: 100, type: 'sine', gain: 0.05 };
    const atCap = ocean();
    atCap.sounds.overrides = { tap: Array.from({ length: SOUND_LIMITS.maxNotesPerCue }, () => ({ ...note })) };
    expect(validateThemePackage(atCap).report.errors.map((e) => e.code)).not.toContain('SCHEMA');
    const over = ocean();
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
    const p = ocean();
    p.sounds = null;
    const { report } = validateThemePackage(p);
    expect(report.ok).toBe(true);
    expect(report.warnings.map((w) => w.code)).toContain('SILENT');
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
      expect(pkg.patternOpacity).toBeLessThanOrEqual(ART_LIMITS.patternOpacityMax);
      expect(kept(back)).toEqual(kept({ ...def, key: back.key, patternOpacity: Math.min(def.patternOpacity, ART_LIMITS.patternOpacityMax) }));
      // S58a: a picture theme comes back as itself, with every picture, its level, frame and picture placement.
      if (def.pictures) {
        for (const field of ['pictures', 'level', 'outline', 'stripStrength', 'stripPosition', 'sceneEdges', 'ambientPaths'] as const) expect(back[field], `${def.key} ${field}`).toEqual(def[field]);
      } else expect([pkg.level, pkg.outline, back.pictures], def.key).toEqual([undefined, undefined, undefined]);
      expect(back.motion).toEqual(def.motion);
      expect(back.sounds).toEqual(def.sounds);
      // A built-in key is never accepted in a package.
      expect(validateThemePackage(JSON.stringify({ ...pkg, key: def.key })).report.errors.map((e) => e.code)).toContain('KEY_BUILTIN');
    }
  });
});

describe('export of Theming 2 themes (S56g, D-321)', () => {
  const copyOf = (_l: string, name: string) => name;

  it('a theme with an outline and no v1 frame exports a valid package with its level and outline (S58a), without a v1 frame, radii in rem', () => {
    const explorer = themeOf('explorer');
    const def = {
      ...explorer,
      frame: undefined,
      scene: undefined,
      level: 'full' as const,
      pictures: { pattern: '/assets/p.webp' },
      shape: { ...explorer.shape, radius: '19px', radiusSm: '12px', radiusButton: '999px', borderWidth: '1px' },
      outline: { radius: 19, edge: 'softWave', amp: 5, ampSmall: 0, border: { weight: 1, token: 'border' }, shadow: 'soft', shadowDialog: 'floating', trim: null, trimOn: [], cornerAccent: null } as const,
    };
    const pkg = packageFromDefinition(def, { key: 'explorer-copy', copyOf });
    expect(validateThemePackage(JSON.stringify(pkg)).report.errors).toEqual([]);
    expect(pkg).not.toHaveProperty('frame');
    expect(pkg.level).toBe('full');
    expect(pkg.outline).toEqual(def.outline);
    // Picture addresses never leave the app.
    expect(JSON.stringify(pkg)).not.toContain('.webp');
    expect(pkg.base).toBe('explorer');
    expect(pkg.shape).toMatchObject({ radiusRem: 1.1875, radiusSmRem: 0.75, borderPx: 1 });
  });

  it('a skeleton exports with the default theme as its base (it has no art to lend)', () => {
    for (const k of SKELETON_KEYS) expect(packageFromDefinition(THEMES[k], { key: `${k}-copy`, copyOf }).base).toBe(DEFAULT_THEME);
  });
});

describe('imported themes on the client', () => {
  it('a package becomes a complete theme: tokens, art from SVG trees, base theme art where it has none', () => {
    const def = definitionFromPackage(ocean(), 'enabled')!;
    expect(def.key).toBe('ocean');
    expect(def.colors.bg).toBe('#eef6f8');
    expect(def.colors['print-ink']).toBe(themeOf(DEFAULT_THEME).colors['print-ink']);
    expect(def.custom?.labels.name.tr).toBe('Okyanus');
    const poses = MASCOT_POSES.map((pose) => renderToStaticMarkup(createElement('svg', null, createElement(def.Mascot, { pose }))));
    expect(new Set(poses).size).toBe(MASCOT_POSES.length);
    expect(poses[0]).toContain('var(--cc-mascot-body)');
    // lockScreen is not in the package: the base theme draws it.
    const base = themeOf('classroom');
    expect(def.illustrations.lockScreen).toBe(base.illustrations.lockScreen);
    expect(def.illustrations.startLesson).not.toBe(base.illustrations.startLesson);
  });

  it('registering makes it findable, listed for pickers only when enabled, and adds its CSS block; unknown keys fall back', () => {
    expect(themeOf('ocean').key).toBe(DEFAULT_THEME);
    registerThemePackage(ocean(), 'preview', previewKey('ocean'));
    expect(themeOf(previewKey('ocean')).custom?.status).toBe('preview');
    expect(pickerThemes().map((d) => d.key)).not.toContain(previewKey('ocean'));
    registerThemePackage(ocean(), 'enabled');
    expect(pickerThemes().map((d) => d.key)).toContain('ocean');
    expect(allThemesCss()).toContain(`[data-theme='ocean'] {`);
    expect(allThemesCss()).toContain('@keyframes cc-ocean-celebrate {');
  });

  it('an older package without a newer colour token still builds (the token comes from the base theme)', () => {
    const p = ocean();
    delete p.colors['badge-shine'];
    expect(ThemePackage.safeParse(p).success).toBe(false);
    expect(definitionFromPackage(p, 'enabled')?.colors['badge-shine']).toBe(themeOf('classroom').colors['badge-shine']);
  });

  it('audit finding: preview keys can never be a theme key, so a preview never replaces an enabled theme', () => {
    expect(isThemeSlug(previewKey('ocean'))).toBe(false);
    // An enabled package whose own key looks like the old preview key ("cc-preview-ocean").
    registerThemePackage({ ...ocean(), key: 'cc-preview-ocean' }, 'enabled');
    registerThemePackage(ocean(), 'preview', previewKey('ocean'));
    expect(getCustomTheme('cc-preview-ocean')?.custom?.status).toBe('enabled');
    expect(getCustomTheme(previewKey('ocean'))?.custom?.status).toBe('preview');
    // A preview is drawn only under a preview key, an enabled theme never under one.
    expect(definitionFromPackage(ocean(), 'preview', 'cc-preview-ocean')).toBeNull();
    expect(definitionFromPackage(ocean(), 'enabled', previewKey('ocean'))).toBeNull();
    expect(definitionFromPackage(ocean(), 'preview')?.key).toBe(previewKey('ocean'));
  });

  it('generated CSS cannot be injected: hostile values never reach the stylesheet', () => {
    const hostile = ['red; } body { background: url(https://example.org/x) } .x {', '#fff</style><script>', 'expression(alert(1))', '@import "x"', '#fff /* x */'];
    for (const v of hostile) expect(safeValue(v), v).toBe(false);
    // A package with a hostile colour or key is refused before any CSS is made.
    expect(definitionFromPackage({ ...ocean(), colors: { ...ocean().colors, bg: 'red;}body{color:red' } }, 'enabled')).toBeNull();
    expect(definitionFromPackage({ ...ocean(), key: "x'] {" }, 'enabled')).toBeNull();
    expect(definitionFromPackage(ocean(), 'preview', "evil'] {")).toBeNull();
    // Even a definition built by hand with hostile values only emits safe declarations.
    const good = definitionFromPackage(ocean(), 'enabled')!;
    const evil = { ...good, key: 'evil', colors: { ...good.colors, bg: 'red; } body { background: url(x)' }, motion: { ...good.motion, celebrate: { ...good.motion.celebrate, full: { ...good.motion.celebrate.full, keyframes: '} body { background: url(x) } @keyframes y {' } } } };
    const css = themeCss(evil);
    expect(css).not.toMatch(/url\(|body \{/u);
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
      if (url === '/api/themes/custom/ocean') calls.push(sent);
      const etag = `"ocean-${version}"`;
      if (status === 404 || url !== '/api/themes/custom/ocean') return new Response(JSON.stringify({ error: { code: 'NOT_FOUND', message: 'Theme not found' } }), { status: 404 });
      if (sent === etag) return new Response(null, { status: 304 });
      const p = ocean();
      p.name.en = version === 1 ? 'Ocean' : 'Deep ocean';
      return new Response(JSON.stringify(p), { status: 200, headers: { etag, 'content-type': 'application/json' } });
    });
    const t0 = 1_000_000;
    // Not enabled yet: 404, the screen keeps the default theme; no new request inside the interval.
    await loadThemePackage('ocean', t0);
    await loadThemePackage('ocean', t0 + 1000);
    expect(calls).toHaveLength(1);
    expect(themeOf('ocean').key).toBe(DEFAULT_THEME);
    // S58a: asked for once while the display stays on it (a removed theme's key is not asked for every 30 s).
    status = 200;
    await loadThemePackage('ocean', t0 + THEME_RECHECK_MS + 1);
    expect(calls).toHaveLength(1);
    // Enabled now: the server changes the display's key from the default theme's to this one, and it is registered.
    await loadThemePackage(DEFAULT_THEME, t0 + THEME_RECHECK_MS + 2);
    await loadThemePackage('ocean', t0 + THEME_RECHECK_MS + 3);
    expect(getCustomTheme('ocean')?.custom?.labels.name.en).toBe('Ocean');
    // Unchanged: a conditional request answered 304.
    await loadThemePackage('ocean', t0 + 2 * THEME_RECHECK_MS + 4);
    expect(calls.at(-1)).toBe('"ocean-1"');
    // Replaced on the server: the next check registers the new package.
    version = 2;
    await loadThemePackage('ocean', t0 + 3 * THEME_RECHECK_MS + 5);
    expect(getCustomTheme('ocean')?.custom?.labels.name.en).toBe('Deep ocean');
    // A key that was not found is tried again at once when the display moves to another theme and back
    // (a disabled theme reads as the default; enabled again, the class shows it again).
    removeCustomTheme('ocean');
    status = 404;
    const t1 = t0 + 4 * THEME_RECHECK_MS + 6;
    await loadThemePackage('ocean', t1);
    status = 200;
    await loadThemePackage('ocean', t1 + 10);
    expect(getCustomTheme('ocean')).toBeUndefined();
    const before = calls.length;
    await loadThemePackage(DEFAULT_THEME, t1 + 20);
    await loadThemePackage('ocean', t1 + 40);
    expect(calls.length).toBe(before + 1);
    expect(getCustomTheme('ocean')?.custom?.labels.name.en).toBe('Deep ocean');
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
