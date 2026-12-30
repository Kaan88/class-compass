/**
 * Account invites and email-link sign-in (S13b, D-108).
 *
 * - Invite: an administrator creates the account and gets a single-use link (7 days, HMAC-hashed,
 *   revocable, regenerable; only the newest works), emailed when SMTP is configured. The invite page
 *   lets the person choose a password or (teachers only) email-link sign-in. Using an emailed invite
 *   proves the address.
 * - Email-link sign-in: "Email me a sign-in link" always answers the same (a request id, no account
 *   enumeration); only active teacher accounts that chose email-link get an email. The email has a
 *   link (15 minutes, single use, token in the URL fragment; the landing page POSTs, so a scanner that
 *   pre-fetches the link cannot use it) and a 6-digit code bound to the request id of the device that
 *   asked (5 tries). Rate limits: per address on the route, 3 emails per account per 15 minutes.
 *   Wrong codes are also counted per account across all its codes: after 10 within 24 hours the code
 *   path is closed for that account for 24 hours (only the emailed link works), so nobody can keep
 *   asking for new codes and guessing them.
 * - Changing an account's email, deactivating it or an admin password reset revokes its pending
 *   invites and unused sign-in links (`revokeEmailLinks`), so a mail sent to an old or wrong address
 *   cannot be used later (D-015); an email change also clears the "verified" mark.
 * - Changing the own address (S35, D-214): after re-authentication a code goes to the new address; the
 *   pending address lives in a sealed HttpOnly cookie; typing the code changes it (`applyEmailChange`,
 *   shared with the administrator's edit) and a notice goes to the old address.
 * - Switching method: to email-link needs the current password and a code emailed to the address;
 *   back to password needs a fresh email sign-in. Administrators always keep passwords.
 * - School policy (S30, D-207): while the school has switched passwords off, an invite offers no
 *   password, nobody can switch back to one, and administrators sign in with email links too
 *   (`signInPolicy.ts`). Switching it on is confirmed with a code emailed to the administrator.
 * Tokens and codes are stored as HMAC hashes with the server pepper; nothing secret is audited.
 */
import crypto from 'node:crypto';
import { and, desc, eq, gt, inArray, isNull, sql } from 'drizzle-orm';
import { authEmail } from '../../lib/authEmail.ts';
import { tx, type Db } from '../../db/client.ts';
import { authAttempts, oneTimeTokens, sessions, users } from '../../db/schema.ts';
import { audit } from '../../lib/audit.ts';
import type { Actor, AppDeps, SessionRow, UserRow } from '../../lib/context.ts';
import { hashPassword, newId, openSecret, randomToken, sealSecret, timingSafeEqualStr, tokenHash } from '../../lib/crypto.ts';
import { AppError, invalid, notFound } from '../../lib/errors.ts';
import { notify } from '../../lib/notify.ts';
import { emailResetEnabled, type MailMessage } from '../../lib/mailer.ts';
import { markLockRefusal, recordSignInEvent } from './signInAlerts.ts';
import { emailLinkRequired, passwordBlocked, passwordlessAllowed } from './signInPolicy.ts';
import { CHOICE_TTL_MS, MAX_CHOICES, type Choice, type SignedIn } from './providerSignIn.ts';
import { endPhoneApprovals } from './phoneApprovals.ts';
import { actorFor, assertAccountStillAsVerified, createSession, invalidateResetTokens, isFreshEmailSession, revokeAllUserMcpTokens, revokeAllUserSessions, SESSION_ABSOLUTE_MS, toMe } from './service.ts';

export const INVITE_MS = 7 * 24 * 60 * 60 * 1000;
export const EMAIL_LINK_MS = 15 * 60 * 1000;
export const CODE_MAX_ATTEMPTS = 5;
const EMAILS_PER_ACCOUNT = 3;
/** Wrong codes per account (across all its codes) before the code path closes, and for how long. */
export const CODE_FAILURES_PER_ACCOUNT = 10;
export const CODE_LOCK_MS = 24 * 60 * 60 * 1000;
const SYSTEM: Actor = { type: 'system', id: null };

/** Email-link sign-in (and emailed invites) need SMTP (D-015, D-108). */
export const emailLinkEnabled = emailResetEnabled;

const origin = (deps: AppDeps) => new URL(deps.config.PUBLIC_ORIGIN).origin;
const hashOf = (deps: AppDeps, purpose: string, value: string) => tokenHash(deps.config.SECRET_PEPPER, `${purpose}:${value}`);
const newCode = () => String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');

function sendQuietly(deps: AppDeps, to: string, mail: Omit<MailMessage, 'to'>) {
  void deps.mailer!.send({ to, ...mail }).catch(() => {
    /* delivery failures are not reported (no enumeration); the admin can always copy an invite link */
  });
}

/**
 * Emailed 6-digit codes, one kind per purpose (S35 review): the public sign-in ('email_signin', link +
 * code, bound to the request id of the device that asked), switching to email links ('email_method'),
 * switching passwords off ('email_policy') and changing the own address ('email_change'); the last
 * three are bound to the session that asked. Each kind has its own limit of emails, its own "only the
 * newest works" rule and its own count of wrong codes, so a signed-out request for someone's address
 * can neither use up, nor cancel, nor lock a code that the person asked for in their own session, and
 * the public endpoints, which read only 'email_signin', can never match one of the others.
 */
export type CodeKind = 'email_signin' | 'email_method' | 'email_policy' | 'email_change';
const SESSION_CODE_KINDS = ['email_method', 'email_policy', 'email_change'] as const;
type Mail = 'signin' | 'methodcode' | 'policycode' | 'emailchange';
const KIND_OF: Record<Mail, CodeKind> = { signin: 'email_signin', methodcode: 'email_method', policycode: 'email_policy', emailchange: 'email_change' };

