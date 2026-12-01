/** Passkey autofill (S44, D-232): the pieces the sign-in forms and `PasskeyAutofill` share. */

/** The field's `autocomplete` that lets the browser list passkeys in it (`webauthn` must come last). */
export const AUTOFILL_TOKENS = 'username webauthn';

/** The email-link form's field is an address, not a saved user name: only an address may fill it. */
export const AUTOFILL_TOKENS_EMAIL = 'email webauthn';

/** Passkey autofill starts again this often: the server's challenge lives 5 minutes (D-210). */
export const AUTOFILL_REARM_MS = 4 * 60_000;

/** A request the browser ends at once (or the person cancels at the fingerprint prompt) starts again after this. */
export const AUTOFILL_BACKOFF_MS = 1000;
/** A request that ended sooner than this counts as a quick repeat... */
export const AUTOFILL_QUICK_MS = 3000;
/** ...and after this many in a row autofill stops until the page is reloaded (a browser that refuses at once must not loop). */
export const AUTOFILL_MAX_QUICK = 5;
/** A start that failed (offline, a server limit) waits twice as long each time, up to this; coming back online or showing the tab ends the wait. */
export const AUTOFILL_START_BACKOFF_MAX_MS = 60_000;
/** How long to wait after the n-th start failure in a row (n from 1). Never ends autofill: only a ceremony the browser refuses at once does. */
export const startBackoffMs = (failures: number) => Math.min(AUTOFILL_BACKOFF_MS * 2 ** Math.max(0, failures - 1), AUTOFILL_START_BACKOFF_MAX_MS);
/** The timer stops restarting a request on a page nobody has come back to for this long (a forgotten tab). */
export const AUTOFILL_IDLE_MS = 60 * 60_000;

/**
 * "The passkey button's own sign-in is running". Autofill and the button share the server's one
 * sign-in challenge cookie, so the button first waits for an autofill start that is already on its way
 * (`begin`), and autofill, which checks `running` after its own start, then waits for the button's `end` and goes on.
 */
let explicit = false;
let inflight: Promise<unknown> | null = null;
const waiting = new Set<() => void>();
export const explicitSignIn = {
  begin(): Promise<void> {
    explicit = true;
    return inflight ? inflight.then(() => undefined, () => undefined) : Promise.resolve();
  },
  end() {
    explicit = false;
    waiting.forEach((resolve) => resolve());
    waiting.clear();
  },
  running: () => explicit,
  /** Autofill waits here while the button runs, and goes on when the button is done (cancelled or failed). */
  ended: (): Promise<void> => (explicit ? new Promise<void>((resolve) => waiting.add(resolve)) : Promise.resolve()),
};

/** Autofill's start request, so the button can wait for it. */
export function trackAutofillStart<T>(p: Promise<T>): Promise<T> {
  inflight = p;
  const clear = () => {
    if (inflight === p) inflight = null;
  };
  p.then(clear, clear);
  return p;
}
