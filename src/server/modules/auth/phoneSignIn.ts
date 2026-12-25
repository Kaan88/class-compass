/**
 * "Sign in with your phone" (D-357): a teacher signs in on a classroom screen by scanning its QR code with a
 * phone that is signed in, and saying yes there.
 *
 * Two secrets that never meet. The QR code holds only `token` (in the URL fragment): it lets a signed-in
 * teacher look at the request and answer it, and collects nothing. The screen's own `secret` is only in its
 * HttpOnly cookie: it collects the session, and approves nothing. A photograph of the QR code therefore gives
 * a pupil nothing, and the session goes only to the browser that asked. Both are random, kept as HMACs,
 * work once and live two minutes.
 *
 * What a yes needs: a teacher account (never an administrator), a session that is not in classroom mode (not
 * even with the PIN unlocked: a classroom screen is no phone), the short code the teacher compared, and a
 * proof that the person is there (`proofFor`), because a new session outlives the moment somebody holds an
 * unlocked phone. Everything is checked again in the transaction that writes the yes, and once more when the
 * screen collects: the switch, the account, and that the phone's session is still live, so ending it, a
 * password reset or a deactivation in between ends the sign-in too.
 *
 * Every refusal of a token or secret (unknown, used, expired, of another browser) is the same answer.
 */
import crypto from 'node:crypto';
import { and, eq, gt, inArray, lte, sql } from 'drizzle-orm';
import { PHONE_APPROVE_PATH } from '../../../shared/contracts/phoneSignIn.ts';
import { tx, type Db } from '../../db/client.ts';
import { phoneSignIns, sessions, users } from '../../db/schema.ts';
import { audit } from '../../lib/audit.ts';
import type { AppDeps, SessionRow, UserRow } from '../../lib/context.ts';
import { newId, randomToken, timingSafeEqualStr, tokenHash } from '../../lib/crypto.ts';
import { describeDevice } from '../../lib/device.ts';
import { AppError, invalid, notFound } from '../../lib/errors.ts';
import { getSchoolSettings } from '../school/policy.ts';
import { signInCodesLocked } from './emailSignIn.ts';
import { actorFor, assertLoginNotLocked, assertReauth, createSession, isFreshEmailSession, isUserSessionLive, SESSION_ABSOLUTE_MS, unlockPin, type LoginResult } from './service.ts';
import { recordSignInEvent } from './signInAlerts.ts';

/** How long a QR code works, from the moment it is shown until the screen has its session. */
export const PHONE_SIGN_IN_MS = 2 * 60_000;
/** Open requests of the whole school at once; more are refused, so nobody can fill the table. */
export const PHONE_MAX_OPEN = 200;
/** New QR codes per address in 15 minutes (a school's screens share one address). */
export const PHONE_STARTS_PER_ADDRESS = 60;
/** Polls per address and minute: thirty a minute from each of about thirty screens. */
export const PHONE_POLLS_PER_ADDRESS = 900;
/** Screens one account may sign in within `ACCOUNT_WINDOW_MS`, whatever phone or address it uses. */
export const PHONE_APPROVALS_PER_ACCOUNT = 10;
const ACCOUNT_WINDOW_MS = 15 * 60_000;
/**
 * The short code: digits and consonants that cannot be taken for one another across a room (no 0/O, 1/I/L,
 * 5/S, 8/B, 2/Z), none that Turkish lacks, and no vowels, so it never spells a word on a classroom screen.
 */
export const PHONE_CODE_ALPHABET = 'CDFHJKMNPRTVY34679';
export const PHONE_CODE_LENGTH = 4;

export const phoneSignInEnabled = (db: Db): boolean => getSchoolSettings(db).phoneSignIn;
export const phoneCookieName = (deps: Pick<AppDeps, 'config'>) => (deps.config.isProd ? '__Host-cc-phone' : 'cc_phone');