function activeTokens(db: Db, kind: 'invite' | CodeKind, where: ReturnType<typeof eq>, now: number) {
  return db
    .select()
    .from(oneTimeTokens)
    .where(and(eq(oneTimeTokens.kind, kind), where, isNull(oneTimeTokens.usedAt), isNull(oneTimeTokens.revokedAt), gt(oneTimeTokens.expiresAt, now)));
}
function activeToken(db: Db, kind: 'invite' | CodeKind, where: ReturnType<typeof eq>, now: number) {
  return activeTokens(db, kind, where, now).get();
}

/**
 * Pending invites and every unused emailed link or code of the account, of every code kind, stop
 * working. Called when the address changes (`applyEmailChange`, by the person or an administrator), the
 * account is deactivated or its password is reset (D-015, D-108, D-214).
 */
export function revokeEmailLinks(db: Db, userId: string, now: number) {
  revokePendingInvites(db, userId, now);
  db.update(oneTimeTokens)
    .set({ usedAt: now })
    .where(and(eq(oneTimeTokens.userId, userId), inArray(oneTimeTokens.kind, ['email_signin', ...SESSION_CODE_KINDS]), isNull(oneTimeTokens.usedAt)))
    .run();
}

// ---------------------------------------------------------------- wrong codes per account
/** The public sign-in keeps its key from before S35; the session-bound kinds count on their own. */
const codeKey = (kind: CodeKind, userId: string) => (kind === 'email_signin' ? `emailcode:user:${userId}` : `emailcode:${kind}:user:${userId}`);
function codeLocked(db: Db, kind: CodeKind, userId: string, now: number): boolean {
  const s = db.select().from(authAttempts).where(eq(authAttempts.key, codeKey(kind, userId))).get();
  return Boolean(s?.lockedUntil && s.lockedUntil > now);
}
/** The lock on the account's sign-in codes runs (D-357: signing in with the phone respects it). */
export const signInCodesLocked = (db: Db, userId: string, now: number): boolean => codeLocked(db, 'email_signin', userId, now);
function recordCodeFailure(db: Db, kind: CodeKind, userId: string, now: number) {
  const key = codeKey(kind, userId);
  const cur = db.select().from(authAttempts).where(eq(authAttempts.key, key)).get();
  // The window restarts after a quiet day; within it every wrong code counts, whichever code it was for.
  const failures = cur && now - cur.updatedAt < CODE_LOCK_MS ? cur.failures + 1 : 1;
  const lockedUntil = failures >= CODE_FAILURES_PER_ACCOUNT ? now + CODE_LOCK_MS : null;
  db.insert(authAttempts)
    .values({ key, failures, lockedUntil, updatedAt: now })
    .onConflictDoUpdate({ target: authAttempts.key, set: { failures, lockedUntil, updatedAt: now } })
    .run();
  // Only public sign-in codes count, not Profile or school-settings confirmation codes (D-231).
  if (kind === 'email_signin' && lockedUntil !== null && (cur?.lockedUntil ?? 0) <= now) recordSignInEvent(db, 'codeLockout', now);
}

function getUser(db: Db, id: string): UserRow {
  const u = db.select().from(users).where(eq(users.id, id)).get();
  if (!u) throw notFound('Account');
  return u;
}

// ---------------------------------------------------------------- invites
export interface InviteOut {
  link: string;
  expiresAt: number;
  emailed: boolean;
}

/** Pending invite of an account (admin list). */
export function inviteStatus(db: Db, userId: string, now: number): { pending: boolean; expiresAt: number | null } {
  const row = db
    .select({ expiresAt: oneTimeTokens.expiresAt })
    .from(oneTimeTokens)
    .where(and(eq(oneTimeTokens.kind, 'invite'), eq(oneTimeTokens.userId, userId), isNull(oneTimeTokens.usedAt), isNull(oneTimeTokens.revokedAt), gt(oneTimeTokens.expiresAt, now)))
    .orderBy(desc(oneTimeTokens.createdAt))
    .get();
  return { pending: Boolean(row), expiresAt: row?.expiresAt ?? null };
}

function revokePendingInvites(db: Db, userId: string, now: number) {
  db.update(oneTimeTokens)
    .set({ revokedAt: now })
    .where(and(eq(oneTimeTokens.kind, 'invite'), eq(oneTimeTokens.userId, userId), isNull(oneTimeTokens.usedAt), isNull(oneTimeTokens.revokedAt)))
    .run();
}

/**
 * New invite for an account (creation or "send a new invite"): the previous one stops working. The
 * link is returned to the administrator (copy / QR) and emailed when SMTP is configured and the account
 * has an address. Existing sign-in details keep working until the invite is used.
 */
export function issueInvite(deps: AppDeps, user: UserRow, actor: Actor): InviteOut {
  const now = deps.now();
  const token = randomToken();
  const willEmail = emailLinkEnabled(deps) && Boolean(user.email);
  const expiresAt = now + INVITE_MS;
  tx(deps.db, () => {
    revokePendingInvites(deps.db, user.id, now);
    deps.db
      .insert(oneTimeTokens)
      .values({ id: newId(), kind: 'invite', userId: user.id, tokenHash: tokenHash(deps.config.SECRET_PEPPER, token), expiresAt, usedAt: null, sentByEmail: willEmail, createdBy: actor.id, createdAt: now })
      .run();
    audit(deps.db, actor, { action: 'auth.invite_issue', entity: 'user', entityId: user.id, after: { expiresAt, emailed: willEmail } }, now);
  });
  const link = `${origin(deps)}/invite#token=${token}`;
  if (willEmail) {
    sendQuietly(deps, user.email!, authEmail(origin(deps), user, { kind: 'invite', link, login: user.login }));
  }
  return { link, expiresAt, emailed: willEmail };
}

export function revokeInvite(deps: AppDeps, userId: string, actor: Actor) {
  const now = deps.now();
  tx(deps.db, () => {
    getUser(deps.db, userId);
    revokePendingInvites(deps.db, userId, now);
    audit(deps.db, actor, { action: 'auth.invite_revoke', entity: 'user', entityId: userId }, now);
  });
}

