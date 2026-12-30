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
import { forgetScreenToken, keepScreenToken, markScreenLeftOpen, screenLeftOpen, screenToken } from '../../src/client/lib/phoneApproval.ts';
import { ME_KEY, type Me } from '../../src/client/lib/session.ts';
import { safeNext } from '../../src/client/lib/signInNext.ts';
import { en, tr } from '../messages.ts';

const navigate = vi.hoisted(() => vi.fn(async () => {}));
const search = vi.hoisted(() => ({ now: {} as Record<string, unknown> }));
vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tanstack/react-router')>()),
  useNavigate: () => navigate,
  useSearch: () => search.now,
  Link: ({ children, to, params, hash, onClick }: { children: ReactNode; to: string; params?: { page: string }; hash?: string; onClick?: () => void }) => (
    <a href={`${to.replace('$page', params?.page ?? '')}${hash ? `#${hash}` : ''}`} onClick={onClick}>
      {children}
    </a>
  ),
}));
vi.mock('../../src/client/lib/outbox-client.ts', () => ({ getOutbox: () => ({ resume: async () => {} }) }));

const { LoginPage } = await import('../../src/client/routes/Auth.tsx');
const { ApproveScreenError, PhoneSignInPanel, PHONE_POLL_MS, PHONE_SILENT_MS } = await import('../../src/client/routes/PhoneSignIn.tsx');
const { ApproveScreenPage } = await import('../../src/client/routes/ApproveScreen.tsx');
const { UsersPage } = await import('../../src/client/routes/admin/Users.tsx');
const { ADMIN } = await import('../../src/client/routes/admin/Admin.tsx');

const INFO = ['public', 'reset-available'];
const info = { emailResetEnabled: true, emailLinkEnabled: true, passwordsOff: false, googleSignInEnabled: false, passkeysEnabled: false, phoneSignInEnabled: true, sso: null, defaultLocale: 'en' };
const teacher = { id: 'u-t', displayName: 'Ayşe Öğretmen', role: 'teacher', locale: 'en', classroomMode: false, mustChangePassword: false } as unknown as Me;
const TOKEN = 'fictional-screen-token';
const STARTED = { requestId: 'request-1', link: `https://school.example/approve-screen#t=${TOKEN}`, code: 'K7M4', expiresInMs: 120_000 };
const REQUEST = { code: 'K7M4', browser: 'chrome', os: 'windows', requestedAt: Date.UTC(2026, 10, 9, 7, 5), expiresInMs: 110_000, proof: 'pin' };

