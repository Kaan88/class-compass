/**
 * "Sign in with your phone" on the screen (D-357): a QR code and four characters to compare, big enough to
 * read from the middle of a classroom, and the poll that receives the session after a yes on the phone. The
 * screen's own secret is an HttpOnly cookie, so nothing on this page can collect the session elsewhere.
 * A code that ran out, or a no, takes the code off the screen and offers a new one; it never renews by
 * itself, so a forgotten screen stops asking after two minutes. Leaving the page ends the request.
 */
import { useEffect, useRef, useState } from 'react';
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

type State = { kind: 'starting' } | { kind: 'open'; link: string; code: string } | { kind: 'over'; tone: 'warning' | 'danger'; text: string };

/** The button on the sign-in card. Not on a narrow screen (CSS): there the person holds the phone already. */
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
  const [round, setRound] = useState(0);
  const [state, setState] = useState<State>({ kind: 'starting' });
  // The poll outlives renders: it always uses the newest of these.
  const signedIn = useSignedIn();
  const latest = useRef({ signedIn, t });
  useEffect(() => {
    latest.current = { signedIn, t };
  });
  const steps = useRef<HTMLDivElement>(null);
  const open = state.kind === 'open';
  useEffect(() => {
    if (open) steps.current?.focus();
  }, [open, round]);

  useEffect(() => {
    let left = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let requestId: string | null = null;
    const cancel = (id: string) => void call(Phone.cancelPhoneSignIn, { requestId: id }).catch(() => undefined);
    const over = (tone: 'warning' | 'danger', text: string) => {
      requestId = null;
      setState({ kind: 'over', tone, text });
    };
    const fail = (err: unknown) => over('danger', err instanceof ApiError && err.code === 'NOT_FOUND' ? latest.current.t('phone.off') : errorText(latest.current.t, err));

    async function run() {
      let deadline: number;
      try {
        const asked = Date.now();
        const r = await call(Phone.startPhoneSignIn, {});
        if (left) return cancel(r.requestId);
        requestId = r.requestId;
        deadline = asked + r.expiresInMs;
        setState({ kind: 'open', link: r.link, code: r.code });
      } catch (err) {
        if (!left) fail(err);
        return;
      }
      const id = requestId;
      const poll = async () => {
        if (left) return;
        if (Date.now() >= deadline) return over('warning', latest.current.t('phone.expired'));
        try {
          const r = await call(Phone.collectPhoneSignIn, { requestId: id });
          if (r.status === 'signed_in') {
            // Also when the page was just left: the session is this browser's now.
            requestId = null;
            showToast({ message: latest.current.t('phone.signedInAs', { name: r.me.displayName }), kind: 'success' });
            await latest.current.signedIn(r.me);
            return;
          }
          if (left) return;
          if (r.status === 'denied') return over('warning', latest.current.t('phone.denied'));
        } catch (err) {
          if (left) return;
          if (err instanceof ApiError && err.status === 401) return over('warning', latest.current.t('phone.expired'));
          if (err instanceof ApiError && err.code === 'NOT_FOUND') return fail(err);
          // No connection, or asked too often: the next poll tries again until the code runs out.
        }
        timer = setTimeout(() => void poll(), PHONE_POLL_MS);
      };
      timer = setTimeout(() => void poll(), PHONE_POLL_MS);
    }
    void run();
    return () => {
      left = true;
      clearTimeout(timer);
      if (requestId) cancel(requestId);
    };
  }, [round]);

  return (
    <AuthCard title={t('phone.title')} wide>
      {state.kind === 'open' ? (
        <div className="cc-phone-signin" ref={steps} tabIndex={-1} data-testid="phone-signin-open">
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
            <p className="cc-muted" role="status">
              {t('phone.waiting')}
            </p>
            <p className="cc-muted">{t('phone.teachersOnly')}</p>
          </div>
        </div>
      ) : state.kind === 'over' ? (
        <div className="cc-stack" data-testid="phone-signin-over">
          <Alert kind={state.tone}>{state.text}</Alert>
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