const inviteInvalid = () => new AppError('VALIDATION', 'This invite link is not valid any more. Ask your administrator for a new one.', { reason: 'INVITE_INVALID' });

function findInvite(deps: AppDeps, token: string) {
  const row = activeToken(deps.db, 'invite', eq(oneTimeTokens.tokenHash, tokenHash(deps.config.SECRET_PEPPER, token)), deps.now());
  if (!row) throw inviteInvalid();
  const user = getUser(deps.db, row.userId);
  if (user.disabledAt) throw inviteInvalid();
  return { row, user };
}

function emailLinkState(deps: AppDeps, user: UserRow) {
  const allowed = passwordlessAllowed(deps.db, user);
  const reason = !emailLinkEnabled(deps) ? ('SMTP_NOT_CONFIGURED' as const) : !user.email ? ('NO_EMAIL' as const) : null;
  // D-207: while the school has switched passwords off, an invite offers no password.
  return { passwordAllowed: !passwordBlocked(deps.db), emailLinkAllowed: allowed, emailLinkAvailable: allowed && reason === null, emailLinkUnavailableReason: allowed ? reason : null };
}

export function inspectInvite(deps: AppDeps, token: string) {
  const { row, user } = findInvite(deps, token);
  return { displayName: user.displayName, login: user.login, role: user.role, locale: user.locale, ...emailLinkState(deps, user), expiresAt: row.expiresAt };
}

export async function acceptInvite(deps: AppDeps, ip: string, input: { token: string; method: 'password' | 'email_link'; password?: string | undefined }) {
  const first = findInvite(deps, input.token);
  if (input.method === 'email_link') {
    const st = emailLinkState(deps, first.user);
    if (!st.emailLinkAllowed) throw new AppError('FORBIDDEN', 'Administrator accounts sign in with a password', { reason: 'ADMIN_PASSWORD_REQUIRED' });
    if (!st.emailLinkAvailable) throw invalid('Email sign-in is not available', { reason: st.emailLinkUnavailableReason ?? 'SMTP_NOT_CONFIGURED' });
  } else if (passwordBlocked(deps.db)) throw emailLinkRequired();
  else if (!input.password) throw invalid('Choose a password', { reason: 'PASSWORD_REQUIRED' });
  const passwordHash = input.method === 'password' ? await hashPassword(input.password!) : '';
  const now = deps.now();
  const result = tx(deps.db, () => {
    const { row, user } = findInvite(deps, input.token); // single use, also under races
    if (input.method === 'password' && passwordBlocked(deps.db)) throw emailLinkRequired(); // the policy was switched on meanwhile
    deps.db.update(oneTimeTokens).set({ usedAt: now }).where(eq(oneTimeTokens.id, row.id)).run();
    const verified = row.sentByEmail ? now : user.emailVerifiedAt;
    deps.db
      .update(users)
      .set({ passwordHash, signInMethod: input.method, mustChangePassword: false, emailVerifiedAt: verified, updatedAt: now })
      .where(eq(users.id, user.id))
      .run();
    revokeAllUserSessions(deps.db, user.id, now);
    invalidateResetTokens(deps.db, user.id, now);
    audit(deps.db, actorFor(user), { action: 'auth.invite_accept', entity: 'user', entityId: user.id, after: { method: input.method, emailVerified: verified !== null } }, now);
    // An email-link choice on an invite that was not emailed must prove the address first.
    if (input.method === 'email_link' && !row.sentByEmail) return { user: getUser(deps.db, user.id), signIn: false };
    const s = createSession(deps, { kind: 'user', userId: user.id }, now, SESSION_ABSOLUTE_MS, 'invite');
    audit(deps.db, actorFor(user), { action: 'auth.login', entity: 'user', entityId: user.id, after: { method: 'invite' } }, now);
    return { user: getUser(deps.db, user.id), signIn: true, session: s.session, token: s.token };
  });
  if (!result.signIn) {
    const requestId = sendSignInEmail(deps, result.user);
    return { status: 'check_email' as const, requestId, user: result.user, session: null, token: null };
  }
  void ip;
  return { status: 'signed_in' as const, requestId: null, user: result.user, session: result.session!, token: result.token! };
}

// ---------------------------------------------------------------- email-link sign-in
/**
 * Issue a code (and, for the public sign-in, a link) of the mail's kind for one account and email it;
 * returns the request id the code is bound to. Older unused rows of the same kind and account stop
 * working; other kinds are untouched. Null when the per-account limit of that kind is hit.
 */
/**
 * One row of a mailed code for one account (inside the caller's transaction): false when the account's
 * limit of that kind is reached. Older unused rows of the same kind and account stop working.
 * `tokenValue` is what is hashed into the unique `token_hash` (the mailed link's token, or for the other
 * accounts of one mail a value derived from it that is never mailed, D-282).
 */
function reserveCodeRow(deps: AppDeps, user: UserRow, kind: CodeKind, tokenValue: string, code: string, binding: string, now: number): boolean {
  const recent =
    deps.db
      .select({ n: sql<number>`count(*)` })
      .from(oneTimeTokens)
      .where(and(eq(oneTimeTokens.userId, user.id), eq(oneTimeTokens.kind, kind), gt(oneTimeTokens.createdAt, now - EMAIL_LINK_MS)))
      .get()?.n ?? 0;
  if (recent >= EMAILS_PER_ACCOUNT) return false;
  deps.db
    .update(oneTimeTokens)
    .set({ usedAt: now })
    .where(and(eq(oneTimeTokens.userId, user.id), eq(oneTimeTokens.kind, kind), isNull(oneTimeTokens.usedAt)))
    .run();
  deps.db
    .insert(oneTimeTokens)
    .values({
      id: newId(),
      kind,
      userId: user.id,
      tokenHash: tokenHash(deps.config.SECRET_PEPPER, tokenValue),
      expiresAt: now + EMAIL_LINK_MS,
      usedAt: null,
      codeHash: hashOf(deps, 'code', code),
      bindingHash: hashOf(deps, 'bind', binding),
      codeAttempts: 0,
      createdAt: now,
    })
    .run();
  audit(deps.db, SYSTEM, { action: kind === 'email_signin' ? 'auth.email_link_requested' : 'auth.email_code_requested', entity: 'user', entityId: user.id }, now);
  return true;
}

