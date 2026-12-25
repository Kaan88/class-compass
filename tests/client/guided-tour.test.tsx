// @vitest-environment jsdom
/**
 * The guided tour (D-359, UX-3, UX-4): the offer, the stops, focus and keys, what holds it back, Help's
 * button and the student page. jsdom has no layout, so every element gets a size here and a control is
 * hidden with `inert`; real positions are checked in e2e/guided-tour.spec.ts. Fictional data only.
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from '@tanstack/react-router';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HelpPage } from '../../src/client/help/HelpPage.tsx';
import { I18nProvider } from '../../src/client/lib/i18n.tsx';
import { setMenuFirst } from '../../src/client/lib/menuFirst.ts';
import { markLocked, ME_KEY, resetSignedOut, type Me } from '../../src/client/lib/session.ts';
import { AdminHome } from '../../src/client/routes/admin/Admin.tsx';
import { TeacherMenu } from '../../src/client/routes/teacher/Teacher.tsx';
import { openLink } from '../../src/client/student/StudentApp.tsx';
import StudentTour, { STUDENT_STOPS } from '../../src/client/student/StudentTour.tsx';
import { atEdge, besideTarget, hiddenOf, noteHeight, overlaps, wantedTop } from '../../src/client/tour/place.ts';
import { ADMIN_STOPS, teacherStops } from '../../src/client/tour/staffStops.ts';
import { Tour } from '../../src/client/tour/Tour.tsx';
import type { TourStop } from '../../src/client/tour/stops.ts';
import type { Locale } from '../../src/shared/i18n/index.ts';
import '../../src/client/modules/index.ts';
import { en, tr } from '../messages.ts';

const TEACHER = { id: 'fictional-teacher', displayName: 'Ada Example', role: 'teacher', locale: 'en', classroomMode: false, pinUnlocked: false } as Me;
const NEW_TEACHER: Me = { ...TEACHER, tourOffer: true };
const LESSON = { contextId: 'c1', lessonId: 'l1', startedAt: 1, stageIndex: 0, stageCount: 1 };

let lessons: unknown[] = [];
let posted: Array<{ url: string; body: unknown }> = [];
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

beforeEach(() => {
  lessons = [];
  posted = [];
  vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
  vi.spyOn(window, 'scrollBy').mockImplementation(() => undefined);
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(20, 20, 200, 60));
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (init?.method === 'POST') posted.push({ url, body: JSON.parse(String(init.body ?? 'null')) });
      if (url.includes('/api/classroom/lessons/active')) return json({ lessons });
      if (url.includes('/api/auth/tour')) return json({ ok: true });
      return json({ error: { code: 'NOT_FOUND', message: 'not in this test' } }, 404);
    }),
  );
});
afterEach(() => {
  cleanup();
  setMenuFirst(false);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function app(href: string, me: Me, locale: Locale = 'en') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  qc.setQueryData(ME_KEY, me);
  const root = createRootRoute({ component: Outlet });
  const page = (path: string, component: () => React.ReactNode, validateSearch = (s: Record<string, unknown>) => s) => createRoute({ getParentRoute: () => root, path, component, validateSearch });
  const router = createRouter({
    routeTree: root.addChildren([page('/teacher', TeacherMenu), page('/admin', AdminHome), page('/help', HelpPage), page('/teacher/$page', () => <div data-testid="other-page" />)]),
    history: createMemoryHistory({ initialEntries: [href] }),
  });
  render(
    <StrictMode>
      <QueryClientProvider client={qc}>
        <I18nProvider locale={locale}>
          <RouterProvider router={router} />
        </I18nProvider>
      </QueryClientProvider>
    </StrictMode>,
  );
  return { qc, router };
}
const note = () => screen.findByTestId('tour');
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const settled = (ms = 30) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));
const answers = () => posted.filter((p) => p.url.includes('/api/auth/tour')).map((p) => p.body);
/** Requests whose address holds `part` fail until the returned function is called. */
function failing(part: string, how: () => Response) {
  const usual = vi.mocked(fetch).getMockImplementation()!;
  let on = true;
  vi.mocked(fetch).mockImplementation(async (u, i) => (on && String(u).includes(part) ? how() : usual(u, i)));
  return () => {
    on = false;
  };
}
const activeAsked = () => vi.mocked(fetch).mock.calls.some(([u]) => String(u).includes('/lessons/active'));

