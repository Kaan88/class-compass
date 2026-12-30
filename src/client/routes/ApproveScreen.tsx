/**
 * The page a screen's QR code opens on the phone (D-357, `/approve-screen`). It signs nobody in by being
 * opened: the teacher compares the four characters, says so, proves to be the person (`proof`: the PIN, for
 * most) and presses "Yes, sign in that screen"; "No" ends the request. An administrator account and a device
 * in classroom mode are told why they cannot, and ask the server nothing. The router's guard has already
 * taken the token out of the address (`lib/phoneApproval.ts`) and sent a signed-out phone to sign in first.
 */
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import { useQueryClient } from '@tanstack/react-query';
import type { z } from 'zod';
import * as Phone from '../../shared/contracts/phoneSignIn.ts';
import { dateTimeFormat } from '../../shared/intl.ts';
import { ApiError, call } from '../lib/api.ts';
import { reasonOf } from '../lib/errors.ts';
import { useI18n } from '../lib/i18n.tsx';
import { forgetScreenLeftOpen, forgetScreenToken, markScreenLeftOpen, screenLeftOpen } from '../lib/phoneApproval.ts';
import { signOut, useMe, type Me } from '../lib/session.ts';
import { Button, buttonClass } from '../ui/Button.tsx';
import { Alert } from '../ui/Feedback.tsx';
import { TextField } from '../ui/Fields.tsx';
import { AuthCard } from './AuthCard.tsx';
import { PHONE_POLL_MS, PHONE_SILENT_MS, PhoneCode, within } from './PhoneSignIn.tsx';
import { isPaused, pinsBeforeSignOut, proofProblem } from './Proof.tsx';
import { SESSIONS_ANCHOR } from './Sessions.tsx';

type Request = z.infer<typeof Phone.inspectPhoneSignIn.output>;
/**
 * `stopped`: `noCode` when the page was opened without one, `gone` when it does not work any more. `left`: this
 * phone was signed out after its yes, so the screen may still be signed in.
 */
type Step = { kind: 'loading' } | { kind: 'ask'; request: Request } | { kind: 'approved'; uncertain?: boolean } | { kind: 'refused' } | { kind: 'left' } | { kind: 'stopped'; why: 'noCode' | 'gone' | { error: unknown } };

/** After a yes the server gives the screen 10 seconds; a phone that cannot find out what happened says so later. */
const OUTCOME_GIVE_UP_MS = 20_000;

export function ApproveScreenPage({ token }: { token: string | null }) {
  const { t } = useI18n();
  const me = useMe();
  if (!me) return null;
  if (me.role !== 'teacher')
    return (
      <AuthCard title={t('phone.adminTitle')}>
        <p data-testid="approve-admin">{t('phone.admin')}</p>
        <Link to="/" className={buttonClass('secondary')}>
          {t('phone.openApp')}
        </Link>
      </AuthCard>
    );
  if (me.classroomMode)
    return (
      <AuthCard title={t('phone.approveTitle')}>
        <Alert kind="warning">{t('phone.classroomMode')}</Alert>
        <Link to="/" className={buttonClass('secondary')}>
          {t('phone.openApp')}
        </Link>
      </AuthCard>
    );
  // A second code scanned in the same tab starts over.
  return <Approval key={token ?? ''} me={me} token={token} />;
}