function issueSignIn(deps: AppDeps, user: UserRow, requestId: string, binding: string, mail: Mail, to = user.email!): string | null {
  const kind = KIND_OF[mail];
  const now = deps.now();
  const token = randomToken();
  const code = newCode();
  const ok = tx(deps.db, () => reserveCodeRow(deps, user, kind, token, code, binding, now));
  if (!ok) return null;
  const link = `${origin(deps)}/signin-link#token=${token}`;
  sendQuietly(deps, to, authEmail(origin(deps), user, mail === 'signin' ? { kind: mail, link, code } : { kind: mail, code }));
  return requestId;
}

function sendSignInEmail(deps: AppDeps, user: UserRow): string {
  const requestId = randomToken();
  issueSignIn(deps, user, requestId, requestId, 'signin');
  return requestId;
}

/**
 * S48 (D-282): one mail for the accounts that share an address. One link and one code; each account
 * gets its own row (its own limit, wrong-code count and "only the newest works"), all bound to the same
 * request id and the same code. The first account's row holds the link's token; the others hold a
 * value derived from it that is never mailed, so the link finds them only through that row. An account
 * at its limit is left out; nobody left, no mail. The mail names nobody when it serves several.
 */
function issueSharedSignIn(deps: AppDeps, accounts: UserRow[], requestId: string): number {
  const now = deps.now();
  const token = randomToken();
  const code = newCode();
  const got = tx(deps.db, () => {
    const kept: UserRow[] = [];
    // The first account that gets a row holds the link's token (an account at its limit gets no row).
    for (const u of accounts) if (reserveCodeRow(deps, u, 'email_signin', kept.length === 0 ? token : `${token}:${u.id}`, code, requestId, now)) kept.push(u);
    return kept;
  });
  const first = got[0];
  if (!first) return 0;
  const link = `${origin(deps)}/signin-link#token=${token}`;
  sendQuietly(deps, first.email!, authEmail(origin(deps), first, { kind: 'signin', link, code, choose: got.length > 1 }));
  return got.length;
}

/**
 * The sign-in email(s) for an address (lower case), bound to a new request id: `matched` active
 * email-link accounts carry the address, `mailed` of them got a row (an account at its limit of three
 * mails in 15 minutes is left out of this mail, S49 D-288). Several accounts (D-108): one mail, and the
 * person chooses the account after the link or the code (S48, D-282); more than `MAX_CHOICES`: one mail
 * per account, as before.
 */
export function mailSignInFor(deps: AppDeps, email: string): { requestId: string; matched: number; mailed: number } {
  const requestId = randomToken();
  const matches = deps.db
    .select()
    .from(users)
    .where(and(sql`lower(${users.email}) = ${email}`, isNull(users.disabledAt), eq(users.signInMethod, 'email_link')))
    .orderBy(users.displayName, users.id)
    .all();
  let mailed = 0;
  if (matches.length > MAX_CHOICES) for (const u of matches) mailed += issueSignIn(deps, u, requestId, requestId, 'signin') === null ? 0 : 1;
  else if (matches.length) mailed = issueSharedSignIn(deps, matches, requestId);
  return { requestId, matched: matches.length, mailed };
}

/**
 * Always returns a fresh request id; an email is sent only to an active email-link account with this
 * address. Administrators are email-link accounts only after the school switched passwords off (D-207).
 */
export function requestEmailLink(deps: AppDeps, emailInput: string): { requestId: string } {
  if (!emailLinkEnabled(deps)) return { requestId: randomToken() };
  const email = emailInput.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+$/u.test(email)) return { requestId: randomToken() };
  return { requestId: mailSignInFor(deps, email).requestId };
}

const signInInvalid = () => new AppError('UNAUTHENTICATED', 'This sign-in link or code is not valid any more', { reason: 'SIGNIN_LINK_INVALID' });
/** The chosen account cannot sign in this way any more (deactivated, another address or method since the list); the list stays. */
export const accountUnavailable = () => new AppError('UNAUTHENTICATED', 'This account cannot be signed in this way any more', { reason: 'SIGNIN_ACCOUNT_UNAVAILABLE' });

/** May this account sign in with a link or code mailed to `email` (lower case)? */
const emailCandidate = (user: UserRow | undefined, email: string): user is UserRow =>
  Boolean(user && user.disabledAt === null && user.signInMethod === 'email_link' && user.email?.toLowerCase() === email);

/** Signs in an account whose mailbox was just proven (inside the transaction). */
function signInByEmail(deps: AppDeps, user: UserRow): SignedIn {
  const now = deps.now();
  // The owner proved the mailbox: the wrong-code count starts again.
  deps.db.delete(authAttempts).where(eq(authAttempts.key, codeKey('email_signin', user.id))).run();
  if (user.emailVerifiedAt === null) deps.db.update(users).set({ emailVerifiedAt: now, updatedAt: now }).where(eq(users.id, user.id)).run();
  const s = createSession(deps, { kind: 'user', userId: user.id }, now, SESSION_ABSOLUTE_MS, 'email_link');
  audit(deps.db, actorFor(user), { action: 'auth.login', entity: 'user', entityId: user.id, after: { method: 'email_link' } }, now);
  return { user: getUser(deps.db, user.id), session: s.session, token: s.token };
}

