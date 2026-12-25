/**
 * Passkeys (S33, D-210).
 * - `PasskeySignIn`: the button on the sign-in page. No username: the browser offers the passkeys it
 *   holds for this site, also one on the person's phone (the browser shows a QR code for that), which
 *   is the way to use a passkey on the classroom computer without saving anything on it.
 * - `PasskeysSection`: Profile. The account's passkeys, removing one, and adding one after
 *   re-authentication. On a browser that has been a classroom display, adding is held back behind the
 *   reason: a passkey saved there would let anyone who can unlock that computer sign in.
 * - `PasskeyAutofill` (S44, D-232): passkey autofill in the sign-in page's username or email field
 *   (WebAuthn conditional mediation): the browser lists the person's passkeys in the field's own
 *   dropdown. It starts only where the browser says it can, never on a classroom display, and the
 *   button above stays the way for everything else.
 * The WebAuthn browser library is loaded only when a passkey is used or the browser supports autofill.
 */
import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { z } from 'zod';
import * as Auth from '../../shared/contracts/auth.ts';
import * as Own from '../../shared/contracts/ownAccount.ts';
import { call } from '../lib/api.ts';
import { CLASSROOM_DEVICE_KEY, isClassroomDevice } from '../lib/classroomDevice.ts';
import { AUTOFILL_BACKOFF_MS, AUTOFILL_IDLE_MS, AUTOFILL_MAX_QUICK, AUTOFILL_QUICK_MS, AUTOFILL_REARM_MS, explicitSignIn, startBackoffMs, trackAutofillStart } from '../lib/passkeyAutofill.ts';
import { errorText, reasonOf } from '../lib/errors.ts';
import { useI18n } from '../lib/i18n.tsx';
import type { Me } from '../lib/session.ts';
import { showToast } from '../lib/toast.ts';
import { Button } from '../ui/Button.tsx';
import { DialogActions, Modal } from '../ui/Dialog.tsx';
import { Alert } from '../ui/Feedback.tsx';
import { TextField } from '../ui/Fields.tsx';
import { AccountChooser, type AccountChoice } from './AccountChooser.tsx';
import { useProof } from './Proof.tsx';
import { EmailCodeForm } from './SignIn.tsx';
import { useRememberSignInNext, useSignedIn } from './useSignedIn.ts';

type Passkey = z.infer<typeof Auth.Passkey>;
const PASSKEYS = ['sensitive', 'account', 'passkeys'];

/**
 * S48 (D-283): where a passkey sign-in that answers a list of accounts shows it. The sign-in page gives
 * the list its own card in place of the form (`LoginPage`); without one the list is not shown.
 */
export const PasskeyChoiceContext = createContext<((accounts: AccountChoice[]) => void) | null>(null);

/** Signs in, or hands the list of accounts to the sign-in page (D-283). */
function usePasskeyFinished() {
  const signedIn = useSignedIn();
  const choose = useContext(PasskeyChoiceContext);
  return async (r: z.infer<typeof Auth.PasskeySignInResult>) => {
    if (!('choose' in r)) return signedIn(r);
    if (choose) choose(r.choose);
  };
}

/**
 * The choice after a passkey (D-283, D-288): the passkey's own account signs in; "Another account with
 * this email address" sends the address's sign-in email, whose code is typed here and whose answer lists
 * the accounts (the passkey names no other account). A choice that is gone (`PASSKEY_SIGNIN_FAILED`)
 * ends with `onGone`, back to the sign-in form.
 */
export function PasskeyChooser({ accounts, onGone }: { accounts: AccountChoice[]; onGone: (error: string) => void }) {
  const { t } = useI18n();
  const signedIn = useSignedIn();
  const rememberNext = useRememberSignInNext();
  const [requestId, setRequestId] = useState<string | null>(null);
  if (requestId)
    return (
      <div className="cc-stack" data-testid="passkey-chooser-email">
        <Alert kind="success">{t('signin.chooseAccount.emailSent')}</Alert>
        <EmailCodeForm requestId={requestId} />
      </div>
    );
  return (
    <AccountChooser
      accounts={accounts}
      pick={async (a) => {
        const r = await call(Auth.choosePasskeyAccount, { userId: a.id });
        if ('requestId' in r) setRequestId(r.requestId);
        else await signedIn(r);
      }}
      other={async () => {
        rememberNext();
        const r = await call(Auth.choosePasskeyAccount, { otherAccounts: true });
        if ('requestId' in r) setRequestId(r.requestId);
        else await signedIn(r);
      }}
      failedReason="PASSKEY_SIGNIN_FAILED"
      onFailed={(err) => onGone(errorText(t, err))}
    />
  );
}

