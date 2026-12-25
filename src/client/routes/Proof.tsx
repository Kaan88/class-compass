/**
 * "Is it you?" (D-357): the PIN or password that a session made by a yes on a phone needs before it signs other
 * devices out, removes a passkey or changes an AI connection in Profile (`useProof`; `ProofDialog` for an action
 * that has no dialog of its own), and the words for a PIN that was refused, shared with the phone's page
 * (`ApproveScreen`).
 */
import { useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { useQueryClient } from '@tanstack/react-query';
import type { Proof } from '../../shared/contracts/ownAccount.ts';
import { ApiError } from '../lib/api.ts';
import { errorText, reasonOf } from '../lib/errors.ts';
import { useI18n } from '../lib/i18n.tsx';
import { signOut } from '../lib/session.ts';
import { Button } from '../ui/Button.tsx';
import { DialogActions, Modal } from '../ui/Dialog.tsx';
import { Alert } from '../ui/Feedback.tsx';
import { TextField } from '../ui/Fields.tsx';

type T = ReturnType<typeof useI18n>['t'];
type PinDetails = { triesBeforePause?: number; retryAfterMs?: number; attemptsBeforeSignOut?: number } | undefined;
const pinDetails = (err: unknown) => (err instanceof ApiError ? (err.details as PinDetails) : undefined);
export const isPaused = (err: unknown) => err instanceof ApiError && err.code === 'PIN_LOCKED_OUT';

/** Whole seconds first, then minutes: 299.4 seconds are 5:00 and not 4:00. */
function mmss(ms: number): string {
  const seconds = Math.ceil(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

/** A refused PIN in words, as on the lock screen: the tries left, or how long the pause is. Anything else as usual. */
export function proofProblem(t: T, err: unknown): string {
  const details = pinDetails(err);
  if (isPaused(err)) return `${t('pin.lockedOut')} ${t('pin.tryAgainIn', { time: mmss(details?.retryAfterMs ?? 0) })}`;
  if (reasonOf(err) === 'WRONG_PIN') return details?.triesBeforePause ? `${t('pin.wrong')} ${t('pin.triesLeft', { count: details.triesBeforePause })}` : t('pin.wrong');
  return errorText(t, err);
}

/** As on the lock screen (`usePinUnlock`): from the first pause on, how many wrong PINs remain before the sign-out. */
export function pinsBeforeSignOut(err: unknown): number | null {
  const details = pinDetails(err);
  return (isPaused(err) || (reasonOf(err) === 'WRONG_PIN' && !details?.triesBeforePause)) && typeof details?.attemptsBeforeSignOut === 'number' ? details.attemptsBeforeSignOut : null;
}

/** The refusals that are about the proof: the dialog stays open and asks again. */
const ABOUT_PROOF = ['WRONG_PIN', 'WRONG_PASSWORD', 'PHONE_PIN_NEEDED', 'REAUTH_REQUIRED', 'PASSWORD_NOT_SET'];

export interface ProofForm {
  /** Goes into the dialog above its buttons; null for an ordinary session. */
  field: ReactNode;
  /** False when only a new sign-in helps: the dialog has no button for the action itself then. */
  possible: boolean;
  /** For the call's input. */
  given: { pin?: string; currentPassword?: string };
  /** True, and says what is missing, when there is nothing to send yet. */
  missing: () => boolean;
  /** True, and says why, when the server refused the proof. */
  refused: (err: unknown) => boolean;
  clear: () => void;
}

/**
 * `proof`: what the server's list says this session needs (`none` for every ordinary session). `focusFirst`:
 * the field takes the focus when it appears; not in a form that asks other things before it.
 */
export function useProof(proof: Proof, { focusFirst = true }: { focusFirst?: boolean } = {}): ProofForm {
  const { t } = useI18n();
  const [secret, setSecret] = useState('');
  const [notice, setNotice] = useState<{ text: string; signOutIn: number | null } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!notice) return;
    box.current?.querySelector('input')?.focus({ preventScroll: true });
    // In a long form the dialog's buttons stay at the bottom and would cover the message under the field.
    box.current?.scrollIntoView?.({ block: 'center' });
  }, [notice]);
  const hint = t('sessions.proofHint');
  const field =
    proof === 'none' ? null : proof === 'signin' ? (
      <SignInFirst />
    ) : (
      <div className="cc-stack" ref={box}>
        {proof === 'pin' ? (
          <TextField label={t('phone.pin')} description={hint} type="password" inputMode="numeric" autoComplete="off" maxLength={8} isRequired autoFocus={focusFirst} value={secret} onChange={(v) => setSecret(v.replace(/\D/gu, ''))} />
        ) : (
          <TextField label={t('phone.password')} description={hint} type="password" autoComplete="current-password" isRequired autoFocus={focusFirst} value={secret} onChange={setSecret} />
        )}
        {notice ? <Alert>{notice.text}</Alert> : null}
        {typeof notice?.signOutIn === 'number' ? <Alert kind="warning">{t('pin.signOutWarning', { count: notice.signOutIn })}</Alert> : null}
      </div>
    );
  return {
    field,
    possible: proof !== 'signin',
    given: proof === 'pin' ? { pin: secret } : proof === 'password' ? { currentPassword: secret } : {},
    missing: () => {
      if (proof === 'none' || (proof === 'pin' ? /^\d{4,8}$/u.test(secret) : secret.length > 0)) return false;
      setNotice({ text: t(proof === 'pin' ? 'pin.enter' : 'phone.enterPassword'), signOutIn: null });
      return true;
    },
    refused: (err) => {
      const reason = reasonOf(err);
      const limited = err instanceof ApiError && err.code === 'RATE_LIMITED';
      if (!isPaused(err) && !limited && !(reason && ABOUT_PROOF.includes(reason))) return false;
      setSecret('');
      setNotice({ text: reason === 'PHONE_PIN_NEEDED' ? t('pin.enter') : proofProblem(t, err), signOutIn: pinsBeforeSignOut(err) });
      return true;
    },
    clear: () => {
      setSecret('');
      setNotice(null);
    },
  };
}

