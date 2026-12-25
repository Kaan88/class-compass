// @vitest-environment jsdom
/**
 * Decoration levels (S56a, D-323; THM-7):
 * - `useDecoLevel()` = the theme's level, lowered to Calm by the class's Simple look; a scope
 *   (`DecoLevelScope`, previews and the review tool) or the review tool's forced level (test hooks only)
 *   replaces the theme's own level;
 * - every slot component gates itself per level (pattern at Calm, scene, mascot and illustrations from
 *   Balanced), never by a blanket CSS hide;
 * - an empty slot is plain (nothing drawn, never another theme's picture); the three illustrations
 *   without art draw the theme's own mascot pose;
 * - a v1 definition (no `pictures`) reports Calm and draws exactly as before;
 * - a meaningful empty state stays as text at Calm.
 * The picture theme here is a test patch over a built-in key (fictional URLs); fictional data only.
 */
import { act, cleanup, render } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { acceptTestHooks } from '../../src/client/lib/testHooks.ts';
import { setDisplay } from '../../src/client/lib/display.ts';
import { DecoLevelScope, decoLevelOf, Mascot, ThemeBackdrop, ThemeDecoration, ThemeIllustration, ThemeScope, useDecoLevel, useWarmMascot } from '../../src/client/themes/index.tsx';
import { ThemeScene } from '../../src/client/themes/Scene.tsx';
import { forcedDecoLevel, setReviewState, type ReviewPatch } from '../../src/client/themes/reviewState.ts';
import { THEMES } from '../../src/client/themes/registry.ts';
import { EmptyState } from '../../src/client/ui/Feedback.tsx';
import type { DecoLevel } from '../../src/shared/themePackage/slots.ts';

const P = (name: string) => `/assets/${name}-T3st.webp`;
const PICTURES = {
  'mascot.idle': P('idle'),
  'mascot.cheer': P('cheer'),
  'mascot.thinking': P('thinking'),
  'mascot.celebrate': P('celebrate'),
  'mascot.sleepy': P('sleepy'),
  'illustration.emptyState': P('empty'),
  'illustration.endLesson': P('done'),
  'scene.back': P('scene'),
  pattern: P('pattern'),
} as const;

/** `animals` patched into a picture theme at `level` (the review patch path the tool uses). */
function pictureTheme(level: DecoLevel, extra: Partial<ReviewPatch> = {}) {
  setReviewState({ on: true, level: null, patches: new Map([['animals', { level, pictures: PICTURES, ...extra }]]) });
}

function Level({ theme }: { theme?: 'animals' | 'classroom' }) {
  return <span data-testid="level">{useDecoLevel(theme)}</span>;
}

const inAnimals = (node: ReactNode, level?: DecoLevel) =>
  createElement(ThemeScope.Provider, { value: 'animals' }, level ? createElement(DecoLevelScope.Provider, { value: level }, node) : node);
const html = (node: ReactNode, level?: DecoLevel) => renderToStaticMarkup(inAnimals(node, level));

beforeEach(() => {
  setDisplay({ theme: 'classroom', simpleLook: false });
});
afterEach(() => {
  cleanup();
  setReviewState({ on: false, level: null, patches: new Map() });
  setDisplay({ simpleLook: false });
});