/** Walks the tour to its end and returns the stops it showed. */
async function walk(next: string, done: string) {
  const seen: string[] = [];
  for (let i = 0; i < 10; i++) {
    const n = await note();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId('tour')));
    seen.push(n.dataset.stop!);
    const last = within(n).queryByRole('button', { name: done });
    fireEvent.click(last ?? within(n).getByRole('button', { name: next }));
    if (last) return seen;
  }
  throw new Error('the tour has no end');
}

describe('the lists of stops', () => {
  it('stay short, in order, with a text in both languages', () => {
    const teacher = teacherStops();
    expect(teacher.map((s) => s.key)).toEqual(['profile', 'setup', 'classroom', 'page-reports', 'help']);
    expect(teacher.length).toBeLessThanOrEqual(6);
    expect(ADMIN_STOPS.length).toBeLessThanOrEqual(6);
    // `goal` and `new-goal` are never on the page together.
    expect(STUDENT_STOPS.length - 1).toBeLessThanOrEqual(4);
    for (const list of [teacher, ADMIN_STOPS, STUDENT_STOPS]) {
      expect(new Set(list.map((s) => s.key)).size).toBe(list.length);
      expect(new Set(list.map((s) => s.order)).size).toBe(list.length);
      for (const s of list) {
        for (const dict of [en, tr]) {
          expect((dict as Record<string, string>)[s.title]).toBeTruthy();
          expect((dict as Record<string, string>)[s.text]).toBeTruthy();
        }
      }
    }
  });
});

