// @vitest-environment jsdom
/**
 * D-357: "Sign in with your phone" on the screen (the QR code, the characters, the poll, a no, a code that
 * runs out), the approval page on the phone (nothing happens by opening it), the token's way from the
 * fragment to the page, and the administrator's switch (ACC-2, ACC-3, ACC-12). Fictional data only.
 */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Locale } from '../../src/shared/i18n/index.ts';
import { I18nProvider } from '../../src/client/lib/i18n.tsx';
import { forgetScreenToken, keepScreenToken, screenToken } from '../../src/client/lib/phoneApproval.ts';
import { ME_KEY, type Me } from '../../src/client/lib/session.ts';
import { safeNext } from '../../src/client/lib/signInNext.ts';
import { en, tr } from '../messages.ts';

const navigate = vi.hoisted(() => vi.fn(async () => {}));
vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tanstack/react-router')>()),
  useNavigate: () => navigate,
  useSearch: () => ({}),
  Link: ({ children }: { children: ReactNode }) => <a href="/somewhere">{children}</a>,
}));
vi.mock('../../src/client/lib/outbox-client.ts', () => ({ getOutbox: () => ({ resume: async () => {} }) }));

const { LoginPage } = await import('../../src/client/routes/Auth.tsx');
const { PhoneSignInPanel, PHONE_POLL_MS } = await import('../../src/client/routes/PhoneSignIn.tsx');
const { ApproveScreenPage } = await import('../../src/client/routes/ApproveScreen.tsx');
const { UsersPage } = await import('../../src/client/routes/admin/Users.tsx');
const { ADMIN } = await import('../../src/client/routes/admin/Admin.tsx');

const INFO = ['public', 'reset-available'];
const info = { emailResetEnabled: true, emailLinkEnabled: true, passwordsOff: false, googleSignInEnabled: false, passkeysEnabled: false, phoneSignInEnabled: true, sso: null, defaultLocale: 'en' };
const teacher = { id: 'u-t', displayName: 'Ayşe Öğretmen', role: 'teacher', locale: 'en', classroomMode: false, mustChangePassword: false } as unknown as Me;
const TOKEN = 'fictional-screen-token';
const STARTED = { requestId: 'request-1', link: `https://school.example/approve-screen#t=${TOKEN}`, code: 'K7M4', expiresInMs: 120_000 };
const REQUEST = { code: 'K7M4', browser: 'chrome', os: 'windows', requestedAt: Date.UTC(2026, 10, 9, 7, 5), expiresInMs: 110_000, proof: 'pin' };

type Answer = { status?: number; body: unknown };
const refused = (code: string, reason?: string, details: object = {}, status = 401): Answer => ({ status, body: { error: { code, message: 'x', details: { ...(reason ? { reason } : {}), ...details } } } });
/** A server that answers each path from a list; the last answer stays. */
function server(answers: Record<string, Answer | Answer[]>) {
  const calls: Array<{ path: string; body: any }> = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (path: string, init: RequestInit) => {
      calls.push({ path, body: init.body ? JSON.parse(String(init.body)) : null });
      const list = answers[path];
      if (!list) throw new TypeError(`no answer for ${path}`);
      const a = Array.isArray(list) ? (list.length > 1 ? list.shift()! : list[0]!) : list;
      return Response.json(a.body, { status: a.status ?? 200 });
    }),
  );
  return { calls, to: (path: string) => calls.filter((c) => c.path === path) };
}
function show(node: ReactNode, me: Me | null = null, locale: Locale = 'en', data: Array<[readonly unknown[], unknown]> = []) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity, enabled: false } } });
  qc.setQueryData(ME_KEY, me);
  qc.setQueryData(INFO, info);
  for (const [k, v] of data) qc.setQueryData(k, v);
  return render(
    <QueryClientProvider client={qc}>
      <I18nProvider locale={locale}>{node}</I18nProvider>
    </QueryClientProvider>,
  );
}
const button = (name: string) => screen.getByRole('button', { name }) as HTMLButtonElement;
const tick = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const START = '/api/auth/phone/start';
const COLLECT = '/api/auth/phone/collect';
const CANCEL = '/api/auth/phone/cancel';
const INSPECT = '/api/auth/phone/inspect';
const APPROVE = '/api/auth/phone/approve';
const DENY = '/api/auth/phone/deny';

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  navigate.mockClear();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('the sign-in page', () => {
  it('offers it only when the school has switched it on, with and without passwords', () => {
    for (const passwordsOff of [false, true]) {
      show(<LoginPage />, null, 'en', [[INFO, { ...info, passwordsOff }]]);
      expect(button(en['phone.signIn'])).toBeTruthy();
      cleanup();
      show(<LoginPage />, null, 'tr', [[INFO, { ...info, passwordsOff, phoneSignInEnabled: false }]]);
      expect(screen.queryByRole('button', { name: tr['phone.signIn'] })).toBeNull();
      cleanup();
    }
  });

  it('asks the server for a code only after the press, and Back ends the request', async () => {
    const s = server({ [START]: { body: STARTED }, [COLLECT]: { body: { status: 'waiting' } }, [CANCEL]: { body: { ok: true } } });
    show(<LoginPage />);
    expect(s.calls).toEqual([]);
    fireEvent.click(button(en['phone.signIn']));
    await screen.findByTestId('phone-signin-open');
    fireEvent.click(button(en['common.back']));
    await waitFor(() => expect(s.to(CANCEL).map((c) => c.body)).toEqual([{ requestId: 'request-1' }]));
    expect(button(en['phone.signIn'])).toBeTruthy();
  });
});

