// @vitest-environment jsdom
/**
 * The placement engine's client side (S56c, D-326, D-327; THM-8, THM-5, THM-7): a picture theme's
 * celebration stands in the measured free place or is the short moment, its sprites and its mascot follow
 * the level and reduced motion, the band needs its gap, the ambient sprites draw at Full with full motion
 * only and pause while the page is hidden. jsdom has no layout, so the
 * boxes are given by each element's `data-rect`; the real screens are in `e2e/theme-placement.spec.ts`.
 * The picture theme is a test patch over a built-in key (fictional URLs).
 */
import { act, cleanup, render } from '@testing-library/react';
import { useEffect, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setAudience, useAudience } from '../../src/client/lib/audience.ts';
import { setDisplay } from '../../src/client/lib/display.ts';
import { sounds } from '../../src/client/themes/index.tsx';
import * as flightPlanner from '../../src/domain/ambientFlight.ts';
import { ThemeAmbient } from '../../src/client/themes/Ambient.tsx';
import { watchAmbientLayout } from '../../src/client/themes/ambientLayout.ts';
import { CELEBRATION_MS, CelebrationLayer, CelebrationPreview, celebrate, celebrationPlace, MOMENT_MS } from '../../src/client/themes/Celebration.tsx';
import { CLEAR_MIN_MS, MAX_WAITING, MOMENT_TURNS, takeBackCelebration, WAIT_MAX_MS } from '../../src/client/themes/celebrationQueue.ts';
import { contentElements, MEASURE_THROTTLE_MS, solidRects, watchLayout } from '../../src/client/themes/placement.ts';
import { setReviewState } from '../../src/client/themes/reviewState.ts';
import { TopBand } from '../../src/client/themes/TopBand.tsx';
import type { DecoLevel, ThemePictures } from '../../src/shared/themePackage/slots.ts';

const P = (name: string) => `/assets/${name}-T3st.webp`;
const PICTURES: ThemePictures = {
  'mascot.celebrate': P('celebrate'),
  topBand: P('band'),
  'ambient.sprites': [P('fish'), P('bubble')],
  'celebration.sprites': [P('star'), P('shell')],
};
const REGION = { w: 1536, h: 703 };

function pictureTheme(level: DecoLevel, pictures: ThemePictures = PICTURES) {
  setReviewState({ on: true, level: null, patches: new Map([['deepsea', { level, pictures }]]) });
  setDisplay({ theme: 'deepsea', classAnimations: true, classSounds: false, simpleLook: false });
}
function reducedMotion(on: boolean) {
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: on && q.includes('reduce'), media: q, addEventListener: () => undefined, removeEventListener: () => undefined }));
}
const Box = ({ at, children, solid = true }: { at: string; children?: ReactNode; solid?: boolean }) => (
  <div data-rect={at} data-cc-solid={solid ? '' : undefined}>
    {children}
  </div>
);