describe('the offer to teachers and administrators', () => {
  it('a new teacher is asked, sees every stop and is not asked again', async () => {
    const { qc } = app('/teacher', NEW_TEACHER);
    const offer = await screen.findByTestId('tour-offer');
    expect(offer.textContent).toContain(en['tour.offer']);
    expect(screen.queryByTestId('tour')).toBeNull();
    press('Show me');
    expect(await walk('Next', 'Done')).toEqual(teacherStops().map((s) => s.key));
    expect(screen.queryByTestId('tour')).toBeNull();
    expect(screen.queryByTestId('tour-offer')).toBeNull();
    expect(document.activeElement?.id).toBe('teacher-menu-title');
    expect(posted.filter((p) => p.url.includes('/api/auth/tour')).map((p) => p.body)).toEqual([{ answer: 'taken' }]);
    await waitFor(() => expect(qc.getQueryData<Me>(ME_KEY)).not.toHaveProperty('tourOffer'));
  });

  it('"Not now" is kept as the answer and gives the focus back to the page', async () => {
    app('/teacher', NEW_TEACHER);
    await screen.findByTestId('tour-offer');
    press('Not now');
    expect(screen.queryByTestId('tour-offer')).toBeNull();
    expect(document.activeElement?.id).toBe('teacher-menu-title');
    await waitFor(() => expect(posted.map((p) => p.body)).toEqual([{ answer: 'declined' }]));
  });

  it('an administrator gets the administrator’s stops, in Turkish too', async () => {
    app('/admin', { ...NEW_TEACHER, role: 'admin', locale: 'tr' }, 'tr');
    expect((await screen.findByTestId('tour-offer')).textContent).toContain(tr['tour.offer']);
    press('Göster');
    expect((await note()).textContent).toContain(tr['tour.admin.years']);
    // The Help link is in the top bar, which this test does not mount: its stop is left out.
    expect(await walk('İleri', 'Tamam')).toEqual(['years', 'add-class', 'add-account', 'assignments', 'import']);
  });

  it('an account that was not made new is not asked', async () => {
    app('/teacher', TEACHER);
    await screen.findByTestId('teacher-menu');
    await act(async () => void (await new Promise((r) => setTimeout(r, 30))));
    expect(screen.queryByTestId('tour-offer')).toBeNull();
  });

  it('nothing shows in classroom mode, even with the PIN entered', async () => {
    app('/teacher', { ...NEW_TEACHER, classroomMode: true, pinUnlocked: true });
    await screen.findByTestId('teacher-menu');
    await act(async () => void (await new Promise((r) => setTimeout(r, 30))));
    expect(screen.queryByTestId('tour-offer')).toBeNull();
    expect(posted).toEqual([]);
  });

  it('nothing shows while a lesson of the teacher is running', async () => {
    lessons = [LESSON];
    app('/teacher', NEW_TEACHER);
    await screen.findByTestId('teacher-menu');
    await waitFor(() => expect(activeAsked()).toBe(true));
    await act(async () => void (await new Promise((r) => setTimeout(r, 30))));
    expect(screen.queryByTestId('tour-offer')).toBeNull();
  });

  it('keeps the place of the offer while the server is asked about a lesson, and only for a person who is offered it', async () => {
    let answer = () => {};
    const usual = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation(async (u, i) => {
      if (String(u).includes('/lessons/active')) await new Promise<void>((r) => (answer = r));
      return usual(u, i);
    });
    app('/teacher', NEW_TEACHER);
    const place = await screen.findByTestId('tour-offer-waiting');
    // Same size, but nobody can see or reach it.
    expect(place.style.visibility).toBe('hidden');
    expect(screen.queryByRole('button', { name: 'Show me' })).toBeNull();
    await waitFor(() => expect(activeAsked()).toBe(true));
    await act(async () => answer());
    await screen.findByTestId('tour-offer');
    expect(screen.queryByTestId('tour-offer-waiting')).toBeNull();
    cleanup();
    app('/teacher', TEACHER);
    await screen.findByTestId('teacher-menu');
    expect(screen.queryByTestId('tour-offer-waiting')).toBeNull();
  });

  it('using the control a stop points at pauses the tour: back on the menu it goes on at the next stop', async () => {
    const { router } = app('/teacher', NEW_TEACHER);
    await screen.findByTestId('tour-offer');
    press('Show me');
    expect((await note()).dataset.stop).toBe('profile');
    await act(() => router.navigate({ to: '/teacher/profile' as never }));
    await screen.findByTestId('other-page');
    expect(screen.queryByTestId('tour')).toBeNull();
    await act(() => router.navigate({ to: '/teacher' as never }));
    expect((await note()).dataset.stop).toBe('setup');
    // Skipped for good: going away and back does not bring it back.
    press('Skip the tour');
    await act(() => router.navigate({ to: '/teacher/profile' as never }));
    await act(() => router.navigate({ to: '/teacher' as never }));
    await settled();
    expect(screen.queryByTestId('tour')).toBeNull();
    expect(answers()).toEqual([{ answer: 'taken' }]);
  });

  it.each([
    ['the PIN lock', (qc: QueryClient) => markLocked(qc)],
    ['signing out', (qc: QueryClient) => resetSignedOut(qc)],
    ['another account', (qc: QueryClient) => void qc.setQueryData(ME_KEY, { ...TEACHER, id: 'another-teacher' })],
  ])('a paused tour does not outlive %s', async (_name, how) => {
    const { qc, router } = app('/teacher', TEACHER);
    await act(() => router.navigate({ to: '/help' as never }));
    fireEvent.click(await screen.findByTestId('help-tour'));
    await note();
    await act(() => router.navigate({ to: '/teacher/profile' as never }));
    await screen.findByTestId('other-page');
    act(() => how(qc));
    act(() => void qc.setQueryData(ME_KEY, (m: Me | null | undefined) => m ?? TEACHER));
    await act(() => router.navigate({ to: '/teacher' as never }));
    await settled();
    expect(screen.queryByTestId('tour')).toBeNull();
  });

  it('a lesson that starts during the tour ends it for good', async () => {
    const { qc } = app('/teacher', NEW_TEACHER);
    await screen.findByTestId('tour-offer');
    press('Show me');
    await note();
    const again = () => act(() => qc.invalidateQueries({ predicate: (q) => JSON.stringify(q.queryKey).includes('active') }));
    lessons = [LESSON];
    await again();
    await waitFor(() => expect(screen.queryByTestId('tour')).toBeNull());
    lessons = [];
    await again();
    await settled();
    expect(screen.queryByTestId('tour')).toBeNull();
    expect(screen.queryByTestId('tour-offer')).toBeNull();
  });

  it('an ended session takes the tour away', async () => {
    const { qc } = app('/teacher', NEW_TEACHER);
    await screen.findByTestId('tour-offer');
    press('Show me');
    await note();
    act(() => resetSignedOut(qc));
    await waitFor(() => expect(screen.queryByTestId('tour')).toBeNull());
    expect(screen.queryByTestId('tour-ring')).toBeNull();
  });

  it('an answer that could not be saved does not stop the tour; the offer comes back on the next visit', async () => {
    failing('/api/auth/tour', () => json({ error: { code: 'INTERNAL', message: 'x' } }, 500));
    const { qc, router } = app('/teacher', NEW_TEACHER);
    await screen.findByTestId('tour-offer');
    press('Show me');
    await note();
    await settled();
    expect(screen.getByTestId('tour')).toBeTruthy();
    expect(qc.getQueryData<Me>(ME_KEY)?.tourOffer).toBe(true);
    press('Skip the tour');
    expect(screen.queryByTestId('tour-offer')).toBeNull();
    await act(() => router.navigate({ to: '/teacher/profile' as never }));
    await act(() => router.navigate({ to: '/teacher' as never }));
    await screen.findByTestId('tour-offer');
  });

  it('classroom mode ends a running tour; another page takes the note and the ring away', async () => {
    const { qc, router } = app('/teacher', NEW_TEACHER);
    await screen.findByTestId('tour-offer');
    press('Show me');
    await note();
    act(() => void qc.setQueryData(ME_KEY, { ...TEACHER, classroomMode: true, pinUnlocked: true }));
    await waitFor(() => expect(screen.queryByTestId('tour')).toBeNull());
    // It does not come back by itself afterwards.
    act(() => void qc.setQueryData(ME_KEY, TEACHER));
    await act(async () => void (await new Promise((r) => setTimeout(r, 30))));
    expect(screen.queryByTestId('tour')).toBeNull();

    await act(() => router.navigate({ to: '/help' as never }));
    fireEvent.click(await screen.findByTestId('help-tour'));
    await note();
    await act(() => router.navigate({ to: '/teacher/profile' as never }));
    await screen.findByTestId('other-page');
    expect(screen.queryByTestId('tour')).toBeNull();
    expect(screen.queryByTestId('tour-ring')).toBeNull();
  });
});

