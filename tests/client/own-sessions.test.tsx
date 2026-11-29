// @vitest-environment jsdom
/**
 * S39 (D-227): "Where you are signed in" in Profile (ACC-4, ACC-9). Each of the person's own sessions is
 * described coarsely and in the interface language, this device is marked and has no "Sign out", another
 * device has one, and "Sign out everywhere else" asks first and says that AI tool tokens stay. Fictional
 * data only.
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Locale } from '../../src/shared/i18n/index.ts';
import { en, tr } from '../messages.ts';

const calls: Array<{ path: string; input: Record<string, unknown> }> = [];
vi.mock('../../src/client/lib/api.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/client/lib/api.ts')>()),
  call: vi.fn(async (ep: { path: string }, input: Record<string, unknown>) => {
    calls.push({ path: ep.path, input });
    return ep.path.endsWith('end-others') ? { ended: 2 } : { ok: true };
  }),
}));

const { SessionsSection, OWN_SESSIONS } = await import('../../src/client/routes/Sessions.tsx');
const { I18nProvider } = await import('../../src/client/lib/i18n.tsx');

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 10, 30, 9, 0);
const MINE = {
  sessions: [
    { id: 's-here', current: true, browser: 'chrome', os: 'windows', method: 'passkey', createdAt: NOW - 2 * DAY, lastSeenAt: NOW },
    { id: 's-phone', current: false, browser: 'safari', os: 'ios', method: 'email_link', createdAt: NOW - 20 * DAY, lastSeenAt: NOW - 3 * DAY },
    { id: 's-old', current: false, browser: null, os: null, method: null, createdAt: NOW - 60 * DAY, lastSeenAt: NOW - 40 * DAY },
  ],
};
const ONLY_HERE = { sessions: [MINE.sessions[0]] };

function render1(data: unknown, locale: Locale = 'en') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity, enabled: false } } });
  qc.setQueryData(OWN_SESSIONS, data);
  return render(
    <QueryClientProvider client={qc}>
      <I18nProvider locale={locale}><SessionsSection /></I18nProvider>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  calls.length = 0;
});

describe('Profile: where you are signed in (S39, D-227)', () => {
  it('describes each session, marks this device and gives only the others a Sign out', () => {
    render1(MINE);
    const rows = screen.getAllByTestId('session-row');
    expect(rows).toHaveLength(3);
    expect(within(rows[0]!).getByText(/Chrome on Windows/u).textContent).toContain(en['sessions.thisDevice']);
    expect(within(rows[0]!).queryByRole('button')).toBeNull();
    expect(within(rows[0]!).getByText(/Signed in with a passkey/u)).toBeTruthy();
    expect(within(rows[1]!).getByText(/Safari on an iPhone or iPad/u)).toBeTruthy();
    expect(within(rows[1]!).getByText(/Signed in with an email link or code/u)).toBeTruthy();
    // A session from before devices were recorded.
    expect(within(rows[2]!).getByText(en['sessions.unknownDevice'])).toBeTruthy();
    expect(within(rows[2]!).getByText(new RegExp(en['sessions.unknownDeviceHint'], 'u'))).toBeTruthy();
    // The button names its device for a screen reader.
    expect(screen.getByRole('button', { name: 'Sign out Safari on an iPhone or iPad' })).toBeTruthy();
    // No address and no cookie value anywhere in the card.
    expect(screen.getByTestId('sessions').textContent).not.toMatch(/\d+\.\d+\.\d+\.\d+|s-phone|s-here/u);
  });

  it('signs one other device out with its id', async () => {
    render1(MINE);
    fireEvent.click(screen.getByRole('button', { name: 'Sign out Safari on an iPhone or iPad' }));
    await waitFor(() => expect(calls).toEqual([{ path: '/api/auth/sessions/:sessionId', input: { sessionId: 's-phone' } }]));
  });

  it('asks before "Sign out everywhere else" and says that AI tool tokens stay', async () => {
    render1(MINE);
    fireEvent.click(screen.getByRole('button', { name: en['sessions.signOutOthers'] }));
    expect(await screen.findByText(new RegExp('Personal tokens for AI tools are not affected', 'u'))).toBeTruthy();
    expect(calls).toEqual([]);
    const confirm = screen.getAllByRole('button', { name: en['sessions.signOutOthers'] }).at(-1)!;
    fireEvent.click(confirm);
    await waitFor(() => expect(calls).toEqual([{ path: '/api/auth/sessions/end-others', input: {} }]));
  });

  it('offers nothing to end when this is the only device', () => {
    render1(ONLY_HERE);
    expect(screen.getAllByTestId('session-row')).toHaveLength(1);
    expect(screen.getByText(en['sessions.onlyThis'])).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('speaks Turkish: names, methods and the buttons', () => {
    render1(MINE, 'tr');
    expect(screen.getByText(new RegExp(`Chrome \\(Windows\\) · ${tr['sessions.thisDevice']}`, 'u'))).toBeTruthy();
    expect(screen.getByText(/Giriş yöntemi: geçiş anahtarı/u)).toBeTruthy();
    expect(screen.getByRole('button', { name: tr['sessions.signOutOthers'] })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Safari (iPhone ya da iPad) oturumunu kapat' })).toBeTruthy();
  });
});