/** A finished email sign-in (S48, D-282): signed in, or the accounts to choose from with the sealed list. */
export type EmailSignInResult = { kind: 'signed_in'; signedIn: SignedIn } | { kind: 'choose'; choose: Choice[]; cookie: string };

export const EMAIL_CHOICE_COOKIE = 'cc_email_choice';
export const EMAIL_CHOICE_COOKIE_PATH = '/api/auth/email-link';
const EMAIL_CHOICE_PURPOSE = 'email-choice';
const CHOICE_AAD = 'choice';
interface PendingEmailChoice {
  p: 'email';
  email: string;
  ids: string[];
  exp: number;
}

/**
 * The link or code of one request was right (inside the transaction): every row of that mail is used up.
 * One account that may still sign in this way: it is signed in. Several: nothing is signed in; the list
 * (names and roles only) and a sealed 5-minute cookie with the proven address and the accounts' ids, as
 * for Google (D-216). None: the link is not valid any more.
 */
function finishEmailSignIn(deps: AppDeps, rows: ReadonlyArray<typeof oneTimeTokens.$inferSelect>): EmailSignInResult {
  const now = deps.now();
  deps.db.update(oneTimeTokens).set({ usedAt: now }).where(inArray(oneTimeTokens.id, rows.map((r) => r.id))).run();
  const accounts = rows.map((r) => getUser(deps.db, r.userId)).filter((u) => u.disabledAt === null && u.signInMethod === 'email_link' && u.email);
  const email = accounts[0]?.email?.toLowerCase();
  const live = accounts.filter((u) => emailCandidate(u, email ?? '')).sort((a, b) => a.displayName.localeCompare(b.displayName) || a.id.localeCompare(b.id));
  if (!live.length || !email) throw signInInvalid();
  if (live.length === 1) return { kind: 'signed_in', signedIn: signInByEmail(deps, live[0]!) };
  // Who was offered the list, for the audit log (S49, D-288): one line per listed account.
  for (const u of live) audit(deps.db, SYSTEM, { action: 'auth.account_choice', entity: 'user', entityId: u.id, after: { method: 'email_link', accounts: live.length } }, now);
  const pending: PendingEmailChoice = { p: 'email', email, ids: live.map((u) => u.id), exp: now + CHOICE_TTL_MS };
  return {
    kind: 'choose',
    choose: live.map((u) => ({ id: u.id, displayName: u.displayName, role: u.role })),
    cookie: sealSecret(deps.config.SECRET_PEPPER, EMAIL_CHOICE_PURPOSE, CHOICE_AAD, JSON.stringify(pending)),
  };
}

/**
 * The rows a mailed link opens. The link's token is held by the first account's row; the mail is all the
 * active rows with that row's request and code (D-282). That row is found even after it stopped working
 * on its own (its account was deactivated, moved to another address or got a newer mail of its own), so
 * the link still serves the mail's other accounts (S49, D-288); when every row is used (the mail was
 * finished, or a newer shared mail replaced it) nothing is left.
 */
export function completeEmailLink(deps: AppDeps, token: string): EmailSignInResult {
  return tx(deps.db, () => {
    const now = deps.now();
    const holder = deps.db
      .select()
      .from(oneTimeTokens)
      .where(and(eq(oneTimeTokens.kind, 'email_signin'), eq(oneTimeTokens.tokenHash, tokenHash(deps.config.SECRET_PEPPER, token)), gt(oneTimeTokens.expiresAt, now)))
      .get();
    if (!holder) throw signInInvalid();
    const rows =
      holder.bindingHash && holder.codeHash
        ? activeTokens(deps.db, 'email_signin', eq(oneTimeTokens.bindingHash, holder.bindingHash), now)
            .all()
            .filter((r) => r.codeHash === holder.codeHash)
        : holder.usedAt === null && holder.revokedAt === null
          ? [holder]
          : [];
    if (!rows.length) throw signInInvalid();
    return finishEmailSignIn(deps, rows);
  });
}

function openEmailChoice(deps: AppDeps, cookie: string | undefined): PendingEmailChoice | null {
  const raw = openSecret(deps.config.SECRET_PEPPER, EMAIL_CHOICE_PURPOSE, CHOICE_AAD, cookie);
  if (!raw) return null;
  try {
    const p = JSON.parse(raw) as Partial<PendingEmailChoice>;
    if (p.p !== 'email' || typeof p.email !== 'string' || typeof p.exp !== 'number' || !Array.isArray(p.ids) || !p.ids.every((id) => typeof id === 'string')) return null;
    return p as PendingEmailChoice;
  } catch {
    return null;
  }
}

/**
 * The person chose one of the accounts the link or code listed (S48, D-282), as `chooseProviderAccount`:
 * a missing, tampered or expired list is spent (`spent()` lets the route clear the cookie) and answers
 * like an invalid link; an id that was not on the list answers the same; an account that can no longer
 * sign in this way (deactivated, another address or method since) leaves the list for another choice.
 */
export function chooseEmailAccount(deps: AppDeps, cookie: string | undefined, userId: string, spent: () => void): SignedIn {
  const pending = openEmailChoice(deps, cookie);
  if (!pending || pending.exp < deps.now()) {
    spent();
    throw signInInvalid();
  }
  if (!pending.ids.includes(userId)) throw signInInvalid();
  return tx(deps.db, () => {
    const user = deps.db.select().from(users).where(eq(users.id, userId)).get();
    if (!emailCandidate(user, pending.email)) throw accountUnavailable();
    return signInByEmail(deps, user);
  });
}

/**
 * Checks a code bound to `binding`. Several accounts can share an address, so one request can have a
 * code per account: the code is compared with every active row of the binding. A wrong code counts
 * against each of those rows (a code dies after 5) and against each account (the code path closes
 * after CODE_FAILURES_PER_ACCOUNT, see above). Returns the matching token row.
 */