describe('Help → Show the tour', () => {
  it.each([
    ['teacher', 'profile', '/teacher'],
    ['admin', 'years', '/admin'],
  ] as const)('starts it again for a %s who was asked long ago', async (role, first, home) => {
    const { router } = app('/help', { ...TEACHER, role });
    fireEvent.click(await screen.findByTestId('help-tour'));
    expect((await note()).dataset.stop).toBe(first);
    expect(router.state.location.pathname).toBe(home);
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(screen.queryByTestId('tour')).toBeNull();
    // No offer was open, so there is nothing to answer.
    expect(posted).toEqual([]);
  });

  it('answers an open offer as soon as it starts, however it ends', async () => {
    const { router } = app('/help', NEW_TEACHER);
    fireEvent.click(await screen.findByTestId('help-tour'));
    await note();
    await waitFor(() => expect(answers()).toEqual([{ answer: 'taken' }]));
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    await act(() => router.navigate({ to: '/help' as never }));
    await act(() => router.navigate({ to: '/teacher' as never }));
    await settled();
    expect(screen.queryByTestId('tour-offer')).toBeNull();
    expect(answers()).toHaveLength(1);
  });

  it('says so when it could not ask about a lesson, and asks again', async () => {
    const works = failing('/lessons/active', () => json({ error: { code: 'INTERNAL', message: 'x' } }, 500));
    app('/help', TEACHER);
    const line = await screen.findByTestId('help-tour-failed');
    expect(line.textContent).toContain(en['tour.failed']);
    expect(screen.queryByTestId('help-tour')).toBeNull();
    works();
    fireEvent.click(within(line).getByRole('button', { name: en['tour.tryAgain'] }));
    await screen.findByTestId('help-tour');
    expect(screen.queryByTestId('help-tour-failed')).toBeNull();
  });

  it('says why it is not shown in classroom mode and during a lesson', async () => {
    app('/help', { ...TEACHER, classroomMode: true, pinUnlocked: true });
    expect((await screen.findByTestId('help-tour-off')).textContent).toBe(en['tour.offInClassroomMode']);
    // The menu's button that the sentence names.
    expect(en['tour.offInClassroomMode']).toContain(en['teacher.leaveClassroomMode']);
    expect(tr['tour.offInClassroomMode']).toContain(tr['teacher.leaveClassroomMode']);
    cleanup();
    lessons = [LESSON];
    app('/help', TEACHER);
    expect((await screen.findByTestId('help-tour-off')).textContent).toBe(en['tour.offInLesson']);
    expect(screen.queryByTestId('help-tour')).toBeNull();
  });
});

