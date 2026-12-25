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
import { fetchMe, type Me } from '../lib/session.ts';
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

/** `call` reads a body that was cut off on the way as null: that is a lost connection too, although its headers arrived. */
const whole = <T,>(answer: Promise<T>): Promise<T> =>
  answer.then((a) => {
    if (a === null) throw new TypeError('The answer was cut off');
    return a;
  });

/** The whole answer, or the error of a lost connection when none comes in time. */
export function within<T>(ms: number, answer: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const silence = new Promise<never>((_, no) => {
    timer = setTimeout(() => no(new TypeError('No answer in time')), ms);
  });
  return Promise.race([whole(answer), silence]).finally(() => clearTimeout(timer));
}

/** Who is signed in in this browser; null for nobody. */
const whoIsHere = async (): Promise<Me | null> => (await within(PHONE_SILENT_MS, fetchMe().then((me) => ({ me })))).me;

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
  /**
   * The request whose poll had no answer. The answer may have been the session: its headers bring the cookie
   * even when the rest gets lost, and then this browser is signed in without knowing it.
   */
  const unsure = useRef<string | null>(null);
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
      if (requestId && (why === 'expired' || unsure.current)) cancel(requestId);
      setState({ kind: 'over', why });
    };
    const arrived = (me: Me) => {
      stop();
      unsure.current = null;
      showToast({ message: latest.current.t('phone.signedInAs', { name: me.displayName }), kind: 'success' });
      void latest.current.signedIn(me);
    };
    let checking = false;
    /** The code is over. After a poll without an answer the server is asked first who is signed in here. */
    const expire = async () => {
      if (done || checking) return;
      if (!unsure.current) return over('expired');
      checking = true;
      setState({ kind: 'starting' });
      let me: Me | null;
      try {
        me = await whoIsHere();
      } catch (error) {
        // Still no connection: it is not known, so the page does not say that nobody was signed in.
        return over({ error });
      }
      if (done) return;
      if (me) return arrived(me);
      over('expired');
      unsure.current = null;
    };

    async function run() {
      if (unsure.current) {
        // The round before ended without a connection: first what became of it, then a new code.
        const before = unsure.current;
        try {
          const me = await whoIsHere();
          if (done) return;
          if (me) return arrived(me);
          // Nobody received it: it ends, before the new code takes the place of its cookie.
          await within(PHONE_SILENT_MS, call(Phone.cancelPhoneSignIn, { requestId: before })).catch(() => undefined);
          unsure.current = null;
        } catch (error) {
          return over({ error });
        }
        if (done) return;
      }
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
      let asking = false;
      expiry = setTimeout(() => {
        if (asking) unsure.current = id;
        void expire();
      }, deadline - Date.now());
      const poll = () => {
        if (done) return;
        if (Date.now() >= deadline) return void expire();
        let wentOn = false;
        const goOn = (noConnection: boolean) => {
          if (wentOn || done) return;
          wentOn = true;
          clearTimeout(silence);
          if (noConnection) unsure.current = id;
          setLost(noConnection);
          next = setTimeout(poll, PHONE_POLL_MS);
        };
        const silence = setTimeout(() => goOn(true), PHONE_SILENT_MS);
        asking = true;
        whole(call(Phone.collectPhoneSignIn, { requestId: id })).then(
          (answer) => {
            asking = false;
            // The server knows the request and has given nothing away, also not in an answer that got lost.
            if (answer.status !== 'signed_in') unsure.current = null;
            // A late answer still counts, but not one that comes after this page has ended the request.
            if (done) return;
            if (answer.status === 'denied') return over('denied');
            if (answer.status === 'waiting') return goOn(false);
            clearTimeout(silence);
            arrived(answer.me);
          },
          (err: unknown) => {
            asking = false;
            if (err instanceof ApiError && err.status === 401) return void expire();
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
