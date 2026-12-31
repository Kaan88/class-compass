import { and, asc, desc, eq, gt, gte, inArray, isNull, lt, ne, sql } from 'drizzle-orm';
import type { Me } from '../../../shared/contracts/auth.ts';
import type { Proof } from '../../../shared/contracts/ownAccount.ts';
import { foldForSearch } from '../../../shared/text/turkish.ts';
import type { Db } from '../../db/client.ts';
import { authAttempts, mcpTokens, oneTimeTokens, sessions, users } from '../../db/schema.ts';
import { revokeOAuthForUser } from '../mcp/oauth/store.ts';
import { tx } from '../../db/client.ts';
import { authEmail } from '../../lib/authEmail.ts';
import { emailResetEnabled } from '../../lib/mailer.ts';
import { audit } from '../../lib/audit.ts';
import type { AppDeps, Actor, SessionRow, UserRow } from '../../lib/context.ts';
import { hashPassword, hashPin, newId, randomToken, tokenHash, verifyPassword, verifyPin } from '../../lib/crypto.ts';
import { AppError, invalid, notFound } from '../../lib/errors.ts';
import { describeDevice } from '../../lib/device.ts';
import { isPinUnlocked, PIN_UNLOCK_MS, SESSION_IDLE_MS } from '../../lib/http.ts';
import { getUserSetting, setUserSetting } from '../../lib/userSettings.ts';
import { endPhoneApprovals } from './phoneApprovals.ts';
import { recordSignInEvent } from './signInAlerts.ts';
import { passwordBlocked } from './signInPolicy.ts';

export const SESSION_ABSOLUTE_MS = 365 * 24 * 60 * 60 * 1000;
const LOGIN_FREE_FAILURES = 5;
const IP_FREE_FAILURES = 30;
const LOGIN_ATTEMPT_AGE_MS = 48 * 60 * 60_000;
const LOGIN_ATTEMPT_ROWS = 10_000;
const LOGIN_PRUNE_EVERY = 256;
/**
 * Wrong current passwords at the re-authentication step (S40, D-228), counted per account across every
 * address and session, besides the route limit (per address): free failures, then the same escalating
 * lockout as a sign-in (1, 2, 4 … 30 minutes). An eligible recent passwordless sign-in bypasses this check.
 */
const REAUTH_FREE_FAILURES = 5;
const reauthKey = (userId: string) => `reauth:user:${userId}`;
/** Ends a lock on re-authentication: the person proved themselves another way (a password reset, a sign-in with the password). */
export const clearReauthFailures = (db: Db, userId: string) => clearFailures(db, reauthKey(userId));
/** The account's own sign-in lock (wrong passwords at the sign-in form). */
export const clearLoginFailures = (db: Db, userId: string) => clearFailures(db, `login:user:${userId}`);
const PIN_FREE_FAILURES = 5;
const PIN_REVOKE_FAILURES = 10;
const PIN_LOCKOUT_MS = 5 * 60 * 1000;

export const normaliseLogin = (login: string) => foldForSearch(login.trim());
export const loginNameHash = (pepper: string, login: string) => tokenHash(pepper, `login:name:${normaliseLogin(login)}`);

/** How long a session made by an email link, code or invite counts as re-authentication (S13b, D-108). */
export const FRESH_SIGN_IN_MS = 15 * 60 * 1000;

/**
 * A session signed in with an email link, code, invite, Google, a passkey or the operator's sign-in server within FRESH_SIGN_IN_MS (re-authentication for email-link accounts).
 * Never `phone` (D-357): nobody proved themselves on that screen, so a sign-in won by a relayed QR code must not be able to change the account.
 */
const FRESH_METHODS: ReadonlyArray<SessionRow['authMethod']> = ['email_link', 'invite', 'google', 'passkey', 'sso'];
export const isFreshEmailSession = (session: SessionRow, now: number) => FRESH_METHODS.includes(session.authMethod) && now - session.createdAt <= FRESH_SIGN_IN_MS;

/**
 * A password account without a password yet (S35): created by invite and signed in without using the
 * invite, through the operator's sign-in server while passwords are on (D-213). Anything that asks for
 * the current password answers PASSWORD_NOT_SET; the person opens the invite link to choose one.
 */
export const passwordNotSet = (user: UserRow) => user.signInMethod === 'password' && user.passwordHash === '';
const noPasswordYet = () => new AppError('UNAUTHENTICATED', 'This account has no password yet: open the invite link to choose one', { reason: 'PASSWORD_NOT_SET' });

export function toMe(db: Db, user: UserRow, session: SessionRow, now: number): Me {
  return {
    kind: 'user',
    id: user.id,
    displayName: user.displayName,
    role: user.role,
    locale: user.locale,
    textScale: user.textScale,
    density: getUserSetting(db, user.id, 'area.density'),
    mustChangePassword: user.mustChangePassword,
    hasPin: user.pinHash !== null,
    signInMethod: user.signInMethod,
    hasEmail: user.email !== null,
    passwordNotSet: passwordNotSet(user),
    reauthFresh: isFreshEmailSession(session, now),
    classroomMode: session.classroomMode,
    pinUnlockedUntil: session.pinUnlockedUntil,
    pinUnlocked: isPinUnlocked(session, now),
    ...(getUserSetting(db, user.id, 'tour.offer') === 'open' ? { tourOffer: true as const } : {}),
  };
}