describe('the note', () => {
  const STOPS: readonly TourStop[] = [
    { key: 'a', order: 1, title: 'teacher.setup', text: 'tour.teacher.setup' },
    { key: 'b', order: 2, title: 'teacher.profile', text: 'tour.teacher.profile' },
    { key: 'c', order: 3, title: 'help.link', text: 'tour.staff.help' },
  ];
  const onEnd = vi.fn();
  function Scene({ on, hidden = false, dialog = false, missing = false }: { on: boolean; hidden?: boolean; dialog?: boolean; missing?: boolean }) {
    return (
      <I18nProvider locale="en">
        <h1 id="home" tabIndex={-1}>
          Home
        </h1>
        <button data-testid="opener">open</button>
        <button data-tour="a">A</button>
        <div inert={hidden}>{missing ? null : <button data-tour="b">B</button>}</div>
        <button data-tour="c">C</button>
        {dialog ? <div className="cc-modal-overlay" /> : null}
        {on ? <Tour stops={STOPS} homeId="home" onEnd={onEnd} /> : null}
      </I18nProvider>
    );
  }
  beforeEach(() => {
    onEnd.mockReset();
  });

  it('is a non-modal dialog named by its title, with the text and the count as its description', async () => {
    render(<Scene on />);
    const n = await note();
    await waitFor(() => expect(document.activeElement).toBe(n));
    expect(n.getAttribute('role')).toBe('dialog');
    expect(n.getAttribute('aria-modal')).toBe('false');
    expect(screen.getByRole('dialog', { name: en['teacher.setup'] })).toBe(n);
    const described = n.getAttribute('aria-describedby')!.split(' ').map((id) => document.getElementById(id)!.textContent);
    expect(described).toEqual([en['tour.teacher.setup'], '1 of 3']);
    // The count is spoken once, in words: "1 / 5" on the screen is hidden from a screen reader.
    expect([...n.querySelectorAll('.cc-tour__count > span:not([aria-hidden])')].map((e) => e.textContent)).toEqual(['1 of 3']);
    expect(tr['tour.countSay']).toBe('{total} adımdan {n}.');
    expect(within(n).queryByRole('button', { name: 'Back' })).toBeNull();
    // The page behind it stays usable.
    expect(screen.getByText('A').closest('[inert], [aria-hidden="true"]')).toBeNull();
  });

  it('goes on and back, and moves the focus to each note', async () => {
    render(<Scene on />);
    await note();
    press('Next');
    await waitFor(() => expect((document.activeElement as HTMLElement).dataset.stop).toBe('b'));
    expect(screen.getByTestId('tour').textContent).toContain('2 of 3');
    press('Back');
    await waitFor(() => expect((document.activeElement as HTMLElement).dataset.stop).toBe('a'));
  });

  it.each([{ hidden: true }, { missing: true }])('leaves out a stop whose control is not there (%o)', async (how) => {
    render(<Scene on {...how} />);
    expect((await note()).textContent).toContain('1 of 2');
    press('Next');
    const n = await note();
    expect(n.dataset.stop).toBe('c');
    expect(n.textContent).toContain('2 of 2');
    expect(within(n).queryByRole('button', { name: 'Skip the tour' })).toBeNull();
  });

  it('moves on when its control disappears', async () => {
    const view = render(<Scene on />);
    await note();
    press('Next');
    expect((await note()).dataset.stop).toBe('b');
    view.rerender(<Scene on missing />);
    await waitFor(() => expect(screen.getByTestId('tour').dataset.stop).toBe('c'));
  });

  it.each(['Escape', 'Skip'])('%s ends it and the focus returns to where it was', async (how) => {
    const view = render(<Scene on={false} />);
    screen.getByTestId('opener').focus();
    view.rerender(<Scene on />);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId('tour')));
    if (how === 'Escape') fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    else press('Skip the tour');
    expect(onEnd).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(screen.getByTestId('opener'));
  });

  it('goes on after the stop it is given and tells its owner each stop; with nothing left it ends', async () => {
    const onStop = vi.fn();
    const scene = (after: string) => (
      <I18nProvider locale="en">
        <h1 id="home" tabIndex={-1}>
          Home
        </h1>
        <button data-tour="a">A</button>
        <button data-tour="c">C</button>
        <Tour stops={STOPS} homeId="home" after={after} onStop={onStop} onEnd={onEnd} />
      </I18nProvider>
    );
    render(scene('a'));
    expect((await note()).dataset.stop).toBe('c');
    expect(onStop.mock.calls).toEqual([['c']]);
    cleanup();
    render(scene('c'));
    expect(screen.queryByTestId('tour')).toBeNull();
    expect(onEnd).toHaveBeenCalledTimes(1);
  });

  it('brings the page’s title into view when it ends there', async () => {
    const seen: string[] = [];
    const proto = Element.prototype as unknown as Record<string, unknown>;
    proto.scrollIntoView = function (this: Element) {
      seen.push(this.id);
    };
    try {
      render(<Scene on />);
      await note();
      seen.length = 0;
      press('Skip the tour');
      expect(document.activeElement?.id).toBe('home');
      expect(seen).toEqual(['home']);
    } finally {
      delete proto.scrollIntoView;
    }
  });

  it('a new height leaves a page alone that a person has scrolled; a new width settles it again', async () => {
    const width = window.innerWidth;
    const height = window.innerHeight;
    const into = vi.fn();
    const proto = Element.prototype as unknown as Record<string, unknown>;
    proto.scrollIntoView = into;
    const resize = (w: number, h: number) => {
      Object.assign(window, { innerWidth: w, innerHeight: h });
      act(() => void window.dispatchEvent(new Event('resize')));
    };
    try {
      render(<Scene on />);
      await note();
      into.mockClear();
      // Before any scrolling the note still settles.
      resize(width, height - 60);
      expect(into).toHaveBeenCalled();
      fireEvent.touchMove(window);
      into.mockClear();
      resize(width, height);
      expect(into).not.toHaveBeenCalled();
      resize(width - 200, height);
      expect(into).toHaveBeenCalled();
    } finally {
      delete proto.scrollIntoView;
      Object.assign(window, { innerWidth: width, innerHeight: height });
    }
  });

  it('neither starts over a dialog nor stays under one', async () => {
    render(<Scene on dialog />);
    expect(screen.queryByTestId('tour')).toBeNull();
    expect(onEnd).toHaveBeenCalledTimes(1);
    cleanup();
    onEnd.mockReset();
    const view = render(<Scene on />);
    await note();
    view.rerender(<Scene on dialog />);
    await waitFor(() => expect(onEnd).toHaveBeenCalledTimes(1));
  });
});