function Approval({ me, token }: { me: Me; token: string | null }) {
  const { t } = useI18n();
  const [step, setStep] = useState<Step>(token ? { kind: 'loading' } : screenLeftOpen(me.id) ? { kind: 'left' } : { kind: 'stopped', why: 'noCode' });
  const [tries, setTries] = useState(0);
  const answering = useRef(false);
  const expired = useRef(false);
  const finish = (next: Step) => {
    forgetScreenToken();
    // The 401 that says so sends the page to the sign-in at once; the marker brings this back after it.
    if (next.kind === 'left') markScreenLeftOpen(me.id);
    setStep(next);
  };
  useEffect(() => {
    if (!token) return;
    let left = false;
    expired.current = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    within(2 * PHONE_SILENT_MS, call(Phone.inspectPhoneSignIn, { token })).then(
      (request) => {
        if (left) return;
        setStep({ kind: 'ask', request });
        // Without this the page would still ask about a code the server has forgotten.
        timer = setTimeout(() => {
          expired.current = true;
          if (!answering.current) setStep((s) => s.kind === 'ask' ? { kind: 'stopped', why: 'gone' } : s);
        }, request.expiresInMs);
      },
      (error: unknown) => {
        if (!left) setStep({ kind: 'stopped', why: { error } });
      },
    );
    return () => {
      left = true;
      clearTimeout(timer);
    };
  }, [token, tries]);

  if (step.kind === 'ask' && token) return <Ask me={me} token={token} request={step.request} onRequest={(request) => setStep((s) => (s.kind === 'ask' ? { kind: 'ask', request } : s))} onDone={finish} onAnswering={(value) => {
    answering.current = value;
    return expired.current;
  }} />;
  if (step.kind === 'approved' && token) return <Approved token={token} uncertain={step.uncertain === true} onSignedOut={() => finish({ kind: 'left' })} />;
  if (step.kind === 'left') return <LeftOpen />;
  if (step.kind === 'refused')
    return (
      <Result title={t('phone.approveTitle')} testid="approve-refused">
        <Alert kind="success">{t('phone.refused')}</Alert>
        <Link to="/" className={buttonClass('secondary')}>
          {t('phone.openApp')}
        </Link>
      </Result>
    );
  if (step.kind === 'stopped')
    return (
      <Result title={t('phone.approveTitle')} testid="approve-stopped">
        <Alert kind="warning">{typeof step.why === 'object' ? problem(t, step.why.error) : t(`phone.${step.why}`)}</Alert>
        {typeof step.why === 'object' && isPassing(step.why.error) ? (
          <Button
            variant="primary"
            size="big"
            onPress={() => {
              setStep({ kind: 'loading' });
              setTries((n) => n + 1);
            }}
          >
            {t('phone.tryAgain')}
          </Button>
        ) : null}
        <Link to="/" className={buttonClass('secondary')}>
          {t('phone.openApp')}
        </Link>
      </Result>
    );
  return (
    <AuthCard title={t('phone.approveTitle')}>
      <p className="cc-muted" role="status">
        {t('common.loading')}
      </p>
    </AuthCard>
  );
}

/**
 * After the yes: whether the screen has signed in, and "Not my screen", which takes the yes back or ends the
 * session it made. The server answers both only to the phone session that said yes.
 */