function checkCode(deps: AppDeps, kind: CodeKind, binding: string, code: string) {
  const now = deps.now();
  const candidates = activeTokens(deps.db, kind, eq(oneTimeTokens.bindingHash, hashOf(deps, 'bind', binding)), now)
    .all()
    .filter((r) => r.codeHash && r.codeAttempts < CODE_MAX_ATTEMPTS);
  const rows = candidates.filter((r) => !codeLocked(deps.db, kind, r.userId, now));
  // `locked`: there was a code to check but every account it belongs to is in its code lock. The public
  // answer stays the same as for a wrong code; the count for the administrators' summary is told apart
  // (a refusal by a lock, not a wrong code; second review of S43, 2026-11-30).
  if (!rows.length) return { row: null, matches: [], wrong: false, locked: candidates.length > 0 };
  const given = hashOf(deps, 'code', code);
  // One mail may serve several accounts with one code (D-282): every row it matches.
  const matches = rows.filter((r) => timingSafeEqualStr(r.codeHash!, given));
  if (matches.length) return { row: matches[0]!, matches, wrong: false };
  let left = 0;
  for (const r of rows) {
    const attempts = r.codeAttempts + 1;
    deps.db
      .update(oneTimeTokens)
      .set({ codeAttempts: attempts, ...(attempts >= CODE_MAX_ATTEMPTS ? { usedAt: now } : {}) })
      .where(eq(oneTimeTokens.id, r.id))
      .run();
    recordCodeFailure(deps.db, kind, r.userId, now);
    if (!codeLocked(deps.db, kind, r.userId, now)) left = Math.max(left, CODE_MAX_ATTEMPTS - attempts);
  }
  return { row: null, matches: [], wrong: true, attemptsLeft: left };
}

export function completeEmailCode(deps: AppDeps, requestId: string, code: string): EmailSignInResult {
  // The wrong-try count must be stored even though the request fails, so the check runs in its own
  // transaction before the error is thrown.
  const checked = tx(deps.db, () => {
    const c = checkCode(deps, 'email_signin', requestId, code);
    if (!c.row) return { ok: false as const, attemptsLeft: c.attemptsLeft ?? 0, locked: 'locked' in c && c.locked === true };
    // The mailbox is proven: every row of that mail is used up, also the row of an account whose code path
    // is locked (it is not signed in by the code, and its link must not stay open either; S49, D-288).
    deps.db
      .update(oneTimeTokens)
      .set({ usedAt: deps.now() })
      .where(and(eq(oneTimeTokens.kind, 'email_signin'), eq(oneTimeTokens.bindingHash, c.row.bindingHash!), eq(oneTimeTokens.codeHash, c.row.codeHash!), isNull(oneTimeTokens.usedAt)))
      .run();
    return { ok: true as const, result: finishEmailSignIn(deps, c.matches) };
  });
  if (!checked.ok) {
    const err = new AppError('UNAUTHENTICATED', 'Wrong or expired code', { reason: 'SIGNIN_CODE_INVALID', attemptsLeft: checked.attemptsLeft });
    throw checked.locked ? markLockRefusal(err) : err;
  }
  return checked.result;
}

// ---------------------------------------------------------------- switching method (profile)
const sessionBinding = (session: SessionRow) => `switch:${session.id}`;

export function startEmailLinkMethod(deps: AppDeps, user: UserRow, session: SessionRow) {
  if (!passwordlessAllowed(deps.db, user)) throw new AppError('FORBIDDEN', 'Administrator accounts sign in with a password', { reason: 'ADMIN_PASSWORD_REQUIRED' });
  if (user.signInMethod === 'email_link') throw invalid('This account already signs in with email links', { reason: 'ALREADY_EMAIL_LINK' });
  if (!emailLinkEnabled(deps)) throw invalid('Email sign-in is not available', { reason: 'SMTP_NOT_CONFIGURED' });
  if (!user.email) throw invalid('Your account has no email address', { reason: 'NO_EMAIL' });
  if (issueSignIn(deps, user, '', sessionBinding(session), 'methodcode') === null) throw new AppError('RATE_LIMITED', 'Too many emails. Try again later.');
}

export function confirmEmailLinkMethod(deps: AppDeps, user: UserRow, session: SessionRow, code: string) {
  const now = deps.now();
  const checked = tx(deps.db, () => {
    const c = checkCode(deps, 'email_method', sessionBinding(session), code);
    if (!c.row) return { ok: false as const, attemptsLeft: c.attemptsLeft ?? 0 };
    deps.db.update(oneTimeTokens).set({ usedAt: now }).where(eq(oneTimeTokens.id, c.row.id)).run();
    // The owner proved the mailbox: the wrong-code count of this kind starts again.
    deps.db.delete(authAttempts).where(eq(authAttempts.key, codeKey('email_method', user.id))).run();
    deps.db.update(users).set({ signInMethod: 'email_link', passwordHash: '', emailVerifiedAt: now, mustChangePassword: false, updatedAt: now }).where(eq(users.id, user.id)).run();
    revokeAllUserSessions(deps.db, user.id, now, session.id);
    invalidateResetTokens(deps.db, user.id, now);
    revokeAllUserMcpTokens(deps.db, actorFor(user), user.id, now, 'method_change');
    audit(deps.db, actorFor(user), { action: 'auth.method_change', entity: 'user', entityId: user.id, before: { method: 'password' }, after: { method: 'email_link' } }, now);
    return { ok: true as const };
  });
  if (!checked.ok) throw new AppError('UNAUTHENTICATED', 'Wrong or expired code', { reason: 'SIGNIN_CODE_INVALID', attemptsLeft: checked.attemptsLeft });
  return meOf(deps, user.id, session.id);
}