function attemptState(db: Db, key: string) {
  return db.select().from(authAttempts).where(eq(authAttempts.key, key)).get();
}

// Escalating lockout after the free failures: 1, 2, 4 … 30 minutes.
function lockUntil(failures: number, freeFailures: number, now: number) {
  const over = failures - freeFailures;
  return over > 0 ? now + Math.min(30, 2 ** (over - 1)) * 60_000 : null;
}

function recordFailure(db: Db, key: string, now: number, freeFailures: number, cur: ReturnType<typeof attemptState> | null = attemptState(db, key)) {
  const failures = (cur?.failures ?? 0) + 1;
  const lockedUntil = lockUntil(failures, freeFailures, now);
  db.insert(authAttempts)
    .values({ key, failures, lockedUntil, updatedAt: now })
    .onConflictDoUpdate({ target: authAttempts.key, set: { failures, lockedUntil, updatedAt: now } })
    .run();
  return lockedUntil !== null && (cur?.lockedUntil ?? 0) <= now;
}

function clearFailures(db: Db, key: string) {
  db.delete(authAttempts).where(eq(authAttempts.key, key)).run();
}

function assertNotLocked(db: Db, key: string, now: number) {
  const s = attemptState(db, key);
  if (s?.lockedUntil && s.lockedUntil > now) {
    throw new AppError('RATE_LIMITED', 'Too many attempts. Try again later.', { retryAt: s.lockedUntil });
  }
}

/** The account's own sign-in lock (wrong passwords), for a sign-in that asks for no password but respects it (D-357). */
export const assertLoginNotLocked = (db: Db, userId: string, now: number) => assertNotLocked(db, `login:user:${userId}`, now);

// Expire sign-in rows and cap unknown names separately so they cannot evict an account or
// address lock. Batch the size check so a wrong password does not need a table scan.
const loginRows = and(gte(authAttempts.key, 'login:'), lt(authAttempts.key, 'login;'));
const unknownLoginRows = and(gte(authAttempts.key, 'login:name:'), lt(authAttempts.key, 'login:name;'));
export function pruneLoginAttempts(db: Db, now: number) {
  db.delete(authAttempts).where(and(loginRows, lt(authAttempts.updatedAt, now - LOGIN_ATTEMPT_AGE_MS))).run();
  const excess = db.select({ key: authAttempts.key }).from(authAttempts).where(unknownLoginRows)
    .orderBy(desc(authAttempts.updatedAt), asc(authAttempts.key)).limit(2_147_483_647).offset(LOGIN_ATTEMPT_ROWS);
  db.delete(authAttempts).where(inArray(authAttempts.key, excess)).run();
}
const loginWrites = new WeakMap<Db, number>();
function recentLoginAttempt(db: Db, key: string, now: number) {
  const state = attemptState(db, key);
  return state && state.updatedAt >= now - LOGIN_ATTEMPT_AGE_MS ? state : undefined;
}

// Reserve space synchronously, but commit only proven failures. A correct password at the
// threshold must never be recorded as a lockout, even if other checks finish ahead of it.
const pendingLogins = new WeakMap<Db, Map<string, number>>();
function reserveLogin(db: Db, nameKey: string, ipKey: string, now: number) {
  let pending = pendingLogins.get(db);
  if (!pending) pendingLogins.set(db, pending = new Map());
  const name = recentLoginAttempt(db, nameKey, now);
  const ip = recentLoginAttempt(db, ipKey, now);
  const pendingName = pending.get(nameKey) ?? 0;
  const pendingIp = pending.get(ipKey) ?? 0;
  const nameFailures = (name?.failures ?? 0) + pendingName;
  const nameLock = name?.lockedUntil && name.lockedUntil > now ? name.lockedUntil
    : pendingName ? lockUntil(nameFailures, LOGIN_FREE_FAILURES, now) : null;
  const ipLock = ip?.lockedUntil && ip.lockedUntil > now ? ip.lockedUntil
    : pendingIp ? lockUntil((ip?.failures ?? 0) + pendingIp, IP_FREE_FAILURES, now) : null;
  const retryAt = nameLock || (nameFailures ? ipLock : null);
  if (retryAt) throw new AppError('RATE_LIMITED', 'Too many attempts. Try again later.', { retryAt });
  // A fresh name may still try during an address lock. Its first mistake counts against
  // the name, but doesn't extend the existing address lock.
  const keys = ipLock ? [nameKey] : [nameKey, ipKey];
  for (const key of keys) pending.set(key, (pending.get(key) ?? 0) + 1);
  return {
    release() {
      for (const key of keys) {
        const count = pending.get(key)!;
        if (count === 1) pending.delete(key);
        else pending.set(key, count - 1);
      }
    },
    fail(at: number) {
      for (const key of keys) {
        if (recordFailure(db, key, at, key === nameKey ? LOGIN_FREE_FAILURES : IP_FREE_FAILURES, recentLoginAttempt(db, key, at) ?? null)) {
          recordSignInEvent(db, 'passwordLockout', at);
        }
      }
      const writes = (loginWrites.get(db) ?? 0) + keys.length;
      if (writes >= LOGIN_PRUNE_EVERY) pruneLoginAttempts(db, at);
      loginWrites.set(db, writes % LOGIN_PRUNE_EVERY);
    },
  };
}

const DUMMY_HASH = await hashPassword('dummy-password-for-timing');

