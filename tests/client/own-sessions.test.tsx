// @vitest-environment jsdom
/**
 * S39 (D-227): "Where you are signed in" in Profile (ACC-4, ACC-9). Each of the person's own sessions is
 * described coarsely and in the interface language, this device is marked and has no "Sign out", another
 * device has one, and "Sign out everywhere else" asks first and says that AI tool tokens stay. Fictional
 * data only.
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Locale } from '../../src/shared/i18n/index.ts';
import { en, tr } from '../messages.ts';

const calls: Array<{ path: string; input: Record<string, unknown> }> = [];
let hold: Promise<void> | null = null;
let listFails = false;
vi.mock('../../src/client/lib/api.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/client/lib/api.ts')>()),
  call: vi.fn(async (ep: { path: string }, input: Record<string, unknown>) => {
    calls.push({ path: ep.path, input });
    if (listFails && ep.path === '/api/auth/sessions') throw new Error('The list could not be loaded');
    if (hold) await hold;
    return ep.path.endsWith('end-others') ? { ended: 2 } : { ok: true };
  }),
}));

const { SessionsSection, OWN_SESSIONS } = await import('../../src/client/routes/Sessions.tsx');
const { I18nProvider } = await import('../../src/client/lib/i18n.tsx');

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 10, 30, 9, 0);
const MINE = {
  sessions: [
    { id: 's-here', current: true, browser: 'chrome', os: 'windows', method: 'passkey', classroomScreen: false, createdAt: NOW - 2 * DAY, lastSeenAt: NOW },
    { id: 's-phone', current: false, browser: 'safari', os: 'ios', method: 'email_link', classroomScreen: false, createdAt: NOW - 20 * DAY, lastSeenAt: NOW - 3 * DAY },
    { id: 's-old', current: false, browser: null, os: null, method: null, classroomScreen: true, createdAt: NOW - 60 * DAY, lastSeenAt: NOW - 40 * DAY },
  ],
};
const ONLY_HERE = { sessions: [MINE.sessions[0]] };

let lastClient: QueryClient;
function render1(data: unknown, locale: Locale = 'en') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity, enabled: data !== undefined ? false : true } } });
  lastClient = qc;
  if (data !== undefined) qc.setQueryData(OWN_SESSIONS, data);
  return render(
    <QueryClientProvider client={qc}>
      <I18nProvider locale={locale}><SessionsSection /></I18nProvider>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  calls.length = 0;
  hold = null;
  listFails = false;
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
    expect(within(rows[2]!).getByText(new RegExp(en["sessions.unknownDevice"], "u"))).toBeTruthy();
    expect(within(rows[2]!).getByText(new RegExp(en['sessions.unknownDeviceHint'], 'u'))).toBeTruthy();
    // The button names its device for a screen reader.
    expect(screen.getByRole('button', { name: /^Sign out Safari on an iPhone or iPad, signed in .*2026/u })).toBeTruthy();
    // A classroom screen is tagged, so ending it is no surprise.
    expect(within(rows[2]!).getByText(new RegExp(en['sessions.classroomScreen'], 'u'))).toBeTruthy();
    expect(within(rows[1]!).queryByText(new RegExp(en['sessions.classroomScreen'], 'u'))).toBeNull();
    // No address and no cookie value anywhere in the card.
    expect(screen.getByTestId('sessions').textContent).not.toMatch(/\d+\.\d+\.\d+\.\d+|s-phone|s-here/u);
  });

  it('signs one other device out with its id', async () => {
    render1(MINE);
    fireEvent.click(screen.getByRole('button', { name: /^Sign out Safari on an iPhone or iPad, signed in .*2026/u }));
    await waitFor(() => expect(calls).toEqual([{ path: '/api/auth/sessions/:sessionId', input: { sessionId: 's-phone' } }]));
  });

  // FR2: the pressed button belongs to a row that goes away; the focus must not fall to the top of the page.
  it('after a device is signed out the focus is on the section heading, not lost with the row', async () => {
    render1(MINE);
    const press = screen.getByRole('button', { name: /^Sign out Safari on an iPhone or iPad, signed in .*2026/u });
    press.focus();
    fireEvent.click(press);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('heading', { name: en['sessions.title'] })));
  });

  it('asks before "Sign out everywhere else" and says that AI tool tokens stay', async () => {
    render1(MINE);
    fireEvent.click(screen.getByRole('button', { name: en['sessions.signOutOthers'] }));
    expect(await screen.findByText(new RegExp('Personal tokens for AI tools are not affected', 'u'))).toBeTruthy();
    expect(screen.getByText(en['sessions.signOutOthersClassroom'])).toBeTruthy();
    expect(calls).toEqual([]);
    const confirm = screen.getAllByRole('button', { name: en['sessions.signOutOthers'] }).at(-1)!;
    fireEvent.click(confirm);
    await waitFor(() => expect(calls).toEqual([{ path: '/api/auth/sessions/end-others', input: { currentSessionId: 's-here' } }]));
  });

  it('closes the confirmation when the list becomes a different session, and sends the id it was opened for (S39 review)', async () => {
    render1(MINE);
    fireEvent.click(screen.getByRole('button', { name: en['sessions.signOutOthers'] }));
    expect(await screen.findByText(en['sessions.signOutOthersClassroom'])).toBeTruthy();
    // Another account signed in in another tab: the next load of the list is for a different session.
    act(() => {
      lastClient.setQueryData(OWN_SESSIONS, { sessions: [{ ...MINE.sessions[0]!, id: 's-other-account' }, { ...MINE.sessions[1]!, id: 's-theirs' }] });
    });
    await waitFor(() => expect(screen.queryByText(en['sessions.signOutOthersClassroom'])).toBeNull());
    expect(calls).toEqual([]);
  });

  it('says "Device information unavailable" for a new session without a User-Agent, and the older-than-devices hint only for an old one (S39 review)', () => {
    render1({ sessions: [MINE.sessions[0], { id: 's-bare', current: false, browser: 'other', os: null, method: 'password', classroomScreen: false, createdAt: NOW - DAY, lastSeenAt: NOW - DAY }, MINE.sessions[2]] });
    const rows = screen.getAllByTestId('session-row');
    expect(within(rows[1]!).getByText(new RegExp(en['sessions.deviceUnavailable'], 'u'))).toBeTruthy();
    expect(within(rows[1]!).queryByText(new RegExp(en['sessions.unknownDeviceHint'], 'u'))).toBeNull();
    expect(within(rows[1]!).getByText(new RegExp(en['sessions.unknownDevice'], 'u'))).toBeTruthy();
    expect(within(rows[2]!).getByText(new RegExp(en['sessions.unknownDeviceHint'], 'u'))).toBeTruthy();
    expect(within(rows[2]!).queryByText(new RegExp(en['sessions.deviceUnavailable'], 'u'))).toBeNull();
  });

  it('disables a row Sign out while its call runs, so a second press cannot meet a 404', async () => {
    let release!: () => void;
    hold = new Promise<void>((r) => (release = r));
    render1(MINE);
    const name = /^Sign out Safari on an iPhone or iPad, signed in /u;
    fireEvent.click(screen.getByRole('button', { name }));
    await waitFor(() => expect((screen.getByRole('button', { name }) as HTMLButtonElement).disabled).toBe(true));
    fireEvent.click(screen.getByRole('button', { name }));
    release();
    await waitFor(() => expect((screen.getByRole('button', { name }) as HTMLButtonElement).disabled).toBe(false));
    expect(calls.filter((c) => c.path.includes(':sessionId'))).toHaveLength(1);
  });

  it('says so when the list cannot be loaded', async () => {
    listFails = true;
    render1(undefined);
    expect(await screen.findByRole('alert')).toBeTruthy();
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
    expect(screen.getByRole('button', { name: /^Oturumu kapat: Safari \(iPhone ya da iPad\), giriş .*2026/u })).toBeTruthy();
  });
});
