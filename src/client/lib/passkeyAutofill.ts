/** Passkey autofill (S44, D-232): the pieces the sign-in forms and `PasskeyAutofill` share. */

/** The field's `autocomplete` that lets the browser list passkeys in it (`webauthn` must come last). */
export const AUTOFILL_TOKENS = 'username webauthn';

/** Passkey autofill starts again this often: the server's challenge lives 5 minutes (D-210). */
export const AUTOFILL_REARM_MS = 4 * 60_000;
