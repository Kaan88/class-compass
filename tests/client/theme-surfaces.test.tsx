// @vitest-environment jsdom
/**
 * Picture surfaces (S56d, D-328; THM-7):
 * - counter pieces, the surface texture and the student page's idle mascot draw at Full only, the strip from
 *   Balanced; Simple look draws none of them;
 * - the pieces need 28 px each and both pictures loaded, and the plain squares stay in the markup under them;
 * - text on the textured card still passes every contrast pair of `surface`;
 * - illustrations keep the app's 10:7 box, and the scene of the hall board and the scorer is a picture or nothing;
 * - the review signal is honoured only next to `testHooks: true`.
 * The picture theme is a test patch over a built-in key (fictional URLs); fictional data only.
 */
import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { homeSlots, slotOfBuiltFile } from '../../e2e/pictureFixture.ts';
import { BoardApp } from '../../src/client/board/BoardApp.tsx';
import { setDisplay } from '../../src/client/lib/display.ts';
import { I18nProvider } from '../../src/client/lib/i18n.tsx';
import { readTestSignal } from '../../src/client/lib/testSignal.ts';
import { CounterEditor, NewCounterForm } from '../../src/client/routes/teacher/Counters.tsx';
import { ScorerApp } from '../../src/client/scorer/ScorerApp.tsx';
import StudentStrip from '../../src/client/student/StudentStrip.tsx';
import { ThemeStrip } from '../../src/client/student/StudentApp.tsx';
import { STRIP_DEFAULTS, themeTokens } from '../../src/client/themes/css.ts';
import { Mascot, ThemeIllustration } from '../../src/client/themes/index.tsx';
import { THEMES } from '../../src/client/themes/registry.ts';
import { forcedDecoLevel, setReviewState, type ReviewPatch } from '../../src/client/themes/reviewState.ts';
import { ThemeScene } from '../../src/client/themes/Scene.tsx';
import { installThemeStyles } from '../../src/client/themes/css.ts';
import { resetThemeLoader } from '../../src/client/themes/customLoader.ts';
import { SurfaceTexture } from '../../src/client/themes/SurfaceTexture.tsx';
import { COUNTER_PIECE_MIN_PX, CounterBar, fitCounterPieces } from '../../src/client/ui/Students.tsx';
import { translate } from '../../src/shared/i18n/index.ts';
import { blendHex, contrast, TEXTURE_SURFACE_SHARE, textureContrastFailures } from '../../src/shared/themePackage/contrast.ts';
import type { DecoLevel } from '../../src/shared/themePackage/slots.ts';
import { DEFAULT_THEME } from '../../src/shared/themes.ts';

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

/** Deep Sea with the test pictures at `level`; it is also the display's theme here. */
const pictureTheme = (level: DecoLevel, extra: Partial<ReviewPatch> = {}) => setReviewState({ on: true, level: null, patches: new Map([['deepsea', { level, pictures: PICTURES, ...extra }]]) });

/** Pictures the page asked for with `new Image()`: a test says when each arrives. */
let asked: Array<{ src: string; onload?: () => void; onerror?: () => void }> = [];
const arrive = (src: string, how: 'onload' | 'onerror' = 'onload') =>
  act(async () => {
    for (const img of asked) if (img.src === src) img[how]?.();
  });

beforeEach(() => {
  asked = [];
  vi.stubGlobal(
    'Image',
    class {
      src = '';
      constructor() {
        asked.push(this);
      }
    },
  );
  setDisplay({ theme: 'deepsea', simpleLook: false });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  setReviewState({ on: false, level: null, patches: new Map() });
  setDisplay({ theme: 'explorer', simpleLook: false });
});

const Bar = () => <CounterBar value={4} max={10} label="Turkish reminders" pieces />;
/** Draws the bar and lets both pieces arrive. */
async function drawBar(bar = <Bar />) {
  const r = render(bar);
  await arrive(PICTURES['counter.empty']);
  await arrive(PICTURES['counter.filled']);
  return r;
}
const pieces = (root: HTMLElement) => [...root.querySelectorAll<HTMLImageElement>('.cc-counterbar__piece')].map((i) => i.getAttribute('src'));

