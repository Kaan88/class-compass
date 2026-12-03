// @vitest-environment jsdom
/** ACC-2, LES-3 (S54, D-318): keep protected deep links through every sign-in. */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Auth from '../../src/shared/contracts/auth.ts';
import { I18nProvider } from '../../src/client/lib/i18n.tsx';
import { signOut } from '../../src/client/lib/session.ts';
import { rememberSignInNext, takeSignInNext } from '../../src/client/lib/signInNext.ts';
import { LoginPage } from '../../src/client/routes/Auth.tsx';
import { GoogleReturnPage, GoogleSignIn } from '../../src/client/routes/GoogleSignIn.tsx';
import { InvitePage, SignInLinkPage } from '../../src/client/routes/SignIn.tsx';
import { SsoReturnPage, SsoSignIn } from '../../src/client/routes/SsoSignIn.tsx';
import { safeNext } from '../../src/client/routes/guards.ts';
import { en } from '../messages.ts';

const TARGET = '/teacher/notifications?tab=settings#email';
const ADMIN_TARGET = '/admin/users';
const ME = { id: 'u-teacher', role: 'teacher', locale: 'en' };
const CHOICES = [{ ...ME, displayName: 'Ada Example' }];
const INFO = { passwordsOff: false, emailLinkEnabled: true, passkeysEnabled: false };
const KEY = 'cc-signin-next';

let search: { next?: string } | undefined;
const navigate = vi.hoisted(() => vi.fn(async () => {}));
vi.mock('@tanstack/react-router', async (original) => ({
  ...(await original<typeof import('@tanstack/react-router')>()),
  useNavigate: () => navigate,
  useSearch: () => search,
  Link: ({ children }: { children: ReactNode }) => children,
}));
vi.mock('../../src/client/lib/outbox-client.ts', () => ({ getOutbox: () => ({ resume: async () => {} }) }));
vi.mock('@simplewebauthn/browser', () => ({ startAuthentication: async () => ({ id: 'fictional-passkey' }) }));

function server(replies: Record<string, unknown>) {
  const fetch = vi.fn(async (path: string) => {
    if (!(path in replies)) throw new Error(`Unexpected request to ${path}`);
    return Response.json(replies[path]);
  });
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

function show(node: ReactNode, info = INFO) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  qc.setQueryData(['public', 'reset-available'], info);
  return render(<QueryClientProvider client={qc}><I18nProvider locale="en">{node}</I18nProvider></QueryClientProvider>);
}

function click(key: keyof typeof en) {
  fireEvent.click(screen.getByRole('button', { name: en[key] }));
}

function fill(key: keyof typeof en, value: string) {
  fireEvent.change(screen.getByLabelText(en[key]), { target: { value } });
}

async function expectReturn(href = TARGET) {
  await waitFor(() => expect(navigate).toHaveBeenCalledWith({ href }));
  expect(localStorage.getItem(KEY)).toBeNull();
}

beforeEach(() => {
  search = undefined;
  localStorage.clear();
  history.replaceState(null, '', '/');
  navigate.mockClear();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('safeNext and the return target lifetime', () => {
  it.each(['/', TARGET, '/teacher?fillIn=lesson-1', '/oauth/consent?request=example', '/teacher?title=T%C3%BCrk%C3%A7e'])('accepts %s with its query and fragment intact', (next) => {
    expect(safeNext(next)).toBe(next);
  });

  it.each([
    null, 3, 'teacher', 'https://example.org/teacher', '//example.org', '/\\example.org', '/teacher\\page',
    '/\texample.org', '/teacher\n', '/teacher%00', '/teacher%5cpage', '/%2fexample.org', '/teacher/%zz',
    '/teacher/../login', '/teacher/%2e%2E/LOGIN', '/LOGIN?next=/teacher', '/%6cogin/#hash',
    '/signin-link#token=fictional', '/signin-google?code=fictional', '/signin-sso', '/reset-password', '/invite', '/privacy',
  ])('rejects %j', (next) => {
    expect(safeNext(next)).toBeNull();
  });

  it('stores the path and expiry, then consumes it exactly once', () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(1000);
    rememberSignInNext(TARGET);
    expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual({ href: TARGET, expiresAt: 1000 + 30 * 60_000 });
    now.mockReturnValue(999 + 30 * 60_000);
    expect(takeSignInNext()).toBe(TARGET);
    expect(takeSignInNext()).toBeNull();
  });

  it('discards expired, malformed and unsafe records', () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(1000);
    rememberSignInNext(TARGET);
    now.mockReturnValue(1000 + 30 * 60_000);
    expect(takeSignInNext()).toBeNull();
    expect(localStorage.getItem(KEY)).toBeNull();
    for (const record of ['{', JSON.stringify({ href: '//example.org', expiresAt: Date.now() + 60_000 })]) {
      localStorage.setItem(KEY, record);
      expect(takeSignInNext()).toBeNull();
      expect(localStorage.getItem(KEY)).toBeNull();
    }
  });

  it('clears a previous target when starting without one or signing out', async () => {
    rememberSignInNext(TARGET);
    rememberSignInNext(undefined);
    expect(localStorage.getItem(KEY)).toBeNull();
    rememberSignInNext(TARGET);
    server({ [Auth.logout.path]: { ok: true } });
    await signOut(new QueryClient());
    expect(localStorage.getItem(KEY)).toBeNull();
  });
});

