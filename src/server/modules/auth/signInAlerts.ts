/**
 * Counting failed sign-ins and lockouts (S43, D-231), the input of the daily summary for
 * administrators (`notifications/signInSummary.ts`).
 *
 * What is stored is a number per hour and kind (`sign_in_events`) and nothing else: no address, login
 * name, IP or account. That is deliberate. A failed attempt usually comes from someone the school does
 * not know, whose address is personal data the school has no reason to keep, and a table of attempts
 * would be one more thing an attacker could grow. Recording never changes what a sign-in answers: a
 * failure to count is swallowed.
 *
 * Where it is called: `countSignInError` wraps the public sign-in routes (`routes.ts`) and counts the
 * refusal the route is about to send, outside every transaction (a refusal rolls the work of the call
 * back, and the count must stay); the lockouts are counted where they begin (`service.ts`,
 * `emailSignIn.ts`); the rate limit's own 429 is counted in `app.ts`.
 */
import { sql } from 'drizzle-orm';
import * as auth from '../../../shared/contracts/auth.ts';
import type { SignInEventKind, SignInFailureKind } from '../../../shared/signInAlerts.ts';
import type { Db } from '../../db/client.ts';
import { signInEvents } from '../../db/schema.ts';
import { AppError } from '../../lib/errors.ts';

const HOUR_MS = 3600_000;

// Rate-limit replies are raised before the handler. Match the registered route rather than the
// requested URL, and leave account recovery and other non-sign-in requests out.
const signInPaths = new Set<string>([
  auth.login, auth.requestEmailLink, auth.completeEmailLink, auth.completeEmailCode,
  auth.startGoogleSignIn, auth.completeGoogleSignIn, auth.chooseGoogleAccount,
  auth.startSsoSignIn, auth.completeSsoSignIn, auth.chooseSsoAccount, auth.startPasskeySignIn, auth.finishPasskeySignIn,
].map((endpoint) => endpoint.path));
export const isSignInPath = (path: string | undefined): boolean => path !== undefined && signInPaths.has(path);

/** The start of the hour (UTC) `ms` falls in. */
export const hourBucket = (ms: number): number => Math.floor(ms / HOUR_MS) * HOUR_MS;

/** Adds one to the counter of `kind` for the current hour. Never throws. */
export function recordSignInEvent(db: Db, kind: SignInEventKind, now: number): void {
  try {
    db.insert(signInEvents)
      .values({ bucket: hourBucket(now), kind, count: 1 })
      .onConflictDoUpdate({ target: [signInEvents.bucket, signInEvents.kind], set: { count: sql`${signInEvents.count} + 1` } })
      .run();
  } catch {
    // Counting is a courtesy to the administrators; a sign-in must not fail because of it.
  }
}

/**
 * A public sign-in route refused with `err`: a wrong or unusable proof (`UNAUTHENTICATED`) counts as a
 * failed sign-in of `kind`; `RATE_LIMITED` (an account or address in its lock, or too many tries)
 * counts as a refused request. Anything else (a malformed request, a method that is switched off)
 * is neither.
 */
export function countSignInError(db: Db, kind: SignInFailureKind, err: unknown, now: number): void {
  if (!(err instanceof AppError)) return;
  if (err.code === 'UNAUTHENTICATED') recordSignInEvent(db, kind, now);
  else if (err.code === 'RATE_LIMITED') recordSignInEvent(db, 'tooManyRequests', now);
}