describe('useDecoLevel (S56a, D-323; THM-7)', () => {
  it('is the theme’s own level, Calm under Simple look, and Calm for a v1 theme', () => {
    expect(decoLevelOf({ pictures: {}, level: 'full' }, false)).toBe('full');
    expect(decoLevelOf({ pictures: {}, level: 'full' }, true)).toBe('calm');
    expect(decoLevelOf({ pictures: {}, level: 'balanced' }, false, 'calm')).toBe('calm');
    expect(decoLevelOf({ pictures: {} }, false)).toBe('calm');
    // The interim rule (D-320): no pictures, no v2 slot, whatever the level says.
    expect(decoLevelOf({ level: 'full' }, false)).toBe('calm');
    expect(decoLevelOf({ level: 'full' }, false, 'full')).toBe('calm');
  });

  it('follows the display’s Simple look and a DecoLevelScope', () => {
    pictureTheme('full');
    const view = render(inAnimals(<Level />));
    expect(view.getByTestId('level').textContent).toBe('full');
    act(() => setDisplay({ simpleLook: true }));
    expect(view.getByTestId('level').textContent).toBe('calm');
    expect(document.documentElement.dataset.deco).toBe('simple');
    act(() => setDisplay({ simpleLook: false }));
    expect(document.documentElement.dataset.deco).toBe('theme');
    view.unmount();
    const scoped = render(inAnimals(<Level />, 'balanced'));
    expect(scoped.getByTestId('level').textContent).toBe('balanced');
    // A v1 theme stays Calm even in a scope.
    const v1 = render(createElement(DecoLevelScope.Provider, { value: 'full' }, <Level theme="classroom" />));
    expect(v1.getAllByTestId('level').at(-1)!.textContent).toBe('calm');
  });

  it('takes a forced level only while the server allowed test hooks', () => {
    acceptTestHooks({ review: { level: 'calm' } });
    expect(forcedDecoLevel()).toBeNull();
    acceptTestHooks({ testHooks: true, review: { level: 'balanced' } });
    expect(forcedDecoLevel()).toBe('balanced');
    // A malformed review object switches nothing on beyond the signal itself.
    acceptTestHooks({ testHooks: true, review: { level: 'loud', patches: { animals: { pictures: { 'scene.back': 'https://evil.example.org/x.webp' } } } } });
    expect(forcedDecoLevel()).toBeNull();
    acceptTestHooks({ testHooks: true, review: { patches: { animals: { pictures: { 'scene.back': '/assets/x.webp' } } } } });
    expect(forcedDecoLevel()).toBeNull();
  });
});

describe('slot components gate themselves (S56a, D-323)', () => {
  it('the pattern draws at Calm, the scene and mascot from Balanced', () => {
    pictureTheme('full');
    expect(html(<ThemeBackdrop />, 'calm')).toContain('cc-backdrop--picture');
    expect(html(<ThemeScene />, 'calm')).toBe('');
    expect(html(<ThemeScene />, 'balanced')).toContain(`src="${PICTURES['scene.back']}"`);
    expect(html(<Mascot pose="cheer" />, 'calm')).toBe('');
    const m = html(<Mascot pose="cheer" size={96} />, 'balanced');
    expect(m).toContain(`src="${PICTURES['mascot.cheer']}"`);
    expect(m).toContain('width="96"');
    expect(m).toContain('decoding="async"');
    expect(m).toContain('aria-hidden="true"');
  });

  it('a labelled mascot follows the level too: from Balanced with its words as alt text, nothing at Calm or under Simple look', () => {
    pictureTheme('balanced');
    expect(html(<Mascot pose="idle" label="Host" />)).toContain('alt="Host"');
    pictureTheme('calm');
    expect(html(<Mascot pose="idle" label="Host" />)).toBe('');
    pictureTheme('full');
    setDisplay({ simpleLook: true });
    expect(html(<Mascot pose="idle" label="Host" />)).toBe('');
  });

  it('illustrations: the slot from Balanced, the own mascot pose where no art exists, nothing at Calm', () => {
    pictureTheme('balanced');
    expect(html(<ThemeIllustration name="emptyState" width={180} />)).toContain(`src="${PICTURES['illustration.emptyState']}"`);
    expect(html(<ThemeIllustration name="emptyState" width={180} />)).toContain('width="180"');
    // Lock screen, threshold, start lesson: the theme's own sleepy, cheer and idle poses (brief choice 6).
    expect(html(<ThemeIllustration name="lockScreen" />)).toContain(`src="${PICTURES['mascot.sleepy']}"`);
    expect(html(<ThemeIllustration name="threshold" />)).toContain(`src="${PICTURES['mascot.cheer']}"`);
    expect(html(<ThemeIllustration name="startLesson" />)).toContain(`src="${PICTURES['mascot.idle']}"`);
    // An empty slot with no pose fallback is plain: never another theme's art.
    expect(html(<ThemeIllustration name="celebration" />)).toBe('');
    expect(html(<ThemeIllustration name="emptyState" />, 'calm')).toBe('');
  });

  it('an empty slot is plain: no mascot pictures, no scene, no pattern', () => {
    setReviewState({ on: true, level: null, patches: new Map([['animals', { level: 'full', pictures: {} }]]) });
    expect(html(<Mascot pose="idle" />)).toBe('');
    expect(html(<ThemeScene />)).toBe('');
    expect(html(<ThemeBackdrop />)).toBe('');
    expect(html(<ThemeIllustration name="emptyState" />)).toBe('');
    // A picture theme has no decoration slot: the corner accent belongs to the frame engine.
    expect(html(<ThemeDecoration />)).toBe('');
  });

  it('Simple look forces Calm on every slot', () => {
    pictureTheme('full');
    setDisplay({ simpleLook: true });
    expect(html(<ThemeScene />)).toBe('');
    expect(html(<Mascot pose="idle" />)).toBe('');
    expect(html(<ThemeIllustration name="emptyState" />)).toBe('');
    expect(html(<ThemeBackdrop />)).toContain('cc-backdrop--picture');
  });

  it('a meaningful empty state stays as text at Calm', () => {
    pictureTheme('calm');
    const out = html(<EmptyState title="Nothing here yet" body="Add the first one." />);
    expect(out).not.toContain('<img');
    expect(out).toContain('Nothing here yet');
    expect(out).toContain('Add the first one.');
  });
});