export interface LoginResult {
  user: UserRow;
  session: SessionRow;
  token: string;
}

export async function login(deps: AppDeps & { ip: string }, loginName: string, password: string): Promise<LoginResult> {
  const { db, config, ip } = deps;
  const user = db.select().from(users).where(eq(users.login, normaliseLogin(loginName))).get();
  const nameHash = loginNameHash(config.SECRET_PEPPER, loginName);
  // For known names keep the existing account key (including reset and phone sign-in); a
  // typed name may be a misplaced password, so unknown names are keyed only by HMAC.
  const nameKey = user ? `login:user:${user.id}` : `login:name:${nameHash}`;
  const ipKey = `login:ip:${tokenHash(config.SECRET_PEPPER, `login:ip:${ip}`)}`;
  const reservation = reserveLogin(db, nameKey, ipKey, deps.now());
  // Accounts without a password and unknown names spend the same work on an Argon2 check.
  const hash = user?.passwordHash || null;
  let ok: boolean;
  try {
    ok = await verifyPassword(hash ?? DUMMY_HASH, password);
  } finally {
    reservation.release();
  }
  const now = deps.now();
  const wrong = () => {
    reservation.fail(now);
    return new AppError('UNAUTHENTICATED', 'Incorrect sign-in details');
  };
  // While the school has switched passwords off (D-207) no password is accepted.
  if (!user || !hash || !ok || user.disabledAt || passwordBlocked(db)) throw wrong();
  // The hash took time to check. An administrator's reset (or a deactivation, or switching passwords off)
  // may have landed meanwhile: the write re-reads the account and needs the very hash that was verified
  // to still be the current one, so a password that no longer works cannot open a session after the
  // reset revoked them all (second review of S40, 2026-11-30).
  const result = tx(db, () => {
    const fresh = db.select().from(users).where(eq(users.id, user.id)).get();
    if (!fresh || fresh.disabledAt || fresh.passwordHash !== user.passwordHash || passwordBlocked(db)) return null;
    clearFailures(db, nameKey);
    clearFailures(db, ipKey);
    // A password that works at sign-in also ends a lock on re-authentication (the same person, proven).
    clearReauthFailures(db, fresh.id);
    const { session, token } = createSession(deps, { kind: 'user', userId: fresh.id }, now, SESSION_ABSOLUTE_MS, 'password');
    audit(db, { type: 'user', id: fresh.id, role: fresh.role }, { action: 'auth.login', entity: 'user', entityId: fresh.id, after: { method: 'password' } }, now);
    return { user: fresh, session, token };
  });
  if (!result) throw wrong();
  return result;
}

export function createSession(
  // A request context also carries the User-Agent, which describes a person's own session coarsely (S39, D-227).
  deps: AppDeps & { userAgent?: string | null },
  who: { kind: 'user'; userId: string } | { kind: 'student'; studentLinkId: string } | { kind: 'scorer'; scorerLinkId: string } | { kind: 'display'; displayLinkId: string },
  now: number,
  absoluteMs = SESSION_ABSOLUTE_MS,
  authMethod: SessionRow['authMethod'] = who.kind === 'student' ? 'student_link' : who.kind === 'scorer' ? 'scorer_link' : who.kind === 'display' ? 'display_link' : 'password',
) {
  const { db } = deps;
  const pepper = deps.config.SECRET_PEPPER;
  const token = randomToken();
  // A person's session made without a User-Agent is stored as "a browser, system unknown" (a real header never gives a null system), so Profile can tell it from a session older than S39 (null, null).
  const device = who.kind === 'user' ? (({ browser, os }) => (browser === null ? { browser: 'other' as const, os } : { browser, os }))(describeDevice(deps.userAgent)) : { browser: null, os: null };
  const row = {
    id: newId(),
    tokenHash: tokenHash(pepper, token),
    kind: who.kind,
    userId: who.kind === 'user' ? who.userId : null,
    studentLinkId: who.kind === 'student' ? who.studentLinkId : null,
    scorerLinkId: who.kind === 'scorer' ? who.scorerLinkId : null,
    displayLinkId: who.kind === 'display' ? who.displayLinkId : null,
    classroomMode: false,
    pinUnlockedUntil: null,
    pinFailures: 0,
    pinLockedUntil: null,
    authMethod,
    deviceBrowser: device.browser,
    deviceOs: device.os,
    createdAt: now,
    lastSeenAt: now,
    expiresAt: now + absoluteMs,
    revokedAt: null,
  } satisfies SessionRow;
  db.insert(sessions).values(row).run();
  return { session: row as SessionRow, token };
}

export function revokeSession(db: Db, sessionId: string, now: number) {
  db.update(sessions).set({ revokedAt: now }).where(eq(sessions.id, sessionId)).run();
}

/** Sessions of a person that still work: not ended, not past their end, not idle for too long (as `liveSession` decides). */
const liveUserSessions = (userId: string, now: number) =>
  and(eq(sessions.userId, userId), eq(sessions.kind, 'user'), isNull(sessions.revokedAt), gt(sessions.expiresAt, now), gt(sessions.lastSeenAt, now - SESSION_IDLE_MS));

/**
 * This very session still works for this person: not ended, not past its end, not idle for too long, and
 * the person's own (third pass, 2026-11-30). The one predicate for "is the session that asked still live"
 * inside a write transaction that followed a slow check; `liveSession` decides the same for requests.
 */
