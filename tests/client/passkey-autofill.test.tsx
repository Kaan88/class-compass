// @vitest-environment jsdom
/**
 * S44 (D-232): passkey autofill in the sign-in page's username and email fields (ACC-2). The browser's
 * credentials API is mocked: a conditional `navigator.credentials.get` that stays pending until the
 * person picks a passkey in the field's dropdown (resolved by the test) or the request is aborted.
 * Real passkeys cannot be exercised here or in e2e (127.0.0.1 has no passkeys); a person checks them
 * on the test site. Fictional data only.
 */
import { act, cleanup, configure, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../../src/client/lib/i18n.tsx';
import { markClassroomDevice } from '../../src/client/lib/classroomDevice.ts';
import { AUTOFILL_BACKOFF_MS, AUTOFILL_IDLE_MS, AUTOFILL_MAX_QUICK, AUTOFILL_REARM_MS, AUTOFILL_START_BACKOFF_MAX_MS, AUTOFILL_TOKENS, AUTOFILL_TOKENS_EMAIL, explicitSignIn, startBackoffMs } from '../../src/client/lib/passkeyAutofill.ts';
import { ME_KEY } from '../../src/client/lib/session.ts';
import { en } from '../messages.ts';

// The tests that run the one-second backoff at once catch setTimeout; waitFor's own default timeout is one second too.
configure({ asyncUtilTimeout: 3000 });

const navigate = vi.hoisted(() => vi.fn(() => Promise.resolve()));
let search: { next?: string };
vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tanstack/react-router')>()),
  useNavigate: () => navigate,
  useSearch: () => search,
  Link: ({ children }: { children: ReactNode }) => children,
}));

vi.mock('../../src/client/lib/outbox-client.ts', () => ({ getOutbox: () => ({ resume: () => Promise.resolve() }) }));

const ME = { id: 'u-t', displayName: 'Ayşe Öğretmen', role: 'teacher', locale: 'en' };

// The network: the two passkey sign-in endpoints answer from here.
const api = vi.hoisted(() => ({
  calls: [] as Array<{ path: string; input: unknown }>,
  finish: undefined as undefined | ((input: unknown) => unknown),
  /** Holds the next start request until the test lets it answer. */
  gate: undefined as undefined | Promise<void>,
  /** The next this many starts fail (a network blip, the server's limit). */
  startFails: 0,
}));
vi.mock('../../src/client/lib/api.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/client/lib/api.ts')>();
  return {
    ...real,
    call: vi.fn(async (ep: { path: string }, input: unknown) => {
      api.calls.push({ path: ep.path, input });
      if (ep.path === '/api/auth/passkeys/signin/start' && api.startFails > 0) {
        api.startFails--;
        throw new real.ApiError(429, 'RATE_LIMITED', 'Too many tries');
      }
      if (ep.path === '/api/auth/passkeys/signin/start') {
        const gate = api.gate;
        api.gate = undefined;
        await gate;
      }
      if (ep.path === '/api/auth/passkeys/signin/start') return { options: { challenge: 'Y2hhbGxlbmdl', rpId: 'demo.example', userVerification: 'required', allowCredentials: [] } };
      if (ep.path === '/api/auth/passkeys/signin/finish') return api.finish ? api.finish(input) : ME;
      throw new Error(`unexpected call ${ep.path}`);
    }),
  };
});

const { LoginPage } = await import('../../src/client/routes/Auth.tsx');
const { ApiError } = await import('../../src/client/lib/api.ts');

const INFO = ['public', 'reset-available'];
const info = { emailResetEnabled: true, emailLinkEnabled: true, passwordsOff: false, googleSignInEnabled: false, passkeysEnabled: true, sso: null, defaultLocale: 'en' };

function page(over: Record<string, unknown> = {}) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity, enabled: false } } });
  qc.setQueryData(ME_KEY, null);
  qc.setQueryData(INFO, { ...info, ...over });
  render(
    <QueryClientProvider client={qc}>
      <I18nProvider locale="en">
        <LoginPage />
      </I18nProvider>
    </QueryClientProvider>,
  );
  return qc;
}