/** The browser can use passkeys at all (also false in a page that is not a secure context). */
export const passkeysSupported = () => typeof window !== 'undefined' && typeof window.PublicKeyCredential === 'function';

const OFFER = ['sensitive', 'account', 'passkey-offer'];
const SNOOZE_MS = 30 * 24 * 60 * 60 * 1000;
const snoozeKey = (userId: string) => `cc.passkeyOffer.later.${userId}`;

/** "Not now" on this device: the offer stays away for a month. Storage may be blocked: then it is not remembered. */
function snoozed(userId: string): boolean {
  try {
    const at = Number(localStorage.getItem(snoozeKey(userId)));
    return Number.isFinite(at) && at > 0 && Date.now() - at < SNOOZE_MS;
  } catch {
    return false;
  }
}
function snooze(userId: string) {
  try {
    localStorage.setItem(snoozeKey(userId), String(Date.now()));
  } catch {
    /* storage blocked */
  }
}

/** One passkey from start to finish: the server's options, the browser's dialog, the answer back. */
async function addPasskey(input: { currentPassword?: string; name?: string }) {
  const { startRegistration } = await import('@simplewebauthn/browser');
  const started = await call(Auth.startPasskeyRegistration, input.currentPassword ? { currentPassword: input.currentPassword } : {});
  const response = await startRegistration({
    optionsJSON: started.options as never,
  });
  return call(Auth.finishPasskeyRegistration, {
    response: response as unknown as Record<string, unknown>,
    ...(input.name ? { name: input.name } : {}),
  });
}

/** What to tell the person when adding did not work. */
function addErrorText(t: ReturnType<typeof useI18n>['t'], err: unknown): string {
  // A passkey of this account that is already on the device: the browser refuses with InvalidStateError.
  const exists = err instanceof Error && err.name === 'InvalidStateError';
  return cancelled(err) ? t('passkey.cancelled') : exists ? t('error.PASSKEY_EXISTS') : reasonOf(err) === 'WRONG_PASSWORD' ? t('error.WRONG_PASSWORD') : errorText(t, err);
}

/** The person closed the browser's passkey dialog, or it timed out: not an error worth a red box. */
const cancelled = (err: unknown) => err instanceof Error && (err.name === 'NotAllowedError' || err.name === 'AbortError');

/** The browser can fill a field with passkeys (conditional mediation), asked without loading anything. */
async function autofillAvailable(): Promise<boolean> {
  if (!passkeysSupported()) return false;
  const pk = window.PublicKeyCredential as unknown as { isConditionalMediationAvailable?: () => Promise<boolean> };
  try {
    return typeof pk.isConditionalMediationAvailable === 'function' && (await pk.isConditionalMediationAvailable()) === true;
  } catch {
    return false;
  }
}

/**
 * Passkey autofill (S44, D-232). Put it on a page whose username or email field has
 * `autoComplete={AUTOFILL_TOKENS}`: it asks the browser, in the background, for a passkey of this site
 * (`mediation: 'conditional'`, no username, the same sign-in endpoints as the button). Choosing one in
 * the field's dropdown signs in.
 *
 * - Nothing happens (and nothing is shown) in a browser without conditional mediation, on a classroom
 *   display (the dropdown would list the names of earlier users to the whole class; the button is still
 *   there), or when anything on the way fails except the server refusing the passkey itself.
 * - The request ends when the page leaves, and ends when the person presses the passkey button (the
 *   library keeps one ceremony at a time; the button also waits for a start that is on its way, and
 *   autofill waits while the button runs and goes on when it is done), so the two never fight over the
 *   browser's dialog or the server's challenge cookie.
 * - Only a visible tab asks: a tab opened in the background starts when it is shown, and a hidden or
 *   forgotten tab never starts a new request (each one replaces the challenge of the others).
 * - The server's challenge lives 5 minutes, so the request is replaced by a new one after 4: by a
 *   timer while the tab is visible and has the focus (a device's fingerprint prompt takes the focus, so
 *   the timer does not cut it off; this is a best guess, the browser does not say that a choice is in
 *   progress), and when the tab is shown again, gets the focus or comes back from the page cache with
 *   a request four minutes old or older, or one that was started before the tab was hidden (another tab
 *   may have replaced the challenge meanwhile). The timer does not restart it on a page nobody has touched
 *   for an hour.
 * - A prompt the person cancels or a browser error starts it again after a second; five such quick
 *   refusals in a row (a request that ran for three seconds or more starts the count again) stop it
 *   until the page is reloaded. A start that fails (offline, the server's limit) never stops it: it waits
 *   1, 2, 4 ... up to 60 seconds, and coming back online or showing the tab ends the wait at once.
 */
