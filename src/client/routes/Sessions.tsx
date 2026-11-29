/**
 * "Where you are signed in" in Profile (S39, D-227), for teachers and administrators: the person's own
 * signed-in sessions, each described coarsely (browser and system, how they signed in, when, last used),
 * this device marked, with "Sign out" for another device and "Sign out everywhere else". Own sessions
 * only; no address and no cookie value is shown. Behind the PIN gate like the rest of Profile.
 */
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { z } from 'zod';
import * as Auth from '../../shared/contracts/auth.ts';
import { call } from '../lib/api.ts';
import { dateTimeFormat } from '../../shared/intl.ts';
import { errorText } from '../lib/errors.ts';
import { useI18n } from '../lib/i18n.tsx';
import { showToast } from '../lib/toast.ts';
import { Button } from '../ui/Button.tsx';
import { DialogActions, Modal } from '../ui/Dialog.tsx';
import { Alert } from '../ui/Feedback.tsx';

type OwnSession = z.infer<typeof Auth.OwnSession>;
export const OWN_SESSIONS = ['sensitive', 'account', 'sessions'];

export function SessionsSection() {
  const { t, locale } = useI18n();
  const qc = useQueryClient();
  const list = useQuery({ queryKey: OWN_SESSIONS, queryFn: () => call(Auth.listOwnSessions, {}) });
  const [confirmOthers, setConfirmOthers] = useState(false);
  const [busy, setBusy] = useState(false);
  // Sessions whose Sign out is under way: a second press would only meet a 404.
  const [ending, setEnding] = useState<ReadonlySet<string>>(new Set());
  const when = (ms: number) => dateTimeFormat(locale === 'tr' ? 'tr-TR' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short' }).format(ms);
  const refresh = () => qc.invalidateQueries({ queryKey: OWN_SESSIONS });
  const device = (s: OwnSession): string => {
    if (s.browser && s.os) return t('sessions.device', { browser: t(`sessions.browser.${s.browser}`), os: t(`sessions.os.${s.os}`) });
    if (s.browser) return t(`sessions.browser.${s.browser}`);
    if (s.os) return t(`sessions.os.${s.os}`);
    return t('sessions.unknownDevice');
  };
  const items = list.data?.sessions ?? [];
  const others = items.filter((s) => !s.current);
  const signOut = async (s: OwnSession) => {
    setEnding((p) => new Set(p).add(s.id));
    try {
      await call(Auth.endOwnSession, { sessionId: s.id });
      showToast({ message: t('sessions.signedOut'), kind: 'success' });
    } catch (err) {
      showToast({ message: errorText(t, err), kind: 'error' });
    }
    await refresh();
    setEnding((p) => {
      const next = new Set(p);
      next.delete(s.id);
      return next;
    });
  };
  return (
    <section className="cc-card cc-stack" aria-labelledby="sessions-title" data-testid="sessions">
      <h2 id="sessions-title" className="cc-h2">
        {t('sessions.title')}
      </h2>
      <p className="cc-muted">{t('sessions.explain')}</p>
      {list.isLoading ? <p>{t('common.loading')}</p> : null}
      {list.error ? <Alert>{errorText(t, list.error)}</Alert> : null}
      <ul className="cc-stack" style={{ listStyle: 'none', padding: 0, margin: 0 }}>
        {items.map((s) => (
          <li key={s.id} className="cc-row" style={{ justifyContent: 'space-between' }} data-testid="session-row">
            <div>
              <div style={{ fontWeight: 700 }}>
                {device(s)}
                {s.current ? ` · ${t('sessions.thisDevice')}` : ''}
                {s.classroomScreen ? ` · ${t('sessions.classroomScreen')}` : ''}
              </div>
              <div className="cc-muted">
                {s.method ? `${t('sessions.signedInWith', { method: t(`sessions.method.${s.method}`) })} · ` : ''}
                {t('sessions.signedInAt', { when: when(s.createdAt) })}
              </div>
              <div className="cc-muted">
                {t('sessions.lastUsed', { when: when(s.lastSeenAt) })}
                {!s.browser && !s.os ? ` · ${t('sessions.unknownDeviceHint')}` : ''}
              </div>
            </div>
            {s.current ? null : (
              <Button size="small" isDisabled={ending.has(s.id)} aria-label={t('sessions.signOutDevice', { device: device(s), when: when(s.createdAt) })} onPress={() => void signOut(s)}>
                {t('sessions.signOut')}
              </Button>
            )}
          </li>
        ))}
      </ul>
      {list.data && others.length === 0 ? <p className="cc-muted">{t('sessions.onlyThis')}</p> : null}
      {others.length > 0 ? (
        <div>
          <Button variant="danger-outline" onPress={() => setConfirmOthers(true)}>
            {t('sessions.signOutOthers')}
          </Button>
        </div>
      ) : null}
      <Modal isOpen={confirmOthers} onOpenChange={setConfirmOthers} title={t('sessions.signOutOthers')}>
        <p>{t('sessions.signOutOthersExplain')}</p>
        <p>{t('sessions.signOutOthersClassroom')}</p>
        <DialogActions>
          <Button onPress={() => setConfirmOthers(false)}>{t('common.cancel')}</Button>
          <Button
            variant="danger"
            isDisabled={busy}
            onPress={async () => {
              setBusy(true);
              try {
                await call(Auth.endOtherOwnSessions, {});
                showToast({ message: t('sessions.signedOutOthers'), kind: 'success' });
              } catch (err) {
                showToast({ message: errorText(t, err), kind: 'error' });
              }
              setBusy(false);
              setConfirmOthers(false);
              await refresh();
            }}
          >
            {t('sessions.signOutOthers')}
          </Button>
        </DialogActions>
      </Modal>
    </section>
  );
}
