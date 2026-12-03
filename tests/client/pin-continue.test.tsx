// @vitest-environment jsdom
/** PIN-2/3/4 (S54, D-319): the PIN opens the menu before the requested page. */
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from '@tanstack/react-router';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../../src/client/lib/i18n.tsx';
import { clearPinDestination, offerPinDestination, rememberPinDestination, setMenuFirst, takePinDestination, usePinDestination } from '../../src/client/lib/menuFirst.ts';
import { markLocked, ME_KEY, resetSignedOut, signOut, type Me } from '../../src/client/lib/session.ts';
import { SensitiveGate } from '../../src/client/routes/Lock.tsx';
import { TeacherMenu } from '../../src/client/routes/teacher/Teacher.tsx';
import type { Locale } from '../../src/shared/i18n/index.ts';

const SETTINGS = '/teacher/notifications?tab=settings';
const FILL_IN = '/teacher?fillIn=fictional-lesson';
const TTL_MS = 10 * 60_000;
const LOCKED = { id: 'fictional-teacher', displayName: 'Ada Example', role: 'teacher', classroomMode: true, pinUnlocked: false } as Me;
const UNLOCKED = { ...LOCKED, pinUnlocked: true };
const mountTarget = vi.fn();
const mountFillIn = vi.hoisted(() => vi.fn());

vi.mock('../../src/client/modules/lessons/LateEndLesson.tsx', async (original) => ({
  ...(await original<typeof import('../../src/client/modules/lessons/LateEndLesson.tsx')>()),
  LateEndLesson: ({ lessonId }: { lessonId: string }) => {
    mountFillIn(lessonId);
    return <div data-testid="requested-fill-in" />;
  },
}));

function setup(href: string, me = LOCKED, locale: Locale = 'en') {
  const qc = new QueryClient({ defaultOptions: { queries: { enabled: false } } });
  qc.setQueryData(ME_KEY, me);
  const root = createRootRoute();
  const teacher = createRoute({ getParentRoute: () => root, path: 'teacher', component: () => <SensitiveGate><Outlet /></SensitiveGate> });
  const menu = createRoute({ getParentRoute: () => teacher, path: '/', validateSearch: (search) => ({ fillIn: typeof search.fillIn === 'string' ? search.fillIn : undefined }), component: TeacherMenu });
  const page = createRoute({ getParentRoute: () => teacher, path: '$page', component: () => {
    mountTarget();
    return <div data-testid="requested-page" />;
  } });
  const router = createRouter({ routeTree: root.addChildren([teacher.addChildren([menu, page])]), history: createMemoryHistory({ initialEntries: [href] }) });
  render(
    <StrictMode>
      <QueryClientProvider client={qc}>
        <I18nProvider locale={locale}><RouterProvider router={router} /></I18nProvider>
      </QueryClientProvider>
    </StrictMode>,
  );
  return { qc, router, unlock: () => act(async () => { qc.setQueryData(ME_KEY, UNLOCKED); }) };
}

beforeEach(() => {
  mountTarget.mockClear();
  mountFillIn.mockClear();
  vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
});