describe('counter pieces (THM-7)', () => {
  it('draw at Full only, filled and empty as different pictures; the squares stay under them', async () => {
    for (const level of LEVELS) {
      pictureTheme(level);
      const { container, unmount } = await drawBar();
      expect(pieces(container), level).toEqual(level === 'full' ? [...Array(4).fill(PICTURES['counter.filled']), ...Array(6).fill(PICTURES['counter.empty'])] : []);
      expect(container.querySelectorAll('.cc-counterbar__seg'), level).toHaveLength(10);
      expect(container.querySelectorAll('.cc-counterbar__seg[data-on]'), level).toHaveLength(4);
      expect(container.querySelector('.cc-counterbar__label')!.textContent).toBe('4 / 10');
      unmount();
    }
  });

  it('never under Simple look, for one missing shape, or where the caller did not ask', async () => {
    pictureTheme('full');
    act(() => setDisplay({ simpleLook: true }));
    expect(pieces((await drawBar()).container)).toEqual([]);
    act(() => setDisplay({ simpleLook: false }));
    cleanup();
    expect(pieces((await drawBar(<CounterBar value={4} max={10} label="x" />)).container)).toEqual([]);
    cleanup();
    pictureTheme('full', { pictures: { 'counter.filled': PICTURES['counter.filled'] } });
    expect(pieces((await drawBar()).container)).toEqual([]);
    cleanup();
    pictureTheme('full', { pictures: {} });
    const plain = (await drawBar()).container.innerHTML;
    expect(plain).not.toContain('<img');
    expect(plain).not.toContain('--pictures');
    expect(plain).not.toContain('data-widest');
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

  it('come only when both pictures have loaded: a slow, hanging or missing one leaves the squares', async () => {
    // jsdom has no layout: every row is wide enough here.
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(400);
    try {
      pictureTheme('full');
      const { container, unmount } = render(<Bar />);
      const drawn = () => container.querySelector('[data-pieces]') !== null;
      expect(drawn()).toBe(false);
      await arrive(PICTURES['counter.empty']);
      expect(drawn()).toBe(false);
      expect(pieces(container)).toEqual([]);
      await arrive(PICTURES['counter.filled']);
      expect(drawn()).toBe(true);
      expect(pieces(container)).toHaveLength(10);
      // A piece that fails later takes the whole row back to squares.
      fireEvent.error(container.querySelector('.cc-counterbar__piece')!);
      expect(drawn()).toBe(false);
      expect(pieces(container)).toEqual([]);
      expect(container.querySelectorAll('.cc-counterbar__seg[data-on]')).toHaveLength(4);
      unmount();

      asked = [];
      const missing = render(<Bar />);
      await arrive(PICTURES['counter.empty']);
      await arrive(PICTURES['counter.filled'], 'onerror');
      expect(missing.container.querySelector('[data-pieces]')).toBeNull();
      expect(pieces(missing.container)).toEqual([]);
    } finally {
      vi.restoreAllMocks();
    }
  });

  it('the label keeps room for its widest text, so no tap narrows the row', () => {
    pictureTheme('full');
    const widest = (value: number, max: number) => {
      const { container, unmount } = render(<CounterBar value={value} max={max} label="x" pieces />);
      const w = container.querySelector('.cc-counterbar__label')!.getAttribute('data-widest');
      unmount();
      return w;
    };
    expect([0, 9, 10].map((v) => widest(v, 10))).toEqual(['10 / 10', '10 / 10', '10 / 10']);
    // One past a one-digit limit is two digits.
    expect([8, 9, 10].map((v) => widest(v, 9))).toEqual(['10 / 9', '10 / 9', '10 / 9']);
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
    act(() => {
      pictureTheme('full', { pictures: {} });
      setDisplay({ simpleLook: false });
    });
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

  it('nothing under Simple look or for a theme without these pictures', () => {
    pictureTheme('full');
    act(() => setDisplay({ simpleLook: true }));
    expect(render(<ThemeStrip />).container.innerHTML).toBe('');
    cleanup();
    pictureTheme('full', { pictures: {} });
    act(() => setDisplay({ simpleLook: false }));
    expect(render(<ThemeStrip />).container.innerHTML).toBe('');
  });

  it('a theme without a strip still shows its mascot', () => {
    pictureTheme('full');
    const { container } = render(<StudentStrip scene={null} mascot />);
    expect(container.querySelector('.cc-student-strip__scene')).toBeNull();
    expect(container.querySelector('.cc-mascot')).not.toBeNull();
  });

  it('strength and position are the theme’s, with defaults', () => {
    // The shared defaults are part of the look of picture themes that do not set these values (D-328).
    expect(STRIP_DEFAULTS).toEqual({ strength: 0.9, position: 70 });
    // Explorer sets its position only (S57a).
    const vars = (extra: object) => Object.fromEntries(themeTokens({ ...THEMES.explorer, stripStrength: undefined, stripPosition: undefined, ...extra }));
    expect(Object.fromEntries(themeTokens(THEMES.explorer))).toMatchObject({ '--cc-strip-strength': String(STRIP_DEFAULTS.strength), '--cc-strip-position': '80%' });
    expect(vars({})).toMatchObject({ '--cc-strip-strength': String(STRIP_DEFAULTS.strength), '--cc-strip-position': `${STRIP_DEFAULTS.position}%` });
    expect(vars({ stripStrength: 1, stripPosition: 20 })).toMatchObject({ '--cc-strip-strength': '1', '--cc-strip-position': '20%' });
  });
});

describe('failed decorative pictures (THM-7)', () => {
  it('hides a failed mascot or illustration until it has a different URL', () => {
    pictureTheme('full');
    const { container } = render(<><Mascot pose="idle" /><ThemeIllustration name="emptyState" /></>);
    fireEvent.error(container.querySelector('.cc-mascot')!);
    fireEvent.error(container.querySelector('.cc-illustration')!);
    expect(container.innerHTML).toBe('');
    act(() => pictureTheme('full'));
    expect(container.innerHTML).toBe('');
    act(() => pictureTheme('full', { pictures: { 'mascot.idle': P('new-idle'), 'illustration.emptyState': P('new-empty') } }));
    expect([...container.querySelectorAll('img')].map((img) => img.getAttribute('src'))).toEqual([P('new-idle'), P('new-empty')]);
    act(() => pictureTheme('full'));
    expect([...container.querySelectorAll('img')].map((img) => img.getAttribute('src'))).toEqual([PICTURES['mascot.idle'], PICTURES['illustration.emptyState']]);
  });

  it('collapses a scene-only strip after an error and draws the replacement', () => {
    const { container, rerender } = render(<StudentStrip scene={P('strip')} mascot={false} />);
    fireEvent.error(container.querySelector('img')!);
    expect(container.innerHTML).toBe('');
    rerender(<StudentStrip scene={P('new-strip')} mascot={false} />);
    expect(container.querySelector('img')?.getAttribute('src')).toBe(P('new-strip'));
  });

  it('leaves just working decoration in the strip and collapses it if both pictures fail', () => {
    pictureTheme('full');
    const css = document.createElement('style');
    css.textContent = readFileSync('src/client/styles/themes/surfaces.css', 'utf8');
    document.head.append(css);
    try {
      const { container } = render(<StudentStrip scene={P('strip')} mascot />);
      fireEvent.error(container.querySelector('.cc-student-strip__scene')!);
      expect(container.querySelector('.cc-mascot')).not.toBeNull();
      expect(getComputedStyle(screen.getByTestId('student-strip')).display).toBe('flex');
      fireEvent.error(container.querySelector('.cc-mascot')!);
      expect(getComputedStyle(screen.getByTestId('student-strip')).display).toBe('none');
    } finally {
      css.remove();
    }
  });
});

describe('illustration slots and scenes', () => {
  it('a picture and the mascot that stands in for one are equally high', () => {
    pictureTheme('full');
    const size = (el: Element | null) => [el?.getAttribute('width'), el?.getAttribute('height')];
    expect(size(render(<ThemeIllustration name="emptyState" width={180} />).container.querySelector('img'))).toEqual(['180', '126']);
    cleanup();
    expect(size(render(<ThemeIllustration name="lockScreen" width={220} />).container.querySelector('img'))).toEqual(['154', '154']);
  });

  it('the scene draws from Balanced and marks the page while it is shown', () => {
    for (const level of LEVELS) {
      pictureTheme(level);
      const { container, unmount } = render(<ThemeScene documentFlag />);
      expect(container.querySelector('img')?.getAttribute('src') ?? null, level).toBe(level === 'calm' ? null : PICTURES['scene.back']);
      expect(document.documentElement.hasAttribute('data-scene'), level).toBe(level !== 'calm');
      unmount();
    }
  });
});

describe('the scene and the pattern of the hall board and the scorer wait for their data (D-328, S58a)', () => {
  /** Every picture an `<img>` of the page was given, also one that was replaced at once. */
  const watchPictures = () => {
    const seen = new Set<string>();
    const note = (n: Node) => {
      if (n instanceof Element) for (const img of [n, ...n.querySelectorAll('img')]) if (img.getAttribute('src')) seen.add(img.getAttribute('src')!);
    };
    const mo = new MutationObserver((ms) => ms.forEach((m) => (m.type === 'attributes' ? seen.add(m.oldValue ?? '') : m.addedNodes.forEach(note), note(m.target))));
    mo.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['src'], attributeOldValue: true });
    return { seen, stop: () => mo.disconnect() };
  };
  const OWN = P('scene-own');
  const DEFAULT = P('scene-default');
  /** Both the default theme and the board's own are picture themes, as from S57 on. */
  const bothThemes = () =>
    setReviewState({
      on: true,
      level: null,
      patches: new Map([
        [DEFAULT_THEME, { level: 'full', pictures: { 'scene.back': DEFAULT, 'illustration.emptyState': DEFAULT, pattern: DEFAULT } }],
        ['deepsea', { level: 'full', pictures: { 'scene.back': OWN, 'illustration.emptyState': OWN, pattern: OWN } }],
      ]),
    });
  const answer = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json', etag: '"1"' } });

  const BOARD = { version: '1', enabled: false, language: 'en', theme: 'deepsea', sound: false };
  const ME = { id: 'sc1', locale: 'en', theme: 'deepsea', timezone: 'Europe/Istanbul', label: 'Hall', enabled: true, undoWindowMinutes: 5 };
  const PAGES = {
    board: { data: BOARD, page: () => <BoardApp token={null} /> },
    scorer: {
      data: ME,
      page: () => (
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <ScorerApp token={null} installed={false} />
        </QueryClientProvider>
      ),
    },
  };

  for (const [name, { data, page }] of Object.entries(PAGES)) {
    it(`${name}: no scene, pattern or illustration before the data, then only its own theme's`, async () => {
      let send: (r: Response) => void = () => undefined;
      const first = new Promise<Response>((r) => (send = r));
      vi.stubGlobal('EventSource', class { addEventListener() {} close() {} });
      vi.stubGlobal('fetch', vi.fn(async (url: string) => (/\/(?:board|me)$/u.test(String(url)) ? first : new Promise<Response>(() => undefined))));
      setDisplay({ theme: DEFAULT_THEME });
      bothThemes();
      const watch = watchPictures();
      try {
        const { container } = render(page());
        await act(async () => new Promise((r) => setTimeout(r, 20)));
        expect(container.querySelector('.cc-scene')).toBeNull();
        expect(document.documentElement.hasAttribute('data-scene')).toBe(false);
        expect(screen.queryByTestId('theme-pattern')).toBeNull();
        // The pattern is a CSS background: the page's theme must be right from its first moment.
        const patternThemes: Array<string | undefined> = [];
        const patterns = new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach((n) => n instanceof Element && n.matches('.cc-backdrop') && patternThemes.push(document.documentElement.dataset.theme))));
        patterns.observe(container, { childList: true, subtree: true });
        await act(async () => send(answer(data)));
        await waitFor(() => expect(container.querySelector('.cc-scene img')?.getAttribute('src')).toBe(OWN));
        expect([...watch.seen]).not.toContain(DEFAULT);
        expect(await screen.findByTestId('theme-pattern')).toBeTruthy();
        expect(patternThemes).toEqual(['deepsea']);
        patterns.disconnect();
      } finally {
        watch.stop();
      }
    });
  }

  it('a refused or unreachable link has the default theme’s pattern (S58a)', async () => {
    vi.stubGlobal('EventSource', class { addEventListener() {} close() {} });
    const pages = [
      { page: <BoardApp token="t" />, gone: 'board-link-gone', retry: 'board-retry' },
      { page: PAGES.scorer.page(), gone: 'scorer-link-gone', retry: 'scorer-link-retry' },
    ];
    for (const { page, gone, retry } of pages)
      for (const [status, testId] of [[401, gone], [503, retry]] as const) {
        vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: { code: status === 401 ? 'UNAUTHENTICATED' : 'INTERNAL', message: 'x' } }), { status })));
        render(page);
        await screen.findByTestId(testId);
        expect(screen.getByTestId('theme-pattern'), testId).toBeTruthy();
        cleanup();
      }
  });

  for (const [name, { data, page }] of Object.entries(PAGES))
    it(`${name}: an imported theme on its way draws no scene; when it cannot be had, the default theme's scene and pattern (D-339)`, async () => {
      let fail: ((r: Response) => void) | undefined;
      vi.stubGlobal('EventSource', class { addEventListener() {} close() {} });
      vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string) => {
          if (String(url).includes('/api/themes/custom/')) return new Promise<Response>((r) => (fail = r));
          return /\/(?:board|me)$/u.test(String(url)) ? answer({ ...data, theme: 'harbour' }) : new Promise<Response>(() => undefined);
        }),
      );
      setDisplay({ theme: DEFAULT_THEME });
      bothThemes();
      installThemeStyles();
      const watch = watchPictures();
      try {
        const { container } = render(page());
        await waitFor(() => expect(fail).toBeDefined());
        await act(async () => new Promise((r) => setTimeout(r, 20)));
        expect(container.querySelector('.cc-scene')).toBeNull();
        expect(screen.queryByTestId('theme-pattern')).toBeNull();
        expect([...watch.seen]).not.toContain(DEFAULT);
        await act(async () => fail!(new Response(JSON.stringify({ error: { code: 'INTERNAL', message: 'x' } }), { status: 503 })));
        await waitFor(() => expect(container.querySelector('.cc-scene img')?.getAttribute('src')).toBe(DEFAULT));
        expect(document.documentElement.hasAttribute('data-scene')).toBe(true);
        expect(screen.getByTestId('theme-pattern')).toBeTruthy();
      } finally {
        watch.stop();
        cleanup();
        setDisplay({ theme: DEFAULT_THEME });
        resetThemeLoader();
      }
    });
});