describe('the screen', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  it.each([['en', en], ['tr', tr]] as const)('shows the QR code, the characters and the steps, read out one by one (%s)', async (locale, m) => {
    server({ [START]: { body: STARTED }, [COLLECT]: { body: { status: 'waiting' } }, [CANCEL]: { body: { ok: true } } });
    show(<PhoneSignInPanel onBack={() => {}} />, null, locale);
    await tick(0);
    expect(screen.getByRole('img', { name: m['phone.qrLabel'] })).toBeTruthy();
    expect(screen.getByTestId('phone-code').textContent).toBe('K7M4');
    expect(screen.getByText(m['phone.codeLabel'].replace('{code}', 'K 7 M 4'))).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe(m['phone.waiting']);
    expect(screen.getByText(m['phone.teachersOnly'])).toBeTruthy();
    // The link itself is never text on the page.
    expect(document.body.textContent).not.toContain(TOKEN);
    expect(document.activeElement).toBe(screen.getByTestId('phone-signin-open'));
  });

  it('polls until the yes, then opens the account’s home and does not cancel', async () => {
    const s = server({ [START]: { body: STARTED }, [COLLECT]: [{ body: { status: 'waiting' } }, { body: { status: 'signed_in', me: teacher } }], [CANCEL]: { body: { ok: true } } });
    const { unmount } = show(<PhoneSignInPanel onBack={() => {}} />);
    await tick(0);
    await tick(PHONE_POLL_MS);
    expect(navigate).not.toHaveBeenCalled();
    await tick(PHONE_POLL_MS);
    expect(navigate).toHaveBeenCalledWith({ to: '/teacher' });
    unmount();
    await tick(10 * PHONE_POLL_MS);
    expect(s.to(COLLECT).map((c) => c.body)).toEqual([{ requestId: 'request-1' }, { requestId: 'request-1' }]);
    expect(s.to(CANCEL)).toEqual([]);
  });

  it('a no takes the code away, says so and offers a new one', async () => {
    const s = server({ [START]: [{ body: STARTED }, { body: { ...STARTED, requestId: 'request-2', code: 'PV36' } }], [COLLECT]: [{ body: { status: 'denied' } }, { body: { status: 'waiting' } }], [CANCEL]: { body: { ok: true } } });
    show(<PhoneSignInPanel onBack={() => {}} />);
    await tick(0);
    await tick(PHONE_POLL_MS);
    expect(screen.getByText(en['phone.denied'])).toBeTruthy();
    expect(screen.queryByRole('img', { name: en['phone.qrLabel'] })).toBeNull();
    expect(screen.queryByTestId('phone-code')).toBeNull();
    await tick(10 * PHONE_POLL_MS);
    expect(s.to(COLLECT)).toHaveLength(1);
    fireEvent.click(button(en['phone.newCode']));
    await tick(0);
    expect(screen.getByTestId('phone-code').textContent).toBe('PV36');
  });

  it('runs out by itself after two minutes, never renews alone, and keeps trying through a lost connection', async () => {
    const s = server({ [START]: { body: STARTED }, [CANCEL]: { body: { ok: true } } }); // every poll fails like a lost connection
    show(<PhoneSignInPanel onBack={() => {}} />);
    await tick(0);
    await tick(60_000);
    expect(screen.getByTestId('phone-code')).toBeTruthy();
    expect(s.to(COLLECT).length).toBeGreaterThan(20);
    await tick(62_000);
    expect(screen.getByText(en['phone.expired'])).toBeTruthy();
    expect(screen.queryByTestId('phone-code')).toBeNull();
    const asked = s.calls.length;
    await tick(10 * 60_000);
    expect(s.calls).toHaveLength(asked);
    expect(s.to(START)).toHaveLength(1);
  });

  it('says so when the server no longer knows the code, or the school switched it off', async () => {
    server({ [START]: { body: STARTED }, [COLLECT]: refused('UNAUTHENTICATED', 'PHONE_SIGN_IN_INVALID'), [CANCEL]: { body: { ok: true } } });
    show(<PhoneSignInPanel onBack={() => {}} />);
    await tick(0);
    await tick(PHONE_POLL_MS);
    expect(screen.getByText(en['phone.expired'])).toBeTruthy();
    cleanup();
    server({ [START]: refused('NOT_FOUND', undefined, {}, 404) });
    show(<PhoneSignInPanel onBack={() => {}} />);
    await tick(0);
    expect(screen.getByText(en['phone.off'])).toBeTruthy();
  });
});