function Approved({ token, uncertain, onSignedOut }: { token: string; uncertain: boolean; onSignedOut: () => void }) {
  const { t } = useI18n();
  const [outcome, setOutcome] = useState<Phone.PhoneOutcome | 'unknown'>('waiting');
  const [undone, setUndone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const waiting = outcome === 'waiting' && !undone;
  const signedOut = useRef(onSignedOut);
  useEffect(() => {
    signedOut.current = onSignedOut;
  });
  useEffect(() => {
    if (!waiting) return;
    let left = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const until = Date.now() + OUTCOME_GIVE_UP_MS;
    const ask = async () => {
      const now = await within(PHONE_SILENT_MS, call(Phone.phoneSignInOutcome, { token })).then(
        (r) => r.outcome,
        (err: unknown) => (isSignedOut(err) ? 'left' : isPassing(err) ? 'waiting' : 'unknown'),
      );
      // Also when the page is already on its way to the sign-in.
      if (now === 'left') return signedOut.current();
      if (left) return;
      if (now !== 'waiting') return setOutcome(now);
      if (Date.now() >= until) return setOutcome('unknown');
      timer = setTimeout(() => void ask(), PHONE_POLL_MS);
    };
    timer = setTimeout(() => void ask(), PHONE_POLL_MS);
    return () => {
      left = true;
      clearTimeout(timer);
    };
  }, [waiting, token]);

  async function undo() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const r = await within(2 * PHONE_SILENT_MS, call(Phone.undoPhoneSignIn, { token }));
      setOutcome(r.outcome);
      setUndone(true);
    } catch (err) {
      if (isSignedOut(err)) return onSignedOut();
      setError(isGone(err) || (err instanceof ApiError && err.code === 'NOT_FOUND') ? t('phone.undoLate') : problem(t, err));
    }
    setBusy(false);
  }

  const text = {
    waiting: uncertain ? 'phone.outcomeUnknown' : 'phone.approved',
    signed_in: 'phone.screenSignedIn',
    not_signed_in: undone ? 'phone.refused' : 'phone.notCollected',
    signed_out: 'phone.signedOut',
    unknown: 'phone.outcomeUnknown',
  } as const;
  const failed = outcome === 'unknown' || (uncertain && waiting) || (outcome === 'not_signed_in' && !undone);
  const mayUndo = outcome === 'waiting' || outcome === 'signed_in' || outcome === 'unknown';
  return (
    // The focus moves with the button that goes away.
    <Result key={undone ? 'undone' : 'yes'} title={t(undone || failed || outcome === 'signed_out' ? 'phone.approveTitle' : 'phone.approvedTitle')} testid="approve-done" state={undone ? 'undone' : outcome}>
      <Alert kind={failed ? 'warning' : 'success'}>{t(text[outcome])}</Alert>
      {undone ? <p>{t('phone.undoneHint')}</p> : mayUndo ? <p>{t('phone.approvedHint')}</p> : null}
      {error ? <Alert>{error}</Alert> : null}
      {busy ? <Sending /> : null}
      {mayUndo ? (
        <Button variant="danger-outline" size="big" onPress={() => void undo()}>
          {t('phone.undo')}
        </Button>
      ) : null}
      {/* While the screen may be signed in, at the list where it can be ended; afterwards at the top, where the PIN is. */}
      <Link to="/teacher/$page" params={{ page: 'profile' }} {...(mayUndo ? { hash: SESSIONS_ANCHOR } : {})} className={buttonClass('secondary')}>
        {t('phone.openProfile')}
      </Link>
    </Result>
  );
}

/** This phone lost its session after the yes, perhaps by the hand of whoever sits at that screen: where to end it. */
function LeftOpen() {
  const { t } = useI18n();
  return (
    <Result title={t('phone.maybeTitle')} testid="approve-left">
      <Alert kind="warning">{t('phone.maybeSignedIn')}</Alert>
      <Link to="/teacher/$page" params={{ page: 'profile' }} hash={SESSIONS_ANCHOR} className={buttonClass('primary', 'big')} onClick={forgetScreenLeftOpen}>
        {t('phone.openSessions')}
      </Link>
      <p>{t('phone.undoneHint')}</p>
    </Result>
  );
}

/** The end of the page's work: the focus moves to it, so a screen reader reads it. */
function Result({ title, testid, state, children }: { title: string; testid: string; state?: string; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => box.current?.focus(), []);
  return (
    <AuthCard title={title}>
      <div className="cc-stack" ref={box} tabIndex={-1} data-testid={testid} data-state={state}>
        {children}
      </div>
    </AuthCard>
  );
}

/** An answer is on its way. */
function Sending() {
  const { t } = useI18n();
  return (
    <p className="cc-muted" role="status">
      {t('common.loading')}
    </p>
  );
}

type T = ReturnType<typeof useI18n>['t'];
const isGone = (err: unknown) => reasonOf(err) === 'PHONE_SIGN_IN_INVALID';
/** No connection, a server in trouble or asked too often: the same request may work in a moment. */
const isPassing = (err: unknown) => !(err instanceof ApiError) || err.status >= 500 || err.status === 429;
/** The phone's own session has ended (a refusal with a reason is about the request or the proof). */
const isSignedOut = (err: unknown) => err instanceof ApiError && err.code === 'UNAUTHENTICATED' && !reasonOf(err);