/** Switched off, the endpoints are not there. */
function assertEnabled(db: Db) {
  if (!phoneSignInEnabled(db)) throw notFound('Page');
}
/** The one answer for an unknown, used or expired token or secret, and for another browser's request. */
const notWorking = () => new AppError('UNAUTHENTICATED', 'This sign-in does not work any more', { reason: 'PHONE_SIGN_IN_INVALID' });

type Row = typeof phoneSignIns.$inferSelect;
const OPEN = ['pending', 'approved'] as const;

function makeCode(db: Db, now: number): string {
  for (;;) {
    let code = '';
    for (let i = 0; i < PHONE_CODE_LENGTH; i++) code += PHONE_CODE_ALPHABET[crypto.randomInt(PHONE_CODE_ALPHABET.length)];
    // No two open requests show the same code, so a code that matches means this very screen.
    const taken = db.select({ id: phoneSignIns.id }).from(phoneSignIns).where(and(eq(phoneSignIns.code, code), gt(phoneSignIns.expiresAt, now))).get();
    if (!taken) return code;
  }
}

/** The request of the screen's cookie, whatever its state; null when there is none. */
function byScreen(deps: AppDeps, secret: string | undefined): Row | null {
  if (!secret) return null;
  return deps.db.select().from(phoneSignIns).where(eq(phoneSignIns.screenHash, tokenHash(deps.config.SECRET_PEPPER, secret))).get() ?? null;
}

/** The open request of a QR code's token, not yet answered. */
function openByToken(deps: AppDeps, token: string, now: number): Row {
  const row = deps.db
    .select()
    .from(phoneSignIns)
    .where(and(eq(phoneSignIns.approveHash, tokenHash(deps.config.SECRET_PEPPER, token)), eq(phoneSignIns.status, 'pending'), gt(phoneSignIns.expiresAt, now)))
    .get();
  if (!row) throw notWorking();
  return row;
}

// ---------------------------------------------------------------- the screen
export function startPhoneSignIn(deps: AppDeps & { userAgent?: string | null }, previousSecret: string | undefined) {
  assertEnabled(deps.db);
  const { db } = deps;
  const now = deps.now();
  // 128 bits keep the QR code coarse enough to be read from a distance; the screen's own secret has 256.
  const token = randomToken(16);
  const secret = randomToken();
  const { browser, os } = describeDevice(deps.userAgent);
  return tx(db, () => {
    // One open request per browser: a new code ends the one before it.
    const previous = byScreen(deps, previousSecret);
    if (previous?.status === 'pending') db.delete(phoneSignIns).where(eq(phoneSignIns.id, previous.id)).run();
    const open = db.select({ n: sql<number>`count(*)` }).from(phoneSignIns).where(and(inArray(phoneSignIns.status, OPEN), gt(phoneSignIns.expiresAt, now))).get()!.n;
    if (open >= PHONE_MAX_OPEN) throw new AppError('RATE_LIMITED', 'Too many sign-ins are waiting. Try again in a few minutes.');
    const id = newId();
    const code = makeCode(db, now);
    db.insert(phoneSignIns)
      .values({
        id,
        approveHash: tokenHash(deps.config.SECRET_PEPPER, token),
        screenHash: tokenHash(deps.config.SECRET_PEPPER, secret),
        code,
        deviceBrowser: browser,
        deviceOs: os,
        createdAt: now,
        expiresAt: now + PHONE_SIGN_IN_MS,
      })
      .run();
    return { requestId: id, secret, link: `${deps.config.origins.main}${PHONE_APPROVE_PATH}#t=${token}`, code, expiresInMs: PHONE_SIGN_IN_MS };
  });
}

type Collected = { status: 'waiting' } | { status: 'denied' } | { status: 'signed_in'; signedIn: LoginResult };

/**
 * The screen's poll. `requestId` ties the page to its cookie: with two tabs the cookie belongs to the newer
 * QR code, and the older tab must not collect what was approved for the other.
 */