export async function switchToPassword(deps: AppDeps, user: UserRow, session: SessionRow, newPassword: string) {
  if (user.signInMethod !== 'email_link') throw invalid('This account already uses a password', { reason: 'ALREADY_PASSWORD' });
  if (passwordBlocked(deps.db)) throw emailLinkRequired();
  const assertFresh = (current: SessionRow, now: number) => {
    if (!isFreshEmailSession(current, now)) throw new AppError('UNAUTHENTICATED', 'Sign in again with a fresh email link first', { reason: 'REAUTH_REQUIRED' });
  };
  assertFresh(session, deps.now());
  const passwordHash = await hashPassword(newPassword);
  const now = deps.now();
  tx(deps.db, () => {
    assertAccountStillAsVerified(deps.db, user, session, now);
    if (passwordBlocked(deps.db)) throw emailLinkRequired();
    const currentSession = deps.db.select().from(sessions).where(eq(sessions.id, session.id)).get()!;
    assertFresh(currentSession, now);
    const current = deps.db.select().from(users).where(eq(users.id, user.id)).get()!;
    if (current.signInMethod !== 'email_link' || current.email !== user.email) throw new AppError('CONFLICT', 'Your account changed meanwhile', { reason: 'ACCOUNT_CHANGED' });
    deps.db.update(users).set({ signInMethod: 'password', passwordHash, mustChangePassword: false, updatedAt: now }).where(eq(users.id, user.id)).run();
    revokeAllUserSessions(deps.db, user.id, now, session.id);
    revokeAllUserMcpTokens(deps.db, actorFor(user), user.id, now, 'method_change');
    audit(deps.db, actorFor(user), { action: 'auth.method_change', entity: 'user', entityId: user.id, before: { method: 'email_link' }, after: { method: 'password' } }, now);
  });
  return meOf(deps, user.id, session.id);
}

// ---------------------------------------------------------------- switching passwords off (D-207)
const policyBinding = (session: SessionRow) => `policy:${session.id}`;

/**
 * Before an administrator switches passwords off for the school, a code goes to the administrator's own
 * address: typing it proves that the school's mail arrives and that this administrator can still sign
 * in afterwards. Bound to the session that asked, 15 minutes, 5 tries.
 */
export function sendPolicyCode(deps: AppDeps, user: UserRow, session: SessionRow) {
  if (!emailLinkEnabled(deps)) throw invalid('Email is not set up', { reason: 'SMTP_NOT_CONFIGURED' });
  if (!user.email) throw invalid('Your account has no email address', { reason: 'NO_EMAIL' });
  if (issueSignIn(deps, user, '', policyBinding(session), 'policycode') === null) throw new AppError('RATE_LIMITED', 'Too many emails. Try again later.');
}

/** Checks and uses up the code of `sendPolicyCode`. Call inside the transaction that makes the change. */
export function usePolicyCode(deps: AppDeps, session: SessionRow, code: string): { ok: true } | { ok: false; attemptsLeft: number } {
  const c = checkCode(deps, 'email_policy', policyBinding(session), code);
  if (!c.row) return { ok: false, attemptsLeft: c.attemptsLeft ?? 0 };
  deps.db.update(oneTimeTokens).set({ usedAt: deps.now() }).where(eq(oneTimeTokens.id, c.row.id)).run();
  deps.db.delete(authAttempts).where(eq(authAttempts.key, codeKey('email_policy', c.row.userId))).run();
  return { ok: true };
}

// ---------------------------------------------------------------- changing the own address (S35, D-214)
/**
 * The account's address changes (by the person after proving the new one, or by an administrator for
 * someone else, D-214). Everything that belonged to the old address stops: reset links, invites and
 * sign-in links mailed to it (D-015, D-108), and the Google id and the sign-in server id, which were
 * matched to it (D-208, D-213). `verifiedAt`: now when a code sent to the new address proved it, else
 * null (proven later by an invite or a sign-in link). Call inside the transaction that makes the change.
 * The active administrators, except `actorUserId` (the one who made the change), get a notice with the
 * account's id and no address (S40, D-228).
 */
export function applyEmailChange(db: Db, userId: string, email: string | null, verifiedAt: number | null, now: number, actorUserId: string | null) {
  db.update(users).set({ email, emailVerifiedAt: verifiedAt, googleSub: null, ssoSub: null, updatedAt: now }).where(eq(users.id, userId)).run();
  invalidateResetTokens(db, userId, now);
  revokeEmailLinks(db, userId, now);
  endPhoneApprovals(db, userId);
  notify({ db, now: () => now }, { category: 'emailChanged', studentId: null, subjectId: null, entity: 'user', entityId: userId, actorUserId });
}

export const EMAIL_CHANGE_COOKIE = 'cc_email_change';
export const EMAIL_CHANGE_COOKIE_PATH = '/api/auth/email';
const EMAIL_CHANGE_PURPOSE = 'email-change';
interface PendingEmailChange {
  userId: string;
  email: string;
  nonce: string;
  expiresAt: number;
}
/**
 * The code is bound to the session, to the exact new address and to a random value that exists only in
 * the sealed HttpOnly cookie of the browser that asked. So a code for one address cannot confirm
 * another, another session cannot use it, and whoever reads the mail at the new address (perhaps a
 * stranger, after a typo) cannot turn the code into a sign-in: the email-code sign-in needs the binding.
 */
const emailChangeBinding = (session: SessionRow, p: PendingEmailChange) => `emailchange:${session.id}:${p.nonce}:${p.email}`;

export function assertEmailChangeAllowed(deps: AppDeps) {
  if (!emailLinkEnabled(deps)) throw invalid('Email is not set up', { reason: 'SMTP_NOT_CONFIGURED' });
}

/**
 * Step 1 (after re-authentication, done by the route): a 6-digit code goes to the NEW address. The
 * answer is the same whether or not another account uses that address (accounts may share one, D-108).
 * Returns the sealed cookie that holds the pending address. Address-change codes have their own limit
 * (3 in 15 minutes per account) and a new start stops the previous code; sign-in requests by anyone
 * else for the account's address touch neither.
 */