export const isUserSessionLive = (db: Db, userId: string, sessionId: string, now: number): boolean =>
  db.select({ id: sessions.id }).from(sessions).where(and(eq(sessions.id, sessionId), liveUserSessions(userId, now))).get() !== undefined;

/**
 * A person's own signed-in sessions for Profile (S39, D-227): this one first, then the most recently used.
 * Only what the person needs to recognise a device; the id is the handle for ending it (it is not the
 * cookie value, which is stored only as a hash and never leaves the server).
 */
export function listOwnSessions(db: Db, userId: string, currentSessionId: string, now: number) {
  return db
    .select()
    .from(sessions)
    .where(liveUserSessions(userId, now))
    .orderBy(desc(sessions.lastSeenAt))
    .all()
    .map((s) => ({
      id: s.id,
      current: s.id === currentSessionId,
      browser: (s.deviceBrowser ?? null) as ReturnType<typeof describeDevice>['browser'],
      os: (s.deviceOs ?? null) as ReturnType<typeof describeDevice>['os'],
      method: s.authMethod === 'password' || s.authMethod === 'email_link' || s.authMethod === 'invite' || s.authMethod === 'google' || s.authMethod === 'passkey' || s.authMethod === 'sso' || s.authMethod === 'phone' ? s.authMethod : null,
      classroomScreen: s.classroomMode,
      createdAt: s.createdAt,
      lastSeenAt: s.lastSeenAt,
    }))
    .sort((a, b) => Number(b.current) - Number(a.current));
}

const describeForAudit = (s: SessionRow) => ({ browser: s.deviceBrowser, os: s.deviceOs, signedInAt: s.createdAt });

/** Sign one of the person's other sessions out. Someone else's, an ended one or an unknown id: not found. */
export async function endOwnSession(deps: AppDeps, user: UserRow, current: SessionRow, sessionId: string, given: GivenProof) {
  if (sessionId === current.id) throw invalid('This is the session you are using; sign out instead', { reason: 'CURRENT_SESSION' });
  await assertPhoneSessionProof(deps, user, current, given);
  const now = deps.now();
  tx(deps.db, () => {
    assertAccountStillAsVerified(deps.db, user, current, now);
    const row = deps.db.select().from(sessions).where(and(eq(sessions.id, sessionId), liveUserSessions(user.id, now))).get();
    if (!row) throw notFound('Session');
    revokeSession(deps.db, row.id, now);
    endPhoneApprovals(deps.db, user.id);
    audit(deps.db, actorFor(user), { action: 'auth.session_end', entity: 'user', entityId: user.id, before: describeForAudit(row) }, now);
  });
}

/** "Sign out everywhere else": every other live session of the person ends; this one stays. AI tool tokens are not touched (D-227). */
export async function endOtherOwnSessions(deps: AppDeps, user: UserRow, current: SessionRow, shownSessionId: string, given: GivenProof): Promise<number> {
  // The confirmation named this session as "this device": if the cookie now belongs to another session (a
  // sign-in as somebody else in another tab), nothing is ended (S39 review, D-227).
  if (shownSessionId !== current.id) throw new AppError('CONFLICT', 'You are signed in differently now; look at the list again', { reason: 'WRONG_SESSION' });
  await assertPhoneSessionProof(deps, user, current, given);
  const now = deps.now();
  return tx(deps.db, () => {
    assertAccountStillAsVerified(deps.db, user, current, now);
    // The same predicate counts, ends and is audited: an expired row that was never revoked is not "ended" now.
    const ended = deps.db
      .update(sessions)
      .set({ revokedAt: now })
      .where(and(liveUserSessions(user.id, now), ne(sessions.id, current.id)))
      .run().changes;
    endPhoneApprovals(deps.db, user.id);
    if (ended > 0) audit(deps.db, actorFor(user), { action: 'auth.sessions_end_others', entity: 'user', entityId: user.id, after: { count: ended } }, now);
    return ended;
  });
}

export function revokeAllUserSessions(db: Db, userId: string, now: number, exceptSessionId?: string) {
  const cond = exceptSessionId
    ? and(eq(sessions.userId, userId), isNull(sessions.revokedAt), ne(sessions.id, exceptSessionId))
    : and(eq(sessions.userId, userId), isNull(sessions.revokedAt));
  db.update(sessions).set({ revokedAt: now }).where(cond).run();
  endPhoneApprovals(db, userId);
}

/**
 * Revoke every live AI tools token of a user (D-160, S14h1 review fix), with `revoked_by` null (the
 * system). Called wherever the account's sign-in credentials change or it is deactivated, next to
 * `revokeAllUserSessions`: a token made by someone who knew the password must not outlive the lock-out,
 * and a reactivation must not bring old tokens back. Audited when there was anything to revoke.
 */
export function revokeAllUserMcpTokens(db: Db, actor: Actor, userId: string, now: number, reason: 'deactivated' | 'password_reset' | 'password_change' | 'method_change' | 'email_change') {
  const live = and(eq(mcpTokens.userId, userId), isNull(mcpTokens.revokedAt), gt(mcpTokens.expiresAt, now));
  const n = db.select({ n: sql<number>`count(*)` }).from(mcpTokens).where(live).get()?.n ?? 0;
  if (n) db.update(mcpTokens).set({ revokedAt: now, revokedBy: null }).where(live).run();
  // OAuth (S14h2): the account's connections, their refresh tokens and codes, and requests waiting on a consent page end too.
  const connections = revokeOAuthForUser(db, userId, now, reason);
  if (!n && !connections) return 0;
  audit(db, actor, { action: 'mcp_token.revoke_all', entity: 'user', entityId: userId, after: { count: n, connections, reason } }, now);
  return n + connections;
}

