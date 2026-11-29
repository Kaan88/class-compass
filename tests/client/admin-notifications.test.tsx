// @vitest-environment jsdom
/**
 * S40 (D-228): Admin → Notifications (ACC-2, ACC-9). A line names the account whose address changed
 * and when, never an address; marking read goes through the administrator's own endpoints. The same
 * text exists in Turkish. Fictional data only.
 */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AdminNotificationItem } from '../../src/shared/contracts/notifications.ts';
import type { Locale } from '../../src/shared/i18n/index.ts';
import { en, tr } from '../messages.ts';

const calls: Array<{ path: string; input: Record<string, unknown> }> = [];
let items: AdminNotificationItem[] = [];
vi.mock('../../src/client/lib/api.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/client/lib/api.ts')>()),
  call: vi.fn(async (ep: { path: string }, input: Record<string, unknown>) => {
    calls.push({ path: ep.path, input });
    if (ep.path === '/api/admin/notifications') return { items, unread: items.filter((i) => !i.read).length, truncated: false };
    return { ok: true, unread: 0 };
  }),
}));
vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tanstack/react-router')>()),
  Link: ({ children }: { children: ReactNode }) => children,
}));

const { AdminNotificationsPage } = await import('../../src/client/routes/admin/AdminNotifications.tsx');
const { I18nProvider } = await import('../../src/client/lib/i18n.tsx');

const item = (extra: Partial<AdminNotificationItem> = {}): AdminNotificationItem => ({
  id: 'n1',
  category: 'emailChanged',
  person: { id: 'u1', displayName: 'Deniz Öğretmen' },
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
  calls.length = 0;
  items = [];
});

describe('Admin → Notifications (S40, D-228)', () => {
  it('names the account and the time, shows no address, and marks all as read', async () => {
    items = [item(), item({ id: 'n2', person: { id: 'u2', displayName: 'Mehmet Öğretmen' }, count: 2, read: true })];
    const { container } = render(wrap('en'));
    await screen.findByText(en['notifications.adminItem.emailChanged'].replace('{name}', 'Deniz Öğretmen'));
    expect(screen.getByText(en['notifications.adminItem.emailChanged'].replace('{name}', 'Mehmet Öğretmen'))).toBeTruthy();
    expect(screen.getByText(en['notifications.times'].replace('{count}', '2'))).toBeTruthy();
    expect(container.textContent).not.toMatch(/@/u);
    fireEvent.click(screen.getByRole('button', { name: en['notifications.markAllRead'] }));
    await waitFor(() => expect(calls.some((c) => c.path === '/api/admin/notifications/read' && JSON.stringify(c.input) === '{"all":true}')).toBe(true));
  });

  it('says so when nothing happened, and speaks Turkish', async () => {
    const { unmount } = render(wrap('en'));
    await screen.findByText(en['notifications.empty']);
    unmount();
    items = [item()];
    render(wrap('tr'));
    await screen.findByText(tr['notifications.adminItem.emailChanged'].replace('{name}', 'Deniz Öğretmen'));
    expect(tr['notifications.admin.intro']).not.toBe(en['notifications.admin.intro']);
  });
});