export function startEmailChange(deps: AppDeps, user: UserRow, session: SessionRow, newEmail: string): { cookie: string } {
  assertEmailChangeAllowed(deps);
  const email = newEmail.trim().toLowerCase();
  if (email === user.email) throw invalid('This is already the address of your account', { reason: 'EMAIL_UNCHANGED' });
  const pending: PendingEmailChange = { userId: user.id, email, nonce: randomToken(), expiresAt: deps.now() + EMAIL_LINK_MS };
  if (issueSignIn(deps, user, '', emailChangeBinding(session, pending), 'emailchange', email) === null) throw new AppError('RATE_LIMITED', 'Too many emails. Try again later.');
  return { cookie: sealSecret(deps.config.SECRET_PEPPER, EMAIL_CHANGE_PURPOSE, session.id, JSON.stringify(pending)) };
}

function openPending(deps: AppDeps, user: UserRow, session: SessionRow, cookie: string | undefined): PendingEmailChange | null {
  const raw = openSecret(deps.config.SECRET_PEPPER, EMAIL_CHANGE_PURPOSE, session.id, cookie);
  if (!raw) return null;
  try {
    const p = JSON.parse(raw) as PendingEmailChange;
    return p.userId === user.id && typeof p.email === 'string' && typeof p.nonce === 'string' && p.expiresAt > deps.now() ? p : null;
  } catch {
    return null;
  }
}

/**
 * Step 2: the code from the new address. Only then the address changes, with everything an
 * administrator's change does (`applyEmailChange`), the address marked as proven, the person's other
 * sessions ended (this one stays) and AI tool tokens revoked, as for any change of sign-in details.
 * Afterwards a short notice goes to the old address (no link, no new address).
 */
export function confirmEmailChange(deps: AppDeps, user: UserRow, session: SessionRow, cookie: string | undefined, code: string) {
  assertEmailChangeAllowed(deps);
  const pending = openPending(deps, user, session, cookie);
  const now = deps.now();
  const checked = tx(deps.db, () => {
    if (!pending) return { ok: false as const, attemptsLeft: 0 };
    const c = checkCode(deps, 'email_change', emailChangeBinding(session, pending), code);
    if (!c.row) return { ok: false as const, attemptsLeft: c.attemptsLeft ?? 0 };
    deps.db.update(oneTimeTokens).set({ usedAt: now }).where(eq(oneTimeTokens.id, c.row.id)).run();
    const oldEmail = getUser(deps.db, user.id).email;
    applyEmailChange(deps.db, user.id, pending.email, now, now, user.id);
    // The owner proved the new mailbox: the wrong-code count starts again.
    deps.db.delete(authAttempts).where(eq(authAttempts.key, codeKey('email_change', user.id))).run();
    revokeAllUserSessions(deps.db, user.id, now, session.id);
    revokeAllUserMcpTokens(deps.db, actorFor(user), user.id, now, 'email_change');
    audit(deps.db, actorFor(user), { action: 'auth.email_change', entity: 'user', entityId: user.id, before: { email: oldEmail }, after: { email: pending.email, verified: true } }, now);
    return { ok: true as const, oldEmail };
  });
  if (!checked.ok) throw new AppError('UNAUTHENTICATED', 'Wrong or expired code', { reason: 'SIGNIN_CODE_INVALID', attemptsLeft: checked.attemptsLeft });
  if (checked.oldEmail) sendQuietly(deps, checked.oldEmail, authEmail(origin(deps), user, { kind: 'emailchanged' }));
  return meOf(deps, user.id, session.id);
}

/** `d***@school.example`: enough for the person to recognise the address they typed. */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf('@');
  return at < 1 ? '***' : `${email[0]}***${email.slice(at)}`;
}

/**
 * The own address for Profile, and the masked new address of a change still waiting for its code in
 * this browser (after a reload, Profile offers the code form again). Only through the PIN-gated
 * `account` class, so a locked classroom screen never sees the address.
 */
export function emailChangeStatus(deps: AppDeps, user: UserRow, session: SessionRow, cookie: string | undefined) {
  const pending = openPending(deps, user, session, cookie);
  const now = deps.now();
  const live = pending && activeToken(deps.db, 'email_change', eq(oneTimeTokens.bindingHash, hashOf(deps, 'bind', emailChangeBinding(session, pending))), now);
  // A code that can no longer be used (five wrong tries, or the account's change path locked) is not offered.
  const usable = live && live.userId === user.id && live.codeAttempts < CODE_MAX_ATTEMPTS && !codeLocked(deps.db, 'email_change', user.id, now);
  return { email: user.email, pendingTo: usable ? maskEmail(pending.email) : null };
}

/** Cancel in Profile: the pending change code of this browser stops working (the route clears the cookie). */
export function cancelEmailChange(deps: AppDeps, user: UserRow, session: SessionRow, cookie: string | undefined) {
  const pending = openPending(deps, user, session, cookie);
  if (!pending) return;
  deps.db
    .update(oneTimeTokens)
    .set({ usedAt: deps.now() })
    .where(
      and(
        eq(oneTimeTokens.userId, user.id),
        eq(oneTimeTokens.kind, 'email_change'),
        eq(oneTimeTokens.bindingHash, hashOf(deps, 'bind', emailChangeBinding(session, pending))),
        isNull(oneTimeTokens.usedAt),
      ),
    )
    .run();
}

export function meOf(deps: AppDeps, userId: string, sessionId: string) {
  const user = getUser(deps.db, userId);
  const session = deps.db.select().from(sessions).where(eq(sessions.id, sessionId)).get()!;
  return toMe(deps.db, user, session, deps.now());
}

/** Active email-link accounts (Maintenance warns when SMTP is off: they cannot sign in). */
export function emailLinkAccountCount(db: Db): number {
  return db.select({ n: sql<number>`count(*)` }).from(users).where(and(eq(users.signInMethod, 'email_link'), isNull(users.disabledAt))).get()?.n ?? 0;
}