export function PasskeyAutofill() {
  const { t } = useI18n();
  const signedIn = usePasskeyFinished();
  const [error, setError] = useState<string | null>(null);
  // The effect starts once; it reads the newest text and sign-in function through these.
  const latest = useRef({ t, signedIn });
  latest.current = { t, signedIn };
  useEffect(() => {
    let stopped = false;
    let live = false; // a conditional request is waiting in the browser
    let restart = false; // the next AbortError is our own restart
    let startedAt = 0;
    let hiddenSinceStart = false; // the tab was hidden after this request started: another tab may have replaced the challenge
    let activeAt = Date.now();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let napTimer: ReturnType<typeof setTimeout> | undefined;
    let release: (() => void) | undefined; // ends a nap or the wait for the tab to be shown
    let startFails = 0; // starts that failed in a row (network, the server's limit): backoff, never a hard stop
    let backingOff = false; // the nap in progress is a start-failure backoff
    let lib: typeof import('@simplewebauthn/browser') | undefined;
    const aborted = (err: unknown) => err instanceof Error && err.name === 'AbortError';
    const shown = () => document.visibilityState === 'visible';
    const restartNow = () => {
      // Never while the button runs: the one ceremony in the browser is then the button's.
      if (!live || explicitSignIn.running()) return;
      restart = true;
      lib?.WebAuthnAbortService.cancelCeremony();
    };
    const onTimer = () => {
      if (stopped || Date.now() - activeAt > AUTOFILL_IDLE_MS || !shown() || !document.hasFocus()) return;
      restartNow();
    };
    const onWake = () => {
      if (stopped || !shown() || !document.hasFocus()) return;
      activeAt = Date.now();
      if (Date.now() - startedAt >= AUTOFILL_REARM_MS) restartNow();
    };
    // The network is back or the tab is shown: a start-failure backoff ends now.
    const wake = () => {
      if (backingOff) release?.();
    };
    const onOnline = () => {
      if (!stopped) wake();
    };
    const onVisibility = () => {
      if (stopped) return;
      if (!shown()) {
        hiddenSinceStart = true;
        return;
      }
      wake();
      activeAt = Date.now();
      if (hiddenSinceStart || Date.now() - startedAt >= AUTOFILL_REARM_MS) restartNow();
    };
    const onActivity = () => {
      activeAt = Date.now();
    };
    // Another tab marked this browser as a classroom display after this page started: the dropdown
    // would list earlier users' passkeys to the class, so the request ends and nothing starts again.
    const onStorage = (e: StorageEvent) => {
      if (e.key !== null && e.key !== CLASSROOM_DEVICE_KEY) return;
      if (isClassroomDevice()) stop();
    };
    function stop() {
      stopped = true;
      clearTimeout(timer);
      clearTimeout(napTimer);
      release?.();
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('focus', onWake);
      window.removeEventListener('pageshow', onWake);
      for (const type of ['pointerdown', 'keydown', 'focusin']) document.removeEventListener(type, onActivity);
      if (live && !explicitSignIn.running()) lib?.WebAuthnAbortService.cancelCeremony();
    }
    const nap = (ms: number) =>
      new Promise<void>((resolve) => {
        release = resolve;
        napTimer = setTimeout(resolve, ms);
      });
    const untilShown = () =>
      new Promise<void>((resolve) => {
        if (shown()) return resolve();
        const on = () => shown() && release?.();
        document.addEventListener('visibilitychange', on);
        release = () => {
          document.removeEventListener('visibilitychange', on);
          resolve();
        };
      });
    async function run() {
      if (isClassroomDevice() || !(await autofillAvailable()) || stopped) return;
      lib = await import('@simplewebauthn/browser');
      let quick = 0;
      // A request the browser refused or the person cancelled: ask again after a second, a few times (a failed start has its own backoff below).
      const again = async () => {
        quick += 1;
        if (quick >= AUTOFILL_MAX_QUICK) return false;
        await nap(AUTOFILL_BACKOFF_MS);
        return true;
      };
      while (!stopped) {
        await untilShown();
        // While the button runs its own sign-in, wait for it: if it is cancelled, the field gets its passkeys back.
        while (!stopped && explicitSignIn.running()) await explicitSignIn.ended();
        if (stopped) return;
        if (isClassroomDevice()) return stop();
        restart = false;
        // Cleared before the request: a tab hidden while the start is on its way may have lost the challenge to another tab.
        hiddenSinceStart = false;
        let started;
        try {
          started = await trackAutofillStart(call(Auth.startPasskeySignIn, {}));
          startFails = 0;
        } catch {
          // A page nobody has touched for an hour stops asking, like the timer that re-arms a request (a forgotten tab).
          if (stopped || Date.now() - activeAt > AUTOFILL_IDLE_MS) return;
          startFails += 1;
          backingOff = true;
          try {
            await nap(startBackoffMs(startFails));
          } finally {
            backingOff = false;
          }
          continue;
        }
        // The button started meanwhile: its challenge is the one the server keeps, and its dialog is not ours to end.
        if (stopped) return;
        if (explicitSignIn.running()) continue;
        // Looked at again after the wait: the tab may have been hidden or marked as a classroom display meanwhile.
        if (isClassroomDevice()) return stop();
        if (!shown() || hiddenSinceStart) continue; // a stale challenge is not armed; the loop waits for the tab and starts a new one
        startedAt = Date.now();
        timer = setTimeout(onTimer, AUTOFILL_REARM_MS);
        live = true;
        let response;
        try {
          response = await lib.startAuthentication({ optionsJSON: started.options as never, useBrowserAutofill: true });
        } catch (err) {
          // Nothing waits in the browser now: no restart or clean-up may touch a ceremony that is not ours.
          live = false;
          clearTimeout(timer);
          if (stopped) return;
          // Our own restart, or the button took over (the loop waits for it): no count against the retries.
          if (aborted(err) && (restart || explicitSignIn.running())) continue;
          // The person cancelled the fingerprint prompt, or the browser refused or aborted it on its own: ask again, calmly.
          if (Date.now() - startedAt >= AUTOFILL_QUICK_MS) quick = 0;
          if (!(await again())) return;
          continue;
        } finally {
          live = false;
          clearTimeout(timer);
        }
        if (stopped) return;
        quick = 0;
        setError(null);
        try {
          await latest.current.signedIn(await call(Auth.finishPasskeySignIn, { response: response as unknown as Record<string, unknown> }));
          return;
        } catch (err) {
          if (stopped) return;
          setError(errorText(latest.current.t, err));
        }
      }
    }
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('storage', onStorage);
    window.addEventListener('online', onOnline);
    window.addEventListener('focus', onWake);
    window.addEventListener('pageshow', onWake);
    // Somebody is at the page: the timer may keep restarting the request (not after an hour of nothing).
    for (const type of ['pointerdown', 'keydown', 'focusin']) document.addEventListener(type, onActivity);
    // Autofill is a convenience: a failure to start it, a dropdown the person closed, or another
    // passkey step taking over is not worth a message.
    void run().catch(() => undefined);
    return stop;
  }, []);
  return error ? <Alert kind="warning">{error}</Alert> : null;
}