describe('v1 themes draw as today (the interim rule, D-320)', () => {
  it('Mascot, illustrations, backdrop, scene and decoration are unchanged by the model', () => {
    // The same markup with and without the review store on, at every scoped level and with Simple look.
    const nodes = () => [<Mascot key="m" theme="classroom" pose="cheer" />, <ThemeIllustration key="i" theme="classroom" name="emptyState" />, <ThemeBackdrop key="b" theme="classroom" />, <ThemeScene key="s" theme="classroom" />, <ThemeDecoration key="d" theme="classroom" />];
    const before = renderToStaticMarkup(<>{nodes()}</>);
    expect(before).toContain('cc-mascot');
    expect(before).toContain('<svg');
    setDisplay({ simpleLook: true });
    for (const level of ['calm', 'balanced', 'full'] as const) expect(renderToStaticMarkup(createElement(DecoLevelScope.Provider, { value: level }, <>{nodes()}</>)), level).toBe(before);
    expect(THEMES.classroom.pictures).toBeUndefined();
  });
});

describe('warming the mascot follows the level (S56a review, D-323)', () => {
  /** The URLs `useWarmMascot` fetches once the browser is idle (the fallback timer here). */
  function warmed(which: 'all' | 'celebrate', level?: DecoLevel): string[] {
    const fetched: string[] = [];
    const RealImage = globalThis.Image;
    vi.useFakeTimers();
    vi.stubGlobal(
      'Image',
      class {
        set src(v: string) {
          fetched.push(v);
        }
      },
    );
    const idle = (window as { requestIdleCallback?: unknown }).requestIdleCallback;
    delete (window as { requestIdleCallback?: unknown }).requestIdleCallback;
    function Warm() {
      useWarmMascot(which);
      return null;
    }
    try {
      const view = render(inAnimals(<Warm />, level));
      act(() => {
        vi.advanceTimersByTime(2000);
      });
      view.unmount();
    } finally {
      if (idle) (window as { requestIdleCallback?: unknown }).requestIdleCallback = idle;
      vi.unstubAllGlobals();
      globalThis.Image = RealImage;
      vi.useRealTimers();
    }
    return fetched;
  }
  const POSES = ['idle', 'cheer', 'thinking', 'celebrate', 'sleepy'].map((p) => PICTURES[`mascot.${p}` as keyof typeof PICTURES]);

  it('the staff app warms the five poses from Balanced, none at Calm or under Simple look', () => {
    pictureTheme('full');
    expect(warmed('all').sort()).toEqual([...POSES].sort());
    expect(warmed('all', 'balanced').sort()).toEqual([...POSES].sort());
    expect(warmed('all', 'calm')).toEqual([]);
    setDisplay({ simpleLook: true });
    expect(warmed('all')).toEqual([]);
  });

  it('the student page and the hall board warm nothing of a picture theme (celebration pictures are lazy, brief 4.2)', () => {
    pictureTheme('full');
    expect(warmed('celebrate')).toEqual([]);
  });

  it('only trusted picture URLs are warmed', () => {
    pictureTheme('full', { pictures: { ...PICTURES, 'mascot.cheer': 'https://evil.example.org/cheer.webp' } });
    const got = warmed('all');
    expect(got).not.toContain('https://evil.example.org/cheer.webp');
    expect(got).toHaveLength(4);
  });
});