afterEach(() => {
  cleanup();
  clearPinDestination();
  setMenuFirst(false);
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('the remembered PIN destination', () => {
  it.each(['/teacher', '/teacher/', '/teacher#fragment', '/teacher?fillIn=1', '/admin/users', '/oauth/consent', '//example.org/teacher', 'https://example.org/teacher'])('does not offer %s', (href) => {
    rememberPinDestination(href);
    offerPinDestination();
    expect(takePinDestination()).toBeNull();
  });

  it('is inactive while locked and is consumed only once after unlock', () => {
    const { result } = renderHook(usePinDestination);
    act(() => rememberPinDestination(SETTINGS));
    expect(result.current).toBeNull();
    act(offerPinDestination);
    expect(result.current?.href).toBe(SETTINGS);
    act(() => expect(takePinDestination()).toBe(SETTINGS));
    expect(result.current).toBeNull();
    expect(takePinDestination()).toBeNull();
  });

  it('expires ten minutes after capture, including while the menu is visible', () => {
    vi.useFakeTimers();
    const { result } = renderHook(usePinDestination);
    rememberPinDestination(SETTINGS);
    act(() => vi.advanceTimersByTime(TTL_MS - 1));
    act(offerPinDestination);
    expect(result.current?.href).toBe(SETTINGS);
    act(() => vi.advanceTimersByTime(1));
    expect(result.current).toBeNull();
    expect(takePinDestination()).toBeNull();
  });

  it('clears when relocked or signed out', async () => {
    const qc = new QueryClient();
    qc.setQueryData(ME_KEY, UNLOCKED);
    rememberPinDestination(SETTINGS);
    offerPinDestination();
    markLocked(qc);
    expect(takePinDestination()).toBeNull();

    rememberPinDestination(SETTINGS);
    resetSignedOut(qc);
    offerPinDestination();
    expect(takePinDestination()).toBeNull();

    rememberPinDestination(SETTINGS);
    offerPinDestination();
    let finishLogout!: (response: Response) => void;
    vi.stubGlobal('fetch', () => new Promise<Response>((resolve) => { finishLogout = resolve; }));
    const signingOut = signOut(qc);
    expect(takePinDestination()).toBeNull();
    finishLogout(Response.json({ ok: true }));
    await signingOut;
  });
});

it.each([
  [SETTINGS, 'en', 'Continue to Notifications'],
  [SETTINGS, 'tr', 'Bildirimlere devam et'],
  ['/teacher/profile', 'en', 'Continue to Profile and PIN'],
  ['/teacher/fictional-page?secretName=Example', 'en', 'Continue where you were going'],
  [FILL_IN, 'en', 'Continue to End Lesson'],
] as const)('shows the menu before %s (%s) and opens it on Continue', async (href, locale, label) => {
  const { router, unlock } = setup(href, LOCKED, locale);
  await screen.findByTestId('lock-screen');
  expect(screen.queryByTestId('teacher-menu')).toBeNull();
  expect(mountTarget).not.toHaveBeenCalled();
  expect(mountFillIn).not.toHaveBeenCalled();

  await unlock();
  const menu = await screen.findByTestId('teacher-menu');
  const button = within(menu).getByRole('button', { name: label });
  expect(within(menu).getAllByRole('button')[0]).toBe(button);
  expect(router.state.location.href).toBe('/teacher');
  expect(mountTarget).not.toHaveBeenCalled();
  expect(mountFillIn).not.toHaveBeenCalled();

  fireEvent.click(button);
  await waitFor(() => expect(router.state.location.href).toBe(href));
  if (href === FILL_IN) {
    await screen.findByTestId('requested-fill-in');
    expect(mountFillIn).toHaveBeenCalledWith('fictional-lesson');
  } else await screen.findByTestId('requested-page');
  expect(takePinDestination()).toBeNull();
});

it.each([LOCKED, UNLOCKED])('shows no continuation for the plain menu (PIN initially unlocked = $pinUnlocked)', async (me) => {
  const { unlock } = setup('/teacher', me);
  if (!me.pinUnlocked) {
    await screen.findByTestId('lock-screen');
    await unlock();
  }
  await screen.findByTestId('teacher-menu');
  expect(screen.queryByRole('button', { name: /^Continue/u })).toBeNull();
});

it('relocking a page that was already open does not create a continuation', async () => {
  const { qc, unlock } = setup(SETTINGS, UNLOCKED);
  await screen.findByTestId('requested-page');
  await act(async () => { markLocked(qc); });
  await screen.findByTestId('lock-screen');
  await unlock();
  await screen.findByTestId('teacher-menu');
  expect(screen.queryByRole('button', { name: /^Continue/u })).toBeNull();
});