export function PasskeySignIn() {
  const { t } = useI18n();
  const signedIn = usePasskeyFinished();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!passkeysSupported()) return null;
  return (
    <div className="cc-stack" data-testid="passkey-signin">
      <Button
        isDisabled={busy}
        onPress={async () => {
          setBusy(true);
          setError(null);
          try {
            // Autofill (S44) shares the server's challenge cookie: wait for its start to land, and it steps aside.
            await explicitSignIn.begin();
            const { startAuthentication } = await import('@simplewebauthn/browser');
            const started = await call(Auth.startPasskeySignIn, {});
            const response = await startAuthentication({
              optionsJSON: started.options as never,
            });
            await signedIn(
              await call(Auth.finishPasskeySignIn, {
                response: response as unknown as Record<string, unknown>,
              }),
            );
          } catch (err) {
            setError(cancelled(err) ? t('passkey.cancelled') : errorText(t, err));
            setBusy(false);
          } finally {
            explicitSignIn.end();
          }
        }}
      >
        {t('passkey.signIn')}
      </Button>
      {error ? <Alert kind="warning">{error}</Alert> : null}
    </div>
  );
}

export function PasskeysSection({ me }: { me: Me }) {
  const { t, locale } = useI18n();
  const qc = useQueryClient();
  const list = useQuery({
    queryKey: PASSKEYS,
    queryFn: () => call(Own.listPasskeys, {}),
  });
  const [held, setHeld] = useState(isClassroomDevice);
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [removing, setRemoving] = useState<Passkey | null>(null);
  const [removeBusy, setRemoveBusy] = useState(false);
  // A session that a yes on a phone made removes a passkey only with the PIN or password (D-357).
  const proof = useProof(list.data?.proof ?? 'none');
  // A password account asks for the password, unless the sign-in a moment ago (a passkey, the sign-in
  // server) already counts as the proof.
  const byPassword = me.signInMethod === 'password' && !me.reauthFresh;
  const when = (ms: number) =>
    new Intl.DateTimeFormat(locale === 'tr' ? 'tr-TR' : 'en-GB', {
      dateStyle: 'medium',
    }).format(ms);
  const refresh = () => qc.invalidateQueries({ queryKey: PASSKEYS });
  const items = list.data?.passkeys ?? [];
  return (
    <section className="cc-card cc-stack" aria-labelledby="passkeys-title" data-testid="passkeys">
      <h2 id="passkeys-title" className="cc-h2">
        {t('passkey.title')}
      </h2>
      <p className="cc-muted">{t('passkey.explain')}</p>
      {/* A list that could not be loaded is not an account without passkeys (FR2). */}
      {list.error ? <Alert>{errorText(t, list.error)}</Alert> : null}
      {items.length === 0 ? (
        list.data || list.isLoading ? <p>{list.isLoading ? t('common.loading') : t('passkey.none')}</p> : null
      ) : (
        <ul className="cc-stack" style={{ listStyle: 'none', padding: 0, margin: 0 }}>
          {items.map((p) => (
            <li key={p.id} className="cc-row" style={{ justifyContent: 'space-between' }}>
              <div>
                <div style={{ fontWeight: 700 }}>{p.name}</div>
                <div className="cc-muted">
                  {p.lastUsedAt ? t('passkey.lastUsed', { when: when(p.lastUsedAt) }) : t('passkey.neverUsed')}
                  {p.backedUp ? ` · ${t('passkey.synced')}` : ''}
                </div>
              </div>
              <Button
                size="small"
                onPress={() => {
                  proof.clear();
                  setRemoving(p);
                }}
              >
                {t('passkey.remove')}
              </Button>
            </li>
          ))}
        </ul>
      )}
      {!passkeysSupported() ? (
        <p className="cc-muted">{t('passkey.unsupported')}</p>
      ) : held ? (
        <>
          <Alert kind="warning">{t('passkey.classroomDevice')}</Alert>
          <div>
            <Button variant="ghost" onPress={() => setHeld(false)}>
              {t('passkey.ownComputer')}
            </Button>
          </div>
        </>
      ) : (
        <form
          className="cc-stack"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setError(null);
            try {
              await addPasskey({
                ...(byPassword ? { currentPassword: password } : {}),
                ...(name.trim() ? { name: name.trim() } : {}),
              });
              setName('');
              setPassword('');
              await refresh();
              void qc.invalidateQueries({ queryKey: OFFER });
              showToast({ message: t('passkey.added'), kind: 'success' });
            } catch (err) {
              setError(addErrorText(t, err));
            } finally {
              setBusy(false);
            }
          }}
        >
          <h3 className="cc-h3">{t('passkey.add')}</h3>
          <Alert kind="warning">{t('passkey.sharedWarning')}</Alert>
          <TextField label={t('passkey.name')} description={t('passkey.nameHint')} value={name} onChange={setName} maxLength={60} />
          {byPassword ? (
            <TextField label={t('password.current')} type="password" autoComplete="current-password" isRequired value={password} onChange={setPassword} />
          ) : me.reauthFresh ? null : (
            <Alert kind="warning">{t('error.REAUTH_REQUIRED')}</Alert>
          )}
          {error ? <Alert>{error}</Alert> : null}
          <div>
            <Button type="submit" variant="primary" isDisabled={busy || (!byPassword && !me.reauthFresh)}>
              {t('passkey.add')}
            </Button>
          </div>
        </form>
      )}
      <Modal isOpen={removing !== null} onOpenChange={(o) => !o && setRemoving(null)} title={t('passkey.remove')}>
        <p>{t('passkey.removeExplain', { name: removing?.name ?? '' })}</p>
        <form
          className="cc-stack"
          noValidate
          onSubmit={async (e) => {
            e.preventDefault();
            const p = removing;
            if (!p || removeBusy || !proof.possible || proof.missing()) return;
            setRemoveBusy(true);
            try {
              await call(Own.removePasskey, { passkeyId: p.id, ...proof.given });
              await refresh();
              showToast({ message: t('passkey.removed'), kind: 'success' });
            } catch (err) {
              if (proof.refused(err)) {
                setRemoveBusy(false);
                return void refresh();
              }
              showToast({ message: errorText(t, err), kind: 'error' });
            }
            setRemoveBusy(false);
            proof.clear();
            setRemoving(null);
          }}
        >
          {proof.field}
          <DialogActions>
            <Button onPress={() => setRemoving(null)}>{t('common.cancel')}</Button>
            {proof.possible ? (
              <Button type="submit" variant="danger" isDisabled={removeBusy}>
                {t('passkey.remove')}
              </Button>
            ) : null}
          </DialogActions>
        </form>
      </Modal>
    </section>
  );
}

