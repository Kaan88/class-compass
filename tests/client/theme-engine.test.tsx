// @vitest-environment jsdom
/**
 * The sets a theme picks (S17a, D-166; THM-2, THM-3, THM-5, UX-6), its background animation and the panel behind
 * headings on its scene:
 * - the avatar picker order and the achievement frame;
 * - schema and validator for the sets and the scene-scrim;
 * - the ambient pictures move with full motion only and are not there otherwise.
 * The frames: theme-frame.test.tsx. What a package takes from its base: theme-recolour.test.tsx. Fictional data only.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, cleanup, render } from '@testing-library/react';
import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BadgeArt } from '../../src/client/achievements/icons.tsx';
import { setDisplay } from '../../src/client/lib/display.ts';
import { ThemeAmbient } from '../../src/client/themes/Ambient.tsx';
import { definitionFromPackage, packageFromDefinition, registerThemePackage } from '../../src/client/themes/custom.tsx';
import { ThemeProvider } from '../../src/client/themes/index.tsx';
import { removeCustomTheme, setCustomTheme, THEMES } from '../../src/client/themes/registry.ts';
import { ThemeReport } from '../../src/shared/contracts/themes.ts';
import { CREATURE_FAMILY_KEYS, describeAvatar, READY_MADE } from '../../src/shared/avatars.ts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AvatarPanel } from '../../src/client/student/AvatarPanel.tsx';
import { orderByFamilies, orderFamilies } from '../../src/shared/themePackage/engine.ts';
import { packageColors, validateThemePackage } from '../../src/shared/themePackage/validate.ts';

const HARBOUR = readFileSync(join(import.meta.dirname, '..', '..', 'docs', 'examples', 'harbour.theme.json'), 'utf8');
const harbour = () => JSON.parse(HARBOUR) as Record<string, any>;
/** The same package without sets. */
const withoutSets = () => {
  const p = harbour();
  delete p.sets;
  return { ...p, key: 'plain' } as Record<string, any>;
};
const inTheme = (theme: string, child: ReactElement) => createElement(ThemeProvider, { theme, children: child });