describe('the line under a counter’s Colour (D-328)', () => {
  const context = (over: object) => ({ contexts: [{ id: 'c1', classId: 'k1', className: '3-A', subjectId: 's1', subjectName: { en: 'English' }, theme: 'deepsea', simpleLook: false, timezone: 'Europe/Istanbul', mainLanguage: 'en', secondLanguageEnabled: true, ...over }] });
  const hint = (over: object, locale: 'en' | 'tr' = 'en') => {
    const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
    client.setQueryData(['classroom', 'contexts'], context(over));
    const { container, unmount } = render(
      <QueryClientProvider client={client}>
        <I18nProvider locale={locale}>
          <NewCounterForm contextId="c1" onDone={() => undefined} />
        </I18nProvider>
      </QueryClientProvider>,
    );
    const text = container.textContent ?? '';
    unmount();
    return text.includes(translate(locale, 'counters.colourHint'));
  };

  it('shows only for a class whose theme draws its own pieces', () => {
    pictureTheme('full');
    expect(hint({})).toBe(true);
    expect(hint({}, 'tr')).toBe(true);
    expect(hint({ simpleLook: true })).toBe(false);
    pictureTheme('full', { pictures: {} });
    expect(hint({})).toBe(false);
    pictureTheme('balanced');
    expect(hint({})).toBe(false);
  });

  it('goes away for an “Each student” counter, which has no bar, in the new and the edit form', () => {
    pictureTheme('full');
    const counter = { id: 'n1', contextId: 'c1', kind: 'custom', labels: { main: { en: 'Kind words' }, supporting: {}, individual: { en: 'Kind words' } }, scope: 'student', barSegments: 10, resetPeriod: 'week', thresholds: [], responses: [], activeResponseId: null, colour: 'teal', archived: false, createdAt: 0 } as const;
    const line = translate('en', 'counters.colourHint');
    const forms = [
      { form: <NewCounterForm contextId="c1" onDone={() => undefined} />, first: true },
      { form: <CounterEditor counter={{ ...counter, thresholds: [], responses: [] }} onDone={() => undefined} />, first: false },
    ];
    for (const { form, first } of forms) {
      const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
      client.setQueryData(['classroom', 'contexts'], context({}));
      render(
        <QueryClientProvider client={client}>
          <I18nProvider locale="en">{form}</I18nProvider>
        </QueryClientProvider>,
      );
      const choose = (value: string) => fireEvent.change(screen.getByLabelText(translate('en', 'counters.scope')), { target: { value } });
      expect(screen.queryByText(line) !== null).toBe(first);
      choose('lesson');
      expect(screen.queryByText(line)).not.toBeNull();
      choose('student');
      expect(screen.queryByText(line)).toBeNull();
      cleanup();
    }
  });
});

describe('the student page’s allowed pictures (e2e helper)', () => {
  it('reads the slot from a built file, and allows only what the level draws', () => {
    const url = (name: string) => `https://school.example/assets/${name}`;
    expect(['scene.back-B1_x-9aZ.webp', 'scene.strip-B1xx9aZ0.webp', 'pattern--1xx9aZ0.webp', 'celebration.sprites.2-B1xx9aZ0.webp', 'compy-idle-B1xx9aZ0.webp', 'pattern.webp'].map((n) => slotOfBuiltFile(url(n)))).toEqual(['scene.back', 'scene.strip', 'pattern', 'celebration.sprites', null, null]);
    expect([homeSlots('calm'), homeSlots('balanced'), homeSlots('full'), homeSlots('full', (s) => s !== 'scene.strip')]).toEqual([['pattern'], ['pattern', 'scene.strip'], ['mascot.idle', 'pattern', 'scene.strip'], ['mascot.idle', 'pattern']]);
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
    // The page's next answer has no review object: what was set stays.
    readTestSignal({ testHooks: true });
    await new Promise((r) => setTimeout(r, 20));
    expect(forcedDecoLevel()).toBe('balanced');
  });
});
