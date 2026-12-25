/**
 * "Sign in with your phone" on the screen (D-357): a QR code and four characters to compare, big enough to
 * read from the middle of a classroom, and the poll that receives the session after a yes on the phone. The
 * screen's own secret is an HttpOnly cookie, so nothing on this page can collect the session elsewhere.
 * A code that ran out, or a no, takes the code off the screen and offers a new one; it never renews by
 * itself, so a forgotten screen stops asking after two minutes. Leaving the page ends the request.
 */
import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { z } from 'zod';
import type { passwordResetAvailable } from '../../shared/contracts/auth.ts';
import * as Phone from '../../shared/contracts/phoneSignIn.ts';
import { ApiError, call } from '../lib/api.ts';
import { errorText } from '../lib/errors.ts';
import { useI18n } from '../lib/i18n.tsx';
import { showToast } from '../lib/toast.ts';
import { Button } from '../ui/Button.tsx';
import { Alert } from '../ui/Feedback.tsx';
import { AuthCard } from './AuthCard.tsx';
import { QrCode } from './teacher/StudentLinks.tsx';
import { useSignedIn } from './useSignedIn.ts';
import './phoneSignIn.css';

export const PHONE_POLL_MS = 2000;
/** A request without an answer after this long counts as no connection; a yes waits 10 seconds for the next poll. */
export const PHONE_SILENT_MS = 5000;

/** The answer, or the error of a lost connection when none comes in time. */
export function within<T>(ms: number, answer: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const silence = new Promise<never>((_, no) => {
    timer = setTimeout(() => no(new TypeError('No answer in time')), ms);
  });
  return Promise.race([answer, silence]).finally(() => clearTimeout(timer));
}

/** Why there is no code any more: the reason and not its text, which follows the card's language. */
type Why = 'expired' | 'denied' | 'off' | { error: unknown };
type State = { kind: 'starting' } | { kind: 'open'; link: string; code: string } | { kind: 'over'; why: Why };
const whyOf = (error: unknown): Why => (error instanceof ApiError && error.code === 'NOT_FOUND' ? 'off' : { error });

/** The button on the sign-in card. Not on a phone (CSS): there the person holds the phone already. */
export function PhoneSignInEntry({ onPress }: { onPress: () => void }) {
  const { t } = useI18n();
  return (
    <div className="cc-stack cc-phone-entry" data-testid="phone-signin">
      <Button onPress={onPress}>{t('phone.signIn')}</Button>
    </div>
  );
}

