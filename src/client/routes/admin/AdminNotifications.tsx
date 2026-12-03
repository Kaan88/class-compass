/**
 * Admin → Notifications (S40, D-228): what happened to accounts that an administrator should know.
 * Address changes name the account, never the address; sign-in summaries show counts and a window (D-231).
 * A theme that waits for approval (S56h, D-351) names the theme, its state now and the teacher who proposed it,
 * with a link that opens the draft on Admin → Themes; below the list, the administrator's one email switch.
 * Every query is `['sensitive', …]`.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, type RegisteredRouter } from '@tanstack/react-router';
import { useState } from 'react';
import * as C from '../../../shared/contracts/notifications.ts';
import { formatDate, formatDay, pickText, type MessageKey } from '../../../shared/i18n/index.ts';
import type { AdminCategory } from '../../../shared/notifications.ts';
import { SIGN_IN_EVENT_KINDS, SIGN_IN_WINDOW_DATE_OPTIONS } from '../../../shared/signInAlerts.ts';
import { call } from '../../lib/api.ts';
import { useI18n } from '../../lib/i18n.tsx';
import { useRun } from '../../lib/useRun.ts';
import { ADMIN_NOTIFICATIONS_KEY } from '../../modules/notifications/Bell.tsx';
import { Button, buttonClass } from '../../ui/Button.tsx';
import { Alert, EmptyState } from '../../ui/Feedback.tsx';
import { Select, Toggle } from '../../ui/Fields.tsx';

const browserZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
type AdminRoutePath = Exclude<Extract<keyof RegisteredRouter['routesByPath'], `/admin/${string}`>, '/admin/'>;

interface AdminCategoryView {
  title: MessageKey;
  /** For categories about a person, use this when the account still exists; otherwise use `title`. */
  personTitle?: MessageKey;
  hint?: MessageKey;
  hideRepeatCount?: boolean;
  showReportingWindow?: boolean;
  links: readonly { to: AdminRoutePath; label: MessageKey }[];
  /** Display only these detail keys, in order, with their own translated count labels. */
  details?: readonly { key: string; label: MessageKey }[];
  /** S56h (D-351): the row is about a theme (`item.theme`): its name and state, and a link that opens the draft. */
  aboutTheme?: boolean;
}

const ADMIN_CATEGORY_VIEWS: Readonly<Record<AdminCategory, AdminCategoryView>> = {
  emailChanged: {
    title: 'notifications.adminItem.emailChangedUnknown',
    personTitle: 'notifications.adminItem.emailChanged',
    hint: 'notifications.admin.emailChangedHint',
    links: [
      { to: '/admin/users', label: 'notifications.admin.openAccounts' },
      { to: '/admin/audit', label: 'notifications.admin.openAudit' },
    ],
  },
  signInAlert: {
    title: 'notifications.item.signInAlert',
    hideRepeatCount: true,
    showReportingWindow: true,
    details: SIGN_IN_EVENT_KINDS.map((key) => ({ key, label: `signInAlert.kind.${key}` as const })),
    links: [],
  },
  themeApproval: {
    title: 'notifications.adminItem.themeApprovalUnknown',
    personTitle: 'notifications.adminItem.themeApproval',
    hideRepeatCount: true,
    aboutTheme: true,
    links: [],
  },
};

const SETTINGS_KEY = [...ADMIN_NOTIFICATIONS_KEY, 'settings'] as const;

/** S56h (D-351): "Email me when a theme waits for approval", saved as soon as it is switched. */
function AdminEmailSettings() {
  const { t } = useI18n();
  const run = useRun();
  const q = useQuery({ queryKey: SETTINGS_KEY, queryFn: () => call(C.getAdminNotificationSettings, {}) });
  if (!q.data) return null;
  const s = q.data;
  return (
    <section className="cc-card cc-stack" aria-labelledby="admin-notification-email" data-testid="admin-notification-settings">
      <h2 className="cc-h2" id="admin-notification-email">{t('notifications.admin.settings.title')}</h2>
      {!s.hasEmail ? <Alert kind="warning">{t('notifications.settings.noEmail')}</Alert> : !s.emailReady ? <Alert kind="warning">{t('notifications.settings.noMail')}</Alert> : null}
      <Toggle
        label={t('notifications.admin.settings.themeApprovalEmail')}
        description={t('notifications.admin.settings.themeApprovalEmailHint')}
        isSelected={s.themeApprovalEmail}
        onChange={(v) => void run(() => call(C.setAdminNotificationSettings, { themeApprovalEmail: v }), { success: t('notifications.toast.saved'), invalidate: [SETTINGS_KEY] })}
      />
    </section>
  );
}

