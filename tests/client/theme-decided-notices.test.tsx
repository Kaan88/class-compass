// @vitest-environment jsdom
/**
 * S56h (D-351; THM-13): the teacher's notifications page shows a decision about their own theme draft in
 * its own group "Your themes", with the theme's name and what was decided, and a button that opens Class
 * settings (approved: choose it for a class) or the Assistant (not approved: make a new one). The
 * settings tab has the decision email switch. English and Turkish. Fictional data only.
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { NotificationItem } from '../../src/shared/contracts/notifications.ts';
import { DEFAULT_NOTIFICATION_SETTINGS } from '../../src/shared/notifications.ts';
import type { Locale } from '../../src/shared/i18n/index.ts';
import { en, tr } from '../messages.ts';

const calls: Array<{ path: string; method: string; input: Record<string, unknown> }> = [];
const navigate = vi.fn(() => Promise.resolve());
let items: NotificationItem[] = [];
vi.mock('../../src/client/lib/api.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/client/lib/api.ts')>()),
  call: vi.fn(async (ep: { path: string; method: string }, input: Record<string, unknown>) => {
    calls.push({ path: ep.path, method: ep.method, input });
    if (ep.path === '/api/teacher/notifications') return { items, unread: items.filter((i) => !i.read).length, truncated: false };
    if (ep.path === '/api/teacher/notification-settings') return { ...DEFAULT_NOTIFICATION_SETTINGS, ...(ep.method === 'PUT' ? input : {}), emailReady: true, hasEmail: true };
    if (ep.path === '/api/teacher/notifications/read') return { ok: true, unread: 0 };
    return new Promise(() => undefined);
  }),
}));
vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tanstack/react-router')>()),
  useNavigate: () => navigate,
  Link: ({ to, params, children, onClick }: { to: string; params?: { page?: string }; children: ReactNode; onClick?: (e: { preventDefault: () => void }) => void }) => (
    <a href={params?.page ? to.replace('$page', params.page) : to} onClick={(e) => (onClick ? onClick(e) : e.preventDefault())}>
      {children}
    </a>
  ),
}));

const { NotificationsPage } = await import('../../src/client/modules/notifications/NotificationsPage.tsx');
const { I18nProvider } = await import('../../src/client/lib/i18n.tsx');

const decided = (decision: 'approved' | 'declined', extra: Partial<NotificationItem> = {}): NotificationItem => ({
  id: `n-${decision}`,
  category: 'themeDecided',
  student: null,
  context: null,
  entity: 'theme_decision',
  goalId: null,
  count: 1,
  students: null,
  localDate: '2026-11-09',
  createdAt: Date.UTC(2026, 10, 9, 7),
  updatedAt: Date.UTC(2026, 10, 9, 7),
  read: false,
  snippet: null,
  label: null,
  gone: false,
  fillIn: null,
  dueOn: null,
  theme: { key: 'teacher-autumn', name: { en: 'Autumn Leaves', tr: 'Sonbahar Yaprakları' }, decision },
  ...extra,
});

const wrap = (locale: Locale, tab?: 'settings', client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) => (
  <QueryClientProvider client={client}>
    <I18nProvider locale={locale}>
      <NotificationsPage search={tab ? { tab } : {}} />
    </I18nProvider>
  </QueryClientProvider>
);

afterEach(() => {
  cleanup();
  calls.length = 0;
  items = [];
});

describe('"Your themes" on the teacher notifications page (S56h, D-351)', () => {
  it.each([['en', en, 'Autumn Leaves'], ['tr', tr, 'Sonbahar Yaprakları']] as const)('an approved and a declined theme in %s, each with its own button', async (locale, messages, name) => {
    items = [decided('approved'), decided('declined', { read: true })];
    render(wrap(locale));
    const group = within(await screen.findByTestId('notification-themes'));
    expect(group.getByRole('heading', { name: messages['notifications.themesHeading'] })).toBeTruthy();
    expect(group.getByText(messages['notifications.item.themeDecided.approved'].replace('{theme}', name))).toBeTruthy();
    expect(group.getByText(messages['notifications.item.themeDecided.declined'].replace('{theme}', name))).toBeTruthy();
    expect(group.getByText(messages['notifications.themeDecided.approvedHint'])).toBeTruthy();
    expect(group.getByRole('link', { name: messages['notifications.themeDecided.choose'] }).getAttribute('href')).toBe('/teacher/classes');
    expect(group.getByRole('link', { name: messages['notifications.themeDecided.assistant'] }).getAttribute('href')).toBe('/teacher/ai-assistant');
    // Not a lesson notice.
    expect(screen.queryByTestId('notification-lessons')).toBeNull();
  });

  it('the settings tab keeps the category switch and links to the Emails page for the decision email (S56i, D-352)', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const emails = ['sensitive', 'emails'];
    qc.setQueryData(emails, {});
    render(wrap('en', 'settings', qc));
    const category = await screen.findByRole('switch', { name: new RegExp(en['notifications.category.themeDecided'], 'u') });
    expect(screen.queryByRole('switch', { name: /Email me/u })).toBeNull();
    const box = within(screen.getByTestId('notification-emails'));
    expect(box.getByRole('link', { name: en['emails.open'] }).getAttribute('href')).toBe('/teacher/emails');
    fireEvent.click(category);
    fireEvent.click(screen.getByRole('button', { name: en['notifications.settings.save'] }));
    // The categories only: the email switches and the digest stay as stored.
    await waitFor(() => expect(calls.some((c) => c.method === 'PUT' && Object.keys(c.input).join() === 'categories' && (c.input.categories as Record<string, boolean>).themeDecided === false)).toBe(true));
    await waitFor(() => expect(qc.getQueryState(emails)?.isInvalidated).toBe(true)); // A6
  });

  it('the Emails link is outside the form, and following it with unsaved category changes saves them first (S56i review)', async () => {
    calls.length = 0;
    navigate.mockClear();
    render(wrap('en', 'settings'));
    const category = await screen.findByRole('switch', { name: new RegExp(en['notifications.category.themeDecided'], 'u') });
    expect(screen.getByTestId('notification-emails').closest('form')).toBeNull();
    fireEvent.click(category);
    fireEvent.click(within(screen.getByTestId('notification-emails')).getByRole('link', { name: en['emails.open'] }));
    await waitFor(() => expect(navigate).toHaveBeenCalledWith({ to: '/teacher/$page', params: { page: 'emails' } }));
    const put = calls.find((c) => c.method === 'PUT' && c.path === '/api/teacher/notification-settings');
    expect((put?.input.categories as Record<string, boolean> | undefined)?.themeDecided).toBe(false);
  });
});