/** Every refusal in words. The reasons of this flow are not `error.…` keys: those load on the student page (D-182). */
function problem(t: T, err: unknown): string {
  if (isGone(err)) return t('phone.gone');
  const reason = reasonOf(err);
  if (reason === 'PHONE_IN_CLASSROOM_MODE') return t('phone.classroomMode');
  if (reason === 'REAUTH_REQUIRED') return t('phone.signInAgain');
  if (err instanceof ApiError && err.code === 'NOT_FOUND') return t('phone.off');
  return proofProblem(t, err);
}

/** What the page says above its buttons, and where the focus goes with it. */
interface Notice {
  text: string;
  at?: 'tick' | 'field';
  signOutIn?: number | null;
}

function Ask({ me, token, request, onRequest, onDone, onAnswering }: { me: Me; token: string; request: Request; onRequest: (next: Request) => void; onDone: (next: Step) => void; onAnswering: (value: boolean) => boolean }) {
  const { t, locale } = useI18n();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [same, setSame] = useState(false);
  const [secret, setSecret] = useState('');
  const [notice, setNotice] = useState<Notice | null>(null);
  const [busy, setBusy] = useState(false);
  const tick = useRef<HTMLInputElement>(null);
  const field = useRef<HTMLDivElement>(null);
  const { code, browser, os, proof } = request;
  const device = browser && os ? t('sessions.device', { browser: t(`sessions.browser.${browser}`), os: t(`sessions.os.${os}`) }) : t('sessions.unknownDevice');
  const time = dateTimeFormat(locale === 'tr' ? 'tr-TR' : 'en-GB', { hour: '2-digit', minute: '2-digit' }).format(request.requestedAt);
  const typed = proof === 'none' || (proof === 'pin' ? /^\d{4,8}$/u.test(secret) : secret.length > 0);
  // Together with the text (and, after a new look at the request, the field) it is about.
  useLayoutEffect(() => {
    if (notice?.at === 'tick') tick.current?.focus();
    if (notice?.at === 'field') field.current?.querySelector('input')?.focus();
  }, [notice]);

  /** What a refused answer means for the page: its end, or null when it goes on asking. */
  async function refused(err: unknown, yes: boolean): Promise<Step | null> {
    if (yes && isSignedOut(err)) return { kind: 'stopped', why: { error: err } };
    if (yes && (!(err instanceof ApiError) || err.status >= 500)) return { kind: 'approved', uncertain: true };
    if (isGone(err)) {
      // A yes whose answer got lost on the way was a yes: this phone, and no other, can ask what became of it.
      return within(PHONE_SILENT_MS, call(Phone.phoneSignInOutcome, { token })).then(
        (): Step => ({ kind: 'approved' }),
        (e: unknown): Step => (yes && isSignedOut(e) ? { kind: 'left' } : { kind: 'stopped', why: 'gone' }),
      );
    }
    setSecret('');
    const reason = reasonOf(err);
    // The server wants another proof than this page asked for: the 15 minutes after a sign-in ended while the
    // page was open, or the PIN was set or cleared. Look again and show the right field.
    if ((reason === 'PHONE_PIN_NEEDED' && proof !== 'pin') || (reason === 'WRONG_PASSWORD' && proof !== 'password') || reason === 'REAUTH_REQUIRED') {
      try {
        const now = await within(2 * PHONE_SILENT_MS, call(Phone.inspectPhoneSignIn, { token }));
        onRequest(now);
        setNotice(now.proof === 'pin' || now.proof === 'password' ? { text: t('phone.proofNow'), at: 'field' } : null);
      } catch (again) {
        if (isGone(again)) return { kind: 'stopped', why: 'gone' };
        setNotice({ text: problem(t, again) });
      }
      return null;
    }
    const aboutField = reason === 'WRONG_PIN' || reason === 'WRONG_PASSWORD' || isPaused(err);
    setNotice({ text: problem(t, err), signOutIn: pinsBeforeSignOut(err), ...(aboutField ? { at: 'field' } : {}) });
    return null;
  }
  async function answer(run: () => Promise<unknown>, next: Step) {
    if (busy) return;
    onAnswering(true);
    setBusy(true);
    setNotice(null);
    let end: Step | null = next;
    try {
      await within(3 * PHONE_SILENT_MS, run());
    } catch (err) {
      end = await refused(err, next.kind === 'approved');
    }
    const timedOut = onAnswering(false);
    if (end) onDone(end);
    else if (timedOut) onDone({ kind: 'stopped', why: 'gone' });
    else setBusy(false);
  }
  const yes = (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (!same) return setNotice({ text: t('phone.tickFirst', { code }), at: 'tick' });
    if (!typed) return setNotice({ text: t(proof === 'pin' ? 'pin.enter' : 'phone.enterPassword'), at: 'field' });
    const send = () => call(Phone.approvePhoneSignIn, { token, code, ...(proof === 'pin' ? { pin: secret } : proof === 'password' ? { currentPassword: secret } : {}) });
    void answer(send, { kind: 'approved' });
  };

  return (
    <AuthCard title={t('phone.approveTitle')}>
      {/* `noValidate`: the page itself says what is missing, in the account's language. */}
      <form className="cc-stack" onSubmit={yes} noValidate data-testid="approve-ask">
        <p>{t('phone.approveAs', { name: me.displayName })}</p>
        <p style={{ fontWeight: 700 }}>{t('phone.compare')}</p>
        <PhoneCode code={code} />
        <p className="cc-muted">{t('phone.askedBy', { device, time })}</p>
        <Alert kind="warning">{t('phone.warning')}</Alert>
        {proof === 'signin' ? (
          <>
            <p>{t('phone.signInAgain')}</p>
            <Button
              variant="primary"
              size="big"
              onPress={async () => {
                await signOut(qc);
                await navigate({ to: '/login', search: { next: Phone.PHONE_APPROVE_PATH, mode: undefined } });
              }}
            >
              {t('phone.signInAgainButton')}
            </Button>
          </>
        ) : (
          <>
            <label className="cc-choice cc-phone-same" data-selected={same ? 'true' : undefined}>
              <input
                ref={tick}
                type="checkbox"
                checked={same}
                onChange={(e) => {
                  setSame(e.target.checked);
                  if (notice?.at === 'tick') setNotice(null);
                }}
              />
              <span>{t('phone.confirm', { code })}</span>
            </label>
            {proof === 'none' ? null : (
              <div ref={field}>
                {proof === 'pin' ? (
                  <TextField label={t('phone.pin')} description={t('phone.proofHint')} type="password" inputMode="numeric" autoComplete="off" maxLength={8} isRequired value={secret} onChange={(v) => setSecret(v.replace(/\D/gu, ''))} />
                ) : (
                  <TextField label={t('phone.password')} description={t('phone.proofHint')} type="password" autoComplete="current-password" isRequired value={secret} onChange={setSecret} />
                )}
              </div>
            )}
          </>
        )}
        {notice ? <Alert>{notice.text}</Alert> : null}
        {typeof notice?.signOutIn === 'number' ? <Alert kind="warning">{t('pin.signOutWarning', { count: notice.signOutIn })}</Alert> : null}
        {busy ? <Sending /> : null}
        {/* Never grey: a button that goes grey loses the focus. `answer` ignores a second press. */}
        {proof === 'signin' ? null : (
          <Button type="submit" variant="primary" size="big">
            {t('phone.yes')}
          </Button>
        )}
        <Button size="big" onPress={() => void answer(() => call(Phone.denyPhoneSignIn, { token }), { kind: 'refused' })}>
          {t('phone.no')}
        </Button>
      </form>
    </AuthCard>
  );
}
