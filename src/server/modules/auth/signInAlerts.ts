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
import * as phone from '../../../shared/contracts/phoneSignIn.ts';
import { hourBucket, type SignInEventKind, type SignInFailureKind } from '../../../shared/signInAlerts.ts';
import { tx, type Db } from '../../db/client.ts';
import { signInEvents } from '../../db/schema.ts';
import { AppError } from '../../lib/errors.ts';

// Rate-limit replies are raised before the handler. Match the registered route rather than the
// requested URL, and leave account recovery and other non-sign-in requests out.
const signInPaths = new Set<string>([
  auth.login, auth.requestEmailLink, auth.completeEmailLink, auth.completeEmailCode, auth.chooseEmailAccount,
  auth.startGoogleSignIn, auth.completeGoogleSignIn, auth.chooseGoogleAccount,
  auth.startSsoSignIn, auth.completeSsoSignIn, auth.chooseSsoAccount, auth.startPasskeySignIn, auth.finishPasskeySignIn, auth.choosePasskeyAccount,
  phone.startPhoneSignIn, phone.collectPhoneSignIn,
].map((endpoint) => endpoint.path));
export const isSignInPath = (path: string | undefined): boolean => path !== undefined && signInPaths.has(path);

const addToCounter = (db: Db, bucket: number, kind: SignInEventKind, n: number) =>
  db.insert(signInEvents)
    .values({ bucket, kind, count: n })
    .onConflictDoUpdate({ target: [signInEvents.bucket, signInEvents.kind], set: { count: sql`${signInEvents.count} + ${n}` } })
    .run();

/**
 * Refused requests (the rate limit's 429 and a lock's `RATE_LIMITED`) are the one count an attacker can
 * make as fast as the network allows, so they are not written one by one (second review of S43,
 * 2026-11-30): they are added up in memory per UTC hour and kind and written in batches by
 * `flushSignInEvents` (every minute from `main.ts`, before each summary, and when the app closes). A crash
 * or kill loses at most the refusals of the last minute while flushing works (D-231; a failed flush keeps them queued and holds the summary back). The queue is a few numbers per hour;
 * it holds no address, IP or account.
 */
const queued = new WeakMap<Db, Map<string, { bucket: number; kind: SignInEventKind; n: number }>>();
const FLUSH_BATCH = 50;
/** How often `main.ts` writes the queued counts. */
export const SIGN_IN_FLUSH_MS = 60_000;

function queueSignInEvent(db: Db, kind: SignInEventKind, now: number): void {
  const bucket = hourBucket(now);
  let q = queued.get(db);
  if (!q) queued.set(db, (q = new Map()));
  const key = `${bucket}:${kind}`;
  const cur = q.get(key);
  if (cur) cur.n += 1;
  else q.set(key, { bucket, kind, n: 1 });
}

/** Writes the queued counts, at most `FLUSH_BATCH` counters per transaction. Never throws; what failed stays queued. */
export function flushSignInEvents(db: Db): number {
  const q = queued.get(db);
  if (!q || q.size === 0) return 0;
  let written = 0;
  const entries = [...q.entries()];
  for (let i = 0; i < entries.length; i += FLUSH_BATCH) {
    const batch = entries.slice(i, i + FLUSH_BATCH);
    try {
      tx(db, () => {
        for (const [, e] of batch) addToCounter(db, e.bucket, e.kind, e.n);
      });
    } catch {
      continue; // counted again with the next flush
    }
    for (const [key, e] of batch) {
      const cur = q.get(key);
      // Counts that arrived while the batch was written (none, the write is synchronous) stay.
      if (cur && cur.n <= e.n) q.delete(key);
      else if (cur) cur.n -= e.n;
      written += e.n;
    }
  }
  return written;
}

/**
 * Counts of closed hours that are still waiting in memory (third pass, 2026-11-30): a flush that failed
 * leaves its batch queued, and a summary of a window that includes such an hour would be written without
 * them and never count them later. The summary asks before it closes a window ending at `bucket`.
 */
export function hasQueuedBefore(db: Db, bucket: number): boolean {
  for (const e of queued.get(db)?.values() ?? []) if (e.bucket < bucket) return true;
  return false;
}

/** Adds one to the counter of `kind` for the current hour. Never throws; refused requests are queued, the rest written now. */
export function recordSignInEvent(db: Db, kind: SignInEventKind, now: number): void {
  if (kind === 'tooManyRequests') return queueSignInEvent(db, kind, now);
  try {
    addToCounter(db, hourBucket(now), kind, 1);
  } catch {
    // Counting is a courtesy to the administrators; a sign-in must not fail because of it.
  }
}

/**
 * A refusal that keeps the generic public answer of a wrong proof (no one learns whether an account is
 * locked) but was caused by a lock, e.g. a valid email code presented while the account's code lock
 * runs. Marked here so `countSignInError` counts it as a refused request, not as a failed code.
 */
const lockRefusals = new WeakSet<AppError>();
export const markLockRefusal = (err: AppError): AppError => {
  lockRefusals.add(err);
  return err;
};

/**
 * A public sign-in route refused with `err`: a wrong or unusable proof (`UNAUTHENTICATED`) counts as a
 * failed sign-in of `kind`; `RATE_LIMITED` (an account or address in its lock, or too many tries)
 * counts as a refused request. Anything else (a malformed request, a method that is switched off)
 * is neither.
 */
export function countSignInError(db: Db, kind: SignInFailureKind, err: unknown, now: number): void {
  if (!(err instanceof AppError)) return;
  if (lockRefusals.has(err)) recordSignInEvent(db, 'tooManyRequests', now);
  else if (err.code === 'UNAUTHENTICATED') recordSignInEvent(db, kind, now);
  else if (err.code === 'RATE_LIMITED') recordSignInEvent(db, 'tooManyRequests', now);
}