it.each([
  { name: 'password respects next', next: TARGET, me: ME, expected: { href: TARGET } },
  { name: 'password change has priority', next: TARGET, me: { ...ME, mustChangePassword: true }, expected: { to: '/change-password' } },
  { name: 'unsafe next falls back home', next: '//example.org', me: ME, expected: { to: '/teacher' } },
])('$name', async ({ next, me, expected }) => {
  search = { next };
  server({ [Auth.login.path]: me });
  show(<LoginPage />);
  fill('auth.login', 'teacher');
  fill('auth.password', 'fictional-password');
  click('auth.signIn');
  await waitFor(() => expect(navigate).toHaveBeenCalledWith(expected));
});

it.each([false, true])('passkey sign-in returns to next with chooser = %s', async (choose) => {
  vi.stubGlobal('PublicKeyCredential', function PublicKeyCredential() {});
  search = { next: TARGET };
  server({
    [Auth.startPasskeySignIn.path]: { options: {} },
    [Auth.finishPasskeySignIn.path]: choose ? { choose: CHOICES, otherAccounts: true } : ME,
    [Auth.choosePasskeyAccount.path]: ME,
  });
  show(<LoginPage />, { ...INFO, passwordsOff: true, passkeysEnabled: true });
  click('passkey.signIn');
  if (choose) fireEvent.click(await screen.findByRole('button', { name: 'Ada Example, Teacher' }));
  await expectReturn();
});

it('the passkey chooser remembers next when it sends a link for another account', async () => {
  vi.stubGlobal('PublicKeyCredential', function PublicKeyCredential() {});
  search = { next: TARGET };
  server({
    [Auth.startPasskeySignIn.path]: { options: {} },
    [Auth.finishPasskeySignIn.path]: { choose: CHOICES, otherAccounts: true },
    [Auth.choosePasskeyAccount.path]: { requestId: 'example-request' },
    [Auth.completeEmailLink.path]: ME,
  });
  const login = show(<LoginPage />, { ...INFO, passwordsOff: true, passkeysEnabled: true });
  click('passkey.signIn');
  fireEvent.click(await screen.findByTestId('account-choice-other'));
  await screen.findByLabelText(en['signin.code']);
  login.unmount();
  search = undefined;
  history.replaceState(null, '', '/signin-link#token=fictional');
  show(<SignInLinkPage />);
  click('auth.signIn');
  await expectReturn();
});

it.each([
  { method: 'link', choose: false, next: TARGET },
  { method: 'link', choose: true, next: TARGET },
  { method: 'code', choose: false, next: TARGET },
  { method: 'code', choose: true, next: TARGET },
  { method: 'code', choose: true, next: ADMIN_TARGET },
])('email $method returns from $next with chooser = $choose', async ({ method, choose, next }) => {
  search = { next };
  server({
    [Auth.requestEmailLink.path]: { requestId: 'example-request' },
    [Auth.completeEmailCode.path]: choose ? { choose: CHOICES } : ME,
    [Auth.completeEmailLink.path]: choose ? { choose: CHOICES } : ME,
    [Auth.chooseEmailAccount.path]: ME,
  });
  const login = show(<LoginPage />, { ...INFO, passwordsOff: true });
  click('signin.emailMe');
  fill('auth.email', 'teacher@example.org');
  click('signin.sendLink');
  await screen.findByLabelText(en['signin.code']);
  if (method === 'link') {
    login.unmount();
    search = undefined;
    history.replaceState(null, '', '/signin-link#token=fictional');
    show(<SignInLinkPage />);
  } else {
    fill('signin.code', '123456');
  }
  click('auth.signIn');
  if (choose) {
    const button = await screen.findByRole('button', { name: 'Ada Example, Teacher' });
    expect(navigate).not.toHaveBeenCalled();
    fireEvent.click(button);
  }
  if (next === ADMIN_TARGET) {
    await waitFor(() => expect(navigate).toHaveBeenCalledWith({ to: '/teacher' }));
    expect(localStorage.getItem(KEY)).toBeNull();
  } else await expectReturn();
});

describe.each([
  { name: 'Google', start: Auth.startGoogleSignIn, complete: Auth.completeGoogleSignIn, choose: Auth.chooseGoogleAccount, button: <GoogleSignIn />, Return: GoogleReturnPage },
  { name: 'SSO', start: Auth.startSsoSignIn, complete: Auth.completeSsoSignIn, choose: Auth.chooseSsoAccount, button: <SsoSignIn sso={{ name: 'Example', hasIcon: false }} />, Return: SsoReturnPage },
])('$name sign-in', ({ start, complete, choose, button, Return }) => {
  it.each([false, true])('returns to the saved target with chooser = %s', async (withChooser) => {
    search = { next: TARGET };
    const fetch = server({ [start.path]: { authorizeUrl: '#provider' }, [complete.path]: withChooser ? { choose: CHOICES } : ME, [choose.path]: ME });
    const login = show(button);
    fireEvent.click(screen.getByRole('button'));
    await waitFor(() => expect(window.location.hash).toBe('#provider'));
    expect(fetch.mock.calls[0]?.[0]).toBe(start.path);
    login.unmount();
    search = undefined;
    show(<Return state="fictional-state" code="fictional-code" denied={false} />);
    if (withChooser) fireEvent.click(await screen.findByRole('button', { name: 'Ada Example, Teacher' }));
    await expectReturn();
  });
});

it('a sign-in completed by accepting a password invite uses the pending return target', async () => {
  rememberSignInNext(TARGET);
  history.replaceState(null, '', '/invite#token=fictional');
  server({ [Auth.acceptInvite.path]: { status: 'signed_in', me: ME }, [Auth.inspectInvite.path]: { locale: 'en', login: 'teacher', displayName: 'Ada Example', passwordAllowed: true } });
  show(<InvitePage />);
  await screen.findByLabelText(en['password.new']);
  fill('password.new', 'fictional-password');
  fill('password.repeat', 'fictional-password');
  click('invite.accept');
  await expectReturn();
});