export function AdminNotificationsPage() {
  const { t, locale } = useI18n();
  const qc = useQueryClient();
  const run = useRun();
  const [unread, setUnread] = useState(false);
  const q = useQuery({ queryKey: [...ADMIN_NOTIFICATIONS_KEY, 'list', unread], queryFn: () => call(C.adminNotificationsList, { unread: unread ? '1' : undefined }) });
  const items = q.data?.items ?? [];
  const markRead = (id?: string) => run(() => call(C.markAdminNotificationsRead, id === undefined ? { all: true } : { ids: [id] }), { success: t('notifications.toast.read'), invalidate: [ADMIN_NOTIFICATIONS_KEY] });
  const opened = async (item: C.AdminNotificationItem) => {
    if (item.read) return;
    try {
      await call(C.markAdminNotificationsRead, { ids: [item.id] });
      void qc.invalidateQueries({ queryKey: ADMIN_NOTIFICATIONS_KEY });
    } catch {
      // Following a link is still useful if the implicit read mark fails. Leave it unread.
    }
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
          <Button variant="primary" onPress={() => void markRead()}>
            {t('notifications.markAllRead')}
          </Button>
        ) : null}
      </div>
      {q.isSuccess && !items.length ? <EmptyState title={unread ? t('notifications.emptyFiltered') : t('notifications.empty')} body={unread ? undefined : t('notifications.admin.emptyBody')} /> : null}
      {items.length ? (
        <section className="cc-card cc-stack">
          <ul className="cc-notifications__list">
            {items.map((i) => {
              const view = ADMIN_CATEGORY_VIEWS[i.category];
              const { fromAt, toAt } = i.detail ?? {};
              const timezone = q.data?.timezone;
              const timeLabel = view.showReportingWindow
                ? timezone && fromAt !== undefined && toAt !== undefined
                  ? t('notifications.admin.reportingWindow', {
                      from: formatDate(fromAt, locale, timezone, SIGN_IN_WINDOW_DATE_OPTIONS),
                      to: formatDate(toAt, locale, timezone, SIGN_IN_WINDOW_DATE_OPTIONS),
                    })
                  : formatDay(i.localDate, locale)
                : formatDate(i.updatedAt, locale, browserZone(), SIGN_IN_WINDOW_DATE_OPTIONS);
              return (
                <li key={i.id} className="cc-notifications__item" data-read={i.read ? 'true' : 'false'} data-testid="admin-notification-item">
                  <div className="cc-notifications__what">
                    {!i.read ? <span className="cc-notifications__new">{t('notifications.new')}</span> : null}
                    <strong>{view.personTitle && i.person ? t(view.personTitle, { name: i.person.displayName }) : t(view.title)}</strong>
                    {!view.hideRepeatCount && i.count > 1 ? <span className="cc-muted">{t('notifications.times', { count: i.count })}</span> : null}
                  </div>
                  {view.hint ? <p className="cc-muted">{t(view.hint)}</p> : null}
                  {view.aboutTheme && i.theme ? (
                    <>
                      <p data-testid="admin-notification-theme">{t('notifications.admin.themeName', { theme: (i.theme.name && pickText(i.theme.name, locale)) || i.theme.key })}</p>
                      <p className="cc-muted">{t(`notifications.admin.themeState.${i.theme.status ?? 'gone'}`)}</p>
                    </>
                  ) : null}
                  {view.details?.map(({ key, label }) => {
                    const count = i.detail?.[key];
                    return count === undefined ? null : <p key={key} className="cc-muted">{t(label, { count })}</p>;
                  })}
                  <div className="cc-row cc-notifications__meta">
                    <span className="cc-muted">{timeLabel}</span>
                    {view.links.map(({ to, label }) => (
                      <Link key={to} to={to} className={buttonClass('secondary', 'small')} onClick={() => void opened(i)} onAuxClick={() => void opened(i)}>
                        {t(label)}
                      </Link>
                    ))}
                    {view.aboutTheme && i.theme?.status ? (
                      <Link
                        to="/admin/themes"
                        search={i.theme.status === 'draft' ? { draft: i.theme.key } : {}}
                        className={buttonClass('secondary', 'small')}
                        onClick={() => void opened(i)}
                        onAuxClick={() => void opened(i)}
                      >
                        {t(i.theme.status === 'draft' ? 'notifications.admin.openDraft' : 'notifications.admin.openThemes')}
                      </Link>
                    ) : null}
                    {!view.links.length && !i.read && !(view.aboutTheme && i.theme?.status) ? (
                      <Button variant="ghost" onPress={() => void markRead(i.id)}>{t('notifications.markRead')}</Button>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}
      {q.data?.truncated ? <p className="cc-muted">{t('notifications.truncated', { count: items.length })}</p> : null}
      <AdminEmailSettings />
    </main>
  );
}