interface Pending {
  options: any;
  resolve: (credential: unknown) => void;
  reject: (error: unknown) => void;
}
let pending: Pending[];
let get: ReturnType<typeof vi.fn>;
const buf = (...bytes: number[]) => new Uint8Array(bytes).buffer;
/** What the browser hands back when the person picks a passkey. */
const credential = () => ({
  id: 'cred-1',
  rawId: buf(1, 2, 3),
  type: 'public-key',
  response: { authenticatorData: buf(4), clientDataJSON: buf(5), signature: buf(6), userHandle: buf(7) },
  authenticatorAttachment: 'platform',
  getClientExtensionResults: () => ({}),
});
/** A browser that knows WebAuthn, and says whether it can fill a field with passkeys. */
function browser(conditional: boolean | 'missing') {
  pending = [];
  get = vi.fn(
    (options: { signal: AbortSignal }) =>
      new Promise((resolve, reject) => {
        pending.push({ options, resolve, reject });
        options.signal.addEventListener('abort', () => reject(options.signal.reason));
      }),
  );
  vi.stubGlobal('navigator', { ...navigator, credentials: { get } });
  const PublicKeyCredential = function PublicKeyCredential() {} as unknown as Record<string, unknown>;
  if (conditional !== 'missing') PublicKeyCredential.isConditionalMediationAvailable = () => Promise.resolve(conditional);
  vi.stubGlobal('PublicKeyCredential', PublicKeyCredential);
}
const starts = () => api.calls.filter((c) => c.path.endsWith('/signin/start')).length;
const finishes = () => api.calls.filter((c) => c.path.endsWith('/signin/finish'));
const username = () => screen.getByLabelText(en['auth.login']) as HTMLInputElement;
/** The warning under the field (a status, not an alert: nothing is broken). */
const notice = () => document.querySelector('.cc-alert');
const setVisibility = (state: 'visible' | 'hidden') => Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
/** Backoff waits run at once; the restart timers are caught so a test can fire them. */
const startBackoffs = new Set(Array.from({ length: 10 }, (_, i) => startBackoffMs(i + 1)));
function catchTimers() {
  const rearm: Array<() => void> = [];
  const real = globalThis.setTimeout;
  vi.spyOn(globalThis, 'setTimeout').mockImplementation(((fn: () => void, ms?: number, ...rest: unknown[]) => {
    if (ms === AUTOFILL_REARM_MS) {
      rearm.push(fn);
      return 0 as never;
    }
    return real(fn, ms === AUTOFILL_BACKOFF_MS || startBackoffs.has(ms ?? -1) ? 0 : ms, ...rest);
  }) as never);
  return rearm;
}
const notAllowed = () => Object.assign(new Error('The operation either timed out or was not allowed.'), { name: 'NotAllowedError' });
const quiet = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 30));
  });