/** `lost`: no connection. `silent`: the server never answers. `cut`: the headers arrive, the body does not. */
type Answer = { status?: number; body: unknown } | 'lost' | 'silent' | 'cut';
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
      if (a === 'lost') throw new TypeError('no connection');
      if (a === 'silent') return new Promise<Response>(() => {});
      if (a === 'cut') return new Response('{"status":"sig', { status: 200 });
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
const OUTCOME = '/api/auth/phone/outcome';
const UNDO = '/api/auth/phone/undo';
const WHO = '/api/auth/me';
/** The session of this browser has ended. */
const SIGNED_OUT = refused('UNAUTHENTICATED');

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  navigate.mockClear();
  search.now = {};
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

  it.each([['en', en], ['tr', tr]] as const)('A5 explains how to keep a screen scan when signing in by email (%s)', async (locale, m) => {
    search.now = { next: '/approve-screen' };
    expect(keepScreenToken(`#t=${TOKEN}`)).toBe(true);
    server({ '/api/auth/email-link/request': { body: { ok: true, requestId: 'email-request' } } });
    show(<LoginPage />, null, locale);
    fireEvent.click(button(m['signin.emailMe']));
    fireEvent.change(screen.getByRole('textbox', { name: m['auth.email'] }), { target: { value: 'teacher@example.org' } });
    fireEvent.click(button(m['signin.sendLink']));
    expect(await screen.findByText(m['phone.emailNewTab'])).toBeTruthy();
    expect(screenToken()).toBe(TOKEN);
    // The sign-in return path may be shared with the email tab, but never the scan itself.
    expect(Object.values(localStorage).join('')).not.toContain(TOKEN);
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

  it('stands right after the main way to sign in, before the others, so a classroom laptop shows it without scrolling (U12)', () => {
    for (const [passwordsOff, main] of [[false, en['auth.signIn']], [true, en['signin.emailMe']]] as const) {
      show(<LoginPage />, null, 'en', [[INFO, { ...info, passwordsOff }]]);
      const names = screen.getAllByRole('button').map((b) => b.textContent);
      expect(names.indexOf(en['phone.signIn'])).toBe(names.indexOf(main) + 1);
      cleanup();
    }
  });

  it.each([['en', en], ['tr', tr]] as const)('says why a phone that scanned a code signs in first, and only then (U2, %s)', (locale, m) => {
    for (const passwordsOff of [false, true]) {
      search.now = { next: '/approve-screen' };
      show(<LoginPage />, null, locale, [[INFO, { ...info, passwordsOff }]]);
      expect(screen.getByTestId('signin-for-screen').textContent).toBe(m['phone.signInFirst']);
      cleanup();
      search.now = { next: '/teacher' };
      show(<LoginPage />, null, locale, [[INFO, { ...info, passwordsOff }]]);
      expect(screen.queryByTestId('signin-for-screen')).toBeNull();
      cleanup();
    }
  });

  it('switched off while the code was on show: no new code is offered, and Back shows no button for it (U9)', async () => {
    vi.useFakeTimers();
    server({ [START]: { body: STARTED }, [COLLECT]: refused('NOT_FOUND', undefined, {}, 404), [CANCEL]: { body: { ok: true } } });
    show(<LoginPage />);
    fireEvent.click(button(en['phone.signIn']));
    await tick(0);
    await tick(PHONE_POLL_MS);
    expect(screen.getByText(en['phone.off'])).toBeTruthy();
    expect(screen.queryByRole('button', { name: en['phone.newCode'] })).toBeNull();
    expect(document.activeElement).toBe(screen.getByTestId('phone-signin-over'));
    fireEvent.click(button(en['common.back']));
    await tick(0);
    expect(button(en['auth.signIn'])).toBeTruthy();
    expect(screen.queryByRole('button', { name: en['phone.signIn'] })).toBeNull();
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

  it('says that the connection is lost, and that it is back (U3)', async () => {
    server({ [START]: { body: STARTED }, [COLLECT]: ['lost', refused('INTERNAL', undefined, {}, 502), { body: { status: 'waiting' } }, refused('RATE_LIMITED', undefined, {}, 429)], [CANCEL]: { body: { ok: true } } });
    show(<PhoneSignInPanel onBack={() => {}} />);
    await tick(0);
    const said = [];
    for (let i = 0; i < 4; i++) {
      await tick(PHONE_POLL_MS);
      said.push(screen.getByRole('status').textContent);
    }
    // Asked too often is not a lost connection.
    expect(said).toEqual([en['phone.lost'], en['phone.lost'], en['phone.waiting'], en['phone.waiting']]);
    expect(screen.getByTestId('phone-code')).toBeTruthy();
  });

  it('a poll that never answers: says so after five seconds, asks again in time for a yes, and the code still runs out (U3)', async () => {
    const s = server({ [START]: { body: { ...STARTED, expiresInMs: 20_000 } }, [COLLECT]: 'silent', [CANCEL]: { body: { ok: true } }, [WHO]: SIGNED_OUT });
    show(<PhoneSignInPanel onBack={() => {}} />);
    await tick(0);
    await tick(PHONE_POLL_MS + PHONE_SILENT_MS);
    expect(screen.getByRole('status').textContent).toBe(en['phone.lost']);
    expect(s.to(COLLECT)).toHaveLength(1);
    await tick(PHONE_POLL_MS);
    expect(s.to(COLLECT)).toHaveLength(2);
    // The time between two questions is shorter than the ten seconds a yes waits.
    expect(PHONE_POLL_MS + PHONE_SILENT_MS).toBeLessThan(10_000);
    await tick(20_000 - 2 * PHONE_POLL_MS - PHONE_SILENT_MS - 1);
    expect(screen.getByTestId('phone-code')).toBeTruthy();
    await tick(1);
    expect(screen.getByText(en['phone.expired'])).toBeTruthy();
    expect(screen.queryByTestId('phone-code')).toBeNull();
    expect(s.to(CANCEL).map((c) => c.body)).toEqual([{ requestId: 'request-1' }]);
  });

  it('when the answer with the session got lost, it ends that session before it says that nobody was signed in', async () => {
    const s = server({ [START]: { body: STARTED }, [COLLECT]: ['lost', refused('UNAUTHENTICATED', 'PHONE_SIGN_IN_INVALID')], [CANCEL]: { body: { ok: true } }, [WHO]: SIGNED_OUT });
    show(<PhoneSignInPanel onBack={() => {}} />);
    await tick(0);
    await tick(2 * PHONE_POLL_MS);
    expect(screen.getByText(en['phone.expired'])).toBeTruthy();
    expect(s.to(CANCEL).map((c) => c.body)).toEqual([{ requestId: 'request-1' }]);
  });

  describe('the answer with the session arrived without its body: the browser is signed in and does not know it (N2)', () => {
    it.each([
      ['a cut answer, then the server no longer knows the code', 'cut', 120_000, 2 * PHONE_POLL_MS],
      ['a cut answer, then the code runs out', 'cut', 3_000, 3_000],
      ['no answer at all', 'lost', 120_000, 2 * PHONE_POLL_MS],
    ] as const)('%s: it asks who is signed in and goes on', async (_name, how, expiresInMs, after) => {
      const s = server({ [START]: { body: { ...STARTED, expiresInMs } }, [COLLECT]: [how, refused('UNAUTHENTICATED', 'PHONE_SIGN_IN_INVALID')], [CANCEL]: { body: { ok: true } }, [WHO]: { body: teacher } });
      show(<PhoneSignInPanel onBack={() => {}} />);
      await tick(0);
      await tick(after);
      expect(navigate).toHaveBeenCalledWith({ to: '/teacher' });
      expect(screen.queryByText(en['phone.expired'])).toBeNull();
      // Nothing is taken back, and nothing more is asked.
      await tick(10 * PHONE_POLL_MS);
      expect(s.to(CANCEL)).toEqual([]);
      expect(s.to(WHO)).toHaveLength(1);
    });

    it('a poll that is still on its way when the code runs out counts as unanswered', async () => {
      server({ [START]: { body: { ...STARTED, expiresInMs: 4_000 } }, [COLLECT]: 'silent', [CANCEL]: { body: { ok: true } }, [WHO]: { body: teacher } });
      show(<PhoneSignInPanel onBack={() => {}} />);
      await tick(0);
      await tick(4_000);
      expect(navigate).toHaveBeenCalledWith({ to: '/teacher' });
    });

    it('while nobody can be asked it does not say that nobody was signed in, and a new code asks first', async () => {
      const s = server({ [START]: { body: { ...STARTED, expiresInMs: 5_000 } }, [COLLECT]: 'lost', [CANCEL]: 'lost', [WHO]: ['lost', { body: teacher }] });
      show(<PhoneSignInPanel onBack={() => {}} />);
      await tick(0);
      await tick(5_000);
      expect(screen.queryByText(en['phone.expired'])).toBeNull();
      expect(screen.getByRole('alert').textContent).toBe(en['error.NETWORK']);
      expect(screen.queryByTestId('phone-code')).toBeNull();
      fireEvent.click(button(en['phone.newCode']));
      await tick(0);
      expect(navigate).toHaveBeenCalledWith({ to: '/teacher' });
      expect(s.to(START)).toHaveLength(1);
    });

    it('a new code after that first ends what nobody received, when nobody is signed in', async () => {
      const s = server({ [START]: { body: { ...STARTED, expiresInMs: 5_000 } }, [COLLECT]: 'lost', [CANCEL]: ['lost', { body: { ok: true } }], [WHO]: ['lost', SIGNED_OUT] });
      show(<PhoneSignInPanel onBack={() => {}} />);
      await tick(0);
      await tick(5_000);
      fireEvent.click(button(en['phone.newCode']));
      await tick(0);
      expect(screen.getByTestId('phone-code')).toBeTruthy();
      expect(s.calls.map((c) => c.path).filter((p) => p !== COLLECT)).toEqual([START, WHO, CANCEL, WHO, CANCEL, START]);
    });

    it('when every poll was answered, or the last one was, it asks nobody', async () => {
      const s = server({ [START]: { body: STARTED }, [COLLECT]: ['lost', { body: { status: 'waiting' } }, refused('UNAUTHENTICATED', 'PHONE_SIGN_IN_INVALID')], [CANCEL]: { body: { ok: true } } });
      show(<PhoneSignInPanel onBack={() => {}} />);
      await tick(0);
      await tick(3 * PHONE_POLL_MS);
      expect(screen.getByText(en['phone.expired'])).toBeTruthy();
      expect(s.to(WHO)).toEqual([]);
    });
  });

  it('a server that never gives a code ends in a message and a way to try again', async () => {
    server({ [START]: 'silent', [CANCEL]: { body: { ok: true } } });
    show(<PhoneSignInPanel onBack={() => {}} />);
    await tick(2 * PHONE_SILENT_MS);
    expect(screen.getByRole('alert').textContent).toBeTruthy();
    expect(button(en['phone.newCode'])).toBeTruthy();
  });

  it('the message follows a change of language (U7)', async () => {
    server({ [START]: { body: STARTED }, [COLLECT]: { body: { status: 'denied' } }, [CANCEL]: { body: { ok: true } } });
    const qc = new QueryClient();
    const card = (locale: Locale) => (
      <QueryClientProvider client={qc}>
        <I18nProvider locale={locale}>
          <PhoneSignInPanel onBack={() => {}} />
        </I18nProvider>
      </QueryClientProvider>
    );
    qc.setQueryData(ME_KEY, null);
    const { rerender } = render(card('en'));
    await tick(0);
    await tick(PHONE_POLL_MS);
    expect(screen.getByText(en['phone.denied'])).toBeTruthy();
    rerender(card('tr'));
    expect(screen.getByText(tr['phone.denied'])).toBeTruthy();
    expect(screen.queryByText(en['phone.denied'])).toBeNull();
  });

  it('runs out by itself after two minutes, never renews alone, and keeps trying through a lost connection', async () => {
    const s = server({ [START]: { body: STARTED }, [CANCEL]: { body: { ok: true } }, [WHO]: SIGNED_OUT }); // every poll fails like a lost connection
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
    expect(s.calls.map((c) => c.path)).toEqual([INSPECT]);
  });

  it.each([['en', en], ['tr', tr]] as const)('yes without the tick or the PIN is never grey: it says what is missing, goes there and sends nothing (U1, %s)', async (locale, m) => {
    const s = server({ [INSPECT]: { body: REQUEST } });
    page(teacher, locale);
    await screen.findByTestId('approve-ask');
    const yes = button(m['phone.yes']);
    expect(yes.disabled).toBe(false);
    fireEvent.click(yes);
    expect(screen.getByRole('alert').textContent).toBe(m['phone.tickFirst'].replace('{code}', 'K7M4'));
    const box = screen.getByRole('checkbox');
    expect(document.activeElement).toBe(box);
    fireEvent.click(box);
    expect(screen.queryByRole('alert')).toBeNull();
    fireEvent.click(yes);
    expect(screen.getByRole('alert').textContent).toBe(m['pin.enter']);
    expect(document.activeElement).toBe(screen.getByLabelText(new RegExp(`^${m['phone.pin']}`, 'u')));
    expect(s.calls.map((c) => c.path)).toEqual([INSPECT]);
  });

  it('yes needs the tick and the PIN, and sends the characters that were shown', async () => {
    keepScreenToken(`t=${TOKEN}`);
    const s = server({ [INSPECT]: { body: REQUEST }, [APPROVE]: { body: { ok: true } } });
    page();
    fireEvent.change(await screen.findByLabelText(PIN_FIELD), { target: { value: '48a29' } });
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

  it('while the answer is on its way it says so, keeps the focus and ignores a second press', async () => {
    const s = server({ [INSPECT]: { body: { ...REQUEST, proof: 'none' } }, [APPROVE]: 'silent' });
    page();
    fireEvent.click(await screen.findByRole('checkbox'));
    const yes = button(en['phone.yes']);
    yes.focus();
    fireEvent.click(yes);
    await waitFor(() => expect(screen.getByText(en['common.loading'])).toBeTruthy());
    expect(document.activeElement).toBe(yes);
    fireEvent.click(yes);
    fireEvent.click(button(en['phone.no']));
    expect(s.calls.map((c) => c.path)).toEqual([INSPECT, APPROVE]);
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
    server({ [INSPECT]: { body: REQUEST }, [APPROVE]: [refused('UNAUTHENTICATED', 'WRONG_PIN', { triesBeforePause: 2, attemptsBeforeSignOut: 7 }), refused('PIN_LOCKED_OUT', undefined, { retryAfterMs: 299_400 }, 429)] });
    page();
    const field = await screen.findByLabelText(PIN_FIELD);
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.change(field, { target: { value: '0000' } });
    fireEvent.click(button(en['phone.yes']));
    await screen.findByText(`${en['pin.wrong']} ${en['pin.triesLeft_other'].replace('{count}', '2')}`);
    expect((field as HTMLInputElement).value).toBe('');
    // U6: the focus is back in the field, and the text is an alert, so it is still read out.
    expect(document.activeElement).toBe(field);
    expect(screen.getByRole('alert').textContent).toContain(en['pin.wrong']);
    // With tries left before a pause there is no word of a sign-out, as on the lock screen.
    expect(screen.getByTestId('approve-ask').textContent).not.toContain('sign you out');
    fireEvent.change(field, { target: { value: '0000' } });
    fireEvent.click(button(en['phone.yes']));
    await screen.findByText(`${en['pin.lockedOut']} ${en['pin.tryAgainIn'].replace('{time}', '5:00')}`);
    expect(document.activeElement).toBe(field);
  });

  it.each([
    [299_400, '5:00'],
    [240_000, '4:00'],
    [239_001, '4:00'],
    [60_001, '1:01'],
    [59_999, '1:00'],
    [9_200, '0:10'],
  ])('a pause of %i ms reads %s, with the lock screen’s warning before the sign-out (U5)', async (retryAfterMs, time) => {
    server({ [INSPECT]: { body: REQUEST }, [APPROVE]: refused('PIN_LOCKED_OUT', undefined, { retryAfterMs, attemptsBeforeSignOut: 4 }, 429) });
    page();
    fireEvent.change(await screen.findByLabelText(PIN_FIELD), { target: { value: '0000' } });
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(button(en['phone.yes']));
    await screen.findByText(`${en['pin.lockedOut']} ${en['pin.tryAgainIn'].replace('{time}', time)}`);
    expect(screen.getByText(en['pin.signOutWarning_other'].replace('{count}', '4'))).toBeTruthy();
  });

  it('when the 15 minutes after a sign-in end while the page is open, it looks again and shows the PIN field (S4)', async () => {
    const s = server({ [INSPECT]: [{ body: { ...REQUEST, proof: 'none' } }, { body: REQUEST }], [APPROVE]: [refused('VALIDATION', 'PHONE_PIN_NEEDED', {}, 400), { body: { ok: true } }] });
    page();
    fireEvent.click(await screen.findByRole('checkbox'));
    expect(screen.queryByLabelText(PIN_FIELD)).toBeNull();
    fireEvent.click(button(en['phone.yes']));
    const field = await screen.findByLabelText(PIN_FIELD);
    expect(document.activeElement).toBe(field);
    expect(screen.getByRole('alert').textContent).toBe(en['phone.proofNow']);
    // The tick stays: the characters are the same.
    expect((screen.getByRole('checkbox') as HTMLInputElement).checked).toBe(true);
    fireEvent.change(field, { target: { value: '4829' } });
    fireEvent.click(button(en['phone.yes']));
    await screen.findByTestId('approve-done');
    expect(s.to(APPROVE).map((c) => c.body)).toEqual([{ token: TOKEN, code: 'K7M4' }, { token: TOKEN, code: 'K7M4', pin: '4829' }]);
  });

  it.each([['WRONG_PASSWORD', 'password', 'phone.password'], ['REAUTH_REQUIRED', 'signin', null]] as const)('the same without a PIN: %s leads to %s (S4)', async (why, proof, label) => {
    server({ [INSPECT]: [{ body: { ...REQUEST, proof: 'none' } }, { body: { ...REQUEST, proof } }], [APPROVE]: refused('UNAUTHENTICATED', why) });
    page();
    fireEvent.click(await screen.findByRole('checkbox'));
    fireEvent.click(button(en['phone.yes']));
    if (!label) return void (await screen.findByRole('button', { name: en['phone.signInAgainButton'] }));
    const field = await screen.findByLabelText(new RegExp(`^${en[label]}`, 'u'));
    expect(document.activeElement).toBe(field);
  });

  it('no connection while loading: says so and tries again (U8)', async () => {
    const s = server({ [INSPECT]: ['lost', { body: REQUEST }] });
    page();
    await screen.findByTestId('approve-stopped');
    fireEvent.click(button(en['phone.tryAgain']));
    await screen.findByTestId('approve-ask');
    expect(s.to(INSPECT)).toHaveLength(2);
    cleanup();
    // A code that is over cannot be loaded by trying again.
    server({ [INSPECT]: refused('UNAUTHENTICATED', 'PHONE_SIGN_IN_INVALID') });
    page();
    await screen.findByTestId('approve-stopped');
    expect(screen.queryByRole('button', { name: en['phone.tryAgain'] })).toBeNull();
  });

  it.each([['en', en], ['tr', tr]] as const)('when even the check of the session fails, the page says so in the app’s language and tries again (U8, %s)', async (locale, m) => {
    const { router } = await import('../../src/client/router.tsx');
    const route = (router.routesByPath as Record<string, { options: { errorComponent?: unknown } }>)['/approve-screen']!;
    expect(route.options.errorComponent).toBeTypeOf('function');
    const retry = vi.fn();
    show(<ApproveScreenError onRetry={retry} />, null, locale);
    expect(screen.getByRole('alert').textContent).toBe(m['phone.notOpened']);
    fireEvent.click(button(m['phone.tryAgain']));
    expect(retry).toHaveBeenCalledOnce();
  });

  /** The page after a yes, with the server's answers about what became of it. */
  async function afterYes(answers: Record<string, Answer | Answer[]>) {
    vi.useFakeTimers();
    const s = server({ [INSPECT]: { body: { ...REQUEST, proof: 'none' } }, [APPROVE]: { body: { ok: true } }, ...answers });
    page();
    await tick(0);
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(button(en['phone.yes']));
    await tick(0);
    return s;
  }
  const said = () => screen.getByTestId('approve-done').textContent!;

  it('after a yes it shows whether the screen has signed in, and signs it out on "Not my screen" (S1)', async () => {
    const s = await afterYes({ [OUTCOME]: [{ body: { outcome: 'waiting' } }, { body: { outcome: 'signed_in' } }], [UNDO]: ['lost', { body: { outcome: 'signed_out' } }] });
    expect(said()).toContain(en['phone.approved']);
    await tick(PHONE_POLL_MS);
    expect(said()).toContain(en['phone.approved']);
    await tick(PHONE_POLL_MS);
    expect(said()).toContain(en['phone.screenSignedIn']);
    await tick(60_000);
    expect(s.to(OUTCOME)).toHaveLength(2);
    // A try without a connection keeps the button.
    fireEvent.click(button(en['phone.undo']));
    await tick(0);
    expect(screen.getByRole('alert')).toBeTruthy();
    fireEvent.click(button(en['phone.undo']));
    await tick(0);
    expect(said()).toContain(en['phone.signedOut']);
    expect(said()).toContain(en['phone.undoneHint']);
    expect(screen.queryByRole('button', { name: en['phone.undo'] })).toBeNull();
    expect(document.activeElement).toBe(screen.getByTestId('approve-done'));
    expect(s.to(UNDO).map((c) => c.body)).toEqual([{ token: TOKEN }, { token: TOKEN }]);
  });

  it('S4: if the school switches phone sign-in off, undo points to the session list', async () => {
    await afterYes({ [OUTCOME]: { body: { outcome: 'signed_in' } }, [UNDO]: refused('NOT_FOUND', undefined, {}, 404) });
    await tick(PHONE_POLL_MS);
    fireEvent.click(button(en['phone.undo']));
    await tick(0);
    expect(said()).toContain(en['phone.undoLate']);
    expect(screen.getByRole('link', { name: en['phone.openProfile'] }).getAttribute('href')).toBe(LIST_LINK);
  });

  it('after a yes: taken back in time, a screen that never came, and a phone that cannot find out (S1)', async () => {
    await afterYes({ [OUTCOME]: { body: { outcome: 'waiting' } }, [UNDO]: { body: { outcome: 'not_signed_in' } } });
    fireEvent.click(button(en['phone.undo']));
    await tick(0);
    expect(said()).toContain(en['phone.refused']);
    cleanup();
    vi.useRealTimers();
    await afterYes({ [OUTCOME]: { body: { outcome: 'not_signed_in' } } });
    await tick(PHONE_POLL_MS);
    expect(said()).toContain(en['phone.notCollected']);
    expect(screen.queryByRole('button', { name: en['phone.undo'] })).toBeNull();
    cleanup();
    vi.useRealTimers();
    await afterYes({ [OUTCOME]: 'lost', [UNDO]: refused('UNAUTHENTICATED', 'PHONE_SIGN_IN_INVALID') });
    await tick(30_000);
    expect(said()).toContain(en['phone.outcomeUnknown']);
    fireEvent.click(button(en['phone.undo']));
    await tick(0);
    expect(screen.getByRole('alert').textContent).toBe(en['phone.undoLate']);
  });

  const LIST_LINK = '/teacher/profile#sessions-title';
  it('the phone is signed out while it waits for the screen: it says that the screen may still be signed in, and where to end it (N1)', async () => {
    await afterYes({ [OUTCOME]: [{ body: { outcome: 'waiting' } }, SIGNED_OUT] });
    await tick(2 * PHONE_POLL_MS);
    expect(screen.getByTestId('approve-left').textContent).toContain(en['phone.maybeSignedIn']);
    expect(screen.getByRole('link', { name: en['phone.openSessions'] }).getAttribute('href')).toBe(LIST_LINK);
    expect(document.activeElement).toBe(screen.getByTestId('approve-left'));
    expect(screenLeftOpen(teacher.id)).toBe(true);
  });

  it('the same when "Not my screen" finds the phone signed out, and when a yes without an answer does (N1)', async () => {
    await afterYes({ [OUTCOME]: { body: { outcome: 'signed_in' } }, [UNDO]: SIGNED_OUT });
    await tick(PHONE_POLL_MS);
    expect(screen.getByRole('link', { name: en['phone.openProfile'] }).getAttribute('href')).toBe(LIST_LINK);
    expect(screenLeftOpen()).toBe(false);
    fireEvent.click(button(en['phone.undo']));
    await tick(0);
    expect(screen.getByTestId('approve-left')).toBeTruthy();
    for (const lost of ['lost', 'cut'] as const) {
      cleanup();
      vi.useRealTimers();
      localStorage.clear();
      const s = await afterYes({ [APPROVE]: lost, [OUTCOME]: SIGNED_OUT });
      await tick(PHONE_POLL_MS);
      expect(s.to(APPROVE)).toHaveLength(1);
      expect(screen.getByTestId('approve-left')).toBeTruthy();
      expect(screenLeftOpen(teacher.id)).toBe(true);
    }
  });

  it('an answer that was cut off on the way counts as none: the phone asks again', async () => {
    await afterYes({ [OUTCOME]: ['cut', { body: { outcome: 'signed_in' } }] });
    await tick(PHONE_POLL_MS);
    expect(said()).toContain(en['phone.approved']);
    await tick(PHONE_POLL_MS);
    expect(said()).toContain(en['phone.screenSignedIn']);
  });

  it('a phone that was signed out before any yes was sent says nothing about a screen', async () => {
    await afterYes({ [APPROVE]: SIGNED_OUT });
    expect(screen.queryByTestId('approve-left')).toBeNull();
    expect(screenLeftOpen()).toBe(false);
  });

  it.each([['en', en], ['tr', tr]] as const)('the warning stays through the sign-in, and one press then opens the list (N1, %s)', (locale, m) => {
    markScreenLeftOpen(teacher.id);
    search.now = { next: '/approve-screen' };
    for (const passwordsOff of [false, true]) {
      show(<LoginPage />, null, locale, [[INFO, { ...info, passwordsOff }]]);
      expect(screen.getByTestId('signin-screen-left').textContent).toBe(`${m['phone.maybeSignedIn']}${m['phone.maybeSignInAgain']}`);
      expect(screen.queryByTestId('signin-for-screen')).toBeNull();
      cleanup();
    }
    // Somebody else who signs in on this phone is not told about it.
    page({ ...teacher, id: 'u-other' }, locale, null);
    expect(screen.getByTestId('approve-stopped')).toBeTruthy();
    cleanup();
    page(teacher, locale, null);
    expect(screen.getByTestId('approve-left').textContent).toContain(m['phone.maybeSignedIn']);
    const link = screen.getByRole('link', { name: m['phone.openSessions'] });
    expect(link.getAttribute('href')).toBe(LIST_LINK);
    // The texts name the places as the app does.
    for (const place of [m['profile.title'], m['sessions.title']]) expect(m['phone.maybeSignedIn']).toContain(place);
    fireEvent.click(link);
    expect(screenLeftOpen()).toBe(false);
  });

  it('a new code that is scanned meanwhile is asked about as usual; the warning is kept for 30 minutes and holds no secret', () => {
    vi.useFakeTimers();
    markScreenLeftOpen(teacher.id);
    expect(Object.keys(JSON.parse(localStorage.getItem('cc.screenLeftOpen')!) as object).sort()).toEqual(['at', 'userId']);
    keepScreenToken(`t=${TOKEN}`);
    search.now = { next: '/approve-screen' };
    show(<LoginPage />);
    expect(screen.getByTestId('signin-for-screen')).toBeTruthy();
    vi.advanceTimersByTime(30 * 60_000);
    expect(screenLeftOpen(teacher.id)).toBe(false);
    expect(localStorage.getItem('cc.screenLeftOpen')).toBeNull();
    localStorage.setItem('cc.screenLeftOpen', '{broken');
    expect(screenLeftOpen()).toBe(false);
  });

  it('A2: a lost yes is checked without repeating approval, even after the scan timer expires', async () => {
    const s = await afterYes({
      [INSPECT]: { body: { ...REQUEST, proof: 'none', expiresInMs: 200 } },
      [APPROVE]: 'silent',
      [OUTCOME]: { body: { outcome: 'signed_in' } },
    });
    await tick(200);
    expect(screen.queryByText(en['phone.gone'])).toBeNull();
    await tick(3 * PHONE_SILENT_MS);
    await tick(PHONE_POLL_MS);
    expect(said()).toContain(en['phone.screenSignedIn']);
    expect(s.to(APPROVE)).toHaveLength(1);
    expect(s.to(OUTCOME)).toHaveLength(1);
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