describe('the page on the phone', () => {
  const page = (me: Me = teacher, locale: Locale = 'en', token: string | null = TOKEN) => show(<ApproveScreenPage token={token} />, me, locale);
  const PIN_FIELD = new RegExp(`^${en['phone.pin']}`, 'u');

  it.each([['en', en, 'Chrome on Windows'], ['tr', tr, 'Chrome (Windows)']] as const)('shows the same characters, who and what is asking, and does nothing by being opened (%s)', async (locale, m, device) => {
    const s = server({ [INSPECT]: { body: REQUEST } });
    page(teacher, locale);
    expect((await screen.findByTestId('phone-code')).textContent).toBe('K7M4');
    expect(screen.getByText(m['phone.approveAs'].replace('{name}', 'Ayşe Öğretmen'))).toBeTruthy();
    expect(screen.getByText(m['phone.warning'])).toBeTruthy();
    expect(screen.getByTestId('approve-ask').textContent).toContain(device);
    expect(button(m['phone.yes']).disabled).toBe(true);
    expect(s.calls.map((c) => c.path)).toEqual([INSPECT]);
  });

  it('yes needs the tick and the PIN, and sends the characters that were shown', async () => {
    keepScreenToken(`t=${TOKEN}`);
    const s = server({ [INSPECT]: { body: REQUEST }, [APPROVE]: { body: { ok: true } } });
    page();
    fireEvent.change(await screen.findByLabelText(PIN_FIELD), { target: { value: '48a29' } });
    expect(button(en['phone.yes']).disabled).toBe(true);
    // Enter in the field is no way round the tick.
    fireEvent.submit(screen.getByTestId('approve-ask'));
    expect(s.to(APPROVE)).toEqual([]);
    fireEvent.click(screen.getByRole('checkbox', { name: en['phone.confirm'].replace('{code}', 'K7M4') }));
    fireEvent.click(button(en['phone.yes']));
    await screen.findByTestId('approve-done');
    expect(s.to(APPROVE).map((c) => c.body)).toEqual([{ token: TOKEN, code: 'K7M4', pin: '4829' }]);
    expect(screenToken()).toBeNull();
    expect(document.activeElement).toBe(screen.getByTestId('approve-done'));
  });

  it('no needs neither, ends the request and says that nobody was signed in', async () => {
    const s = server({ [INSPECT]: { body: REQUEST }, [DENY]: { body: { ok: true } } });
    page();
    await screen.findByTestId('approve-ask');
    fireEvent.click(button(en['phone.no']));
    expect((await screen.findByTestId('approve-refused')).textContent).toContain(en['phone.refused']);
    expect(s.to(DENY).map((c) => c.body)).toEqual([{ token: TOKEN }]);
  });

  it('a wrong PIN keeps the question and says how many tries are left; a pause says how long', async () => {
    server({ [INSPECT]: { body: REQUEST }, [APPROVE]: [refused('UNAUTHENTICATED', 'WRONG_PIN', { triesBeforePause: 2 }), refused('PIN_LOCKED_OUT', undefined, { retryAfterMs: 300_000 }, 429)] });
    page();
    const field = await screen.findByLabelText(PIN_FIELD);
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.change(field, { target: { value: '0000' } });
    fireEvent.click(button(en['phone.yes']));
    await screen.findByText(`${en['pin.wrong']} ${en['pin.triesLeft_other'].replace('{count}', '2')}`);
    expect((field as HTMLInputElement).value).toBe('');
    fireEvent.change(field, { target: { value: '0000' } });
    fireEvent.click(button(en['phone.yes']));
    await screen.findByText(`${en['pin.lockedOut']} ${en['pin.tryAgainIn'].replace('{time}', '5:00')}`);
  });

  it('asks for the password without a PIN, for nothing after a fresh sign-in, and for a new sign-in otherwise', async () => {
    const s = server({ [INSPECT]: [{ body: { ...REQUEST, proof: 'password' } }, { body: { ...REQUEST, proof: 'none' } }, { body: { ...REQUEST, proof: 'signin' } }], [APPROVE]: { body: { ok: true } }, '/api/auth/logout': { body: { ok: true } } });
    page();
    fireEvent.change(await screen.findByLabelText(new RegExp(`^${en['phone.password']}`, 'u')), { target: { value: 'fictional-password' } });
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(button(en['phone.yes']));
    await screen.findByTestId('approve-done');
    cleanup();
    page();
    fireEvent.click(await screen.findByRole('checkbox'));
    fireEvent.click(button(en['phone.yes']));
    await screen.findByTestId('approve-done');
    expect(s.to(APPROVE).map((c) => c.body)).toEqual([{ token: TOKEN, code: 'K7M4', currentPassword: 'fictional-password' }, { token: TOKEN, code: 'K7M4' }]);
    cleanup();
    page();
    await screen.findByText(en['phone.signInAgain']);
    expect(screen.queryByRole('button', { name: en['phone.yes'] })).toBeNull();
    fireEvent.click(button(en['phone.signInAgainButton']));
    await waitFor(() => expect(navigate).toHaveBeenCalledWith({ to: '/login', search: { next: '/approve-screen', mode: undefined } }));
  });

  it('a code that does not work, or runs out while the page is open, says so', async () => {
    server({ [INSPECT]: refused('UNAUTHENTICATED', 'PHONE_SIGN_IN_INVALID') });
    page();
    expect((await screen.findByTestId('approve-stopped')).textContent).toContain(en['phone.gone']);
    cleanup();
    vi.useFakeTimers();
    server({ [INSPECT]: { body: REQUEST } });
    page();
    await tick(0);
    expect(screen.getByTestId('approve-ask')).toBeTruthy();
    await tick(REQUEST.expiresInMs);
    expect(screen.getByTestId('approve-stopped').textContent).toContain(en['phone.gone']);
  });

  it('asks the server nothing for an administrator, a device in classroom mode, or without a code', () => {
    const s = server({});
    page({ ...teacher, role: 'admin' });
    expect(screen.getByTestId('approve-admin').textContent).toBe(en['phone.admin']);
    cleanup();
    for (const pinUnlocked of [false, true]) {
      page({ ...teacher, classroomMode: true, pinUnlocked });
      expect(screen.getByText(en['phone.classroomMode'])).toBeTruthy();
      expect(screen.queryByRole('button', { name: en['phone.yes'] })).toBeNull();
      cleanup();
    }
    page(teacher, 'en', null);
    expect(screen.getByTestId('approve-stopped').textContent).toContain(en['phone.noCode']);
    expect(s.calls).toEqual([]);
  });
});