/**
 * Asks for the proof and then runs an action that is otherwise one press. A refused proof keeps the dialog open
 * (`onRefused`: load again what the session needs); any other failure closes it and is the caller's to say.
 */
export function ProofDialog({
  needs,
  title,
  children,
  action,
  busyText,
  run,
  onFailed,
  onRefused,
  onClose,
}: {
  needs: Proof;
  title: string;
  children?: ReactNode;
  action: string;
  /** On the button while it runs, for an action that takes a while. */
  busyText?: string;
  run: (given: ProofForm['given']) => Promise<unknown>;
  onFailed: (err: unknown) => void;
  onRefused: () => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const proof = useProof(needs);
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || !proof.possible || proof.missing()) return;
    setBusy(true);
    try {
      await run(proof.given);
    } catch (err) {
      if (proof.refused(err)) {
        setBusy(false);
        return onRefused();
      }
      onFailed(err);
    }
    onClose();
  };
  return (
    <Modal isOpen onOpenChange={(open) => !open && !busy && onClose()} title={title} testId="proof-dialog">
      <form className="cc-stack" noValidate onSubmit={(e) => void submit(e)}>
        {children}
        {proof.field}
        <DialogActions>
          <Button isDisabled={busy} onPress={onClose}>
            {t('common.cancel')}
          </Button>
          {proof.possible ? (
            <Button type="submit" variant="primary" isDisabled={busy}>
              {busy && busyText ? busyText : action}
            </Button>
          ) : null}
        </DialogActions>
      </form>
    </Modal>
  );
}

/** An account without a PIN and without a password: only a new sign-in on this device shows who it is. */
function SignInFirst() {
  const { t } = useI18n();
  const qc = useQueryClient();
  const navigate = useNavigate();
  return (
    <div className="cc-stack">
      <p>{t('sessions.proofSignIn')}</p>
      <div>
        <Button
          variant="primary"
          onPress={async () => {
            await signOut(qc);
            await navigate({ to: '/login', search: { next: '/teacher/profile', mode: undefined } });
          }}
        >
          {t('sessions.proofSignInButton')}
        </Button>
      </div>
    </div>
  );
}
