/**
 * Sign-in alerts (S43, D-231): what the daily summary for administrators counts.
 *
 * The alert stores one counter per hour and kind (`sign_in_events`), never an address, login name,
 * IP or account. The once-a-day summary adds the recent counters into one notice (`signInAlert`,
 * `shared/notifications.ts`). Shared by the server (writer, summary) and the client (the notice).
 */
import { z } from 'zod';

/**
 * A sign-in that was refused, by the way the person tried to sign in. `phone` (D-357): a screen that asked for
 * a sign-in it had no working request for, a phone that sent another code, and every "No" on a phone.
 */
export const SIGN_IN_FAILURE_KINDS = ['password', 'emailLink', 'emailCode', 'google', 'passkey', 'sso', 'phone'] as const;
export type SignInFailureKind = (typeof SIGN_IN_FAILURE_KINDS)[number];

/**
 * A lock that began: password guesses for a login name or repeated guesses from one address
 * (which does not block login names with no recent failure), the sign-in code path of an account,
 * a classroom PIN pause, and a session ended by ten wrong PINs. A wrong PIN on its own is not counted.
 */
export const SIGN_IN_LOCKOUT_KINDS = ['passwordLockout', 'codeLockout', 'pinPause', 'pinSignOut'] as const;

/** A sign-in page request refused for coming too often (the rate limit), counted apart from wrong tries. */
export const SIGN_IN_REFUSED_KINDS = ['tooManyRequests'] as const;

export const SIGN_IN_EVENT_KINDS = [...SIGN_IN_FAILURE_KINDS, ...SIGN_IN_LOCKOUT_KINDS, ...SIGN_IN_REFUSED_KINDS] as const;
export const SignInEventKind = z.enum(SIGN_IN_EVENT_KINDS);
export type SignInEventKind = (typeof SIGN_IN_EVENT_KINDS)[number];

/** Counts per kind; a kind that did not happen is absent. */
export type SignInCounts = Partial<Record<SignInEventKind, number>>;

const HOUR_MS = 3600_000;
/** The start of the UTC hour containing `ms`. */
export const hourBucket = (ms: number): number => Math.floor(ms / HOUR_MS) * HOUR_MS;

/** Use the same school-local date and time format in the notice and the email. */
export const SIGN_IN_WINDOW_DATE_OPTIONS = { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' } as const;

/** Hourly counters older than this are deleted. */
export const SIGN_IN_EVENT_RETENTION_DAYS = 14;
/** Today's summary is due at this hour in the school timezone. Before then only yesterday can catch up. */
export const SIGN_IN_SUMMARY_HOUR = 7;
/** First run: last 24 hours. Later runs start where the previous summary ended, up to seven days back. */
export const SIGN_IN_FIRST_WINDOW_MS = 24 * 3600_000;
export const SIGN_IN_MAX_WINDOW_MS = 7 * 24 * 3600_000;

export const signInTotal = (c: SignInCounts): number => SIGN_IN_EVENT_KINDS.reduce((n, k) => n + (c[k] ?? 0), 0);