/**
 * Void every unused password-reset link of a user (D-015). Called whenever the account's email,
 * password or active state changes, so a link sent to an old mailbox, or issued before an admin
 * reset after a suspected compromise, can no longer be used.
 */
export function invalidateResetTokens(db: Db, userId: string, now: number) {
  db.update(oneTimeTokens)
    .set({ usedAt: now })
    .where(and(eq(oneTimeTokens.userId, userId), eq(oneTimeTokens.kind, 'password_reset'), isNull(oneTimeTokens.usedAt)))
    .run();
}

export async function changePassword(deps: AppDeps, user: UserRow, session: SessionRow, current: string, next: string) {
  if (user.signInMethod === 'email_link') throw new AppError('CONFLICT', 'This account signs in with email links', { reason: 'EMAIL_LINK_ACCOUNT' });
  if (passwordNotSet(user)) throw noPasswordYet();
  await checkCurrentPassword(deps, user, current);
  const passwordHash = await hashPassword(next);
  const now = deps.now();
  tx(deps.db, () => {
    assertAccountStillAsVerified(deps.db, user, session, now);
    deps.db.update(users).set({ passwordHash, mustChangePassword: false, updatedAt: now }).where(eq(users.id, user.id)).run();
    revokeAllUserSessions(deps.db, user.id, now, session.id);
    invalidateResetTokens(deps.db, user.id, now);
    revokeAllUserMcpTokens(deps.db, actorFor(user), user.id, now, 'password_change');
    audit(deps.db, actorFor(user), { action: 'auth.password_change', entity: 'user', entityId: user.id }, now);
  });
}

/**
 * Called inside the write transaction of a change that first awaited a slow hash (the current password
 * check, the new hash): an administrator's reset, a deactivation or the person ending this session may
 * have happened in between (second review of S40, 2026-11-30). The account must still be active with the
 * very password hash that was verified, and the session that asked must still be live; otherwise the
 * change would overwrite the reset or act for a session that was ended.
 */
export function assertAccountStillAsVerified(db: Db, user: UserRow, session: SessionRow, now: number) {
  const fresh = db.select({ passwordHash: users.passwordHash, disabledAt: users.disabledAt }).from(users).where(eq(users.id, user.id)).get();
  if (!fresh || fresh.disabledAt || !isUserSessionLive(db, user.id, session.id, now)) throw new AppError('UNAUTHENTICATED', 'Your session has ended. Sign in again.');
  if (fresh.passwordHash !== user.passwordHash) throw new AppError('CONFLICT', 'The password of this account was changed meanwhile. Sign in again.', { reason: 'ACCOUNT_CHANGED' });
}

/**
 * Re-authentication before account changes (S13b, D-108): the current password for password accounts;
 * for email-link accounts a fresh email sign-in on this session (link, code or invite in the last
 * 15 minutes), since they have no password.
 */
export async function assertReauth(deps: AppDeps, user: UserRow, session: SessionRow, currentPassword: string | undefined) {
  if (user.signInMethod === 'email_link') {
    if (!isFreshEmailSession(session, deps.now())) throw new AppError('UNAUTHENTICATED', 'Sign in again with a fresh email link first', { reason: 'REAUTH_REQUIRED' });
    return;
  }
  // A password account that has just signed in without typing it (a passkey, the operator's sign-in
  // server) has proven itself the same way an email-link account does: no second proof for 15 minutes.
  if (isFreshEmailSession(session, deps.now())) return;
  if (passwordNotSet(user)) throw noPasswordYet();
  await checkCurrentPassword(deps, user, currentPassword);
}

export interface GivenProof {
  pin?: string | undefined;
  currentPassword?: string | undefined;
}

/**
 * What shows that the teacher is there (D-357), by the existing re-authentication rules (D-108, D-228): a
 * passwordless sign-in on this session in the last 15 minutes is enough; otherwise the PIN, which a teacher
 * types every day; an account without a PIN types its password, and one with neither signs in again.
 */
export function proofFor(user: UserRow, session: SessionRow, now: number): Proof {
  if (isFreshEmailSession(session, now)) return 'none';
  if (user.pinHash) return 'pin';
  return user.signInMethod === 'password' && user.passwordHash ? 'password' : 'signin';
}

/** Checks what `proofFor` asks for. The PIN's own count, pause and sign-out (PIN-7) guard a session somebody else is holding. */
export async function assertProof(deps: AppDeps, user: UserRow, session: SessionRow, given: GivenProof) {
  if (proofFor(user, session, deps.now()) !== 'pin') return assertReauth(deps, user, session, given.currentPassword);
  if (!given.pin) throw invalid('Type your PIN', { reason: 'PHONE_PIN_NEEDED' });
  await unlockPin(deps, user, session, given.pin);
}