export function collectPhoneSignIn(deps: AppDeps & { userAgent?: string | null }, secret: string | undefined, requestId: string): Collected {
  assertEnabled(deps.db);
  const { db } = deps;
  const now = deps.now();
  // Refusals are thrown after the transaction, so what it spent stays spent.
  const result = tx(db, (): Collected | null => {
    const row = byScreen(deps, secret);
    if (!row || !timingSafeEqualStr(row.id, requestId) || row.expiresAt <= now || row.status === 'used') return null;
    if (row.status === 'pending') return { status: 'waiting' };
    db.update(phoneSignIns).set({ status: 'used' }).where(eq(phoneSignIns.id, row.id)).run();
    if (row.status === 'denied') return { status: 'denied' };
    const user = db.select().from(users).where(eq(users.id, row.approvedBy!)).get();
    if (!user || !mayUse(user) || !isUserSessionLive(db, user.id, row.approverSessionId!, now)) return null;
    const { session, token } = createSession(deps, { kind: 'user', userId: user.id }, now, SESSION_ABSOLUTE_MS, 'phone');
    audit(db, actorFor(user), { action: 'auth.login', entity: 'user', entityId: user.id, after: { method: 'phone' } }, now);
    return { status: 'signed_in', signedIn: { user, session, token } };
  });
  if (!result) throw notWorking();
  return result;
}

/** The page is left or asks for a new code. Only its own, still open request; true when there was one. */
export function cancelPhoneSignIn(deps: AppDeps, secret: string | undefined, requestId: string): boolean {
  assertEnabled(deps.db);
  const row = byScreen(deps, secret);
  if (!row || !timingSafeEqualStr(row.id, requestId)) return false;
  if (row.status === 'pending') deps.db.delete(phoneSignIns).where(eq(phoneSignIns.id, row.id)).run();
  // After a yes the screen has not collected, too: nobody is in front of it any more. The row stays for the account's count.
  else if (row.status === 'approved') deps.db.update(phoneSignIns).set({ status: 'used' }).where(eq(phoneSignIns.id, row.id)).run();
  else return false;
  return true;
}

// ---------------------------------------------------------------- the phone
/** Active teachers whose password is their own; an administrator signs in on the screen itself. */
const mayUse = (user: UserRow) => user.role === 'teacher' && user.disabledAt === null && !user.mustChangePassword;

/** The `teacher` access class lets a classroom screen with its PIN unlocked through; it must not approve either. */
function assertPhone(session: SessionRow) {
  if (session.classroomMode) throw new AppError('FORBIDDEN', 'A device in classroom mode cannot approve a sign-in', { reason: 'PHONE_IN_CLASSROOM_MODE' });
}

type Proof = 'none' | 'pin' | 'password' | 'signin';
/**
 * What shows that the teacher holds the phone, by the existing re-authentication rules (D-108, D-228): a
 * passwordless sign-in on this phone in the last 15 minutes is enough; otherwise the PIN, which a teacher
 * types every day; an account without a PIN types its password, and one with neither signs in again.
 */
function proofFor(user: UserRow, session: SessionRow, now: number): Proof {
  if (isFreshEmailSession(session, now)) return 'none';
  if (user.pinHash) return 'pin';
  return user.signInMethod === 'password' && user.passwordHash ? 'password' : 'signin';
}

export function inspectPhoneSignIn(deps: AppDeps, user: UserRow, session: SessionRow, token: string) {
  assertEnabled(deps.db);
  assertPhone(session);
  const now = deps.now();
  const row = openByToken(deps, token, now);
  return { code: row.code, browser: row.deviceBrowser, os: row.deviceOs, requestedAt: row.createdAt, expiresInMs: row.expiresAt - now, proof: proofFor(user, session, now) };
}

function assertAccountMayApprove(db: Db, userId: string, now: number) {
  assertLoginNotLocked(db, userId, now);
  if (signInCodesLocked(db, userId, now)) throw new AppError('RATE_LIMITED', 'Too many attempts. Try again later.');
  const recent = db
    .select({ n: sql<number>`count(*)` })
    .from(phoneSignIns)
    .where(and(eq(phoneSignIns.approvedBy, userId), gt(phoneSignIns.approvedAt, now - ACCOUNT_WINDOW_MS)))
    .get()!.n;
  if (recent >= PHONE_APPROVALS_PER_ACCOUNT) throw new AppError('RATE_LIMITED', 'Too many screens signed in. Try again later.');
}