afterEach(() => {
  cleanup();
  for (const k of ['harbour', 'harbour-test', 'plain', 'moving']) removeCustomTheme(k);
  setDisplay({ theme: 'explorer', classAnimations: true });
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('package fields: sets and the scene-scrim (S17a, D-166)', () => {
  it('the sets are checked against their lists, and come back from an export', () => {
    for (const [path, value] of [['achievementFrame', 'crown'], ['avatarFamiliesFirst', ['dragons']], ['avatarFamiliesFirst', CREATURE_FAMILY_KEYS.slice(0, 5)], ['extra', 1]] as const) {
      const p = harbour();
      p.sets[path] = value;
      const { report } = validateThemePackage(p);
      expect(report.errors.map((e) => e.code), path).toEqual(['SCHEMA']);
      expect(report.errors[0]!.path.startsWith('sets'), path).toBe(true);
    }
    const def = definitionFromPackage(harbour(), 'enabled')!;
    expect(def.sets).toEqual(harbour().sets);
    expect(packageFromDefinition(def, { key: 'harbour-copy', copyOf: (_l, n) => n }).sets).toEqual(harbour().sets);
    expect(definitionFromPackage(withoutSets(), 'enabled')!.sets).toBeUndefined();
  });

  it('the scene-scrim is contrast-checked against text (7:1), noted when left out and then the surface colour', () => {
    const p = harbour();
    p.colors['scene-scrim'] = '#5a6a7a';
    const r = validateThemePackage(p).report;
    expect(r.errors.find((e) => e.code === 'CONTRAST')).toMatchObject({ path: 'colors.text', params: { bg: 'scene-scrim', min: 7 } });
    const q = harbour();
    delete q.colors['scene-scrim'];
    const w = validateThemePackage(q).report;
    expect(w.ok).toBe(true);
    expect(w.warnings.map((x) => x.code)).toContain('SCRIM_DEFAULT');
    expect(packageColors(q as never)['scene-scrim']).toBe(q.colors.surface);
    // At Calm no heading stands on a scene.
    expect(validateThemePackage({ ...q, level: 'calm' }).report.warnings.map((x) => x.code)).not.toContain('SCRIM_DEFAULT');
  });

  it('a report stored before the update still reads (S58a)', () => {
    expect(ThemeReport.parse({ ok: true, key: 'x', errors: [], warnings: [], stats: { bytes: 1, pictures: 0, svgNodes: 0 } }).stats.bytes).toBe(1);
  });
});

describe('ambient pictures (ThemeAmbient): full motion only', () => {
  const layer = (c: HTMLElement) => c.querySelector<HTMLElement>('[data-testid="theme-ambient"]');
  /** The test server's picture addresses are not trusted, so the theme gets one of a built page. */
  const moving = () => setCustomTheme({ ...THEMES.explorer, key: 'moving', level: 'full', pictures: { ...THEMES.explorer.pictures, 'ambient.sprites': ['/assets/plane-T3st.webp'] } });

  it('is there with full motion and gone with the class switch off or reduced motion', () => {
    moving();
    let reduced = false;
    const listeners = new Set<() => void>();
    vi.stubGlobal('matchMedia', (q: string) => ({
      get matches() {
        return reduced && q.includes('reduce');
      },
      media: q,
      addEventListener: (_: string, fn: () => void) => listeners.add(fn),
      removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
    }));
    setDisplay({ theme: 'moving', classAnimations: true });
    const { container, unmount } = render(createElement(ThemeAmbient));
    expect(layer(container)?.getAttribute('aria-hidden')).toBe('true');
    expect(layer(container)?.dataset.running).toBe('true');
    act(() => setDisplay({ classAnimations: false }));
    expect(layer(container)).toBeNull();
    act(() => setDisplay({ classAnimations: true }));
    expect(layer(container)).not.toBeNull();
    // Switched on while the board is open: it stops without a reload (S17a review).
    act(() => {
      reduced = true;
      for (const fn of listeners) fn();
    });
    expect(layer(container)).toBeNull();
    unmount();
    expect(listeners.size).toBe(0);
  });

  it('nothing below Full, under Simple look or for a theme without such pictures', () => {
    moving();
    setDisplay({ theme: 'moving', simpleLook: true });
    expect(layer(render(createElement(ThemeAmbient)).container)).toBeNull();
    cleanup();
    setDisplay({ simpleLook: false });
    setCustomTheme({ ...THEMES.explorer, key: 'moving', level: 'full', pictures: {} });
    expect(layer(render(createElement(ThemeAmbient)).container)).toBeNull();
  });
});
describe('sets: avatar order and achievement frames', () => {
  it('avatarFamiliesFirst only reorders: every family and every ready-made avatar stays', () => {
    expect(orderFamilies(CREATURE_FAMILY_KEYS, ['mythical', 'animals']).slice(0, 2)).toEqual(['mythical', 'animals']);
    expect([...orderFamilies(CREATURE_FAMILY_KEYS, ['mythical'])].sort()).toEqual([...CREATURE_FAMILY_KEYS].sort());
    expect(orderFamilies(CREATURE_FAMILY_KEYS, undefined)).toEqual([...CREATURE_FAMILY_KEYS]);
    const ordered = orderByFamilies(READY_MADE, ['sea', 'robots']);
    expect(ordered).toHaveLength(READY_MADE.length);
    expect(new Set(ordered)).toEqual(new Set(READY_MADE));
    const firstFamilies = ordered.slice(0, 24).map((a) => a.family);
    expect(firstFamilies.slice(0, 12).every((f) => f === 'sea')).toBe(true);
    expect(firstFamilies.slice(12, 24).every((f) => f === 'robots')).toBe(true);
    expect(orderByFamilies(READY_MADE, [])).toEqual([...READY_MADE]);
  });

  it('the avatar picker shows the theme families first (ready-made list and the family choice); the saved avatar stays', async () => {
    registerThemePackage(harbour(), 'enabled');
    const generated = { ...READY_MADE[0]! };
    const saved = READY_MADE.find((a) => a.family === 'robots')!;
    const info = {
      spec: saved,
      generated,
      locked: false,
      fallback: 'generated' as const,
      earned: [],
      picture: { state: 'off' as const, approvedUrl: null, pending: null, refused: null },
    };
    const qc = new QueryClient();
    const { container, getByTestId } = render(
      createElement(QueryClientProvider, { client: qc, children: inTheme('harbour', createElement(AvatarPanel, { info, name: 'Ada' })) }),
    );
    await act(async () => getByTestId('avatar-change').click());
    // S17c (D-169): the ready-made avatars are shown one family at a time; the theme's first family opens first.
    const familyIds = (prefix: string) => [...container.querySelectorAll(`[data-testid^="${prefix}-family-"]`)].map((b) => b.getAttribute('data-testid')!.slice(prefix.length + 8));
    expect(familyIds('avatar-ready').slice(0, 2)).toEqual(harbour().sets.avatarFamiliesFirst);
    expect(familyIds('avatar-ready')).toHaveLength(CREATURE_FAMILY_KEYS.length);
    const first = [...container.querySelectorAll<HTMLButtonElement>('[data-testid="avatar-ready"]')].map((b) => b.getAttribute('aria-label') ?? '');
    const expected = orderByFamilies(READY_MADE, harbour().sets.avatarFamiliesFirst).slice(0, 12).map((s) => describeAvatar(s, 'en'));
    expect(first).toEqual(expected);
    expect(orderByFamilies(READY_MADE, harbour().sets.avatarFamiliesFirst)[0]!.family).toBe(harbour().sets.avatarFamiliesFirst[0]);
    // The current (saved) avatar is still the robot: a theme never changes it.
    expect(container.querySelector('[data-testid="student-avatar"] canvas[role="img"]')?.getAttribute('aria-label')).toBe(describeAvatar(saved, 'en'));
    await act(async () => getByTestId('avatar-tab-make').click());
    await act(async () => getByTestId('avatar-type-creature').click());
    expect(familyIds('avatar-make').slice(0, 2)).toEqual(harbour().sets.avatarFamiliesFirst);
    expect(familyIds('avatar-make')).toHaveLength(CREATURE_FAMILY_KEYS.length);
  });

  it('the achievement frame surrounds the tier shape; the tier keeps its shape and token', () => {
    const snowy = harbour();
    snowy.sets.achievementFrame = 'snowflake'; // it reaches out on every side
    registerThemePackage(snowy, 'enabled');
    registerThemePackage(withoutSets(), 'enabled'); // no sets: the classic frame
    const plain = renderToStaticMarkup(inTheme('plain', createElement(BadgeArt, { icon: 'star', tier: 'gold' })));
    expect(plain).toContain('viewBox="0 0 48 48"');
    expect(plain).toContain('data-frame="classic"');
    const framed = renderToStaticMarkup(inTheme('harbour', createElement(BadgeArt, { icon: 'star', tier: 'gold' })));
    expect(framed).toContain('data-frame="snowflake"');
    expect(framed).toContain('data-tier="gold"');
    // The SVG grows by the frame's reach and takes it back with negative margins: one viewBox unit is
    // still 1 px at size 48, so the tier shape and glyph keep their pixel size (S17a review).
    expect(framed).toContain('viewBox="-3 -7 54 62"');
    expect(framed).toContain('width="54"');
    expect(framed).toContain('height="62"');
    expect(framed).toContain('margin:-7px -3px -7px -3px');
    expect((framed.match(/var\(--cc-badge-gold\)/gu) ?? []).length).toBeGreaterThanOrEqual(2);
    const tierGroup = plain.slice(plain.indexOf('<g fill='), plain.indexOf('</g>') + 4);
    expect(tierGroup).toContain('var(--cc-badge-gold)');
    expect(framed).toContain(tierGroup);
    for (const frame of ['ornament', 'snowflake', 'star', 'shield'] as const) {
      const p = harbour();
      p.key = 'harbour-test';
      p.sets.achievementFrame = frame;
      registerThemePackage(p, 'enabled');
      const html = renderToStaticMarkup(inTheme('harbour-test', createElement(BadgeArt, { icon: 'star', tier: 'bronze' })));
      expect(html, frame).toContain(`data-frame="${frame}"`);
      expect(html, frame).toContain('<circle cx="24" cy="24" r="21"');
      // Pixels per viewBox unit stay size / 48 for every frame (44 px badge: 44/48).
      const small = renderToStaticMarkup(inTheme('harbour-test', createElement(BadgeArt, { icon: 'star', tier: 'bronze', size: 44 })));
      const vb = /viewBox="([-\d.]+) ([-\d.]+) ([\d.]+) ([\d.]+)"/u.exec(small)!;
      const width = Number(/width="([\d.]+)"/u.exec(small)![1]);
      const height = Number(/height="([\d.]+)"/u.exec(small)![1]);
      expect(width / Number(vb[3]), frame).toBeCloseTo(44 / 48, 5);
      expect(height / Number(vb[4]), frame).toBeCloseTo(44 / 48, 5);
    }
    // A CSS length works too.
    const rem = renderToStaticMarkup(inTheme('harbour', createElement(BadgeArt, { icon: 'star', tier: 'gold', size: '3rem' })));
    expect(rem).toContain('width="calc(3rem * 1.125)"');
  });
});
