// @vitest-environment jsdom
/**
 * Picture surfaces (S56d, D-328; THM-7):
 * - counter pieces, the surface texture and the student page's idle mascot draw at Full only, the strip from
 *   Balanced; Simple look and every v1 theme draw none of them;
 * - the pieces need 28 px each, and the plain squares stay in the markup under them;
 * - text on the textured card still passes every contrast pair of `surface`;
 * - illustrations keep the app's 10:7 box, and the scene of the hall board and the scorer is a picture or nothing;
 * - the review signal is honoured only next to `testHooks: true`.
 * The picture theme is a test patch over a built-in key (fictional URLs); fictional data only.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setDisplay } from '../../src/client/lib/display.ts';
import { readTestSignal } from '../../src/client/lib/testSignal.ts';
import StudentStrip from '../../src/client/student/StudentStrip.tsx';
import { ThemeStrip } from '../../src/client/student/StudentApp.tsx';
import { STRIP_DEFAULTS, themeTokens } from '../../src/client/themes/css.ts';
import { ThemeIllustration } from '../../src/client/themes/index.tsx';
import { THEMES } from '../../src/client/themes/registry.ts';
import { forcedDecoLevel, setReviewState, type ReviewPatch } from '../../src/client/themes/reviewState.ts';
import { ThemeScene } from '../../src/client/themes/Scene.tsx';
import { SurfaceTexture } from '../../src/client/themes/SurfaceTexture.tsx';
import { COUNTER_PIECE_MIN_PX, CounterBar, fitCounterPieces } from '../../src/client/ui/Students.tsx';
import { blendHex, contrast, TEXTURE_SURFACE_SHARE, textureContrastFailures } from '../../src/shared/themePackage/contrast.ts';
import type { DecoLevel } from '../../src/shared/themePackage/slots.ts';

const P = (name: string) => `/assets/${name}-T3st.webp`;
const PICTURES = {
  'mascot.idle': P('idle'),
  'mascot.sleepy': P('sleepy'),
  'illustration.emptyState': P('empty'),
  'scene.back': P('scene'),
  'scene.strip': P('strip'),
  texture: P('texture'),
  'counter.empty': P('piece-empty'),
  'counter.filled': P('piece-filled'),
} as const;
const LEVELS: readonly DecoLevel[] = ['calm', 'balanced', 'full'];

/** `animals` as a picture theme at `level`; it is also the display's theme here. */
const pictureTheme = (level: DecoLevel, extra: Partial<ReviewPatch> = {}) => setReviewState({ on: true, level: null, patches: new Map([['animals', { level, pictures: PICTURES, ...extra }]]) });

beforeEach(() => setDisplay({ theme: 'animals', simpleLook: false }));
afterEach(() => {
  cleanup();
  setReviewState({ on: false, level: null, patches: new Map() });
  setDisplay({ theme: 'explorer', simpleLook: false });
});

const Bar = () => <CounterBar value={4} max={10} label="Turkish reminders" pieces />;
const pieces = (root: HTMLElement) => [...root.querySelectorAll<HTMLImageElement>('.cc-counterbar__piece')].map((i) => i.getAttribute('src'));