describe('the place of the note', () => {
  const view = { width: 1366, height: 768 };
  const size = { width: 384, height: 220 };
  it.each([
    ['under a control at the top', { left: 100, top: 40, width: 300, height: 80 }],
    ['above one at the bottom', { left: 900, top: 660, width: 300, height: 80 }],
    ['beside a tall one', { left: 100, top: 20, width: 300, height: 720 }],
    ['inside the right edge', { left: 1250, top: 20, width: 100, height: 40 }],
  ])('%s: on the screen and never over the control', (_name, target) => {
    const spot = besideTarget(target, size, view)!;
    expect(overlaps({ ...spot, ...size }, target)).toBe(false);
    expect(spot.left).toBeGreaterThanOrEqual(0);
    expect(spot.top).toBeGreaterThanOrEqual(0);
    expect(spot.left + size.width).toBeLessThanOrEqual(view.width);
    expect(spot.top + size.height).toBeLessThanOrEqual(view.height);
  });

  it('is at the bottom of a phone, or at the top when the control is down there', () => {
    const phone = { width: 375, height: 812 };
    const sheet = { width: 359, height: 260 };
    expect(atEdge({ left: 20, top: 100, width: 300, height: 60 }, sheet, phone, 8).top).toBe(812 - 260 - 8);
    expect(atEdge({ left: 20, top: 700, width: 300, height: 60 }, sheet, phone, 8).top).toBe(8);
    // As the page gives them: a DOMRect has getters only, which a spread would lose.
    expect(atEdge(new DOMRect(20, 700, 300, 60), new DOMRect(0, 0, 359, 260), phone, 8).top).toBe(8);
    // It may grow into the room its control leaves free, never below its title and three lines (180 here).
    expect([100, 400, 700].map((h) => noteHeight(h, 180, 800))).toEqual([560, 368, 180]);
  });

  it('for a control taller than the free space: its top part shows, and the edge that hides less wins', () => {
    const phone = { width: 390, height: 664 };
    const sheet = { width: 374, height: 260 };
    const top = wantedTop(409, sheet.height, phone.height, true);
    expect(top).toBe(10);
    const tile = { left: 20, top, width: 350, height: 409 };
    const spot = atEdge(tile, sheet, phone, 8);
    expect(spot.top).toBe(664 - 260 - 8);
    expect(hiddenOf(tile, { ...spot, ...sheet }, phone)).toBe(10 + 409 - spot.top);
    expect(hiddenOf(tile, { left: 8, top: 8, ...sheet }, phone)).toBeGreaterThan(10 + 409 - spot.top);
    // Taller than the whole screen: both edges hide about as much, and the top part stays free.
    expect(atEdge({ left: 20, top, width: 350, height: 2000 }, sheet, phone, 8).top).toBe(664 - 260 - 8);
    // Off the screen counts as hidden, and a note at its side hides nothing.
    expect(hiddenOf({ left: 0, top: -50, width: 100, height: 80 }, { left: 200, top: 0, width: 100, height: 300 }, phone)).toBe(50);
  });
});

