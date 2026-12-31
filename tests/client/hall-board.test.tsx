// @vitest-environment jsdom
/**
 * The hall board drawn with data (D-365): its decorations at each level, and its page of a shared place while the
 * podium changes. Fictional pupils and picture addresses only.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { StrictMode } from 'react';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BOARD_PAGE_MS, BOARD_POLL_MS, BoardApp } from '../../src/client/board/BoardApp.tsx';
import { setDisplay } from '../../src/client/lib/display.ts';
import { setReviewState } from '../../src/client/themes/reviewState.ts';
import { DEFAULT_THEME } from '../../src/shared/themes.ts';

const P = (name: string) => `/assets/${name}-AbCd1234.webp`;
const pupil = (n: number) => ({ id: `p${n}`, fullName: `Pupil ${String(n).padStart(2, '0')}`, initials: 'PU', avatarHue: n, avatar: null, pictureUrl: null, className: '3-A' });
const boardOf = (tied: number, version = '1') => ({
  enabled: true,
  title: { en: 'Super Speakers' },
  messages: { placeholder: {}, waiting: {} },
  language: 'en',
  theme: DEFAULT_THEME,
  sound: false,
  week: { start: '2026-11-09', end: '2026-11-15' },
  timezone: 'Europe/Istanbul',
  places: [
    { rank: 1, points: 3, students: Array.from({ length: tied }, (_, i) => pupil(i + 1)) },
    { rank: 2, points: Number(version), students: [pupil(90)] },
  ],
  classes: [{ classId: 'c1', name: '3-A', points: 3 }],
  updatedAt: Date.UTC(2026, 10, 9, 9, 0, 0),
  version,
});

describe('the hall board (D-365)', () => {
  let data: ReturnType<typeof boardOf>;
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] });
    // No event stream: the board asks by itself every 10 s.
    vi.stubGlobal('EventSource', class { addEventListener() {} close() {} });
    vi.stubGlobal('fetch', vi.fn(async (url: string) => (/\/api\/board$/u.test(String(url)) ? new Response(JSON.stringify(data), { status: 200, headers: { 'content-type': 'application/json', etag: `"${data.version}"` } }) : new Promise<Response>(() => undefined))));
  });
  afterEach(() => {
    cleanup();
    setReviewState({ on: false, level: null, patches: new Map() });
    setDisplay({ theme: DEFAULT_THEME });
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  const show = async (level: 'calm' | 'balanced' | 'full') => {
    setReviewState({ on: true, level, patches: new Map([[DEFAULT_THEME, { level, pictures: { 'mascot.cheer': P('cheer'), 'ambient.sprites': [P('a'), P('b'), P('c'), P('d')] } }]]) });
    const rendered = render(<BoardApp token={null} />);
    await act(async () => {});
    expect(screen.getByTestId('board')).toBeTruthy();
    return rendered.container;
  };

  for (const [level, festival, sprites] of [['calm', false, 0], ['balanced', true, 0], ['full', true, 3]] as const)
    it(`${level}: ${festival ? `bunting, mascot and ${sprites} small pictures` : 'no decoration'}`, async () => {
      data = boardOf(3);
      const board = await show(level);
      expect(board.querySelectorAll('.cc-board__bunting, .cc-board__mascot')).toHaveLength(festival ? 2 : 0);
      const pictures = [...board.querySelectorAll('.cc-board__sprite')];
      expect(pictures).toHaveLength(sprites);
      for (const img of pictures) expect([img.getAttribute('width'), img.getAttribute('height'), img.getAttribute('alt')]).toEqual(['62', '62', '']);
      // Decoration never takes the points away.
      expect(screen.getByTestId('board-place-1').textContent).toContain('Pupil 01');
    });

  it('fits its words again when a theme comes back with other fonts under the same key', async () => {
    data = boardOf(3);
    await show('calm');
    const set = vi.spyOn(CSSStyleDeclaration.prototype, 'setProperty');
    const fits = () => set.mock.calls.filter(([name]) => name === '--cc-fit').length;
    const patch = (weightDisplay: number) => act(async () => setReviewState({ on: true, level: 'calm', patches: new Map([[DEFAULT_THEME, { level: 'calm', typography: { weightDisplay } }]]) }));
    try {
      await patch(900);
      const first = fits();
      expect(first).toBeGreaterThan(0);
      await patch(900);
      expect(fits()).toBe(first); // the same fonts: nothing to measure
    } finally {
      set.mockRestore();
    }
  });

  it('a rule for an illustration also reaches one that stands with its mascot (illustrationMascots)', () => {
    for (const file of ['src/client/board/board.css', 'src/client/styles/app.css']) {
      const alone = [...readFileSync(path.resolve(file), 'utf8').matchAll(/(\S+)\s*>\s*\.cc-illustration(?![-\w])/gu)].map((m) => m[1]!);
      expect(alone.filter((parent) => !parent.endsWith('.cc-illustration-pair')), file).toEqual([]);
    }
  });

  function liveBoard(strict = false) {
    const source = new EventTarget();
    vi.stubGlobal('EventSource', class {
      addEventListener = source.addEventListener.bind(source);
      close() {}
    });
    const replies: Array<(r: Response) => void> = [];
    const failures: Array<(cause: Error) => void> = [];
    const requests: RequestInit[] = [];
    vi.stubGlobal('fetch', vi.fn((url: string, init: RequestInit) => new Promise<Response>((resolve, reject) => {
      if (!/\/api\/board$/u.test(String(url))) return;
      requests.push(init);
      replies.push(resolve);
      failures.push(reject);
    })));
    const board = <BoardApp token={null} />;
    render(strict ? <StrictMode>{board}</StrictMode> : board);
    return {
      replies,
      requests,
      open: () => act(() => { source.dispatchEvent(new Event('open')); }),
      changed: (data: string) => act(() => { source.dispatchEvent(new MessageEvent('version', { data })); }),
      off: (data: string) => act(() => {
        source.dispatchEvent(new MessageEvent('board-off', { data }));
        source.dispatchEvent(new MessageEvent('version', { data }));
      }),
      fail: (i: number, status: number | 'network') => act(async () => {
        if (status === 'network') failures[i]!(new TypeError('Failed to fetch'));
        else replies[i]!(new Response(null, { status }));
      }),
      answer: (i: number, data: ReturnType<typeof boardOf>) => act(async () => {
        replies[i]!(new Response(JSON.stringify(data), { headers: { 'content-type': 'application/json', etag: `"${data.version}"` } }));
      }),
    };
  }

  it('never shows an old reply after the stream has signalled the module was switched off (SSP-8)', async () => {
    const b = liveBoard();
    b.open();
    b.changed('1');
    b.changed('2');
    expect(b.replies).toHaveLength(1); // No competing GET can finish out of order.
    await b.answer(0, boardOf(3));
    expect(screen.queryByText('Pupil 01')).toBeNull();
    expect(b.replies).toHaveLength(2);
    await b.answer(1, { ...boardOf(0, '2'), enabled: false, places: [], classes: [] });
    expect(screen.getByTestId('board-off')).toBeTruthy();
    await act(async () => vi.advanceTimersByTimeAsync(2 * BOARD_POLL_MS));
    expect(screen.queryByText('Pupil 01')).toBeNull();
    expect(b.replies).toHaveLength(2);
  });

  it('ignores a late reply from an old subscription after the current subscription shows the board is off (SSP-8)', async () => {
    const b = liveBoard(true); // StrictMode disposes the first effect and then subscribes again.
    expect(b.replies).toHaveLength(2);
    b.open();
    b.changed('2');
    await b.answer(1, { ...boardOf(0, '2'), enabled: false, places: [], classes: [] });
    expect(screen.getByTestId('board-off')).toBeTruthy();
    await b.answer(0, boardOf(3));
    expect(screen.getByTestId('board-off')).toBeTruthy();
    expect(screen.queryByText('Pupil 01')).toBeNull();
  });

  it('refreshes again when a change arrives during a conditional GET, even if it returns 304 (SSP-8)', async () => {
    const b = liveBoard();
    b.open();
    b.changed('1');
    await b.answer(0, boardOf(3));
    expect(screen.getByRole('status').dataset.live).toBe('yes');
    b.changed('2');
    expect(screen.getByRole('status').dataset.live).toBe('yes');
    b.changed('3');
    expect(b.replies).toHaveLength(2);
    await act(async () => { b.replies[1]!(new Response(null, { status: 304 })); });
    expect(b.replies).toHaveLength(3);
    expect(screen.getByTestId('board').dataset.version).toBe('1');
    expect(screen.getByRole('status').dataset.live).toBe('yes');
    await b.answer(2, boardOf(3, '3'));
    expect(screen.getByTestId('board').dataset.version).toBe('3');
    expect(screen.getByRole('status').dataset.live).toBe('yes');
    await act(async () => vi.advanceTimersByTimeAsync(2 * BOARD_POLL_MS));
    expect(b.replies).toHaveLength(3);
  });

  it('conditionally checks a silent open stream and stops calling it live (SSP-8)', async () => {
    const b = liveBoard();
    b.open();
    b.changed('1');
    await b.answer(0, boardOf(3));
    expect(screen.getByRole('status').dataset.live).toBe('yes');

    await act(async () => vi.advanceTimersByTimeAsync(180_000));
    expect(b.replies).toHaveLength(2);
    expect(new Headers(b.requests[1]!.headers).get('if-none-match')).toBe('"1"');
    await act(async () => { b.replies[1]!(new Response(null, { status: 304 })); });
    expect(screen.getByRole('status').dataset.live).toBe('no');
  });

  it('shows a complete non-live reply during churn, and clears its names on board-off (SSP-8)', async () => {
    const b = liveBoard();
    b.open();
    b.changed('1');
    await b.answer(0, boardOf(3));
    b.changed('2');
    for (const i of [2, 3, 4]) {
      b.changed(String(i + 1));
      await b.answer(i - 1, boardOf(3, String(i)));
    }
    expect(screen.getByTestId('board').dataset.version).toBe('4');
    expect(screen.getByRole('status').dataset.live).toBe('no');
    expect(b.replies).toHaveLength(5);
    b.off('6');
    expect(screen.queryByText('Pupil 01')).toBeNull();
    await b.answer(4, boardOf(3, '5'));
    expect(screen.queryByText('Pupil 01')).toBeNull();
    await b.answer(5, { ...boardOf(0, '6'), enabled: false, places: [], classes: [] });
    expect(screen.getByTestId('board-off')).toBeTruthy();
  });

  it('times out a hung link exchange and retries it (SSP-8)', async () => {
    const fetch = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(() => new Promise(() => undefined));
    vi.stubGlobal('fetch', fetch);
    render(<StrictMode><BoardApp token="fictional-link" /></StrictMode>);
    await act(async () => {});
    expect(fetch).toHaveBeenCalledTimes(1);
    await act(async () => vi.advanceTimersByTimeAsync(14_999));
    expect(screen.queryByTestId('board-retry')).toBeNull();
    expect(fetch.mock.calls[0]?.[1].signal?.aborted).toBe(false);
    await act(async () => vi.advanceTimersByTimeAsync(1));
    expect(screen.getByTestId('board-retry')).toBeTruthy();
    expect(fetch.mock.calls[0]?.[1].signal?.aborted).toBe(true);
    await act(async () => vi.advanceTimersByTimeAsync(4_000));
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it.each([503, 429, 'network'] as const)('keeps the names on %s but retries on the open stream (SSP-8)', async (status) => {
    const b = liveBoard();
    b.open();
    b.changed('1');
    await b.answer(0, boardOf(3));
    b.changed('2');
    await b.fail(1, status);
    expect(screen.getByText('Pupil 01')).toBeTruthy();
    expect(screen.getByRole('status').dataset.live).toBe('no');
    expect(screen.getByRole('status').textContent).toContain('Reconnecting…');
    await act(async () => vi.advanceTimersByTimeAsync(BOARD_POLL_MS));
    expect(b.replies).toHaveLength(3);
    expect(new Headers(b.requests[2]!.headers).get('if-none-match')).toBe('"1"');
    await b.answer(2, { ...boardOf(0, '2'), enabled: false, places: [], classes: [] });
    expect(screen.getByTestId('board-off')).toBeTruthy();
    expect(screen.queryByText('Pupil 01')).toBeNull();
  });

  it.each([401, 403, 404])('clears names and shows a message after %s (SSP-8)', async (status) => {
    const b = liveBoard();
    b.open();
    b.changed('1');
    await b.answer(0, boardOf(3));
    b.changed('2');
    await b.fail(1, status);
    expect(screen.queryByText('Pupil 01')).toBeNull();
    expect(screen.getByTestId(status === 401 ? 'board-link-gone' : 'board-retry')).toBeTruthy();
    await act(async () => vi.advanceTimersByTimeAsync(BOARD_POLL_MS));
    expect(b.replies).toHaveLength(status === 401 ? 2 : 3);
    if (status !== 401) expect(new Headers(b.requests[2]!.headers).has('if-none-match')).toBe(false);
  });

  it('recovers from hung GETs and ignores a timed-out reply after board-off (SSP-8)', async () => {
    const b = liveBoard();
    b.open();
    b.changed('1');
    await b.answer(0, boardOf(3));
    b.changed('2');
    // Leave the first refresh unresolved, even after abort. Polling must still resume.
    await act(async () => vi.advanceTimersByTimeAsync(14_999));
    expect(b.replies).toHaveLength(2);
    expect(b.requests[1]!.signal?.aborted).toBe(false);
    await act(async () => vi.advanceTimersByTimeAsync(1));
    expect(b.requests[1]!.signal?.aborted).toBe(true);
    expect(screen.getByText('Pupil 01')).toBeTruthy();
    expect(screen.getByRole('status').dataset.live).toBe('no');
    await act(async () => vi.advanceTimersByTimeAsync(5_000));
    expect(b.replies).toHaveLength(3);
    expect(new Headers(b.requests[2]!.headers).get('if-none-match')).toBe('"1"');
    // The second refresh also times out. Send another change before the next poll.
    await act(async () => vi.advanceTimersByTimeAsync(15_000));
    b.changed('3');
    expect(b.replies).toHaveLength(4);
    await b.answer(3, { ...boardOf(0, '3'), enabled: false, places: [], classes: [] });
    await b.answer(2, boardOf(3, '2'));
    expect(screen.getByTestId('board-off')).toBeTruthy();
    expect(screen.queryByText('Pupil 01')).toBeNull();
  });

  it('does not refit the heading on a quick refresh that leaves the stamp unchanged (SSP-8)', async () => {
    const b = liveBoard();
    b.open();
    b.changed('1');
    const before = boardOf(3);
    await b.answer(0, before);
    const fit = vi.spyOn(screen.getByRole('heading', { name: 'Super Speakers' }).style, 'setProperty');
    try {
      b.changed('2');
      await b.answer(1, { ...boardOf(3, '2'), updatedAt: before.updatedAt + 1_000 });
      expect(screen.getByTestId('board').dataset.version).toBe('2');
      expect(screen.getByRole('status').dataset.live).toBe('yes');
      expect(fit).not.toHaveBeenCalledWith('--cc-fit', expect.any(String));
    } finally {
      fit.mockRestore();
    }
  });

  it('keeps Live for a quick refresh but reconnects after two seconds until it succeeds (SSP-8)', async () => {
    const b = liveBoard();
    b.open();
    b.changed('1');
    await b.answer(0, boardOf(3));
    b.changed('2');
    await act(async () => vi.advanceTimersByTimeAsync(1_999));
    expect(screen.getByRole('status').dataset.live).toBe('yes');
    await act(async () => vi.advanceTimersByTimeAsync(1));
    expect(screen.getByRole('status').dataset.live).toBe('no');
    expect(screen.getByRole('status').textContent).toContain('Reconnecting…');
    await b.answer(1, boardOf(3, '2'));
    expect(screen.getByRole('status').dataset.live).toBe('yes');
  });

  it('stays with the names it shows when the podium changes and there is one page more', async () => {
    data = boardOf(16);
    await show('calm');
    const place = () => screen.getByTestId('board-place-1');
    const shown = () => [...place().querySelectorAll('[data-shown="yes"] .cc-board__name')].map((n) => n.textContent);
    const mark = () => place().querySelector('[data-testid="board-page"]')!.textContent;
    await act(async () => vi.advanceTimersByTimeAsync(7 * BOARD_PAGE_MS));
    expect(mark()).toBe('4 / 4');
    expect(shown()).toEqual(['Pupil 13', 'Pupil 14', 'Pupil 15', 'Pupil 16']);
    data = boardOf(17, '2');
    await act(async () => vi.advanceTimersByTimeAsync(BOARD_POLL_MS));
    expect(screen.getByTestId('board').dataset.version).toBe('2');
    expect(mark()).toBe('4 / 5');
    expect(shown()).toEqual(['Pupil 12', 'Pupil 13', 'Pupil 14']);
    await act(async () => vi.advanceTimersByTimeAsync(BOARD_PAGE_MS));
    expect(shown()).toEqual(['Pupil 15', 'Pupil 16', 'Pupil 17']);
  });
});