beforeEach(() => {
  search = {};
  localStorage.clear();
  history.replaceState(null, '', '/');
  api.calls = [];
  api.finish = undefined;
  api.gate = undefined;
  api.startFails = 0;
  explicitSignIn.end();
  setVisibility('visible');
  navigate.mockClear();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('passkey autofill on the sign-in page (S44, D-232)', () => {
  it('marks the username field for passkeys, and the email field of the email-link form too, only where passkeys can work', () => {
    browser(true);
    expect(AUTOFILL_TOKENS).toBe('username webauthn');
    page();
    expect(username().getAttribute('autocomplete')).toBe(AUTOFILL_TOKENS);
    cleanup();
    page({ passkeysEnabled: false });
    expect(username().getAttribute('autocomplete')).toBe('username');
    expect(starts()).toBe(0);
    cleanup();

    page();
    fireEvent.click(screen.getByRole('button', { name: en['signin.emailMe'] }));
    expect((screen.getByLabelText(en['auth.email']) as HTMLInputElement).getAttribute('autocomplete')).toBe(AUTOFILL_TOKENS_EMAIL);
    expect(AUTOFILL_TOKENS_EMAIL).toBe('email webauthn');
    cleanup();
    page({ passkeysEnabled: false });
    fireEvent.click(screen.getByRole('button', { name: en['signin.emailMe'] }));
    expect((screen.getByLabelText(en['auth.email']) as HTMLInputElement).getAttribute('autocomplete')).toBe('email');
  });

  it('with passwords off, the email-link form arms passkey autofill', async () => {
    browser(true);
    page({ passwordsOff: true });
    fireEvent.click(screen.getByRole('button', { name: en['signin.emailMe'] }));
    await waitFor(() => expect(get).toHaveBeenCalledTimes(1));
    expect(pending[0]!.options.mediation).toBe('conditional');
  });

  it('asks the browser for a conditional passkey request without a username, and signs in when one is chosen', async () => {
    const next = '/teacher/notifications?tab=settings';
    search = { next };
    browser(true);
    const qc = page();
    await waitFor(() => expect(get).toHaveBeenCalledTimes(1));
    expect(starts()).toBe(1);
    const options = pending[0]!.options;
    expect(options.mediation).toBe('conditional');
    expect(options.publicKey.allowCredentials).toEqual([]);
    expect(options.publicKey.userVerification).toBe('required');
    expect(options.signal.aborted).toBe(false);
    expect(finishes()).toHaveLength(0);

    pending[0]!.resolve(credential());
    await waitFor(() => expect(finishes()).toHaveLength(1));
    expect((finishes()[0]!.input as { response: { id: string } }).response.id).toBe('cred-1');
    await waitFor(() => expect(navigate).toHaveBeenCalledWith({ href: next }));
    expect(qc.getQueryData(ME_KEY)).toEqual(ME);
    expect(notice()).toBeNull();
  });

  it('changes nothing where the browser cannot fill a field with passkeys', async () => {
    for (const conditional of [false, 'missing'] as const) {
      browser(conditional);
      page();
      await quiet();
      expect(get).not.toHaveBeenCalled();
      expect(starts()).toBe(0);
      expect(notice()).toBeNull();
      expect(screen.getByRole('button', { name: en['passkey.signIn'] })).toBeTruthy();
      cleanup();
    }
    // No WebAuthn at all (jsdom): the same, and no button.
    vi.unstubAllGlobals();
    page();
    await quiet();
    expect(starts()).toBe(0);
    expect(screen.queryByTestId('passkey-signin')).toBeNull();
  });

  it('stays away on a classroom display: its dropdown would list earlier users\' passkeys to the whole class', async () => {
    browser(true);
    markClassroomDevice();
    page();
    await quiet();
    expect(get).not.toHaveBeenCalled();
    expect(starts()).toBe(0);
    expect(screen.getByRole('button', { name: en['passkey.signIn'] })).toBeTruthy();
  });

  it('ends the request when the page leaves, and shows nothing for it', async () => {
    browser(true);
    page();
    await waitFor(() => expect(get).toHaveBeenCalledTimes(1));
    const { signal } = pending[0]!.options as { signal: AbortSignal };
    cleanup();
    expect(signal.aborted).toBe(true);
    await quiet();
    expect(finishes()).toHaveLength(0);
    expect(get).toHaveBeenCalledTimes(1);
  });

  it('gives way to the passkey button: its request replaces the conditional one, which ends without a message or a second request', async () => {
    browser(true);
    page();
    await waitFor(() => expect(get).toHaveBeenCalledTimes(1));
    const conditional = pending[0]!.options as { signal: AbortSignal };
    fireEvent.click(screen.getByRole('button', { name: en['passkey.signIn'] }));
    await waitFor(() => expect(get).toHaveBeenCalledTimes(2));
    expect(conditional.signal.aborted).toBe(true);
    // The button's own request is the ordinary modal one.
    expect(pending[1]!.options.mediation).toBeUndefined();
    await quiet();
    expect(get).toHaveBeenCalledTimes(2);
    expect(notice()).toBeNull();
    // ...and it signs in as before.
    pending[1]!.resolve(credential());
    await waitFor(() => expect(finishes()).toHaveLength(1));
    await waitFor(() => expect(navigate).toHaveBeenCalled());
  });

  it('starts again with a new challenge before the server\'s five minutes are over', async () => {
    const timers: Array<{ fn: () => void; ms: number }> = [];
    const real = globalThis.setTimeout;
    vi.spyOn(globalThis, 'setTimeout').mockImplementation(((fn: () => void, ms?: number, ...rest: unknown[]) => {
      if (ms === AUTOFILL_REARM_MS) {
        timers.push({ fn, ms });
        return 0 as never;
      }
      return real(fn, ms, ...rest);
    }) as never);
    expect(AUTOFILL_REARM_MS).toBeLessThan(5 * 60_000);
    browser(true);
    page();
    await waitFor(() => expect(get).toHaveBeenCalledTimes(1));
    expect(timers).toHaveLength(1);
    const first = pending[0]!.options as { signal: AbortSignal };
    // Four minutes pass: the request ends and a new one starts with a new challenge from the server.
    act(() => timers[0]!.fn());
    expect(first.signal.aborted).toBe(true);
    await waitFor(() => expect(get).toHaveBeenCalledTimes(2));
    expect(starts()).toBe(2);
    expect(pending[1]!.options.mediation).toBe('conditional');
    expect(notice()).toBeNull();
  });

  it('tells the person when the server refuses the passkey, and keeps listening', async () => {
    browser(true);
    api.finish = () => {
      throw new ApiError(401, 'UNAUTHENTICATED', 'The passkey sign-in did not work', { reason: 'PASSKEY_SIGNIN_FAILED' });
    };
    page();
    await waitFor(() => expect(get).toHaveBeenCalledTimes(1));
    pending[0]!.resolve(credential());
    await waitFor(() => expect(notice()).not.toBeNull());
    expect(notice()!.textContent).toBe(en['error.PASSKEY_SIGNIN_FAILED']);
    expect(navigate).not.toHaveBeenCalled();
    // A new request is waiting, with a new challenge.
    await waitFor(() => expect(get).toHaveBeenCalledTimes(2));
    expect(starts()).toBe(2);
  });
  it('starts again, quietly, after the person cancels the fingerprint prompt, but not in a tight loop (S44 review)', async () => {
    catchTimers();
    browser(true);
    page();
    await waitFor(() => expect(get).toHaveBeenCalledTimes(1));
    pending[0]!.reject(notAllowed());
    await waitFor(() => expect(get).toHaveBeenCalledTimes(2));
    expect(pending[1]!.options.mediation).toBe('conditional');
    expect(notice()).toBeNull();
    // A browser that refuses at once, again and again: a few tries, then it stops until the page is reloaded.
    for (let i = 1; i < AUTOFILL_MAX_QUICK; i++) {
      await waitFor(() => expect(pending.length).toBeGreaterThan(i));
      pending[i]!.reject(notAllowed());
    }
    await quiet();
    expect(get).toHaveBeenCalledTimes(AUTOFILL_MAX_QUICK);
    expect(notice()).toBeNull();
  });

  it('asks only while the tab is shown: a tab opened in the background starts when it is shown', async () => {
    browser(true);
    setVisibility('hidden');
    page();
    await quiet();
    expect(starts()).toBe(0);
    expect(get).not.toHaveBeenCalled();
    setVisibility('visible');
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await waitFor(() => expect(get).toHaveBeenCalledTimes(1));
    expect(starts()).toBe(1);
  });

  it('replaces a request that is four minutes old when the tab is shown again, gets the focus or comes back from the page cache, and not before', async () => {
    browser(true);
    page();
    await waitFor(() => expect(get).toHaveBeenCalledTimes(1));
    const first = pending[0]!.options as { signal: AbortSignal };
    // Soon after: nothing to do.
    act(() => {
      window.dispatchEvent(new Event('focus'));
    });
    expect(first.signal.aborted).toBe(false);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + AUTOFILL_REARM_MS + 1000);
    // Hidden does not count.
    setVisibility('hidden');
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(first.signal.aborted).toBe(false);
    setVisibility('visible');
    act(() => {
      window.dispatchEvent(new Event('pageshow'));
    });
    expect(first.signal.aborted).toBe(true);
    vi.useRealTimers();
    await waitFor(() => expect(get).toHaveBeenCalledTimes(2));
    expect(starts()).toBe(2);
    expect(notice()).toBeNull();
  });

  it('the timer does not restart a request while the tab is hidden or the device may be asking for a fingerprint, nor on a page nobody has touched for an hour', async () => {
    const timers = catchTimers();
    browser(true);
    page();
    await waitFor(() => expect(get).toHaveBeenCalledTimes(1));
    const first = pending[0]!.options as { signal: AbortSignal };
    setVisibility('hidden');
    act(() => timers[0]!());
    expect(first.signal.aborted).toBe(false);
    setVisibility('visible');
    const focus = vi.spyOn(document, 'hasFocus').mockReturnValue(false);
    act(() => timers[0]!());
    expect(first.signal.aborted).toBe(false);
    focus.mockReturnValue(true);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + AUTOFILL_IDLE_MS + 1000);
    act(() => timers[0]!());
    expect(first.signal.aborted).toBe(false);
    expect(get).toHaveBeenCalledTimes(1);
    // The focus coming back is somebody there: the old request is replaced.
    act(() => {
      window.dispatchEvent(new Event('focus'));
    });
    vi.useRealTimers();
    expect(first.signal.aborted).toBe(true);
    await waitFor(() => expect(get).toHaveBeenCalledTimes(2));
  });

  it('the button wins a race with a start that is already on its way: autofill steps aside and the dialog of the button stays', async () => {
    browser(true);
    let open!: () => void;
    api.gate = new Promise<void>((resolve) => (open = resolve));
    page();
    await waitFor(() => expect(starts()).toBe(1));
    fireEvent.click(screen.getByRole('button', { name: en['passkey.signIn'] }));
    await quiet();
    // The button waits for the start that is on its way, so the two never answer in the wrong order.
    expect(starts()).toBe(1);
    expect(get).not.toHaveBeenCalled();
    open();
    await waitFor(() => expect(get).toHaveBeenCalledTimes(1));
    expect(starts()).toBe(2);
    expect(pending[0]!.options.mediation).toBeUndefined();
    await quiet();
    expect(get).toHaveBeenCalledTimes(1);
    expect((pending[0]!.options as { signal: AbortSignal }).signal.aborted).toBe(false);
    expect(notice()).toBeNull();
  });

  it('clears the warning when the next choice arrives, before the answer', async () => {
    browser(true);
    let n = 0;
    api.finish = () => {
      if (n++ === 0) throw new ApiError(401, 'UNAUTHENTICATED', 'The passkey sign-in did not work', { reason: 'PASSKEY_SIGNIN_FAILED' });
      return new Promise(() => undefined);
    };
    page();
    await waitFor(() => expect(get).toHaveBeenCalledTimes(1));
    pending[0]!.resolve(credential());
    await waitFor(() => expect(notice()).not.toBeNull());
    await waitFor(() => expect(get).toHaveBeenCalledTimes(2));
    pending[1]!.resolve(credential());
    await waitFor(() => expect(finishes()).toHaveLength(2));
    expect(notice()).toBeNull();
  });
  it('replaces a request when the tab is shown again after being hidden, however young it is (another tab may have replaced the challenge)', async () => {
    browser(true);
    page();
    await waitFor(() => expect(get).toHaveBeenCalledTimes(1));
    const first = pending[0]!.options as { signal: AbortSignal };
    setVisibility('hidden');
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(first.signal.aborted).toBe(false);
    setVisibility('visible');
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(first.signal.aborted).toBe(true);
    await waitFor(() => expect(get).toHaveBeenCalledTimes(2));
    expect(starts()).toBe(2);
    // Shown again without having been hidden: nothing to replace.
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await quiet();
    expect(get).toHaveBeenCalledTimes(2);
  });

  it('never restarts or cancels while the button runs: the one ceremony in the browser is the button\'s', async () => {
    const timers = catchTimers();
    browser(true);
    page();
    await waitFor(() => expect(get).toHaveBeenCalledTimes(1));
    const first = pending[0]!.options as { signal: AbortSignal };
    void explicitSignIn.begin();
    act(() => timers[0]!());
    expect(first.signal.aborted).toBe(false);
    cleanup();
    expect(first.signal.aborted).toBe(false);
    explicitSignIn.end();
  });

  it('goes on after the button is cancelled: the field gets its passkeys back', async () => {
    browser(true);
    page();
    await waitFor(() => expect(get).toHaveBeenCalledTimes(1));
    const conditional = pending[0]!.options as { signal: AbortSignal };
    fireEvent.click(screen.getByRole('button', { name: en['passkey.signIn'] }));
    await waitFor(() => expect(get).toHaveBeenCalledTimes(2));
    expect(conditional.signal.aborted).toBe(true);
    await quiet();
    expect(get).toHaveBeenCalledTimes(2);
    // The person closes the button's dialog.
    pending[1]!.reject(notAllowed());
    await waitFor(() => expect(get).toHaveBeenCalledTimes(3));
    expect(pending[2]!.options.mediation).toBe('conditional');
    expect(starts()).toBe(3);
    expect(explicitSignIn.running()).toBe(false);
  });

  it('asks again, with growing waits and no hard stop, when a start fails (a network outage, the limit)', async () => {
    catchTimers();
    browser(true);
    api.startFails = 2;
    page();
    await waitFor(() => expect(get).toHaveBeenCalledTimes(1));
    expect(starts()).toBe(3);
    expect(notice()).toBeNull();
    cleanup();
    api.calls = [];
    // A long outage: far more than the five quick refusals that stop autofill, and it still comes back when the network does.
    api.startFails = AUTOFILL_MAX_QUICK * 3;
    browser(true);
    page();
    await waitFor(() => expect(starts()).toBe(AUTOFILL_MAX_QUICK * 3 + 1));
    await waitFor(() => expect(get).toHaveBeenCalledTimes(1));
    expect(notice()).toBeNull();
  });

  it('the wait after a failed start grows to a cap', () => {
    expect([1, 2, 3, 4].map(startBackoffMs)).toEqual([AUTOFILL_BACKOFF_MS, 2 * AUTOFILL_BACKOFF_MS, 4 * AUTOFILL_BACKOFF_MS, 8 * AUTOFILL_BACKOFF_MS]);
    expect(startBackoffMs(50)).toBe(AUTOFILL_START_BACKOFF_MAX_MS);
  });

  it('a wait after a failed start ends at once when the network comes back (online) or the tab is shown, however long it was', async () => {
    browser(true);
    // The backoff timer never fires on its own here: only the event may end the wait.
    const real = globalThis.setTimeout;
    vi.spyOn(globalThis, 'setTimeout').mockImplementation(((fn: () => void, ms?: number, ...rest: unknown[]) => (ms === startBackoffMs(1) ? (0 as never) : real(fn, ms, ...rest))) as never);
    api.startFails = 1;
    page();
    await waitFor(() => expect(starts()).toBe(1));
    await quiet();
    expect(starts()).toBe(1);
    window.dispatchEvent(new Event('online'));
    await waitFor(() => expect(starts()).toBe(2));
    await waitFor(() => expect(get).toHaveBeenCalledTimes(1));
  });

  it('a page nobody has touched for an hour stops retrying a failed start (a forgotten tab does not ask the server for ever)', async () => {
    catchTimers();
    browser(true);
    const realNow = Date.now.bind(Date);
    let later = 0;
    vi.spyOn(Date, 'now').mockImplementation(() => realNow() + later);
    api.startFails = 100;
    page();
    later = AUTOFILL_IDLE_MS + 1000; // an hour passes before the first start answers
    await waitFor(() => expect(starts()).toBe(1));
    await quiet();
    expect(starts()).toBe(1);
  });

  it('a request that ran for a while before it was cancelled starts the count of quick failures again', async () => {
    catchTimers();
    browser(true);
    page();
    for (let i = 0; i < AUTOFILL_MAX_QUICK - 1; i++) {
      await waitFor(() => expect(pending.length).toBeGreaterThan(i));
      pending[i]!.reject(notAllowed());
    }
    const slow = AUTOFILL_MAX_QUICK - 1;
    await waitFor(() => expect(pending.length).toBe(slow + 1));
    // One more quick failure would be the fifth in a row: this one ran for ten seconds instead.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + 10_000);
    pending[slow]!.reject(notAllowed());
    await waitFor(() => expect(pending.length).toBe(slow + 2));
    vi.useRealTimers();
    // The slow one counted as the first failure of a new count: three more quick ones still do not stop it.
    for (let i = slow + 1; i < slow + AUTOFILL_MAX_QUICK - 1; i++) {
      await waitFor(() => expect(pending.length).toBeGreaterThan(i));
      pending[i]!.reject(notAllowed());
    }
    await waitFor(() => expect(pending.length).toBe(slow + AUTOFILL_MAX_QUICK));
    expect((pending[slow + AUTOFILL_MAX_QUICK - 1]!.options as { signal: AbortSignal }).signal.aborted).toBe(false);
  });

  it('does not arm a challenge whose start landed after the tab was hidden: it waits for the tab and asks again (S44 review)', async () => {
    browser(true);
    let open!: () => void;
    api.gate = new Promise<void>((resolve) => (open = resolve));
    page();
    await waitFor(() => expect(starts()).toBe(1));
    // The tab is hidden while the start is on its way (another tab may now hold the server's challenge).
    setVisibility('hidden');
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    open();
    await quiet();
    expect(get).not.toHaveBeenCalled();
    setVisibility('visible');
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await waitFor(() => expect(get).toHaveBeenCalledTimes(1));
    expect(starts()).toBe(2);

    // Hidden and shown again, both while the start is on its way: the stale challenge is still not armed.
    cleanup();
    api.calls = [];
    browser(true);
    api.gate = new Promise<void>((resolve) => (open = resolve));
    page();
    await waitFor(() => expect(starts()).toBe(1));
    setVisibility('hidden');
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    setVisibility('visible');
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    open();
    await waitFor(() => expect(get).toHaveBeenCalledTimes(1));
    expect(starts()).toBe(2);
  });

  it('a browser marked as a classroom display by another tab after this page started offers nothing and ends the request (S44 review)', async () => {
    browser(true);
    let open!: () => void;
    api.gate = new Promise<void>((resolve) => (open = resolve));
    page();
    await waitFor(() => expect(starts()).toBe(1));
    // The marker lands while the start is on its way: the browser request is never made.
    markClassroomDevice();
    open();
    await quiet();
    expect(get).not.toHaveBeenCalled();
    cleanup();

    // The marker lands while a request is waiting in the browser: it is cancelled and not started again.
    localStorage.clear();
    api.calls = [];
    browser(true);
    page();
    await waitFor(() => expect(get).toHaveBeenCalledTimes(1));
    const first = pending[0]!.options as { signal: AbortSignal };
    markClassroomDevice();
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: 'cc.classroomDevice', newValue: '1' }));
    });
    expect(first.signal.aborted).toBe(true);
    await quiet();
    expect(get).toHaveBeenCalledTimes(1);
    expect(starts()).toBe(1);
    expect(notice()).toBeNull();
  });

  it('an abort the browser did on its own is retried like any other end of the request, a few times, and then stops (S44 review)', async () => {
    catchTimers();
    browser(true);
    page();
    const browserAbort = () => Object.assign(new Error('The operation was aborted.'), { name: 'AbortError' });
    await waitFor(() => expect(get).toHaveBeenCalledTimes(1));
    pending[0]!.reject(browserAbort());
    await waitFor(() => expect(get).toHaveBeenCalledTimes(2));
    expect(pending[1]!.options.mediation).toBe('conditional');
    for (let i = 1; i < AUTOFILL_MAX_QUICK; i++) {
      await waitFor(() => expect(pending.length).toBeGreaterThan(i));
      pending[i]!.reject(browserAbort());
    }
    await quiet();
    expect(get).toHaveBeenCalledTimes(AUTOFILL_MAX_QUICK);
    expect(notice()).toBeNull();
  });

  it('a click, a key or the focus entering the page counts as somebody being there for the one-hour rule', async () => {
    const timers = catchTimers();
    browser(true);
    page();
    await waitFor(() => expect(get).toHaveBeenCalledTimes(1));
    const first = pending[0]!.options as { signal: AbortSignal };
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + AUTOFILL_IDLE_MS - 1000);
    act(() => {
      document.dispatchEvent(new Event('keydown'));
    });
    vi.setSystemTime(Date.now() + 2000);
    act(() => timers[0]!());
    vi.useRealTimers();
    expect(first.signal.aborted).toBe(true);
  });
});