describe('counter pieces (THM-7)', () => {
  it('draw at Full only, filled and empty as different pictures; the squares stay under them', () => {
    for (const level of LEVELS) {
      pictureTheme(level);
      const { container, unmount } = render(<Bar />);
      expect(pieces(container), level).toEqual(level === 'full' ? [...Array(4).fill(PICTURES['counter.filled']), ...Array(6).fill(PICTURES['counter.empty'])] : []);
      expect(container.querySelectorAll('.cc-counterbar__seg'), level).toHaveLength(10);
      expect(container.querySelectorAll('.cc-counterbar__seg[data-on]'), level).toHaveLength(4);
      expect(container.querySelector('.cc-counterbar__label')!.textContent).toBe('4 / 10');
      unmount();
    }
  });

  it('never under Simple look, for a v1 theme, for one missing shape, or where the caller did not ask', () => {
    pictureTheme('full');
    act(() => setDisplay({ simpleLook: true }));
    expect(pieces(render(<Bar />).container)).toEqual([]);
    act(() => setDisplay({ simpleLook: false }));
    cleanup();
    expect(pieces(render(<CounterBar value={4} max={10} label="x" />).container)).toEqual([]);
    cleanup();
    pictureTheme('full', { pictures: { 'counter.filled': PICTURES['counter.filled'] } });
    expect(pieces(render(<Bar />).container)).toEqual([]);
    cleanup();
    act(() => setDisplay({ theme: 'explorer' }));
    const v1 = render(<Bar />).container.innerHTML;
    expect(v1).not.toContain('<img');
    expect(v1).not.toContain('--pictures');
  });

  it('need 28 px each: a long counter or a narrow box keeps the squares', () => {
    const row = (width: number, count: number) => {
      const el = document.createElement('div');
      Object.defineProperty(el, 'clientWidth', { value: width });
      for (let i = 0; i < count; i++) el.append(document.createElement('span'));
      fitCounterPieces(el);
      return el.hasAttribute('data-pieces');
    };
    expect(COUNTER_PIECE_MIN_PX).toBe(28);
    expect(row(280, 10)).toBe(true);
    expect(row(279, 10)).toBe(false);
    expect(row(600, 30)).toBe(false);
  });

  it('a picture that cannot be loaded leaves the squares', () => {
    pictureTheme('full');
    const { container } = render(<Bar />);
    fireEvent.error(container.querySelector('.cc-counterbar__piece')!);
    expect(pieces(container)).toEqual([]);
    expect(container.querySelector('[data-pieces]')).toBeNull();
    expect(container.querySelectorAll('.cc-counterbar__seg[data-on]')).toHaveLength(4);
  });
});

describe('surface texture (THM-7)', () => {
  const on = () => document.documentElement.hasAttribute('data-texture');

  it('marks the page at Full only, and takes the mark away again', () => {
    for (const level of LEVELS) {
      pictureTheme(level);
      const { unmount } = render(<SurfaceTexture />);
      expect(on(), level).toBe(level === 'full');
      unmount();
      expect(on()).toBe(false);
    }
    pictureTheme('full');
    render(<SurfaceTexture />);
    act(() => setDisplay({ simpleLook: true }));
    expect(on()).toBe(false);
    act(() => setDisplay({ simpleLook: false, theme: 'explorer' }));
    expect(on()).toBe(false);
  });

  /** The darkest pixel of each theme's texture art at the stored 512×512 (measured 2026-12-25). */
  const DARKEST = { explorer: '#ece8de', deepsea: '#eff4f4', football: '#f9f9f3', arena: '#f1efeb', popstage: '#f2eeee', 'strawberry-milk': '#f4eff1' } as const;

  it('muted text, and every other colour used on a card, passes on the blended texture', () => {
    for (const [key, pixel] of Object.entries(DARKEST)) {
      const { colors } = THEMES[key as keyof typeof THEMES]!;
      expect(textureContrastFailures(colors, pixel), key).toEqual([]);
      expect(contrast(colors['text-muted'], blendHex(colors.surface, TEXTURE_SURFACE_SHARE, pixel)), key).toBeGreaterThanOrEqual(4.5);
    }
    // A dark tile is refused.
    expect(textureContrastFailures(THEMES.explorer.colors, '#303030').map((f) => f.fg)).toContain('text-muted');
  });

  it('the stylesheet draws the share that is measured', () => {
    const css = readFileSync(join(import.meta.dirname, '../../src/client/styles/themes/surfaces.css'), 'utf8');
    expect(/color-mix\(in srgb, var\(--cc-surface\) (\d+)%, transparent\)/u.exec(css)?.[1]).toBe(String(Math.round(TEXTURE_SURFACE_SHARE * 100)));
  });
});

