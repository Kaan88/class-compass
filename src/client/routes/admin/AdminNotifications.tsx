/**
 * Admin → Notifications (S40, D-228): what happened to accounts that an administrator should know.
 * Today: the sign-in address of an account changed (by the person in Profile, or by an administrator).
 * A line names the person and when, never the old or new address: the audit log has those, with who
 * did it. The administrator who made a change gets no line about it. Every query is `['sensitive', …]`.
 */
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import * as C from '../../../shared/contracts/notifications.ts';
import { formatDate, type MessageKey } from '../../../shared/i18n/index.ts';
import { call } from '../../lib/api.ts';
import { useI18n } from '../../lib/i18n.tsx';
import { useRun } from '../../lib/useRun.ts';
import { ADMIN_NOTIFICATIONS_KEY } from '../../modules/notifications/Bell.tsx';
import { Button, buttonClass } from '../../ui/Button.tsx';
import { EmptyState } from '../../ui/Feedback.tsx';
import { Select } from '../../ui/Fields.tsx';

const browserZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

export function AdminNotificationsPage() {
  const { t, locale } = useI18n();
  const run = useRun();
  const [unread, setUnread] = useState(false);
  const q = useQuery({ queryKey: [...ADMIN_NOTIFICATIONS_KEY, 'list', unread], queryFn: () => call(C.adminNotificationsList, { unread: unread ? '1' : undefined }) });
  const items = q.data?.items ?? [];
  const markRead = (body: { ids: string[] } | { all: true }) => run(() => call(C.markAdminNotificationsRead, body), { success: t('notifications.toast.read'), invalidate: [ADMIN_NOTIFICATIONS_KEY] });
  const opened = (id: string, read: boolean) => () => {
    if (!read) void markRead({ ids: [id] });
  };
  return (
    <main className="cc-page cc-stack" data-testid="admin-notifications-page">
      <h1 className="cc-h1">{t('notifications.title')}</h1>
      <p className="cc-muted">{t('notifications.admin.intro')}</p>
      <div className="cc-row cc-notifications__filters">
        <Select
          label={t('notifications.filter.show')}
          value={unread ? 'unread' : 'all'}
          onChange={(v) => setUnread(v === 'unread')}
          items={[
            { id: 'all', label: t('notifications.filter.all') },
            { id: 'unread', label: t('notifications.filter.unread') },
          ]}
        />
        {q.data?.unread ? (
          <Button variant="primary" onPress={() => void markRead({ all: true })}>
            {t('notifications.markAllRead')}
          </Button>
        ) : null}
      </div>
      {q.isSuccess && !items.length ? <EmptyState title={unread ? t('notifications.emptyFiltered') : t('notifications.empty')} body={unread ? undefined : t('notifications.admin.emptyBody')} /> : null}
      {items.length ? (
        <section className="cc-card cc-stack">
          <ul className="cc-notifications__list">
            {items.map((i) => (
              <li key={i.id} className="cc-notifications__item" data-read={i.read ? 'true' : 'false'} data-testid="admin-notification-item">
                <div className="cc-notifications__what">
                  {!i.read ? <span className="cc-notifications__new">{t('notifications.new')}</span> : null}
                  <strong>{i.person ? t(`notifications.adminItem.${i.category}` as MessageKey, { name: i.person.displayName }) : t('notifications.adminItem.unknown')}</strong>
                  {i.count > 1 ? <span className="cc-muted">{t('notifications.times', { count: i.count })}</span> : null}
                </div>
                <p className="cc-muted">{t('notifications.admin.emailChangedHint')}</p>
                <div className="cc-row cc-notifications__meta">
                  <span className="cc-muted">{formatDate(i.updatedAt, locale, browserZone(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>
                  <Link to="/admin/users" className={buttonClass('secondary', 'small')} onClick={opened(i.id, i.read)}>
                    {t('notifications.admin.openAccounts')}
                  </Link>
                  <Link to="/admin/audit" className={buttonClass('secondary', 'small')} onClick={opened(i.id, i.read)}>
                    {t('notifications.admin.openAudit')}
                  </Link>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {q.data?.truncated ? <p className="cc-muted">{t('notifications.truncated', { count: items.length })}</p> : null}
    </main>
  );
}