describe('the token on the phone', () => {
  it('is kept in this tab for two minutes and forgotten after that', () => {
    vi.useFakeTimers();
    expect(keepScreenToken('')).toBe(false);
    expect(screenToken()).toBeNull();
    expect(keepScreenToken(`#t=${TOKEN}`)).toBe(true);
    expect(screenToken()).toBe(TOKEN);
    expect(localStorage).toHaveLength(0);
    vi.advanceTimersByTime(120_000);
    expect(screenToken()).toBeNull();
    expect(sessionStorage).toHaveLength(0);
    sessionStorage.setItem('cc.screenApproval', '{broken');
    expect(screenToken()).toBeNull();
    forgetScreenToken();
    expect(sessionStorage).toHaveLength(0);
  });

  it('the sign-in that comes first returns to the plain page (D-318)', () => {
    expect(safeNext('/approve-screen')).toBe('/approve-screen');
  });
});

describe('the administrator’s switch', () => {
  it.each([['en', en], ['tr', tr]] as const)('shows the state and the risk, and switches it (%s)', async (locale, m) => {
    const policy = { passwordsOff: false, emailReady: true, accountsWithPassword: 3, accountsWithoutEmail: [], ownEmail: 'root@school.example', phoneSignIn: false };
    const s = server({ '/api/admin/sign-in-policy/phone': { body: { ...policy, phoneSignIn: true } } });
    show(<UsersPage />, { ...teacher, role: 'admin' }, locale, [
      [[...ADMIN, 'users'], { users: [] }],
      [[...ADMIN, 'sign-in-policy'], policy],
    ]);
    expect(screen.getByText(m['users.phoneRisk'])).toBeTruthy();
    const toggle = screen.getByRole('switch', { name: m['users.phoneSwitch'] }) as HTMLInputElement;
    expect(toggle.checked).toBe(false);
    fireEvent.click(toggle);
    await waitFor(() => expect(s.to('/api/admin/sign-in-policy/phone').map((c) => c.body)).toEqual([{ enabled: true }]));
  });
});
