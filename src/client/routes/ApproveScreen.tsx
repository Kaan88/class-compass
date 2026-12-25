/**
 * The page a screen's QR code opens on the phone (D-357, `/approve-screen`). It signs nobody in by being
 * opened: the teacher compares the four characters, says so, proves to be the person (`proof`: the PIN, for
 * most) and presses "Yes, sign in that screen"; "No" ends the request. An administrator account and a device
 * in classroom mode are told why they cannot, and ask the server nothing. The router's guard has already
 * taken the token out of the address (`lib/phoneApproval.ts`) and sent a signed-out phone to sign in first.
 */
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import { useQueryClient } from '@tanstack/react-query';
import type { z } from 'zod';
import * as Phone from '../../shared/contracts/phoneSignIn.ts';
import { dateTimeFormat } from '../../shared/intl.ts';
import { ApiError, call } from '../lib/api.ts';
import { errorText, reasonOf } from '../lib/errors.ts';
import { useI18n } from '../lib/i18n.tsx';
import { forgetScreenToken } from '../lib/phoneApproval.ts';
import { signOut, useMe, type Me } from '../lib/session.ts';
import { Button, buttonClass } from '../ui/Button.tsx';
import { Alert } from '../ui/Feedback.tsx';
import { TextField } from '../ui/Fields.tsx';
import { AuthCard } from './AuthCard.tsx';
import { PhoneCode } from './PhoneSignIn.tsx';