export function PhoneSignInPanel({ onBack }: { onBack: () => void }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const [round, setRound] = useState(0);
  const [state, setState] = useState<State>({ kind: 'starting' });
  const [lost, setLost] = useState(false);
  // The poll outlives renders: it always uses the newest of these.
  const signedIn = useSignedIn();
  const latest = useRef({ signedIn, t });
  useEffect(() => {
    latest.current = { signedIn, t };
  });
  const box = useRef<HTMLDivElement>(null);
  const open = state.kind === 'open';
  const off = state.kind === 'over' && state.why === 'off';
  useEffect(() => {
    if (open || off) box.current?.focus();
  }, [open, off, round]);
  useEffect(() => {
    // The card behind Back must not offer it either.
    if (off) qc.setQueryData<z.infer<typeof passwordResetAvailable.output>>(['public', 'reset-available'], (info) => info && { ...info, phoneSignInEnabled: false });
  }, [off, qc]);

  useEffect(() => {
    let done = false;
    let requestId: string | null = null;
    let next: ReturnType<typeof setTimeout> | undefined;
    let expiry: ReturnType<typeof setTimeout> | undefined;
    const cancel = (id: string) => void call(Phone.cancelPhoneSignIn, { requestId: id }).catch(() => undefined);
    const stop = () => {
      done = true;
      clearTimeout(next);
      clearTimeout(expiry);
    };
    const over = (why: Why) => {
      if (done) return;
      stop();
      // Also when the server no longer knows the code: if its yes was collected and the answer got lost on the
      // way, this ends the session that nobody received, so "nobody was signed in" is true.
      if (requestId && why === 'expired') cancel(requestId);
      setState({ kind: 'over', why });
    };

    async function run() {
      const asked = Date.now();
      const starting = call(Phone.startPhoneSignIn, {});
      // An answer that comes after the page gave up, or was left, is a code nobody sees.
      starting.then(
        (late) => {
          if (done) cancel(late.requestId);
        },
        () => undefined,
      );
      let r: Awaited<typeof starting>;
      try {
        r = await within(2 * PHONE_SILENT_MS, starting);
      } catch (err) {
        return over(whyOf(err));
      }
      if (done) return;
      const id = r.requestId;
      requestId = id;
      const deadline = asked + r.expiresInMs;
      setLost(false);
      setState({ kind: 'open', link: r.link, code: r.code });
      // Its own clock: a poll that never answers must not leave a dead code on show.
      expiry = setTimeout(() => over('expired'), deadline - Date.now());
      const poll = () => {
        if (done) return;
        if (Date.now() >= deadline) return over('expired');
        let wentOn = false;
        const goOn = (noConnection: boolean) => {
          if (wentOn || done) return;
          wentOn = true;
          clearTimeout(silence);
          setLost(noConnection);
          next = setTimeout(poll, PHONE_POLL_MS);
        };
        const silence = setTimeout(() => goOn(true), PHONE_SILENT_MS);
        call(Phone.collectPhoneSignIn, { requestId: id }).then(
          (answer) => {
            // A late answer still counts, but not one that comes after this page has ended the request.
            if (done) return;
            if (answer.status === 'denied') return over('denied');
            if (answer.status === 'waiting') return goOn(false);
            stop();
            clearTimeout(silence);
            showToast({ message: latest.current.t('phone.signedInAs', { name: answer.me.displayName }), kind: 'success' });
            void latest.current.signedIn(answer.me);
          },
          (err: unknown) => {
            if (err instanceof ApiError && err.status === 401) return over('expired');
            if (whyOf(err) === 'off') return over('off');
            // No connection, or asked too often: the next poll tries again until the code runs out.
            goOn(!(err instanceof ApiError && err.status === 429));
          },
        );
      };
      next = setTimeout(poll, PHONE_POLL_MS);
    }
    void run();
    return () => {
      if (done) return;
      stop();
      if (requestId) cancel(requestId);
    };
  }, [round]);

  return (
    <AuthCard title={t('phone.title')} wide>
      {state.kind === 'open' ? (
        <div className="cc-phone-signin" ref={box} tabIndex={-1} data-testid="phone-signin-open">
          <QrCode text={state.link} label={t('phone.qrLabel')} />
          <div className="cc-stack">
            <ol className="cc-phone-signin__steps">
              <li>{t('phone.step1')}</li>
              <li>
                {t('phone.step2')}
                <PhoneCode code={state.code} />
              </li>
              <li>{t('phone.step3')}</li>
            </ol>
            <p className={lost ? undefined : 'cc-muted'} role="status">
              {t(lost ? 'phone.lost' : 'phone.waiting')}
            </p>
            <p className="cc-muted">{t('phone.teachersOnly')}</p>
          </div>
        </div>
      ) : state.kind === 'over' ? (
        <div className="cc-stack" ref={box} tabIndex={-1} data-testid="phone-signin-over">
          <Alert kind={typeof state.why === 'object' || off ? 'danger' : 'warning'}>{typeof state.why === 'object' ? errorText(t, state.why.error) : t(`phone.${state.why}`)}</Alert>
          {off ? null : (
            <Button
              variant="primary"
              size="big"
              autoFocus
              onPress={() => {
                setState({ kind: 'starting' });
                setRound((n) => n + 1);
              }}
            >
              {t('phone.newCode')}
            </Button>
          )}
        </div>
      ) : (
        <p className="cc-muted" role="status">
          {t('common.loading')}
        </p>
      )}
      <Button variant="ghost" onPress={onBack}>
        {t('common.back')}
      </Button>
    </AuthCard>
  );
}

/**
 * The phone's page (`/approve-screen`) when even the check of the session failed, or its code did not load:
 * the app's language and a way to try again instead of the router's own English error.
 */
export function ApproveScreenError({ onRetry }: { onRetry: () => void }) {
  const { t } = useI18n();
  return (
    <AuthCard title={t('phone.approveTitle')}>
      <Alert>{t('phone.notOpened')}</Alert>
      <Button variant="primary" size="big" onPress={onRetry}>
        {t('phone.tryAgain')}
      </Button>
    </AuthCard>
  );
}

/** The characters to compare, the same on the screen and on the phone; read out one by one. */
export function PhoneCode({ code }: { code: string }) {
  const { t } = useI18n();
  return (
    <p className="cc-phone-code">
      <span className="cc-visually-hidden">{t('phone.codeLabel', { code: [...code].join(' ') })}</span>
      <span aria-hidden="true" data-testid="phone-code">
        {code}
      </span>
    </p>
  );
}
