/**
 * The Emails page (S56i, D-352; THM-14): every email Class Compass may send to this account, for teachers
 * (`/teacher/emails`) and administrators (`/admin/emails`). The optional ones have a switch, saved as soon as
 * it is switched (the daily email also its hour and the names switch); the ones that are always sent are listed
 * apart with the reason. A page of its own, linked from Profile, the notification settings and Admin →
 * Notifications, because Profile is one long page without tabs (D-352). An account without an address, or a
 * school without outgoing mail, gets an `OffHint` at the top with a link to where it is fixed (Profile; for an
 * administrator the guide's section on outgoing mail). Every query is `['sensitive', …]`.
 */
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { z } from 'zod';
import * as E from '../../shared/contracts/emails.ts';
import { EMAIL_KINDS, type OptionalEmailKind } from '../../shared/emails.ts';
import type { Locale } from '../../shared/i18n/index.ts';
import { call } from '../lib/api.ts';
import { useI18n } from '../lib/i18n.tsx';
import { useMe } from '../lib/session.ts';
import { useRun } from '../lib/useRun.ts';
import { Select, Toggle } from '../ui/Fields.tsx';
import { OffHint } from '../ui/OffHint.tsx';

export const EMAILS_KEY = ['sensitive', 'emails'] as const;
/** The admin guide's "Email (SMTP)" heading anchor in each language (`tests/client/emails-page.test.tsx` checks both). */
export const MAIL_HELP_ANCHOR: Readonly<Record<Locale, string>> = { en: 'email-smtp', tr: 'e-posta-smtp' };
const HOURS = Array.from({ length: 24 }, (_, h) => h);

export function EmailsPage() {
  const { t, locale } = useI18n();
  const me = useMe();
  const run = useRun();
  const q = useQuery({ queryKey: EMAILS_KEY, queryFn: () => call(E.getEmails, {}) });
  const save = (input: z.input<typeof E.setEmails.input>) =>
    void run(() => call(E.setEmails, input), { success: t('emails.saved'), invalidate: [EMAILS_KEY] });
  const v = q.data;
  const optional = v?.kinds.filter((k) => !k.required) ?? [];
  const required = v?.kinds.filter((k) => k.required) ?? [];
  return (
    <main className="cc-page cc-stack" data-testid="emails-page">
      <h1 className="cc-h1">{t('emails.title')}</h1>
      <p className="cc-muted">{t('emails.intro')}</p>
      {v && !v.emailReady ? (
        // Administrators get the guide's section on outgoing mail; a teacher has nothing to fix (the who-sentence
        // names the server's operator).
        <OffHint
          who="server"
          testId="emails-no-mail"
          action={
            me?.role === 'admin' ? (
              <Link to="/help" search={{ guide: 'admin', lang: locale }} hash={MAIL_HELP_ANCHOR[locale]}>
                {t('emails.mailHelp')}
              </Link>
            ) : null
          }
        >
          {t('emails.noMail')}
        </OffHint>
      ) : v && !v.hasEmail ? (
        <OffHint
          who="profile"
          testId="emails-no-address"
          action={
            me?.role === 'admin' ? (
              <Link to="/admin/profile">{t('emails.openProfile')}</Link>
            ) : (
              <Link to="/teacher/$page" params={{ page: 'profile' }}>
                {t('emails.openProfile')}
              </Link>
            )
          }
        >
          {t('emails.noAddress')}
        </OffHint>
      ) : null}
      {v ? (
        <>
          <section className="cc-card cc-stack" aria-labelledby="emails-optional" data-testid="emails-optional">
            <h2 className="cc-h2" id="emails-optional">{t('emails.optional.title')}</h2>
            {optional.map((k) => {
              const kind = k.kind as OptionalEmailKind;
              return (
                <div key={kind} className="cc-stack" data-testid={`email-kind-${kind}`}>
                  <Toggle
                    label={t(`emails.kind.${kind}`)}
                    description={t(`emails.kind.${kind}.hint`)}
                    isSelected={k.on}
                    onChange={(on) => save({ kinds: { [kind]: on } })}
                  />
                  {kind === 'digest' && v.digest ? (
                    <div className="cc-stack cc-emails__digest">
                      <Select
                        label={t('notifications.settings.hour')}
                        value={String(v.digest.hour)}
                        onChange={(h) => save({ digest: { hour: Number(h) } })}
                        disabled={!k.on}
                        items={HOURS.map((h) => ({ id: String(h), label: `${String(h).padStart(2, '0')}:00` }))}
                      />
                      <Toggle
                        label={t('notifications.settings.includeNames')}
                        description={t('notifications.settings.includeNamesHint')}
                        isSelected={v.digest.includeNames}
                        isDisabled={!k.on}
                        onChange={(includeNames) => save({ digest: { includeNames } })}
                      />
                    </div>
                  ) : null}
                  {k.on && k.categoryOff ? (
                    <p className="cc-muted" data-testid={`email-needs-${kind}`}>
                      {t('emails.needsCategory', { category: t(`notifications.category.${k.categoryOff}`) })}{' '}
                      {me?.role === 'teacher' && EMAIL_KINDS[kind].category === k.categoryOff ? (
                        <Link to="/teacher/$page" params={{ page: 'notifications' }} search={{ tab: 'settings' }}>
                          {t('emails.openNotificationSettings')}
                        </Link>
                      ) : null}
                    </p>
                  ) : null}
                </div>
              );
            })}
          </section>
          <section className="cc-card cc-stack" aria-labelledby="emails-required" data-testid="emails-required">
            <h2 className="cc-h2" id="emails-required">{t('emails.required.title')}</h2>
            <p className="cc-muted">{t('emails.required.hint')}</p>
            {/* A name and its reason as a term and its description (read apart, never as one run-on sentence). */}
            <dl className="cc-emails__always">
              {required.map((k) => (
                <div key={k.kind}>
                  <dt>{t(`emails.kind.${k.kind}`)}</dt>
                  <dd className="cc-muted">{t(`emails.kind.${k.kind}.hint`)}</dd>
                </div>
              ))}
            </dl>
          </section>
        </>
      ) : null}
    </main>
  );
}
