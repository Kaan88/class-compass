// @vitest-environment jsdom
/**
 * S40 (D-228): Admin → Notifications (ACC-2, ACC-9). A line names the account whose address changed
 * and when, never an address; marking read goes through the administrator's own endpoints. The same
 * text exists in Turkish. Fictional data only.
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { MouseEventHandler, ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearAllToasts, currentToasts } from '../../src/client/lib/toast.ts';
import type { AdminNotificationItem } from '../../src/shared/contracts/notifications.ts';
import type { Locale } from '../../src/shared/i18n/index.ts';
import { en, tr } from '../messages.ts';

const calls: Array<{ path: string; input: Record<string, unknown> }> = [];
const SCHOOL_ZONE = 'Pacific/Auckland';
let items: AdminNotificationItem[] = [];
let settings = { themeApprovalEmail: true, emailReady: true, hasEmail: true };
vi.mock('../../src/client/lib/api.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/client/lib/api.ts')>()),
  call: vi.fn(async (ep: { path: string; method: string }, input: Record<string, unknown>) => {
    calls.push({ path: ep.path, input });
    if (ep.path === '/api/admin/notification-settings') {
      if (ep.method === 'PUT') settings = { ...settings, themeApprovalEmail: input.themeApprovalEmail as boolean };
      return settings;
    }
    if (ep.path === '/api/admin/notifications') return { items, unread: items.filter((i) => !i.read).length, truncated: false, timezone: SCHOOL_ZONE };
    const ids = input.ids as string[] | undefined;
    items = items.map((i) => (input.all || ids?.includes(i.id) ? { ...i, read: true } : i));
    return { ok: true, unread: items.filter((i) => !i.read).length };
  }),
}));
vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tanstack/react-router')>()),
  Link: ({ to, search, onClick, onAuxClick, children }: { to: string; search?: Record<string, string>; onClick: MouseEventHandler<HTMLAnchorElement>; onAuxClick?: MouseEventHandler<HTMLAnchorElement>; children: ReactNode }) => (
    <a href={search && Object.keys(search).length ? `${to}?${new URLSearchParams(search).toString()}` : to} onClick={(event) => { event.preventDefault(); onClick(event); }} onAuxClick={onAuxClick}>{children}</a>
  ),
}));

const { AdminNotificationsPage } = await import('../../src/client/routes/admin/AdminNotifications.tsx');
const { I18nProvider } = await import('../../src/client/lib/i18n.tsx');

const item = (extra: Partial<AdminNotificationItem> = {}): AdminNotificationItem => ({
  id: 'n1',
  category: 'emailChanged',
  person: { id: 'u1', displayName: 'Deniz Öğretmen' },
  theme: null,
  localDate: '2026-11-09',
  detail: null,
  count: 1,
  createdAt: Date.UTC(2026, 10, 9, 7, 0, 0),
  updatedAt: Date.UTC(2026, 10, 9, 7, 0, 0),
  read: false,
  ...extra,
});

const wrap = (locale: Locale) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <I18nProvider locale={locale}>
      <AdminNotificationsPage />
    </I18nProvider>
  </QueryClientProvider>
);

afterEach(() => {
  cleanup();
  clearAllToasts();
  calls.length = 0;
  items = [];
  settings = { themeApprovalEmail: true, emailReady: true, hasEmail: true };
});

describe('Admin → Notifications (S40, D-228)', () => {
  it('names the account and the time, shows no address, and marks all as read', async () => {
    items = [item(), item({ id: 'n2', person: { id: 'u2', displayName: 'Mehmet Öğretmen' }, count: 2, read: true })];
    const { container } = render(wrap('en'));
    await screen.findByText(en['notifications.adminItem.emailChanged'].replace('{name}', 'Deniz Öğretmen'));
    expect(screen.getByText(en['notifications.adminItem.emailChanged'].replace('{name}', 'Mehmet Öğretmen'))).toBeTruthy();
    expect(screen.getByText(en['notifications.times'].replace('{count}', '2'))).toBeTruthy();
    expect(screen.getAllByText(en['notifications.admin.emailChangedHint'])).toHaveLength(2);
    expect(container.querySelectorAll('li[data-read]')).toHaveLength(2);
    expect(container.textContent).not.toMatch(/@/u);
    fireEvent.click(screen.getByRole('button', { name: en['notifications.markAllRead'] }));
    await waitFor(() => expect(currentToasts()).toMatchObject([{ message: en['notifications.toast.read'] }]));
    expect(calls).toContainEqual({ path: '/api/admin/notifications/read', input: { all: true } });
  });

  it('uses the category’s fallback, hint and links; following an unread row’s link marks it read silently', async () => {
    items = [item({ person: null, detail: { unlistedCount: 37 } })];
    render(wrap('en'));
    const row = within(await screen.findByTestId('admin-notification-item'));
    expect(row.getByText(en['notifications.adminItem.emailChangedUnknown'])).toBeTruthy();
    expect(row.getByText(en['notifications.admin.emailChangedHint'])).toBeTruthy();
    expect(row.queryByText(/unlistedCount|37/u)).toBeNull();
    const accounts = row.getByRole('link', { name: en['notifications.admin.openAccounts'] });
    const audit = row.getByRole('link', { name: en['notifications.admin.openAudit'] });
    expect(accounts.getAttribute('href')).toBe('/admin/users');
    expect(audit.getAttribute('href')).toBe('/admin/audit');
    fireEvent.click(accounts);
    await waitFor(() => expect(row.queryByText(en['notifications.new'])).toBeNull());
    expect(calls.filter((c) => c.path === '/api/admin/notifications/read')).toEqual([{ path: '/api/admin/notifications/read', input: { ids: ['n1'] } }]);
    fireEvent.click(audit);
    expect(calls.filter((c) => c.path === '/api/admin/notifications/read')).toHaveLength(1);
    expect(currentToasts()).toEqual([]);
  });

  it('a middle click on a row link marks the row read silently, once', async () => {
    items = [item()];
    render(wrap('en'));
    const row = within(await screen.findByTestId('admin-notification-item'));
    fireEvent(row.getByRole('link', { name: en['notifications.admin.openAudit'] }), new MouseEvent('auxclick', { bubbles: true, cancelable: true, button: 1 }));
    await waitFor(() => expect(row.queryByText(en['notifications.new'])).toBeNull());
    expect(calls.filter((c) => c.path === '/api/admin/notifications/read')).toEqual([{ path: '/api/admin/notifications/read', input: { ids: ['n1'] } }]);
    fireEvent(row.getByRole('link', { name: en['notifications.admin.openAccounts'] }), new MouseEvent('auxclick', { bubbles: true, cancelable: true, button: 1 }));
    expect(calls.filter((c) => c.path === '/api/admin/notifications/read')).toHaveLength(1);
    expect(currentToasts()).toEqual([]);
  });

  it('says so when nothing happened, and speaks Turkish', async () => {
    const { unmount } = render(wrap('en'));
    await screen.findByText(en['notifications.empty']);
    expect(screen.getByText(en['notifications.admin.emptyBody'])).toBeTruthy();
    // S56h review fix: the page also receives theme proposals, and its intro and empty text say so.
    expect(screen.getByText(en['notifications.admin.intro'])).toBeTruthy();
    for (const key of ['notifications.admin.intro', 'notifications.admin.emptyBody'] as const) {
      expect(en[key]).toMatch(/themes that wait for your approval/u);
      expect(tr[key]).toMatch(/onayınızı bekleyen tema/u);
    }
    unmount();
    items = [item()];
    render(wrap('tr'));
    await screen.findByText(tr['notifications.adminItem.emailChanged'].replace('{name}', 'Deniz Öğretmen'));
    expect(screen.getByText(tr['notifications.admin.emailChangedHint'])).toBeTruthy();
  });
});

describe('Admin sign-in summary (S43, D-231; ACC-2)', () => {
  it.each([['en', en], ['tr', tr]] as const)('shows the school-local window and counts in %s, not the repeat chip or account links', async (locale, messages) => {
    const fromAt = Date.UTC(2026, 10, 8, 11);
    const toAt = Date.UTC(2026, 10, 9, 11);
    items = [item({
      category: 'signInAlert', person: null, count: 8, localDate: '2026-11-09',
      updatedAt: toAt + 15 * 60_000, // this catch-up was posted at 00:15 on Nov 10, not on the report day
      detail: { password: 6, passwordLockout: 1, passkey: 1, fromAt, toAt, unlistedCount: 37 },
    })];
    render(wrap(locale));
    const row = within(await screen.findByTestId('admin-notification-item'));
    // NZDT (UTC+13) puts both boundaries at midnight, not 11:00 or the 00:15 posting time.
    const wallTime = (day: number) => new Intl.DateTimeFormat(locale === 'en' ? 'en-GB' : 'tr-TR', {
      timeZone: 'UTC', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
    }).format(Date.UTC(2026, 10, day));
    expect(row.getByText(messages['notifications.admin.reportingWindow'].replace('{from}', wallTime(9)).replace('{to}', wallTime(10)))).toBeTruthy();
    expect(row.getByText(messages['notifications.item.signInAlert'])).toBeTruthy();
    expect(row.getByText(messages['signInAlert.kind.password'].replace('{count}', '6'))).toBeTruthy();
    expect(row.getByText(messages['signInAlert.kind.passwordLockout'].replace('{count}', '1'))).toBeTruthy();
    expect(row.getByText(messages['signInAlert.kind.passkey'].replace('{count}', '1'))).toBeTruthy();
    expect(row.queryByText(/unlistedCount|37/u)).toBeNull();
    expect(row.queryByText(messages['notifications.times'].replace('{count}', '8'))).toBeNull();
    expect(row.queryByRole('link')).toBeNull();
    expect(row.getByRole('button', { name: messages['notifications.markRead'] }).classList.contains('cc-btn--md')).toBe(true);
  });

  it('marks only the selected summary read, then removes its individual action', async () => {
    items = [item({ category: 'signInAlert', person: null }), item({ id: 'n2' })];
    render(wrap('en'));
    const button = await screen.findByRole('button', { name: en['notifications.markRead'] });
    fireEvent.click(button);
    await waitFor(() => expect(screen.queryByRole('button', { name: en['notifications.markRead'] })).toBeNull());
    expect(calls.filter((c) => c.path === '/api/admin/notifications/read')).toEqual([{ path: '/api/admin/notifications/read', input: { ids: ['n1'] } }]);
    expect(screen.getAllByTestId('admin-notification-item').map((row) => row.getAttribute('data-read'))).toEqual(['true', 'false']);
  });
});

describe('A theme waits for approval (S56h, D-351; THM-13)', () => {
  const waiting = (extra: Partial<AdminNotificationItem> = {}) => item({
    category: 'themeApproval',
    person: { id: 'u3', displayName: 'Deniz Öğretmen' },
    theme: { key: 'teacher-autumn', name: { en: 'Autumn Leaves', tr: 'Sonbahar Yaprakları' }, status: 'draft' },
    ...extra,
  });

  it.each([['en', en], ['tr', tr]] as const)('names the teacher, the theme and its state in %s, and opens the draft (marking the row read)', async (locale, messages) => {
    items = [waiting()];
    render(wrap(locale));
    const row = within(await screen.findByTestId('admin-notification-item'));
    expect(row.getByText(messages['notifications.adminItem.themeApproval'].replace('{name}', 'Deniz Öğretmen'))).toBeTruthy();
    expect(row.getByText(messages['notifications.admin.themeName'].replace('{theme}', locale === 'en' ? 'Autumn Leaves' : 'Sonbahar Yaprakları'))).toBeTruthy();
    expect(row.getByText(messages['notifications.admin.themeState.draft'])).toBeTruthy();
    // The link is the row's action while the draft waits: no separate "mark read".
    expect(row.queryByRole('button', { name: messages['notifications.markRead'] })).toBeNull();
    const open = row.getByRole('link', { name: messages['notifications.admin.openDraft'] });
    expect(open.getAttribute('href')).toBe('/admin/themes?draft=teacher-autumn');
    fireEvent.click(open);
    await waitFor(() => expect(calls.filter((c) => c.path === '/api/admin/notifications/read')).toEqual([{ path: '/api/admin/notifications/read', input: { ids: ['n1'] } }]));
  });

  it('after the decision: enabled links to Themes; deleted says so with the key and offers only "mark read"', async () => {
    items = [
      waiting({ theme: { key: 'teacher-autumn', name: { en: 'Autumn Leaves', tr: 'Sonbahar Yaprakları' }, status: 'enabled' }, read: true }),
      waiting({ id: 'n2', person: null, theme: { key: 'old-draft', name: null, status: null } }),
    ];
    render(wrap('en'));
    const [enabled, gone] = (await screen.findAllByTestId('admin-notification-item')).map((r) => within(r));
    // The title never contradicts the state line under it: it says who proposed, not that it still waits.
    expect(enabled!.getByText(en['notifications.adminItem.themeApproval'].replace('{name}', 'Deniz Öğretmen'))).toBeTruthy();
    expect(enabled!.queryByText(/waits for/u)).toBeNull();
    expect(enabled!.getByText(en['notifications.admin.themeState.enabled'])).toBeTruthy();
    // The theme's name is plain text, not the italic snippet style used for a student's own words.
    expect(enabled!.getByTestId('admin-notification-theme').className).not.toContain('snippet');
    expect(enabled!.getByRole('link', { name: en['notifications.admin.openThemes'] }).getAttribute('href')).toBe('/admin/themes');
    expect(gone!.getByText(en['notifications.adminItem.themeApprovalUnknown'])).toBeTruthy();
    expect(gone!.getByText(en['notifications.admin.themeName'].replace('{theme}', 'old-draft'))).toBeTruthy();
    expect(gone!.getByText(en['notifications.admin.themeState.gone'])).toBeTruthy();
    expect(gone!.queryByRole('link')).toBeNull();
    expect(gone!.getByRole('button', { name: en['notifications.markRead'] })).toBeTruthy();
  });

  it('the email switch is on by default and saves when switched off; it explains a missing address', async () => {
    render(wrap('en'));
    const box = within(await screen.findByTestId('admin-notification-settings'));
    const toggle = box.getByRole('switch', { name: new RegExp(en['notifications.admin.settings.themeApprovalEmail'], 'u') });
    expect((toggle as HTMLInputElement).checked).toBe(true);
    expect(box.getByText(en['notifications.admin.settings.themeApprovalEmailHint'])).toBeTruthy();
    fireEvent.click(toggle);
    await waitFor(() => expect(calls).toContainEqual({ path: '/api/admin/notification-settings', input: { themeApprovalEmail: false } }));
    cleanup();
    settings = { themeApprovalEmail: true, emailReady: true, hasEmail: false };
    render(wrap('tr'));
    expect(await screen.findByText(tr['notifications.settings.noEmail'])).toBeTruthy();
    expect(screen.getByText(tr['notifications.admin.settings.themeApprovalEmail'])).toBeTruthy();
  });
});