describe('student page strip and idle mascot (THM-7)', () => {
  it('the strip draws from Balanced, the idle mascot at Full, both as decoration', async () => {
    for (const level of LEVELS) {
      pictureTheme(level);
      const { container, unmount } = render(<ThemeStrip />);
      if (level === 'calm') expect(container.innerHTML).toBe('');
      else {
        // The box is there before the lazy chunk, so nothing under it moves.
        expect(container.querySelector('.cc-student-strip')).not.toBeNull();
        await waitFor(() => expect(container.querySelector('.cc-student-strip__scene')).not.toBeNull());
        expect(container.querySelector('.cc-student-strip__scene')!.getAttribute('src')).toBe(PICTURES['scene.strip']);
        expect(container.querySelector('.cc-student-strip')!.getAttribute('aria-hidden')).toBe('true');
        expect(container.querySelector('.cc-mascot')?.getAttribute('src') ?? null, level).toBe(level === 'full' ? PICTURES['mascot.idle'] : null);
        expect(container.innerHTML).not.toContain(PICTURES['scene.back']);
      }
      unmount();
    }
  });

  it('nothing under Simple look or for a v1 theme', () => {
    pictureTheme('full');
    act(() => setDisplay({ simpleLook: true }));
    expect(render(<ThemeStrip />).container.innerHTML).toBe('');
    cleanup();
    act(() => setDisplay({ simpleLook: false, theme: 'explorer' }));
    expect(render(<ThemeStrip />).container.innerHTML).toBe('');
  });

  it('a theme without a strip still shows its mascot', () => {
    pictureTheme('full');
    const { container } = render(<StudentStrip scene={null} mascot />);
    expect(container.querySelector('.cc-student-strip__scene')).toBeNull();
    expect(container.querySelector('.cc-mascot')).not.toBeNull();
  });

  it('strength and position are the theme’s, with defaults', () => {
    const vars = (extra: object) => Object.fromEntries(themeTokens({ ...THEMES.explorer, ...extra }));
    expect(vars({})).toMatchObject({ '--cc-strip-strength': String(STRIP_DEFAULTS.strength), '--cc-strip-position': `${STRIP_DEFAULTS.position}%` });
    expect(vars({ stripStrength: 1, stripPosition: 20 })).toMatchObject({ '--cc-strip-strength': '1', '--cc-strip-position': '20%' });
  });
});

describe('illustration slots and scenes', () => {
  it('a picture and the mascot that stands in for one are as high as the drawn illustration', () => {
    pictureTheme('full');
    const size = (el: Element | null) => [el?.getAttribute('width'), el?.getAttribute('height')];
    expect(size(render(<ThemeIllustration name="emptyState" width={180} />).container.querySelector('img'))).toEqual(['180', '126']);
    cleanup();
    expect(size(render(<ThemeIllustration name="lockScreen" width={220} />).container.querySelector('img'))).toEqual(['154', '154']);
    cleanup();
    expect(size(render(<ThemeIllustration theme="explorer" name="lockScreen" width={220} />).container.querySelector('svg'))).toEqual(['220', '154']);
  });

  it('`picturesOnly` (hall board, scorer) draws a picture scene from Balanced and never a v1 scene', () => {
    for (const level of LEVELS) {
      pictureTheme(level);
      const { container, unmount } = render(<ThemeScene picturesOnly documentFlag />);
      expect(container.querySelector('img')?.getAttribute('src') ?? null, level).toBe(level === 'calm' ? null : PICTURES['scene.back']);
      expect(document.documentElement.hasAttribute('data-scene'), level).toBe(level !== 'calm');
      unmount();
    }
    const v1 = Object.values(THEMES).find((d) => d.scene && !d.pictures)!;
    expect(render(<ThemeScene theme={v1.key} />).container.innerHTML).not.toBe('');
    cleanup();
    expect(render(<ThemeScene theme={v1.key} picturesOnly documentFlag />).container.innerHTML).toBe('');
    expect(document.documentElement.hasAttribute('data-scene')).toBe(false);
  });
});

describe('the review signal on the pages without an account (D-323)', () => {
  it('is honoured only next to testHooks: true', async () => {
    readTestSignal({ review: { level: 'balanced' } } as never);
    readTestSignal(null);
    readTestSignal(undefined);
    await import('../../src/client/lib/testHooks.ts');
    await new Promise((r) => setTimeout(r, 20));
    expect(forcedDecoLevel()).toBeNull();
    readTestSignal({ testHooks: true, review: { level: 'balanced' } } as never);
    await waitFor(() => expect(forcedDecoLevel()).toBe('balanced'));
  });
});