/**
 * The offer after a sign-in (S33, D-210): a teacher or administrator who just signed in by email or
 * Google and has no passkey sees one card in their area, because nobody finds Profile on their own.
 * The session is fresh, so adding needs no further confirmation. It stays silent on a classroom display,
 * in a browser without passkeys, after "Not now" on this device (a month) and after "Don't ask again"
 * (the account, everywhere).
 */
export function PasskeyOffer({ me }: { me: Me }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const usable = passkeysSupported() && !isClassroomDevice() && !snoozed(me.id);
  const offer = useQuery({
    queryKey: OFFER,
    queryFn: () => call(Auth.passkeyOffer, {}),
    enabled: usable && me.reauthFresh,
    staleTime: 60_000,
  });
  const [hidden, setHidden] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!usable || hidden || !offer.data?.offer) return null;
  const gone = () => {
    setHidden(true);
    qc.setQueryData(OFFER, { offer: false });
  };
  return (
    // Its own page gutter: the card sits above whichever page of the area is open.
    <div className="cc-page" style={{ paddingBottom: 0 }}>
      <section className="cc-card cc-stack" aria-labelledby="passkey-offer-title" data-testid="passkey-offer">
        <h2 id="passkey-offer-title" className="cc-h2">
          {t('passkey.offerTitle')}
        </h2>
        <p>{t('passkey.offerText')}</p>
        {error ? <Alert kind="warning">{error}</Alert> : null}
        <div className="cc-row">
          <Button
            variant="primary"
            isDisabled={busy}
            onPress={async () => {
              setBusy(true);
              setError(null);
              try {
                await addPasskey({});
                void qc.invalidateQueries({ queryKey: PASSKEYS });
                showToast({ message: t('passkey.added'), kind: 'success' });
                gone();
              } catch (err) {
                setError(addErrorText(t, err));
                setBusy(false);
              }
            }}
          >
            {t('passkey.add')}
          </Button>
          <Button
            onPress={() => {
              snooze(me.id);
              gone();
            }}
          >
            {t('passkey.offerLater')}
          </Button>
          <Button
            variant="ghost"
            onPress={() => {
              gone();
              void call(Auth.dismissPasskeyOffer, {}).catch(() => snooze(me.id));
            }}
          >
            {t('passkey.offerNever')}
          </Button>
        </div>
      </section>
    </div>
  );
}