describe('the student page', () => {
  it('offers the tour in the page’s language and shows only the parts that are on', async () => {
    const onStart = vi.fn();
    const onEnd = vi.fn();
    const scene = (running: boolean) => (
      <I18nProvider locale="tr">
        <h1 id="home" tabIndex={-1}>
          Ada
        </h1>
        <a href="#x" data-tour="tile">
          Hedeflerim
        </a>
        <button data-tour="help">Yardım</button>
        <StudentTour running={running} homeId="home" after={null} onStart={onStart} onStop={() => undefined} onEnd={onEnd} />
      </I18nProvider>
    );
    const view = render(scene(false));
    expect(screen.getByTestId('tour-offer').textContent).toContain(tr['tour.student.offer']);
    press('Göster');
    expect(onStart).toHaveBeenCalledTimes(1);
    view.rerender(scene(true));
    expect(await walk('İleri', 'Tamam')).toEqual(['tile', 'help']);
    expect(onEnd).toHaveBeenCalledTimes(1);
  });

  it('knows a first visit from the server’s answer', async () => {
    const answer = (body: unknown, status = 200) => vi.stubGlobal('fetch', vi.fn(async () => json(body, status)));
    answer({ ok: true, firstVisit: true });
    expect(await openLink('fictional-token-0123456789')).toBe('first');
    answer({ ok: true, firstVisit: false });
    expect(await openLink('fictional-token-0123456789')).toBe('ok');
    answer({ error: { code: 'UNAUTHENTICATED', message: 'no' } }, 401);
    expect(await openLink('fictional-token-0123456789')).toBe('invalid');
  });
});