export async function approvePhoneSignIn(deps: AppDeps, user: UserRow, session: SessionRow, input: { token: string; code: string; pin?: string | undefined; currentPassword?: string | undefined }) {
  assertEnabled(deps.db);
  assertPhone(session);
  const { db } = deps;
  const shown = openByToken(deps, input.token, deps.now());
  if (!timingSafeEqualStr(shown.code, input.code)) {
    // The page sends the code it showed, so another one is a page made to look like ours or a mixed-up
    // request: it ends, and the answer says no more than for any other request that does not work.
    refuse(deps, user, shown, 'wrong_code');
    throw notWorking();
  }
  assertAccountMayApprove(db, user.id, deps.now());
  const proof = proofFor(user, session, deps.now());
  if (proof === 'pin') {
    if (!input.pin) throw invalid('Type your PIN', { reason: 'PHONE_PIN_NEEDED' });
    // The PIN's own count, pause and sign-out (PIN-7) guard a phone somebody else is holding.
    await unlockPin(deps, user, session, input.pin);
  } else {
    await assertReauth(deps, user, session, input.currentPassword);
  }
  const now = deps.now();
  tx(db, () => {
    assertEnabled(db);
    const row = openByToken(deps, input.token, now);
    const freshUser = db.select().from(users).where(eq(users.id, user.id)).get();
    const freshSession = db.select().from(sessions).where(eq(sessions.id, session.id)).get();
    if (!freshUser || !mayUse(freshUser) || !freshSession || !isUserSessionLive(db, user.id, session.id, now)) throw new AppError('UNAUTHENTICATED', 'Your session has ended. Sign in again.');
    if (freshUser.pinHash !== user.pinHash || freshUser.passwordHash !== user.passwordHash) throw new AppError('CONFLICT', 'The account was changed meanwhile. Try again.', { reason: 'ACCOUNT_CHANGED' });
    assertPhone(freshSession);
    assertAccountMayApprove(db, user.id, now);
    db.update(phoneSignIns).set({ status: 'approved', approvedBy: user.id, approverSessionId: session.id, approvedAt: now }).where(eq(phoneSignIns.id, row.id)).run();
    audit(db, actorFor(user), { action: 'auth.phone_approve', entity: 'user', entityId: user.id, after: { browser: row.deviceBrowser, os: row.deviceOs } }, now);
  });
}

/** Ends a request from the phone's side: audited, and counted for the administrators' daily summary (D-231). */
function refuse(deps: AppDeps, user: UserRow, row: Row, why: 'no' | 'wrong_code') {
  const now = deps.now();
  tx(deps.db, () => {
    deps.db.update(phoneSignIns).set({ status: 'denied' }).where(and(eq(phoneSignIns.id, row.id), eq(phoneSignIns.status, 'pending'))).run();
    audit(deps.db, actorFor(user), { action: 'auth.phone_deny', entity: 'user', entityId: user.id, after: { browser: row.deviceBrowser, os: row.deviceOs, why } }, now);
  });
  recordSignInEvent(deps.db, 'phone', now);
}

export function denyPhoneSignIn(deps: AppDeps, user: UserRow, token: string) {
  assertEnabled(deps.db);
  refuse(deps, user, openByToken(deps, token, deps.now()), 'no');
}

// ---------------------------------------------------------------- housekeeping
/** The school switched it off: nothing that is open, or approved and not collected, works any more. */
export function endAllPhoneSignIns(db: Db) {
  db.delete(phoneSignIns).run();
}

/** Rows stay for the per-account count after they expired, then go (the notifications tick, every five minutes). */
export function purgePhoneSignIns(deps: Pick<AppDeps, 'db' | 'now'>): number {
  return deps.db.delete(phoneSignIns).where(lte(phoneSignIns.expiresAt, deps.now() - ACCOUNT_WINDOW_MS)).run().changes;
}