/**
 * Ending other sessions and removing a passkey are free for an ordinary session (D-227: they only take away).
 * A session that a yes on a phone made (D-357) needs a proof: nobody proved themselves on that screen, and
 * whoever won it with a relayed code would otherwise sign the owner's phone out, and with it the way to end
 * this very session. Signing itself out stays free. The same proof stands before a teacher's own AI connection
 * (`aiConnections/routes.ts`): one added from such a screen would stay after the sign-out and receive the
 * teacher's assistant chats.
 */
export const proofOfPhoneSession = (user: UserRow, session: SessionRow, now: number): Proof => (session.authMethod === 'phone' ? proofFor(user, session, now) : 'none');
export async function assertPhoneSessionProof(deps: AppDeps, user: UserRow, session: SessionRow, given: GivenProof) {
  if (proofOfPhoneSession(user, session, deps.now()) !== 'none') await assertProof(deps, user, session, given);
}

/**
 * The current password of a signed-in account (S40, D-228): refused while the account's own lockout
 * runs (even for the right password, as at sign-in), a wrong one counts against the account, a right
 * one clears the count. The lockout is the account's, so a second address or session does not reset it.
 * The attempt is counted BEFORE the slow hash is checked (check the lock, record a failure, verify, clear
 * it on success): the code between the check and the record never awaits, so a burst of parallel guesses
 * is counted one by one and at most the free ones plus one get through, never all of them.
 * A missing password is no guess (a page that does not know it needs one sends none) and counts for nothing.
 */
async function checkCurrentPassword(deps: AppDeps, user: UserRow, password: string | undefined) {
  const wrong = () => new AppError('UNAUTHENTICATED', 'Current password is incorrect', { reason: 'WRONG_PASSWORD' });
  const key = reauthKey(user.id);
  const now = deps.now();
  assertNotLocked(deps.db, key, now);
  if (!password || !user.passwordHash) throw wrong();
  recordFailure(deps.db, key, now, REAUTH_FREE_FAILURES);
  if (!(await verifyPassword(user.passwordHash, password))) throw wrong();
  clearReauthFailures(deps.db, user.id);
}

export async function setPin(deps: AppDeps, user: UserRow, session: SessionRow, currentPassword: string | undefined, pin: string) {
  await assertReauth(deps, user, session, currentPassword);
  const pinHash = await hashPin(deps.config.SECRET_PEPPER, pin);
  const now = deps.now();
  tx(deps.db, () => {
    assertAccountStillAsVerified(deps.db, user, session, now);
    deps.db.update(users).set({ pinHash, updatedAt: now }).where(eq(users.id, user.id)).run();
    endPhoneApprovals(deps.db, user.id);
    audit(deps.db, actorFor(user), { action: 'auth.pin_set', entity: 'user', entityId: user.id }, now);
  });
}

export function enterClassroom(deps: AppDeps, user: UserRow, session: SessionRow) {
  if (user.role !== 'teacher') throw new AppError('FORBIDDEN', 'Classroom mode is for teacher accounts');
  if (!user.pinHash) throw new AppError('VALIDATION', 'Set a PIN before using classroom mode', { reason: 'PIN_NOT_SET' });
  deps.db.update(sessions).set({ classroomMode: true, pinUnlockedUntil: null }).where(eq(sessions.id, session.id)).run();
}

export function leaveClassroom(deps: AppDeps, session: SessionRow) {
  deps.db.update(sessions).set({ classroomMode: false, pinUnlockedUntil: null }).where(eq(sessions.id, session.id)).run();
}

export function lockNow(deps: AppDeps, session: SessionRow) {
  deps.db.update(sessions).set({ pinUnlockedUntil: null }).where(eq(sessions.id, session.id)).run();
}

/** PIN unlock with per-session lockout (PIN-7). 10 failures revoke the session entirely. */
/**
 * Lockout details for the client (PIN-7, D-032): `retryAfterMs` is RELATIVE so the lock screen counts
 * down from the moment it received the answer and never compares server time with its own clock;
 * `attemptsBeforeSignOut` lets it warn before the failure that revokes the session.
 */
function pinLockoutDetails(lockedUntil: number, failures: number, now: number) {
  return { retryAt: lockedUntil, retryAfterMs: Math.max(0, lockedUntil - now), failures, attemptsBeforeSignOut: Math.max(0, PIN_REVOKE_FAILURES - failures) };
}

