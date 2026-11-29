// @vitest-environment jsdom
/**
 * S44 (D-232): passkey autofill in the sign-in page's username and email fields (ACC-2). The browser's
 * credentials API is mocked: a conditional `navigator.credentials.get` that stays pending until the
 * person picks a passkey in the field's dropdown (resolved by the test) or the request is aborted.
 * Real passkeys cannot be exercised here or in e2e (127.0.0.1 has no passkeys); a person checks them
 * on the test site. Fictional data only.
 */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../../src/client/lib/i18n.tsx';
import { markClassroomDevice } from '../../src/client/lib/classroomDevice.ts';
import { AUTOFILL_REARM_MS, AUTOFILL_TOKENS } from '../../src/client/lib/passkeyAutofill.ts';
import { ME_KEY } from '../../src/client/lib/session.ts';
import { en } from '../messages.ts';

const navigate = vi.hoisted(() => vi.fn(() => Promise.resolve()));
vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tanstack/react-router')>()),
  useNavigate: () => navigate,
  useSearch: () => ({}),
  Link: ({ children }: { children: ReactNode }) => children,
}));

vi.mock('../../src/client/lib/outbox-client.ts', () => ({ getOutbox: () => ({ resume: () => Promise.resolve() }) }));

const ME = { id: 'u-t', displayName: 'Ayşe Öğretmen', role: 'teacher', locale: 'en' };

// The network: the two passkey sign-in endpoints answer from here.
const api = vi.hoisted(() => ({ calls: [] as Array<{ path: string; input: unknown }>, finish: undefined as undefined | ((input: unknown) => unknown) }));
vi.mock('../../src/client/lib/api.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/client/lib/api.ts')>();
  return {
    ...real,
    call: vi.fn(async (ep: { path: string }, input: unknown) => {
      api.calls.push({ path: ep.path, input });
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
        pending.push({ options, resolve });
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
const quiet = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 30));
  });

beforeEach(() => {
  localStorage.clear();
  history.replaceState(null, '', '/');
  api.calls = [];
  api.finish = undefined;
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
    expect((screen.getByLabelText(en['auth.email']) as HTMLInputElement).getAttribute('autocomplete')).toBe(AUTOFILL_TOKENS);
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
    await waitFor(() => expect(navigate).toHaveBeenCalled());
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
});