beforeEach(() => {
  vi.useFakeTimers();
  // Frame delivery is immediate for tests that measure from the first draw. The timing tests hold it back explicitly.
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((draw) => { draw(performance.now()); return 0; });
  reducedMotion(false);
  // `data-rect="x y w h"` is an element's box; everything else fills the region (the fixed layers).
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const [x, y, w, h] = (this.getAttribute('data-rect') ?? `0 0 ${REGION.w} ${REGION.h}`).split(' ').map(Number) as [number, number, number, number];
    return { x, y, left: x, top: y, width: w, height: h, right: x + w, bottom: y + h, toJSON: () => ({}) };
  });
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(REGION.w);
  vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(REGION.h);
  // The banner (the only element whose own size the celebration asks for before it is placed).
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(230);
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(72);
});
afterEach(() => {
  cleanup();
  setAudience('account', '');
  setAudience('screen', '');
  setReviewState({ on: false, level: null, patches: new Map() });
  setDisplay({ theme: 'explorer', classSounds: true, classAnimations: true, simpleLook: false });
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const FULL_BOARD = '0 0 1536 703';
/** Free: 600 px at the right. */
const LEFT_HALF = '0 0 936 703';
const start = (solids: ReactNode, message?: string) => {
  const view = render(
    <>
      {solids}
      <CelebrationLayer />
    </>,
  );
  act(() => celebrate(message));
  return view;
};

describe('celebration of a picture theme (S56c, D-326; THM-8)', () => {
  it('stands in the free place, with its sprites off the boxes, for the usual time', () => {
    pictureTheme('full');
    const view = start(<Box at={LEFT_HALF} />, 'Well done, Ada!');
    const layer = view.getByTestId('celebration');
    expect(layer.dataset.layout).toBe('placed');
    expect(layer.getAttribute('role')).toBe('status');
    expect(layer.textContent).toBe('Well done, Ada!');
    const group = view.getByTestId('celebration-group');
    expect(parseFloat(group.style.left)).toBeGreaterThan(936);
    expect(layer.querySelector('.cc-mascot')!.getAttribute('src')).toBe(PICTURES['mascot.celebrate']);
    const sprites = [...layer.querySelectorAll<HTMLElement>('.cc-celebration__sprite')];
    expect(sprites.length).toBeGreaterThan(0);
    for (const s of sprites) expect(parseFloat(s.style.left)).toBeGreaterThan(936);
    // Never a canvas: sparks would fly over everything.
    expect(layer.querySelector('canvas')).toBeNull();
    act(() => void vi.advanceTimersByTime(CELEBRATION_MS - 50));
    expect(view.queryByTestId('celebration')).not.toBeNull();
    act(() => void vi.advanceTimersByTime(60));
    expect(view.queryByTestId('celebration')).toBeNull();
  });

  it.each([
    ['placed', LEFT_HALF, CELEBRATION_MS],
    ['moment', FULL_BOARD, MOMENT_MS],
  ] as const)('starts the %s timer only on its first frame after a stall', (layout, solid, duration) => {
    let draw: FrameRequestCallback | undefined;
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((frame) => { draw = frame; return 1; });
    pictureTheme('full');
    const view = start(<Box at={solid} />);
    act(() => void vi.advanceTimersByTime(2777));
    expect(view.getByTestId('celebration').dataset.layout).toBe(layout);
    expect(view.getByTestId('celebration').hasAttribute('data-leaving')).toBe(false);
    expect(draw).toBeDefined();
    act(() => draw!(performance.now()));
    act(() => void vi.advanceTimersByTime(duration - 50));
    expect(view.queryByTestId('celebration')).not.toBeNull();
    act(() => void vi.advanceTimersByTime(60));
    expect(view.queryByTestId('celebration')).toBeNull();
  });

  it.each([true, false])('still ends with no frame if the tab is hidden (already hidden: %s)', (alreadyHidden) => {
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(alreadyHidden);
    vi.spyOn(window, 'requestAnimationFrame').mockReturnValue(1);
    const cancel = vi.spyOn(window, 'cancelAnimationFrame');
    pictureTheme('full');
    const view = start(<Box at={FULL_BOARD} />);
    if (!alreadyHidden) {
      hidden.mockReturnValue(true);
      act(() => void document.dispatchEvent(new Event('visibilitychange')));
      expect(cancel).toHaveBeenCalledWith(1);
    }
    act(() => void vi.advanceTimersByTime(1500));
    expect(view.queryByTestId('celebration')).toBeNull();
  });

  it('is the moment on a full screen, gone within 1.5 s', () => {
    expect(MOMENT_MS).toBeLessThanOrEqual(1500);
    pictureTheme('full');
    const view = start(<Box at={FULL_BOARD} />);
    const layer = view.getByTestId('celebration');
    expect(layer.dataset.layout).toBe('moment');
    expect(layer.querySelector('.cc-mascot')).not.toBeNull();
    expect(layer.querySelectorAll('.cc-celebration__sprite')).toHaveLength(0);
    act(() => void vi.advanceTimersByTime(1500));
    expect(view.queryByTestId('celebration')).toBeNull();
  });

  it('leaves its place when a box opens under it', async () => {
    pictureTheme('full');
    const view = start(<Box at={LEFT_HALF} />);
    expect(view.getByTestId('celebration').dataset.layout).toBe('placed');
    const late = document.createElement('div');
    late.setAttribute('data-rect', '936 0 600 703');
    late.setAttribute('data-cc-solid', '');
    try {
      // The change is noticed by an observer (a microtask) and measured at most once per throttle.
      await act(async () => {
        document.body.append(late);
        await vi.advanceTimersByTimeAsync(MEASURE_THROTTLE_MS + 10);
      });
      expect(view.getByTestId('celebration').dataset.layout).toBe('moment');
      act(() => void vi.advanceTimersByTime(1500));
      expect(view.queryByTestId('celebration')).toBeNull();
    } finally {
      late.remove();
    }
  });

  /** Puts a box on the page while a celebration runs, and waits until it was noticed and measured. */
  const boxAppears = async (at: string) => {
    const late = document.createElement('div');
    late.setAttribute('data-rect', at);
    late.setAttribute('data-cc-solid', '');
    await act(async () => {
      document.body.append(late);
      await vi.advanceTimersByTimeAsync(MEASURE_THROTTLE_MS + 10);
    });
    return late;
  };
  it.each([
    ['a free place', LEFT_HALF, 'placed'],
    // Free: a strip at the top, too low for the mascot, high enough for sprites.
    ['the moment', '0 110 1536 593', 'moment'],
  ])('a box that comes over one sprite takes that sprite away, in %s', async (_, solid, layout) => {
    pictureTheme('full');
    const view = start(<Box at={solid} />);
    const layer = view.getByTestId('celebration');
    expect(layer.dataset.layout).toBe(layout);
    const sprites = () => [...layer.querySelectorAll<HTMLElement>('.cc-celebration__sprite')];
    const before = sprites();
    expect(before.length).toBeGreaterThan(1);
    const words = view.getByTestId('celebration-group').getAttribute('style');
    const over = before[0]!;
    const late = await boxAppears(`${parseFloat(over.style.left) + 10} ${parseFloat(over.style.top) + 10} 8 8`);
    try {
      expect(layer.dataset.layout).toBe(layout);
      expect(view.getByTestId('celebration-group').getAttribute('style')).toBe(words);
      expect(over.isConnected).toBe(false);
      // The others stay as they are (their own animation goes on).
      expect(sprites()).toEqual(before.slice(1));
    } finally {
      late.remove();
    }
  });

  it('a placed one that was seen long enough ends when its place goes: the screen does not get dark for it', async () => {
    pictureTheme('full');
    const view = start(<Box at={LEFT_HALF} />);
    act(() => void vi.advanceTimersByTime(MOMENT_MS + 100));
    const late = await boxAppears('936 0 600 703');
    try {
      expect(view.queryByTestId('celebration')?.dataset.layout).not.toBe('moment');
      act(() => void vi.advanceTimersByTime(1));
      expect(view.queryByTestId('celebration')).toBeNull();
    } finally {
      late.remove();
    }
  });

  describe('celebrations that come while one is on screen (THM-5: the screen never flashes)', () => {
    const words = (view: ReturnType<typeof start>) => view.queryByTestId('celebration')?.textContent ?? null;
    it('the next one gets its turn in the same layer; the scrim is not started again', () => {
      pictureTheme('full');
      const view = start(<Box at={FULL_BOARD} />, 'Ada');
      const layer = view.getByTestId('celebration');
      act(() => void vi.advanceTimersByTime(300));
      act(() => celebrate('Can'));
      expect(words(view)).toBe('Ada');
      act(() => void vi.advanceTimersByTime(MOMENT_MS - 300));
      expect(words(view)).toBe('Can');
      expect(view.getByTestId('celebration')).toBe(layer);
      expect(layer.dataset.layout).toBe('moment');
      expect(layer.hasAttribute('data-leaving')).toBe(false);
      act(() => void vi.advanceTimersByTime(MOMENT_MS));
      expect(words(view)).toBeNull();
    });

    it('a moment stays one when the free place comes back meanwhile', () => {
      pictureTheme('full');
      const view = start(<Box at={FULL_BOARD} />, 'Ada');
      act(() => celebrate('Can'));
      view.rerender(
        <>
          <Box at={LEFT_HALF} />
          <CelebrationLayer />
        </>,
      );
      act(() => void vi.advanceTimersByTime(MOMENT_MS));
      expect(words(view)).toBe('Can');
      expect(view.getByTestId('celebration').dataset.layout).toBe('moment');
    });

    it('the same words again are shown once', () => {
      pictureTheme('full');
      const view = start(<Box at={FULL_BOARD} />, 'Ada');
      for (let i = 0; i < 6; i++) {
        act(() => celebrate('Ada'));
        act(() => void vi.advanceTimersByTime(100));
      }
      act(() => void vi.advanceTimersByTime(MOMENT_MS - 600));
      expect(words(view)).toBeNull();
      act(() => void vi.advanceTimersByTime(5000));
      expect(words(view)).toBeNull();
    });

    /** What is on screen in every 50 ms of `ms`: the words, how long each lasted, and how long the screen was dark. */
    const watch = (view: ReturnType<typeof start>, ms: number, every: (t: number) => void = () => undefined) => {
      const seen: Array<{ words: string | null; ms: number }> = [];
      let dark = 0;
      for (let t = 0; t < ms; t += 50) {
        act(() => every(t));
        const now = words(view);
        if (seen.at(-1)?.words !== now) seen.push({ words: now, ms: 0 });
        seen.at(-1)!.ms += 50;
        if (view.queryByTestId('celebration')?.dataset.layout === 'moment') dark += 50;
        act(() => void vi.advanceTimersByTime(50));
      }
      return { seen, dark };
    };

    it('many at once: three on one dimmed screen, then a clear one for as long as it was dark; three wait, the rest get no picture', () => {
      expect([MOMENT_TURNS, MAX_WAITING]).toEqual([3, 3]);
      pictureTheme('full');
      const view = start(<Box at={FULL_BOARD} />, 'n0');
      act(() => {
        for (let i = 1; i < 7; i++) celebrate(`n${i}`);
      });
      const { seen } = watch(view, 30_000);
      expect(seen.map((s) => s.words)).toEqual(['n0', 'n1', 'n2', null, 'n3', null]);
      const dark = seen.slice(0, 3).reduce((n, s) => n + s.ms, 0);
      expect(dark).toBeGreaterThanOrEqual(3 * MOMENT_MS - 50);
      // The clear time: as long as the dark one, and not much longer.
      expect(seen[3]!.ms).toBeGreaterThanOrEqual(3 * MOMENT_MS - 50);
      expect(seen[3]!.ms).toBeLessThanOrEqual(3 * MOMENT_MS + 150);
    });

    it('20 quick celebrations: the screen is dark at most half of the time', () => {
      pictureTheme('full');
      const view = start(<Box at={FULL_BOARD} />, 'first');
      let i = 0;
      // Until the last one is over and its clear time too.
      const { seen, dark } = watch(view, 40_000, (t) => {
        if (t % 1000 === 0 && i < 20) celebrate(`n${i++}`);
      });
      expect(i).toBe(20);
      expect(seen.filter((s) => s.words).length).toBeGreaterThan(5);
      expect(dark).toBeLessThanOrEqual(40_000 / 2);
      // Up to the end of every clear time, not only over the whole.
      let darkSoFar = 0;
      let total = 0;
      for (const s of seen) {
        total += s.ms;
        if (s.words) darkSoFar += s.ms;
        else expect(darkSoFar, `after ${total} ms`).toBeLessThanOrEqual(total / 2 + 100);
      }
    });

    it('one that has waited more than 10 s is dropped, also when the device slept', () => {
      pictureTheme('full');
      const view = start(<Box at={FULL_BOARD} />, 'Ada');
      act(() => celebrate('Can'));
      // The clock jumps while no timer runs: the lid was closed.
      vi.setSystemTime(Date.now() + WAIT_MAX_MS + 1);
      expect(watch(view, 20_000).seen.map((s) => s.words)).toEqual(['Ada', null]);
      // Asleep between the last look at the line and the change: the layer goes without another name.
      act(() => celebrate('Ada'));
      act(() => celebrate('Can'));
      act(() => void vi.advanceTimersByTime(MOMENT_MS - 100));
      vi.setSystemTime(Date.now() + WAIT_MAX_MS + 1);
      expect(watch(view, 20_000).seen.map((s) => s.words)).not.toContain('Can');
      // The line is open again for a new one.
      act(() => celebrate('Efe'));
      expect(words(view)).toBe('Efe');
    });

    it('the same words again while the picture goes are a new celebration; for another cause they are always one', () => {
      pictureTheme('full');
      const view = start(<Box at={FULL_BOARD} />, 'Ada');
      act(() => void vi.advanceTimersByTime(MOMENT_MS - 100));
      expect(view.getByTestId('celebration').hasAttribute('data-leaving')).toBe(true);
      act(() => celebrate('Ada'));
      act(() => celebrate('Ada'));
      expect(watch(view, 10_000).seen.map((s) => s.words)).toEqual(['Ada', null, 'Ada', null]);
      act(() => {
        celebrate('New badge!', { cause: 'group-1' });
        celebrate('New badge!', { cause: 'group-2' });
        celebrate('New badge!', { cause: 'group-2' });
      });
      const { seen } = watch(view, 10_000);
      expect(seen[0]!.ms).toBeGreaterThanOrEqual(2 * MOMENT_MS - 50);
      expect(seen[0]!.ms).toBeLessThan(3 * MOMENT_MS - 50);
    });

    it('one that was taken back is not shown when its turn comes', () => {
      pictureTheme('full');
      const view = start(<Box at={FULL_BOARD} />, 'Ada');
      act(() => {
        celebrate('Can', { cause: ['give-1', 'award-1'] });
        celebrate('Efe', { cause: 'give-2' });
        takeBackCelebration('award-1');
      });
      expect(watch(view, 10_000).seen.map((s) => s.words)).toEqual(['Ada', 'Efe', null]);
    });

    describe('sounds', () => {
      let played: string[];
      beforeEach(() => {
        played = [];
        vi.spyOn(sounds, 'play').mockImplementation((_spec, _priority, name) => {
          played.push(`${name} ${words(view!) ?? '-'}`);
          return true;
        });
      });
      let view: ReturnType<typeof start> | null = null;
      it('one that waits sounds with its picture; one without a picture at once, unless one is sounding', () => {
        reducedMotion(true);
        pictureTheme('full');
        setDisplay({ classSounds: true });
        view = render(
          <>
            <Box at={FULL_BOARD} />
            <CelebrationLayer />
          </>,
        );
        act(() => celebrate('Ada'));
        expect(played).toHaveLength(1);
        for (const n of ['Can', 'Efe', 'Nil']) act(() => celebrate(n));
        act(() => celebrate('Oya'));
        // Three wait and the fourth has no picture: silent while the first chime sounds.
        expect(played).toHaveLength(1);
        act(() => void vi.advanceTimersByTime(MOMENT_MS - 50));
        act(() => celebrate('Oya'));
        expect(played.map((p) => p.split(' ')[0])).toEqual(['softChime', 'softChime']);
        act(() => void vi.advanceTimersByTime(60));
        expect(words(view)).toBe('Can');
        expect(played).toHaveLength(3);
        watch(view, 15_000);
        // Ada, Oya's alone, Can, Efe and Nil.
        expect(played).toHaveLength(5);
      });
      it('leaving stops the cues that did not sound yet', () => {
        pictureTheme('full');
        setDisplay({ classSounds: true });
        view = render(<CelebrationLayer />);
        act(() => celebrate('Ada'));
        act(() => celebrate('Can'));
        act(() => setAudience('screen', 'another class'));
        act(() => void vi.advanceTimersByTime(20_000));
        expect(played.map((p) => p.split(' ')[0])).toEqual(['fanfare']);
      });
    });

    describe('the screen belongs to somebody else (privacy)', () => {
      const NAMES = ['Ada Sönmez', 'Can Öztürk', 'Efe Yıldız', 'Nil Çakır'];
      const Screen = ({ account, screen }: { account: string; screen: string | null }) => {
        useAudience('account', account);
        return screen === null ? null : <Class screen={screen} />;
      };
      const Class = ({ screen }: { screen: string }) => {
        useAudience('screen', screen);
        return <p>{screen}</p>;
      };
      const ui = (account: string, screen: string | null) => (
        <>
          <Screen account={account} screen={screen} />
          <Box at={FULL_BOARD} />
          <CelebrationLayer />
        </>
      );
      const named = () => NAMES.filter((n) => document.body.textContent!.includes(n) || document.body.innerHTML.includes(n));
      const full = (view: ReturnType<typeof render>) => {
        act(() => NAMES.forEach((n) => celebrate(n)));
        expect(view.getByTestId('celebration').textContent).toBe(NAMES[0]);
      };
      /** No name now, and none in the next 30 s; the screen gets light once and stays so. */
      const expectNobody = (view: ReturnType<typeof render>) => {
        expect(named()).toEqual([]);
        for (const s of view.queryAllByRole('status')) expect(s.textContent).toBe('');
        act(() => void vi.advanceTimersByTime(220));
        expect(view.queryByTestId('celebration')).toBeNull();
        for (let t = 0; t < 30_000; t += 100) {
          act(() => void vi.advanceTimersByTime(100));
          expect(named()).toEqual([]);
          expect(view.queryByTestId('celebration')).toBeNull();
        }
      };
      it.each([
        ['another account', 'teacher-2:locked', 'class-1:lesson-1'],
        ['signed out or the session ended', '', null],
        ['locked', 'teacher-1:locked', null],
        ['the classroom is left', 'teacher-1:open', null],
        ['another class', 'teacher-1:open', 'class-2:lesson-9'],
        ['another lesson', 'teacher-1:open', 'class-1:lesson-2'],
        ['the lesson ended', 'teacher-1:open', 'class-1:'],
      ])('%s: one on screen and three waiting are gone at once', (_, account, screen) => {
        pictureTheme('full');
        const view = render(ui('teacher-1:open', 'class-1:lesson-1'));
        full(view);
        act(() => void vi.advanceTimersByTime(300));
        view.rerender(ui(account, screen));
        // The scrim fades out as usual, without its words.
        expect(view.getByTestId('celebration').hasAttribute('data-leaving')).toBe(true);
        expectNobody(view);
      });

      it('in the clear time after three: what waits goes too, also when the same class comes back at once', () => {
        pictureTheme('full');
        const view = render(ui('teacher-1:open', 'class-1:lesson-1'));
        full(view);
        watch(view, 3 * MOMENT_MS + 100);
        expect(view.queryByTestId('celebration')).toBeNull();
        view.rerender(ui('teacher-1:open', 'class-2:lesson-9'));
        view.rerender(ui('teacher-1:open', 'class-1:lesson-1'));
        expectNobody(view);
      });

      it('the next audience’s own celebration comes after a clear screen (never a third change in a second)', () => {
        pictureTheme('full');
        const view = render(ui('teacher-1:open', 'class-1:lesson-1'));
        full(view);
        act(() => void vi.advanceTimersByTime(100));
        view.rerender(ui('teacher-1:open', 'class-2:lesson-9'));
        act(() => celebrate('Oya Kılıç'));
        const { seen } = watch(view, 5000);
        expect(seen.map((s) => s.words)).toEqual(['', null, 'Oya Kılıç', null]);
        expect(seen[1]!.ms).toBeGreaterThanOrEqual(CLEAR_MIN_MS - 50);
      });

      it('a board that celebrates as it opens keeps its own celebration', () => {
        pictureTheme('full');
        const Opens = () => {
          useEffect(() => celebrate('Oya Kılıç'), []);
          return null;
        };
        const page = (screen: string, child: ReactNode) => (
          <>
            {child}
            <Class screen={screen} />
            <CelebrationLayer />
          </>
        );
        const view = render(page('class-1:lesson-1', null));
        view.rerender(page('class-2:lesson-9', <Opens />));
        expect(view.getByTestId('celebration').textContent).toBe('Oya Kılıç');
      });

      it('one that had to wait for the server first is not shown to another class', () => {
        pictureTheme('full');
        const view = render(ui('teacher-1:open', 'class-1:lesson-1'));
        const place = celebrationPlace();
        // Left for the teacher area, which has the default theme.
        view.rerender(ui('teacher-1:open', null));
        act(() => setDisplay({ theme: 'explorer' }));
        act(() => celebrate(NAMES[0], { place }));
        expect(view.queryByTestId('celebration')).toBeNull();
        expect(named()).toEqual([]);
      });

      it.each([
        ['another theme', 'a picture theme', 'football', 'deepsea'],
        ['a picture theme', 'another theme', 'deepsea', 'football'],
        ['a removed theme', 'the default theme', 'classroom', 'explorer'],
      ] as const)('a late answer from a class with %s never names its child to a class with %s', (_from, _to, from, to) => {
        pictureTheme('full');
        setDisplay({ theme: from, classSounds: true });
        const view = render(ui('teacher-1:open', 'class-1:lesson-1'));
        const place = celebrationPlace();
        view.rerender(ui('teacher-1:open', 'class-2:lesson-9'));
        act(() => setDisplay({ theme: to }));
        act(() => celebrate(NAMES[0], { place }));
        expect(view.queryByTestId('celebration')).toBeNull();
        expect(named()).toEqual([]);
        // The same class still sees its own.
        act(() => celebrate(NAMES[1], { place: celebrationPlace() }));
        expect(view.getByTestId('celebration').textContent).toContain(NAMES[1]);
      });

    });

    it('an unmount stops everything', async () => {
      pictureTheme('full');
      const view = start(<Box at={LEFT_HALF} />, 'Ada');
      act(() => celebrate('Can'));
      view.unmount();
      await act(async () => void (await vi.advanceTimersByTimeAsync(0)));
      expect(vi.getTimerCount()).toBe(0);
      expect(document.querySelector('.cc-celebration')).toBeNull();
      expect(() => celebrate('Efe')).not.toThrow();
    });

  });

  it.each([
    ['placed', LEFT_HALF, CELEBRATION_MS],
    ['moment', FULL_BOARD, MOMENT_MS],
  ] as const)('S61 restarts the mascot animation for the next queued %s turn (THM-5)', (layout, solid, duration) => {
    pictureTheme('full');
    const view = start(<Box at={solid} />, 'Ada');
    const layer = view.getByTestId('celebration');
    const first = layer.querySelector<HTMLElement>('.cc-mascot')!;
    expect(first.style.animation).not.toBe('');
    act(() => celebrate('Can'));
    act(() => void vi.advanceTimersByTime(duration + 10));
    expect(layer.dataset.layout).toBe(layout);
    expect(layer.textContent).toBe('Can');
    expect(layer.querySelector('.cc-mascot')).not.toBe(first);
    expect(layer.querySelector<HTMLElement>('.cc-mascot')?.style.animation).toBe(first.style.animation);
  });

  it('reduced motion: a still picture without any animation', () => {
    reducedMotion(true);
    pictureTheme('full');
    const view = start(<Box at={LEFT_HALF} />);
    const layer = view.getByTestId('celebration');
    expect(layer.dataset.mode).toBe('reduced');
    expect(layer.hasAttribute('data-still')).toBe(true);
    expect(layer.querySelector<HTMLElement>('.cc-mascot')!.dataset.animate).toBe('false');
    for (const s of layer.querySelectorAll<HTMLElement>('.cc-celebration__sprite')) expect(s.style.animationDelay).toBe('');
  });

  it('S61 Balanced keeps a single still mascot even when class animations are enabled (THM-5)', () => {
    pictureTheme('balanced');
    const layer = start(<Box at={LEFT_HALF} />).getByTestId('celebration');
    expect(layer.hasAttribute('data-still')).toBe(true);
    expect(layer.querySelector<HTMLElement>('.cc-mascot')?.dataset.animate).toBe('false');
    expect(layer.querySelector('[data-beat-pair]')).toBeNull();
  });

  it('Calm and Simple look: the banner alone, no mascot, no sprites (THM-7)', () => {
    pictureTheme('full');
    setDisplay({ simpleLook: true });
    const view = start(<Box at={LEFT_HALF} />);
    const layer = view.getByTestId('celebration');
    expect(layer.dataset.layout).toBe('placed');
    expect(layer.querySelectorAll('img')).toHaveLength(0);
    expect(layer.textContent).not.toBe('');
  });

  it('empty slots are plain: no fireworks and no other theme’s art', () => {
    pictureTheme('full', {});
    const layer = start(<Box at={LEFT_HALF} />).getByTestId('celebration');
    expect(layer.querySelectorAll('img, svg, canvas')).toHaveLength(0);
  });

  it('the preview follows the same rule in its box and rests still before and after', () => {
    pictureTheme('full');
    // The preview's own card is around it, not in its way.
    const ui = (play: number) => (
      <Box at={FULL_BOARD}>
        <CelebrationPreview play={play} />
      </Box>
    );
    const view = render(ui(0));
    const box = () => view.getByTestId('celebration-preview');
    expect(box().dataset.layout).toBe('placed');
    expect(box().hasAttribute('data-rest')).toBe(true);
    expect(box().getAttribute('role')).toBeNull();
    view.rerender(ui(1));
    expect(box().hasAttribute('data-rest')).toBe(false);
    expect(box().querySelector<HTMLElement>('.cc-mascot')!.dataset.animate).toBe('true');
    act(() => void vi.advanceTimersByTime(CELEBRATION_MS + 10));
    expect(box().hasAttribute('data-rest')).toBe(true);
  });
});

describe('the preview of another theme (S56c review)', () => {
  it('starts at rest, although the button was pressed before', () => {
    pictureTheme('full');
    const ui = (theme: string, play: number) => <CelebrationPreview key={theme} play={play} />;
    const view = render(ui('one', 0));
    view.rerender(ui('one', 1));
    expect(view.getByTestId('celebration-preview').hasAttribute('data-rest')).toBe(false);
    view.rerender(ui('two', 1));
    expect(view.getByTestId('celebration-preview').hasAttribute('data-rest')).toBe(true);
    view.rerender(ui('two', 2));
    expect(view.getByTestId('celebration-preview').hasAttribute('data-rest')).toBe(false);
  });
});
describe('top band (S56c, D-326; THM-8)', () => {
  const bar = (right: number) =>
    render(
      <header data-rect="0 0 1536 60">
        <TopBand />
        <div data-cc-solid="" data-rect="0 0 900 60">
          <strong data-rect="16 10 184 40">3-A</strong>
        </div>
        <button type="button" data-rect={`${right} 8 100 44`}>
          Menu
        </button>
      </header>,
    );

  it('stands in the gap between what the blocks hold, not between the blocks', () => {
    pictureTheme('full');
    const band = bar(1420).getByTestId('top-band');
    expect(band.hidden).toBe(false);
    expect(parseFloat(band.style.left)).toBe(212);
    expect(parseFloat(band.style.width)).toBe(1420 - 200 - 24);
    expect(band.getAttribute('aria-hidden')).toBe('true');
  });

  it('is plain when the gap is too narrow, below Full, and for a theme without a band picture', () => {
    pictureTheme('full');
    const full = render(
      <header data-rect="0 0 700 60">
        <TopBand />
        <span data-rect="0 0 180 60">3-A</span>
        <span data-rect="500 0 200 60">10:20</span>
      </header>,
    );
    expect(full.getByTestId('top-band').hidden).toBe(true);
    full.unmount();
    pictureTheme('balanced');
    const balanced = bar(1420);
    expect(balanced.queryByTestId('top-band')).toBeNull();
    balanced.unmount();
    pictureTheme('full', { ...PICTURES, topBand: undefined });
    expect(bar(1420).queryByTestId('top-band')).toBeNull();
  });
});

describe('picture ambient (S56c, D-327; THM-5, THM-8)', () => {
  it('draws at Full with full motion, clipped to the space around the boxes', () => {
    pictureTheme('full');
    const view = render(
      <>
        <Box at={LEFT_HALF} />
        <ThemeAmbient />
      </>,
    );
    const layer = view.getByTestId('theme-ambient');
    expect(layer.tagName).toBe('DIV');
    expect(layer.dataset.mode).toBe('full');
    expect(layer.dataset.running).toBe('true');
    expect(layer.getAttribute('aria-hidden')).toBe('true');
    expect(new Set([...layer.querySelectorAll('img')].map((i) => i.getAttribute('src')))).toEqual(new Set([P('fish'), P('bubble')]));
    expect(layer.children.length).toBeGreaterThan(1);
    expect(layer.children.length).toBeLessThanOrEqual(3);
    expect(layer.getAttribute('style')).toContain('M 944 0 h 592 v 703 h -592');
  });

  it('nothing at Balanced, under Simple look, with animations off or with reduced motion', () => {
    const drawn = () => {
      const view = render(<ThemeAmbient />);
      const on = view.queryByTestId('theme-ambient') !== null;
      view.unmount();
      return on;
    };
    pictureTheme('full');
    expect(drawn()).toBe(true);
    setDisplay({ simpleLook: true });
    expect(drawn()).toBe(false);
    setDisplay({ simpleLook: false, classAnimations: false });
    expect(drawn()).toBe(false);
    setDisplay({ classAnimations: true });
    reducedMotion(true);
    expect(drawn()).toBe(false);
    reducedMotion(false);
    pictureTheme('balanced');
    expect(drawn()).toBe(false);
  });

  it('retires flights covered by a new box before a fade could cross it, then plans fresh ones', async () => {
    pictureTheme('full');
    const view = render(<><ThemeAmbient /><Box at="0 0 1 1" /></>);
    const layer = view.getByTestId('theme-ambient');
    const before = [...layer.children];
    expect(before.length).toBeGreaterThan(0);
    const box = view.container.querySelector('[data-rect]')!;
    await act(async () => { box.setAttribute('data-rect', '0 0 1536 703'); });
    expect(layer.children).toHaveLength(0);
    expect(before.every((el) => el.hasAttribute('data-unsafe'))).toBe(true);
    await act(async () => { box.setAttribute('data-rect', '0 0 1 1'); });
    act(() => void vi.advanceTimersByTime(151));
    expect(layer.children.length).toBeGreaterThan(0);
    expect([...layer.children].every((el) => !before.includes(el))).toBe(true);
  });

  it('S61 fades a route blocked ahead only while the whole fade is clear (THM-5, THM-8)', async () => {
    pictureTheme('full');
    vi.spyOn(flightPlanner, 'fillFlights').mockReturnValueOnce([{
      id: 0, picture: 0, move: 'swim', mirror: false, size: 40, delay: 0, start: 0, duration: 25_000,
      bounds: { x: 67, y: 317, w: 1066, h: 66 },
      points: [100, 350, 600, 850, 1100].map((x) => ({ x, y: 350 })),
    }]);
    const view = render(<><ThemeAmbient /><Box at="0 0 1 1" /></>);
    const layer = view.getByTestId('theme-ambient');
    const sprite = layer.querySelector('[data-flight="0"]')!;
    Object.defineProperty(sprite, 'getAnimations', { value: () => [{ animationName: 'cc-ambient-flight', currentTime: 5000 }] });
    const solid = view.container.querySelector('[data-rect]')!;
    await act(async () => { solid.setAttribute('data-rect', '1040 300 90 100'); });
    expect(sprite.hasAttribute('data-retiring')).toBe(true);
    expect(sprite.hasAttribute('data-unsafe')).toBe(false);
    act(() => void vi.advanceTimersByTime(359));
    expect(sprite.isConnected).toBe(true);
    act(() => void vi.advanceTimersByTime(1));
    expect(sprite.isConnected).toBe(false);
  });

  it('S61 retries an empty plan on a timer without a geometry event (THM-1)', () => {
    pictureTheme('full');
    const fill = vi.spyOn(flightPlanner, 'fillFlights').mockReturnValueOnce([]);
    const layer = render(<ThemeAmbient />).getByTestId('theme-ambient');
    expect(layer.children).toHaveLength(0);
    act(() => void vi.advanceTimersByTime(flightPlanner.FLIGHT_RETRY_MS - 1));
    expect(fill).toHaveBeenCalledTimes(1);
    expect(layer.children).toHaveLength(0);
    act(() => void vi.advanceTimersByTime(1));
    expect(fill).toHaveBeenCalledTimes(2);
    expect(layer.children.length).toBeGreaterThan(0);
  });

  it('recovers when the page was hidden while an empty-plan retry was due (THM-1)', () => {
    pictureTheme('full');
    const fill = vi.spyOn(flightPlanner, 'fillFlights').mockReturnValueOnce([]);
    const layer = render(<ThemeAmbient />).getByTestId('theme-ambient');
    const state = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    act(() => void document.dispatchEvent(new Event('visibilitychange')));
    act(() => void vi.advanceTimersByTime(flightPlanner.FLIGHT_RETRY_MS * 3));
    expect(fill).toHaveBeenCalledTimes(1);
    expect(layer.children).toHaveLength(0);
    state.mockReturnValue('visible');
    act(() => void document.dispatchEvent(new Event('visibilitychange')));
    expect(fill).toHaveBeenCalledTimes(2);
    expect(layer.children.length).toBeGreaterThan(0);
  });

  it('clears pending work and detaches geometry sources on unmount (THM-8)', () => {
    pictureTheme('full');
    const fill = vi.spyOn(flightPlanner, 'fillFlights').mockReturnValueOnce([]);
    const disconnect = vi.spyOn(MutationObserver.prototype, 'disconnect');
    const view = render(<ThemeAmbient />);
    expect(fill).toHaveBeenCalledTimes(1);
    view.unmount();
    expect(disconnect).toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
    act(() => {
      window.dispatchEvent(new Event('resize'));
      document.dispatchEvent(new Event('visibilitychange'));
      vi.advanceTimersByTime(flightPlanner.FLIGHT_RETRY_MS * 3);
    });
    expect(fill).toHaveBeenCalledTimes(1);
  });

  it('pauses while the page is hidden', () => {
    pictureTheme('full');
    const layer = render(<ThemeAmbient />).getByTestId('theme-ambient');
    const state = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    act(() => void document.dispatchEvent(new Event('visibilitychange')));
    expect(layer.dataset.running).toBe('false');
    state.mockReturnValue('visible');
    act(() => void document.dispatchEvent(new Event('visibilitychange')));
    expect(layer.dataset.running).toBe('true');
  });
});

describe('watching the page (S56c, D-326)', () => {
  it('S61 a contained preview keeps its own solid and ignores a wide, scrolling page control (THM-8)', () => {
    const view = render(<>
      <Box at="0 0 1536 703" />
      <section><div className="cc-ambient--contained" data-testid="preview-layer" /><Box at="50 100 40 40" /></section>
    </>);
    const update = vi.fn();
    const stop = watchAmbientLayout(view.getByTestId('preview-layer'), update);
    try {
      expect(update).toHaveBeenLastCalledWith({ solids: [{ x: 50, y: 100, w: 40, h: 40 }], guards: [] });
    } finally { stop(); }
  });

  it('S61 reserves all of a slightly overflowing board’s scroll travel, without losing the whole board (THM-8)', () => {
    const view = render(<><div data-testid="probe-layer" />
      <div data-testid="port" style={{ overflowY: 'auto' }}><Box at="50 100 40 40" /></div></>);
    const port = view.getByTestId('port');
    Object.defineProperty(port, 'scrollHeight', { value: REGION.h + 4 });
    port.scrollTop = 1;
    const update = vi.fn();
    const stop = watchAmbientLayout(view.getByTestId('probe-layer'), update);
    try {
      expect(update).toHaveBeenLastCalledWith({
        solids: [{ x: 50, y: 100, w: 40, h: 40 }],
        guards: [{ x: 50, y: 97, w: 40, h: 44 }],
      });
    } finally { stop(); }
  });

  it.each([1, 86, 172])('S61 a sticky heading and its cards reserve only their clipped reach (%i px overflow)', (over) => {
    const doubleText = over === 172;
    const head = doubleText ? 80 : 40;
    const y = 420 + head, height = doubleText ? 112 : 56;
    const top = Math.max(420, y - over);
    const view = render(<><div data-testid="probe-layer" />
      <div data-testid="port" data-rect="16 420 1504 207" style={{ overflowY: 'auto' }}>
        <div data-cc-solid="" style={{ position: 'sticky', top: 0 }} data-rect={`16 420 1504 ${head}`} />
        <Box at={`16 ${y} 148 ${height}`} />
      </div></>);
    const port = view.getByTestId('port');
    Object.defineProperties(port, { scrollHeight: { value: 207 + over }, clientHeight: { value: 207 } });
    const update = vi.fn();
    const stop = watchAmbientLayout(view.getByTestId('probe-layer'), update);
    try {
      const { solids, guards } = update.mock.lastCall![0];
      expect(guards).toEqual([
        { x: 16, y: 420, w: 1504, h: head },
        { x: 16, y: top, w: 148, h: y + height - top },
      ]);
      const plans = flightPlanner.fillFlights({ region: REGION, solids: [...solids, ...guards], pictures: [{ move: 'bob' }],
        density: 'normal', contained: false, active: [], nextId: 0, random: () => 0.5 });
      expect(plans.length).toBeGreaterThan(0);
      expect(plans.every((f) => flightPlanner.flightIsClear(f, REGION, [...solids, ...guards]))).toBe(true);
    } finally { stop(); }
  });

  it('S61 a sticky root solid with one pixel of scroll does not take a whole column', () => {
    const root = document.documentElement;
    const original = Object.getOwnPropertyDescriptor(document, 'scrollingElement');
    Object.defineProperty(document, 'scrollingElement', { configurable: true, value: root });
    vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockReturnValue(REGION.h + 1);
    const view = render(<><div data-testid="probe-layer" />
      <div data-cc-solid="" style={{ position: 'sticky', top: 0 }} data-rect="16 20 200 40" /></>);
    const update = vi.fn();
    const stop = watchAmbientLayout(view.getByTestId('probe-layer'), update);
    try {
      expect(update).toHaveBeenLastCalledWith({
        solids: [{ x: 16, y: 20, w: 200, h: 40 }],
        guards: [{ x: 16, y: 19, w: 200, h: 41 }],
      });
    } finally {
      stop();
      if (original) Object.defineProperty(document, 'scrollingElement', original);
      else Reflect.deleteProperty(document, 'scrollingElement');
    }
  });

  it('S61 ignores bounded interaction changes but measures an unbounded move immediately (THM-8)', async () => {
    const view = render(<><div data-testid="probe-layer" /><Box at="50 100 40 40" /></>);
    const layer = view.getByTestId('probe-layer');
    const solid = view.container.querySelector('[data-rect]')!;
    const update = vi.fn();
    const stop = watchAmbientLayout(layer, update);
    try {
      expect(update).toHaveBeenCalledTimes(1);
      for (let i = 0; i < 5; i++) {
        await act(async () => { solid.toggleAttribute('data-pressed'); solid.toggleAttribute('data-focus-visible'); });
        vi.advanceTimersByTime(20);
      }
      expect(update).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(MEASURE_THROTTLE_MS);
      expect(update).toHaveBeenCalledTimes(1);
      await act(async () => { solid.setAttribute('data-rect', '500 100 40 40'); });
      expect(update).toHaveBeenCalledTimes(2);
      expect(update).toHaveBeenLastCalledWith(expect.objectContaining({ solids: [{ x: 500, y: 100, w: 40, h: 40 }] }));
    } finally { stop(); }
  });

  it('measures at once after a quiet time, then at most once per throttle, once more at the end, never after the stop', () => {
    const times: number[] = [];
    const root = document.createElement('div');
    const begin = performance.now();
    const stop = watchLayout(root, () => [], () => times.push(performance.now() - begin));
    const changes = (ms: number) => {
      for (let t = 0; t < ms; t += 10) {
        window.dispatchEvent(new Event('resize'));
        vi.advanceTimersByTime(10);
      }
    };
    vi.advanceTimersByTime(1000);
    expect(times).toEqual([]);
    changes(1000);
    expect(times.length).toBeGreaterThanOrEqual(5);
    expect(times[0]).toBeLessThanOrEqual(1010);
    vi.advanceTimersByTime(2000);
    const all = times.length;
    expect(times.at(-1)).toBeGreaterThanOrEqual(1990);
    times.slice(1).forEach((t, i) => expect(t - times[i]!).toBeGreaterThanOrEqual(MEASURE_THROTTLE_MS));
    // Quiet again: nothing more by itself.
    vi.advanceTimersByTime(5000);
    expect(times).toHaveLength(all);
    window.dispatchEvent(new Event('resize'));
    stop();
    changes(500);
    expect(times).toHaveLength(all);
    expect(vi.getTimerCount()).toBe(0);
  });
});
describe('measuring (S56c, D-326)', () => {
  it('solid boxes are relative to the layer; its own box, what holds it and undrawn text do not count', () => {
    const view = render(
      <Box at="100 50 800 600">
        <Box at="120 70 200 40" />
        <Box at="0 0 1 1" />
        <div className="cc-celebration" data-rect="100 50 800 600" data-testid="origin">
          <Box at="300 300 100 50" />
        </div>
      </Box>,
    );
    expect(solidRects(view.getByTestId('origin'))).toEqual([{ x: 20, y: 20, w: 200, h: 40 }]);
  });

  it('what a bar holds: texts, whole controls and icons, not the theme’s own decoration', () => {
    const view = render(
      <header data-testid="bar">
        <span className="cc-top-band" aria-hidden="true">
          <svg />
        </span>
        <div>
          <strong>3-A</strong>
          <button type="button">
            <svg />
            <span>Menu</span>
          </button>
          <svg aria-hidden="true" />
          <span aria-hidden="true">·</span>
          <i />
        </div>
      </header>,
    );
    expect(contentElements(view.getByTestId('bar')).map((e) => e.tagName.toLowerCase())).toEqual(['strong', 'button', 'svg', 'span']);
  });
});