export async function unlockPin(deps: AppDeps, user: UserRow, session: SessionRow, pin: string): Promise<number> {
  let now = deps.now();
  if (session.pinLockedUntil && session.pinLockedUntil > now) {
    throw new AppError('PIN_LOCKED_OUT', 'Too many wrong PINs. Wait and try again.', pinLockoutDetails(session.pinLockedUntil, session.pinFailures, now));
  }
  if (!user.pinHash) throw new AppError('VALIDATION', 'No PIN set', { reason: 'PIN_NOT_SET' });
  const ok = await verifyPin(deps.config.SECRET_PEPPER, user.pinHash, pin);
  now = deps.now();
  // Checks that overlap (two requests sent at once) each started from the same row. What counts is the
  // row as it is NOW: the increment and the transition (pause, sign-out) are decided in one synchronous
  // transaction from the current state, and a pause or sign-out is counted for the summary only by the
  // check that caused it (second review of S40/S43, 2026-11-30).
  type Outcome =
    | { kind: 'unlocked'; until: number }
    | { kind: 'ended' }
    | { kind: 'locked'; until: number; failures: number }
    | { kind: 'wrong'; failures: number };
  const outcome = tx(deps.db, (): Outcome => {
    // The session as it is NOW, by the common live predicate (ended, past its end or idle: gone), and the
    // account still active.
    const row = deps.db.select().from(sessions).where(and(eq(sessions.id, session.id), liveUserSessions(user.id, now))).get();
    if (!row) return { kind: 'ended' };
    if (row.pinLockedUntil && row.pinLockedUntil > now) return { kind: 'locked', until: row.pinLockedUntil, failures: row.pinFailures };
    if (ok) {
      // The check awaited: the PIN may have been replaced (or cleared, or the account deactivated) since the
      // hash was read, and the old PIN must not finish this unlock (third pass, D-228 / S40).
      const fresh = deps.db.select({ pinHash: users.pinHash, disabledAt: users.disabledAt }).from(users).where(eq(users.id, user.id)).get();
      if (!fresh || fresh.disabledAt !== null) return { kind: 'ended' };
      if (fresh.pinHash !== user.pinHash) throw new AppError('CONFLICT', 'The PIN of this account was changed meanwhile. Try again.', { reason: 'ACCOUNT_CHANGED' });
      const until = now + PIN_UNLOCK_MS;
      deps.db.update(sessions).set({ pinUnlockedUntil: until, pinFailures: 0, pinLockedUntil: null }).where(eq(sessions.id, session.id)).run();
      return { kind: 'unlocked', until };
    }
    const failures = row.pinFailures + 1;
    if (failures >= PIN_REVOKE_FAILURES) {
      revokeSession(deps.db, session.id, now);
      recordSignInEvent(deps.db, 'pinSignOut', now);
      audit(deps.db, actorFor(user), { action: 'auth.pin_session_revoked', entity: 'session', entityId: session.id }, now);
      return { kind: 'ended' };
    }
    const pinLockedUntil = failures >= PIN_FREE_FAILURES ? now + PIN_LOCKOUT_MS : null;
    deps.db.update(sessions).set({ pinFailures: failures, pinLockedUntil }).where(eq(sessions.id, session.id)).run();
    audit(deps.db, actorFor(user), { action: 'auth.pin_failed', entity: 'session', entityId: session.id, after: { failures } }, now);
    if (pinLockedUntil) {
      recordSignInEvent(deps.db, 'pinPause', now);
      return { kind: 'locked', until: pinLockedUntil, failures };
    }
    return { kind: 'wrong', failures };
  });
  switch (outcome.kind) {
    case 'unlocked':
      return outcome.until;
    case 'ended':
      throw new AppError('UNAUTHENTICATED', 'Too many wrong PINs. Sign in again.');
    case 'locked':
      throw new AppError('PIN_LOCKED_OUT', 'Too many wrong PINs. Wait and try again.', pinLockoutDetails(outcome.until, outcome.failures, now));
    case 'wrong':
      throw new AppError('UNAUTHENTICATED', 'Wrong PIN', {
        reason: 'WRONG_PIN',
        failures: outcome.failures,
        triesBeforePause: Math.max(0, PIN_FREE_FAILURES - outcome.failures),
        attemptsBeforeSignOut: Math.max(0, PIN_REVOKE_FAILURES - outcome.failures),
      });
  }
}

export const actorFor = (user: UserRow): Actor => ({ type: 'user', id: user.id, role: user.role });

export interface NewUserInput {
  login: string;
  displayName: string;
  role: 'admin' | 'teacher';
  email?: string | null;
  mustChangePassword?: boolean;
  locale?: 'en' | 'tr';
  /** D-359: an account made for a new person: offer the guided tour once. Never set by a seed. */
  offerTour?: boolean;
}

function assertNewUserValid(db: Db, input: NewUserInput, password: string | null): string {
  const login = normaliseLogin(input.login);
  if (!/^[\p{L}\p{N}._@-]{3,64}$/u.test(login)) throw new AppError('VALIDATION', 'Login must be 3–64 letters, digits or . _ @ -');
  if (password !== null && password.length < 10) throw new AppError('VALIDATION', 'Password must be at least 10 characters');
  if (db.select({ id: users.id }).from(users).where(eq(users.login, login)).get()) throw new AppError('CONFLICT', 'Login already in use', { reason: 'LOGIN_TAKEN' });
  return login;
}

/** Used by the CLI (initial admin, ACC-3) and the admin module. */
export async function createUser(db: Db, input: NewUserInput & { password: string }, actor: Actor, now: number): Promise<UserRow> {
  assertNewUserValid(db, input, input.password);
  const passwordHash = await hashPassword(input.password);
  return insertUser(db, input, passwordHash, actor, now);
}

/**
 * Synchronous insert with a pre-computed password hash, so callers can create accounts inside a
 * transaction together with other rows (e.g. the demo seed). Re-validates the login.
 */
export function insertUser(db: Db, input: NewUserInput, passwordHash: string, actor: Actor, now: number): UserRow {
  const login = assertNewUserValid(db, input, null);
  const row: UserRow = {
    id: newId(),
    login,
    email: input.email?.trim().toLowerCase() || null,
    displayName: input.displayName.trim(),
    role: input.role,
    passwordHash,
    pinHash: null,
    locale: input.locale ?? 'en',
    textScale: 100,
    mustChangePassword: input.mustChangePassword ?? false,
    signInMethod: 'password',
    emailVerifiedAt: null,
    googleSub: null,
    ssoSub: null,
    timeUpClipFileId: null,
    disabledAt: null,
    createdAt: now,
    updatedAt: now,
  };
  db.insert(users).values(row).run();
  if (input.offerTour) setUserSetting(db, row.id, 'tour.offer', 'open', now);
  audit(db, actor, { action: 'user.create', entity: 'user', entityId: row.id, after: { login, role: row.role, displayName: row.displayName } }, now);
  return row;
}

