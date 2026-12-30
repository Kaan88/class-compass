// @vitest-environment jsdom
/**
 * The Emails page and the stop page (S56i, D-352; THM-14). The page lists every kind of the account's role:
 * the optional ones with a labelled switch that saves at once (the daily email with its hour and names switch),
 * the required ones apart with the reason and no switch; an `OffHint` when the account has no address or the
 * school no outgoing mail. The stop page changes nothing when it opens; only its button POSTs, without cookies.
 * EN and TR. Fictional data only.
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EmailsView } from '../../src/shared/contracts/emails.ts';
import type { Locale } from '../../src/shared/i18n/index.ts';

let view: EmailsView;
const calls: Array<{ method: string; path: string; input: Record<string, unknown> }> = [];
vi.mock('../../src/client/lib/api.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/client/lib/api.ts')>()),
  call: (ep: { path: string; method: string }, input: Record<string, unknown>) => {
    calls.push({ method: ep.method, path: ep.path, input });
    return Promise.resolve(view);
  },
}));
vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tanstack/react-router')>()),
  Link: ({ children, to, params, hash }: { children: ReactNode; to: string; params?: Record<string, string>; hash?: string }) => <a href={`${to.replace('$page', params?.page ?? '')}${hash ? `#${hash}` : ''}`}>{children}</a>,
}));

const { I18nProvider } = await import('../../src/client/lib/i18n.tsx');
const { ME_KEY } = await import('../../src/client/lib/session.ts');
const { EmailsPage, MAIL_HELP_ANCHOR } = await import('../../src/client/routes/Emails.tsx');
const { parseMarkdown } = await import('../../src/client/help/markdown.ts');
const ROOT = path.join(import.meta.dirname, '..', '..');
const { EmailStopPage, STOP_TOKEN_KEY } = await import('../../src/client/routes/EmailStop.tsx');
const { en } = await import('../../src/shared/i18n/areas/staff/en.ts');
const { tr } = await import('../../src/shared/i18n/areas/staff/tr.ts');

const kind = (k: string, on: boolean, required = false, categoryOff: string | null = null) => ({ kind: k, on, required, categoryOff }) as EmailsView['kinds'][number];
const teacherView = (): EmailsView => ({
  kinds: [kind('digest', false), kind('lessonAutoEnded', true), kind('themeDecided', true, false, 'themeDecided'), kind('signIn', true, true), kind('invite', true, true), kind('securityCode', true, true), kind('emailChange', true, true)],
  digest: { hour: 16, includeNames: false },
  hasEmail: true,
  emailReady: true,
});

function wrap(node: ReactNode, locale: Locale = 'en', role: 'teacher' | 'admin' = 'teacher') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  qc.setQueryData(ME_KEY, { id: 'u1', role, displayName: 'Mira Willow', classroomMode: false, pinUnlocked: true, locale });
  return render(
    <QueryClientProvider client={qc}>
      <I18nProvider locale={locale}>{node}</I18nProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  view = teacherView();
  calls.length = 0;
  history.replaceState(null, '', '/');
  sessionStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('the Emails page (S56i, D-352; THM-14)', () => {
  it.each([['en', en], ['tr', tr]] as const)('lists the choosable emails with switches and the ones always sent apart (%s)', async (locale, m) => {
    wrap(<EmailsPage />, locale);
    const optional = within(await screen.findByTestId('emails-optional'));
    expect(screen.getByRole('heading', { level: 1, name: m['emails.title'] })).toBeTruthy();
    expect((optional.getByRole('switch', { name: new RegExp(m['emails.kind.digest'], 'u') }) as HTMLInputElement).checked).toBe(false);
    expect((optional.getByRole('switch', { name: new RegExp(m['emails.kind.lessonAutoEnded'], 'u') }) as HTMLInputElement).checked).toBe(true);
    expect(optional.getByText(m['emails.kind.digest.hint'])).toBeTruthy();
    // The daily email's hour and names switch wait until it is on.
    expect((optional.getByRole('switch', { name: new RegExp(m['notifications.settings.includeNames'], 'u') }) as HTMLInputElement).disabled).toBe(true);
    // An email whose notification is off says so, with a way there.
    const needs = within(screen.getByTestId('email-needs-themeDecided'));
    expect(needs.getByText(new RegExp(m['emails.needsCategory'].split('“')[0]!, 'u'))).toBeTruthy();
    expect(needs.getByRole('link', { name: m['emails.openNotificationSettings'] }).getAttribute('href')).toBe('/teacher/notifications');
    const required = within(screen.getByTestId('emails-required'));
    expect(required.getByText(m['emails.required.hint'])).toBeTruthy();
    expect(required.getByText(m['emails.kind.signIn'])).toBeTruthy();
    expect(required.getByText(m['emails.kind.emailChange'])).toBeTruthy();
    expect(required.queryByRole('switch')).toBeNull();
    expect(screen.queryByTestId('emails-no-address')).toBeNull();
    expect(screen.queryByTestId('emails-no-mail')).toBeNull();
  });

  it('saves a switch, the hour and the names switch as soon as they change', async () => {
    view = { ...teacherView(), kinds: [kind('digest', true), ...teacherView().kinds.slice(1)] };
    wrap(<EmailsPage />);
    const optional = within(await screen.findByTestId('emails-optional'));
    fireEvent.click(optional.getByRole('switch', { name: new RegExp(en['emails.kind.lessonAutoEnded'], 'u') }));
    await waitFor(() => expect(calls).toContainEqual({ method: 'PUT', path: '/api/account/emails', input: { kinds: { lessonAutoEnded: false } } }));
    fireEvent.click(optional.getByRole('switch', { name: new RegExp(en['notifications.settings.includeNames'], 'u') }));
    await waitFor(() => expect(calls).toContainEqual({ method: 'PUT', path: '/api/account/emails', input: { digest: { includeNames: true } } }));
  });

  it('says when the account has no address (with a link to Profile) or the school sends no email', async () => {
    view = { ...teacherView(), hasEmail: false };
    wrap(<EmailsPage />, 'tr');
    const hint = await screen.findByTestId('emails-no-address');
    expect(hint.textContent).toContain(tr['emails.noAddress']);
    expect(hint.textContent).toContain(tr['offHint.who.profile']);
    // Whole sentences and a link with its own label after them (no bare punctuation around a link).
    expect(hint.textContent).toBe(`${tr['emails.noAddress']} ${tr['offHint.who.profile']} ${tr['emails.openProfile']}`);
    expect(within(hint).getByRole('link', { name: tr['emails.openProfile'] }).getAttribute('href')).toBe('/teacher/profile');
    cleanup();
    view = { ...teacherView(), hasEmail: false, emailReady: false };
    wrap(<EmailsPage />, 'en', 'admin');
    const off = await screen.findByTestId('emails-no-mail');
    expect(off.textContent).toBe(`${en['emails.noMail']} ${en['offHint.who.server']} ${en['emails.mailHelp']}`);
    // An administrator gets the admin guide's section on outgoing mail.
    expect(within(off).getByRole('link', { name: en['emails.mailHelp'] }).getAttribute('href')).toBe('/help#email-smtp');
    expect(screen.queryByTestId('emails-no-address')).toBeNull();
    cleanup();
    // A teacher has nothing to fix there: the sentence names the server's operator, no link.
    wrap(<EmailsPage />, 'en');
    expect(within(await screen.findByTestId('emails-no-mail')).queryByRole('link')).toBeNull();
  });

  it("links to the admin guide's outgoing mail heading in both languages", () => {
    for (const [locale, file] of [['en', 'docs/guides/en/admin.md'], ['tr', 'docs/guides/tr/admin.md']] as const) {
      const anchors = parseMarkdown(readFileSync(path.join(ROOT, file), 'utf8')).flatMap((b) => (b.kind === 'heading' ? [b.id] : []));
      expect(anchors, file).toContain(MAIL_HELP_ANCHOR[locale]);
    }
  });
});

describe('the stop page (S56i, D-352)', () => {
  it.each([['en', en], ['tr', tr]] as const)('changes nothing when it opens; its button POSTs without cookies (%s)', async (locale, m) => {
    const fetch = vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 }));
    vi.stubGlobal('fetch', fetch);
    // The token is in the fragment (never sent to the server when the link opens); the page takes it out of the address.
    history.replaceState(null, '', '/email-stop#t=0190f0f0-0000-7000-8000-000000000001.digest.signature');
    wrap(<EmailStopPage />, locale);
    await waitFor(() => expect(window.location.hash).toBe(''));
    expect(screen.getByRole('heading', { name: m['emailStop.title'] })).toBeTruthy();
    expect(screen.getByText(m['emailStop.kind'].replace('{kind}', m['emails.kind.digest']))).toBeTruthy();
    expect(fetch).not.toHaveBeenCalled();
    expect(calls).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: m['emailStop.button'] }));
    const done = await screen.findByTestId('email-stop-done');
    expect(screen.getByText(m['emailStop.doneBody'])).toBeTruthy();
    // The focus moves to the result: the pressed button is gone, so keyboard and screen reader users land on it.
    await waitFor(() => expect(document.activeElement).toBe(done));
    expect(fetch).toHaveBeenCalledWith('/api/email/stop?t=0190f0f0-0000-7000-8000-000000000001.digest.signature', expect.objectContaining({ method: 'POST', credentials: 'omit' }));
    expect(screen.getByRole('link', { name: m['emails.open'] }).getAttribute('href')).toBe('/emails');
  });

  const TOKEN_A = '0190f0f0-0000-7000-8000-000000000001.digest.signature';
  const TOKEN_B = '0190f0f0-0000-7000-8000-000000000001.lessonAutoEnded.signature';

  it.each([['en', en], ['tr', tr]] as const)('a page with no token, or one that names no kind, says the link is incomplete and has no button (%s)', async (locale, m) => {
    const fetch = vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 }));
    vi.stubGlobal('fetch', fetch);
    for (const address of ['/email-stop', '/email-stop#t=', '/email-stop#t=garbage']) {
      history.replaceState(null, '', address);
      wrap(<EmailStopPage />, locale);
      expect(screen.getByTestId('email-stop-incomplete').textContent).toBe(m['emailStop.incomplete']);
      expect(screen.queryByRole('button')).toBeNull();
      expect(screen.queryByText(m['emailStop.kind'].split('{kind}')[0]!.trim(), { exact: false })).toBeNull();
      cleanup();
    }
    expect(fetch).not.toHaveBeenCalled();
  });

  it('keeps the token for a reload of the same tab, out of the address bar', async () => {
    const fetch = vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 }));
    vi.stubGlobal('fetch', fetch);
    history.replaceState(null, '', `/email-stop#t=${TOKEN_A}`);
    wrap(<EmailStopPage />);
    await waitFor(() => expect(window.location.hash).toBe(''));
    cleanup();
    // A reload (or a restored tab) opens the address without the fragment: the page still knows the link.
    expect(window.location.pathname + window.location.hash).toBe('/email-stop');
    wrap(<EmailStopPage />);
    expect(screen.getByText(en['emailStop.kind'].replace('{kind}', en['emails.kind.digest']))).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: en['emailStop.button'] }));
    await screen.findByTestId('email-stop-done');
    expect(fetch).toHaveBeenCalledWith(`/api/email/stop?t=${TOKEN_A}`, expect.anything());
  });

  it('A4: a second link can be confirmed while the first request is still pending', async () => {
    const pending: Array<(response: Response) => void> = [];
    const fetch = vi.fn(() => new Promise<Response>((resolve) => pending.push(resolve)));
    vi.stubGlobal('fetch', fetch);
    window.history.replaceState(null, '', `/email-stop#t=${TOKEN_A}`);
    wrap(<EmailStopPage />);
    fireEvent.click(screen.getByRole('button', { name: en['emailStop.button'] }));
    window.history.replaceState(null, '', `/email-stop#t=${TOKEN_B}`);
    fireEvent(window, new HashChangeEvent('hashchange'));
    fireEvent.click(screen.getByRole('button', { name: en['emailStop.button'] }));
    expect(fetch).toHaveBeenCalledTimes(2);
    pending[0]!(new Response(null, { status: 200 }));
    await waitFor(() => expect(screen.getByTestId('email-stop-busy').textContent).toBe(en['emailStop.busy']));
    pending[1]!(new Response(null, { status: 200 }));
    expect(await screen.findByTestId('email-stop-done')).toBeTruthy();
  });

  it('a second link opened in the same tab replaces the first one (hashchange)', async () => {
    const fetch = vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 }));
    vi.stubGlobal('fetch', fetch);
    history.replaceState(null, '', `/email-stop#t=${TOKEN_A}`);
    wrap(<EmailStopPage />);
    await waitFor(() => expect(window.location.hash).toBe(''));
    fireEvent.click(screen.getByRole('button', { name: en['emailStop.button'] }));
    await screen.findByTestId('email-stop-done');
    // The second link: a same-document fragment navigation, no remount.
    history.replaceState(null, '', `/email-stop#t=${TOKEN_B}`);
    fireEvent(window, new HashChangeEvent('hashchange'));
    expect(await screen.findByText(en['emailStop.kind'].replace('{kind}', en['emails.kind.lessonAutoEnded']))).toBeTruthy();
    await waitFor(() => expect(window.location.hash).toBe(''));
    fireEvent.click(screen.getByRole('button', { name: en['emailStop.button'] }));
    await screen.findByTestId('email-stop-done');
    expect(fetch).toHaveBeenLastCalledWith(`/api/email/stop?t=${TOKEN_B}`, expect.anything());
    expect(sessionStorage.getItem(STOP_TOKEN_KEY)).toBe(TOKEN_B);
  });

  it.each([['en', en], ['tr', tr]] as const)('says the request runs, keeps the focus on the button and says when it failed (%s)', async (locale, m) => {
    let answer: (r: Response) => void = () => {};
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>((resolve) => (answer = resolve))));
    history.replaceState(null, '', `/email-stop#t=${TOKEN_A}`);
    wrap(<EmailStopPage />, locale);
    const button = screen.getByRole('button', { name: m['emailStop.button'] });
    expect(screen.getByRole('status').textContent).toBe('');
    button.focus();
    fireEvent.click(button);
    // A polite status line, and the button marked busy but still enabled, so the focus is not dropped.
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe(m['emailStop.busy']));
    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect(document.activeElement).toBe(button);
    answer(new Response('', { status: 429 }));
    expect(await screen.findByText(m['emailStop.failed'])).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe('');
    expect(button.getAttribute('aria-disabled')).toBeNull();
    expect(document.activeElement).toBe(button);
  });
});