type Request = z.infer<typeof Phone.inspectPhoneSignIn.output>;
type Step = { kind: 'loading' } | { kind: 'ask'; request: Request } | { kind: 'approved' } | { kind: 'refused' } | { kind: 'stopped'; text: string };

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
  const [step, setStep] = useState<Step>(token ? { kind: 'loading' } : { kind: 'stopped', text: t('phone.noCode') });
  const say = useRef(t);
  useEffect(() => {
    say.current = t;
  });
  const finish = (next: Step) => {
    forgetScreenToken();
    setStep(next);
  };
  useEffect(() => {
    if (!token) return;
    let left = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    call(Phone.inspectPhoneSignIn, { token }).then(
      (request) => {
        if (left) return;
        setStep({ kind: 'ask', request });
        // Without this the page would still ask about a code the server has forgotten.
        timer = setTimeout(() => setStep((s) => (s.kind === 'ask' ? { kind: 'stopped', text: say.current('phone.gone') } : s)), request.expiresInMs);
      },
      (err: unknown) => {
        if (!left) setStep({ kind: 'stopped', text: problem(say.current, err) });
      },
    );
    return () => {
      left = true;
      clearTimeout(timer);
    };
  }, [token]);

  if (step.kind === 'ask' && token) return <Ask me={me} token={token} request={step.request} onDone={finish} />;
  if (step.kind === 'approved')
    return (
      <Result title={t('phone.approveTitle')} testid="approve-done">
        <Alert kind="success">{t('phone.approved')}</Alert>
        <p>{t('phone.approvedHint')}</p>
        <Link to="/teacher/$page" params={{ page: 'profile' }} className={buttonClass('secondary')}>
          {t('phone.openProfile')}
        </Link>
      </Result>
    );
  if (step.kind === 'refused' || step.kind === 'stopped')
    return (
      <Result title={t('phone.approveTitle')} testid={step.kind === 'refused' ? 'approve-refused' : 'approve-stopped'}>
        <Alert kind={step.kind === 'refused' ? 'success' : 'warning'}>{step.kind === 'refused' ? t('phone.refused') : step.text}</Alert>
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

/** The end of the page's work: the focus moves to it, so a screen reader reads it. */
function Result({ title, testid, children }: { title: string; testid: string; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => box.current?.focus(), []);
  return (
    <AuthCard title={title}>
      <div className="cc-stack" ref={box} tabIndex={-1} data-testid={testid}>
        {children}
      </div>
    </AuthCard>
  );
}

type T = ReturnType<typeof useI18n>['t'];
const isGone = (err: unknown) => reasonOf(err) === 'PHONE_SIGN_IN_INVALID';
const mmss = (ms: number) => `${Math.floor(ms / 60_000)}:${String(Math.ceil((ms % 60_000) / 1000) % 60).padStart(2, '0')}`;

/** Every refusal in words. The reasons of this flow are not `error.…` keys: those load on the student page (D-182). */
function problem(t: T, err: unknown): string {
  if (isGone(err)) return t('phone.gone');
  const reason = reasonOf(err);
  if (reason === 'PHONE_IN_CLASSROOM_MODE') return t('phone.classroomMode');
  if (reason === 'PHONE_PIN_NEEDED') return t('pin.enter');
  if (reason === 'REAUTH_REQUIRED') return t('phone.signInAgain');
  if (err instanceof ApiError) {
    const details = err.details as { triesBeforePause?: number; retryAfterMs?: number } | undefined;
    if (err.code === 'NOT_FOUND') return t('phone.off');
    if (err.code === 'PIN_LOCKED_OUT') return `${t('pin.lockedOut')} ${t('pin.tryAgainIn', { time: mmss(details?.retryAfterMs ?? 0) })}`;
    if (reason === 'WRONG_PIN') return details?.triesBeforePause ? `${t('pin.wrong')} ${t('pin.triesLeft', { count: details.triesBeforePause })}` : t('pin.wrong');
  }
  return errorText(t, err);
}

function Ask({ me, token, request, onDone }: { me: Me; token: string; request: Request; onDone: (next: Step) => void }) {
  const { t, locale } = useI18n();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [same, setSame] = useState(false);
  const [secret, setSecret] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { code, browser, os, proof } = request;
  const device = browser && os ? t('sessions.device', { browser: t(`sessions.browser.${browser}`), os: t(`sessions.os.${os}`) }) : t('sessions.unknownDevice');
  const time = dateTimeFormat(locale === 'tr' ? 'tr-TR' : 'en-GB', { hour: '2-digit', minute: '2-digit' }).format(request.requestedAt);
  const typed = proof === 'none' || (proof === 'pin' ? /^\d{4,8}$/u.test(secret) : secret.length > 0);

  async function answer(run: () => Promise<unknown>, next: Step) {
    setBusy(true);
    setError(null);
    try {
      await run();
      onDone(next);
    } catch (err) {
      if (isGone(err)) return onDone({ kind: 'stopped', text: t('phone.gone') });
      setSecret('');
      setError(problem(t, err));
      setBusy(false);
    }
  }
  const yes = (e: FormEvent) => {
    e.preventDefault();
    if (busy || !same || !typed) return;
    void answer(() => call(Phone.approvePhoneSignIn, { token, code, ...(proof === 'pin' ? { pin: secret } : proof === 'password' ? { currentPassword: secret } : {}) }), { kind: 'approved' });
  };

  return (
    <AuthCard title={t('phone.approveTitle')}>
      <form className="cc-stack" onSubmit={yes} data-testid="approve-ask">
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
            <label className="cc-choice" data-selected={same ? 'true' : undefined}>
              <input type="checkbox" checked={same} onChange={(e) => setSame(e.target.checked)} />
              <span>{t('phone.confirm', { code })}</span>
            </label>
            {proof === 'pin' ? (
              <TextField label={t('phone.pin')} description={t('phone.proofHint')} type="password" inputMode="numeric" autoComplete="off" maxLength={8} isRequired value={secret} onChange={(v) => setSecret(v.replace(/\D/gu, ''))} />
            ) : proof === 'password' ? (
              <TextField label={t('phone.password')} description={t('phone.proofHint')} type="password" autoComplete="current-password" isRequired value={secret} onChange={setSecret} />
            ) : null}
          </>
        )}
        {error ? <Alert>{error}</Alert> : null}
        {proof === 'signin' ? null : (
          <Button type="submit" variant="primary" size="big" isDisabled={busy || !same || !typed}>
            {t('phone.yes')}
          </Button>
        )}
        <Button size="big" isDisabled={busy} onPress={() => void answer(() => call(Phone.denyPhoneSignIn, { token }), { kind: 'refused' })}>
          {t('phone.no')}
        </Button>
      </form>
    </AuthCard>
  );
}