// ---------------------------------------------------------------- email password reset (D-015)
export const RESET_TOKEN_MS = 60 * 60 * 1000;
const RESET_MAX_PER_HOUR = 3;
const SYSTEM: Actor = { type: 'system', id: null };

/**
 * Sends a single-use, 1-hour reset link when SMTP is configured and an active account has this
 * email. The caller always answers `{ ok: true }` (no account enumeration). Tokens are stored as
 * HMAC hashes; the link carries the token in the URL fragment so it never reaches server logs.
 */
export function requestPasswordReset(deps: AppDeps, emailInput: string): void {
  if (!emailResetEnabled(deps)) return;
  const email = emailInput.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+$/u.test(email)) return;
  const { db } = deps;
  const now = deps.now();
  const matches = db
    .select()
    .from(users)
    .where(and(sql`lower(${users.email}) = ${email}`, isNull(users.disabledAt)))
    .all()
    // Email-link accounts have no password to reset (D-108); they sign in with a link instead. The same
    // goes for every account while the school has switched passwords off (D-207).
    .filter((u) => u.signInMethod === 'password' && !passwordBlocked(db));
  for (const user of matches) {
    const token = randomToken();
    const sent = tx(db, () => {
      const recent = db
        .select({ n: sql<number>`count(*)` })
        .from(oneTimeTokens)
        .where(and(eq(oneTimeTokens.userId, user.id), eq(oneTimeTokens.kind, 'password_reset'), gt(oneTimeTokens.createdAt, now - RESET_TOKEN_MS)))
        .get()?.n ?? 0;
      if (recent >= RESET_MAX_PER_HOUR) return false;
      // Only the newest link works.
      db.update(oneTimeTokens)
        .set({ usedAt: now })
        .where(and(eq(oneTimeTokens.userId, user.id), eq(oneTimeTokens.kind, 'password_reset'), isNull(oneTimeTokens.usedAt)))
        .run();
      db.insert(oneTimeTokens)
        .values({ id: newId(), kind: 'password_reset', userId: user.id, tokenHash: tokenHash(deps.config.SECRET_PEPPER, token), expiresAt: now + RESET_TOKEN_MS, usedAt: null, createdAt: now })
        .run();
      audit(db, SYSTEM, { action: 'auth.password_reset_requested', entity: 'user', entityId: user.id }, now);
      return true;
    });
    if (!sent) continue;
    const link = `${new URL(deps.config.PUBLIC_ORIGIN).origin}/reset-password#token=${token}`;
    void deps
      .mailer!.send({
        to: user.email!,
        ...authEmail(deps.config.origins.main, user, { kind: 'reset', link }),
      })
      .catch(() => {
        /* delivery failures are not reported to the requester (no enumeration) */
      });
  }
}

export async function completePasswordReset(deps: AppDeps, token: string, newPassword: string): Promise<void> {
  const { db } = deps;
  const hash = tokenHash(deps.config.SECRET_PEPPER, token);
  const invalidLink = () => new AppError('VALIDATION', 'This reset link is invalid or has expired', { reason: 'RESET_TOKEN_INVALID' });
  const find = () =>
    db
      .select()
      .from(oneTimeTokens)
      .where(and(eq(oneTimeTokens.tokenHash, hash), eq(oneTimeTokens.kind, 'password_reset'), isNull(oneTimeTokens.usedAt), gt(oneTimeTokens.expiresAt, deps.now())))
      .get();
  const row = find();
  if (!row) throw invalidLink();
  const passwordHash = await hashPassword(newPassword);
  tx(db, () => {
    const fresh = find(); // re-check inside the transaction: single use even under races
    if (!fresh) throw invalidLink();
    const user = db.select().from(users).where(eq(users.id, fresh.userId)).get();
    if (!user || user.disabledAt || passwordBlocked(db)) throw invalidLink();
    const now = deps.now();
    db.update(oneTimeTokens).set({ usedAt: now }).where(eq(oneTimeTokens.id, fresh.id)).run();
    db.update(users).set({ passwordHash, mustChangePassword: false, signInMethod: 'password', updatedAt: now }).where(eq(users.id, user.id)).run();
    revokeAllUserSessions(db, user.id, now);
    // Codes asked for in a session (a pending address change, method or policy switch) stop too (D-214).
    db.update(oneTimeTokens)
      .set({ usedAt: now })
      .where(and(eq(oneTimeTokens.userId, user.id), inArray(oneTimeTokens.kind, ['email_method', 'email_policy', 'email_change']), isNull(oneTimeTokens.usedAt)))
      .run();
    revokeAllUserMcpTokens(db, actorFor(user), user.id, now, 'password_reset');
    clearFailures(db, `login:user:${user.id}`);
    clearReauthFailures(db, user.id);
    audit(db, actorFor(user), { action: 'auth.password_reset_email', entity: 'user', entityId: user.id }, now);
  });
}
