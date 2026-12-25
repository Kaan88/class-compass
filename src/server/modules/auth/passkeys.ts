/**
 * Passkeys (S33, D-210): sign-in without a password or an email, with a key the person's own device
 * keeps (WebAuthn, through `@simplewebauthn/server`).
 *
 * - Adding one (`startRegistration` / `finishRegistration`): a signed-in teacher or administrator,
 *   after re-authentication like any change of sign-in details (D-108). The key is discoverable
 *   (`residentKey: required`), so signing in needs no username, and user verification is required: the
 *   device asks for its fingerprint, face or screen lock every time, so a passkey is two factors (the
 *   device, and what unlocks it). No attestation is asked for: the school does not need to know the
 *   make of the device.
 * - Signing in (`startSignIn` / `finishSignIn`): public. The browser offers the passkeys it has for this
 *   site; the server finds the account by the credential id and checks the signature, the origin, the
 *   site (`rpID`) and the counter.
 * - The challenge of either step is sealed into an HttpOnly cookie for 5 minutes and works once, and a
 *   registration challenge is bound to the account that asked. "Once" is kept by the server, not by the
 *   browser dropping the cookie: before anything is verified the challenge is claimed (`claimChallenge`),
 *   so a replayed cookie and two finishes in flight at the same time fail the same way (D-232).
 * - Only the public key is stored (`passkeys`); the private key never leaves the person's device or
 *   password manager. The table is never exported.
 * - Every account may have passkeys, administrators too: a passkey is stronger than a password, so
 *   the rule that administrators keep a password (D-108) does not stand in its way.
 *
 * - Several accounts with one address (S48, D-283; S49, D-288): a passkey proves only its own account,
 *   not the mailbox. When other active email-link accounts carry the same verified address, the sign-in
 *   answers a choice instead of a session (`{ choose: [own account], otherAccounts: true }`, a sealed
 *   5-minute cookie): the passkey's own account signs in at once; "Another account on this address"
 *   sends the ordinary sign-in email of that address (D-282, which names nobody), and only its link or
 *   code shows the accounts (`choosePasskeyAccount` answers the request id for the code). The other
 *   accounts are never named after a passkey: the address may have been verified long ago, and the
 *   mailbox may since belong to someone else.
 *
 * The site's name for passkeys (`rpID`) is the host of PUBLIC_ORIGIN. WebAuthn does not work for an
 * IP address, so an install reached by one offers no passkeys (`passkeysEnabled`).
 */
import { createHash } from 'node:crypto';
import net from 'node:net';
import { generateAuthenticationOptions, generateRegistrationOptions, verifyAuthenticationResponse, verifyRegistrationResponse } from '@simplewebauthn/server';
import type { AuthenticationResponseJSON, RegistrationResponseJSON } from '@simplewebauthn/server';
import { and, desc, eq, gte, isNull, lt, ne, sql } from 'drizzle-orm';
import { tx, type Db } from '../../db/client.ts';
import { authAttempts, passkeys, users } from '../../db/schema.ts';
import { audit } from '../../lib/audit.ts';
import type { Actor, AppDeps, SessionRow, UserRow } from '../../lib/context.ts';
import { newId, openSecret, sealSecret } from '../../lib/crypto.ts';
import { AppError, invalid, notFound } from '../../lib/errors.ts';
import { getUserSetting, setUserSetting } from '../../lib/userSettings.ts';
import { accountUnavailable, emailLinkEnabled, mailSignInFor } from './emailSignIn.ts';
import { endPhoneApprovals } from './phoneApprovals.ts';
import { CHOICE_TTL_MS, type Choice, type SignedIn } from './providerSignIn.ts';
import { actorFor, assertAccountStillAsVerified, assertPhoneSessionProof, createSession, isFreshEmailSession, isUserSessionLive, SESSION_ABSOLUTE_MS, type GivenProof } from './service.ts';

// One cookie per step (S44, D-232): the sign-in page starts sign-ins in the background (autofill), and a
// sign-in tab must never replace the challenge of a passkey being added in Profile.
export const PASSKEY_REG_COOKIE = 'cc_passkey_reg';
export const PASSKEY_SIGNIN_COOKIE = 'cc_passkey_signin';
export const PASSKEY_COOKIE_PATH = '/api/auth/passkeys';
/** The list of accounts after a passkey sign-in (S48, D-283). */
export const PASSKEY_CHOICE_COOKIE = 'cc_passkey_choice';
export const PASSKEY_CHALLENGE_TTL_MS = 5 * 60_000;
export const PASSKEYS_PER_ACCOUNT = 10;
const RP_NAME = 'Class Compass';
const SEAL_PURPOSE = 'passkey';
const SEAL_AAD = 'challenge';

type PasskeyRow = typeof passkeys.$inferSelect;

const rpId = (deps: Pick<AppDeps, 'config'>) => new URL(deps.config.origins.main).hostname;

/** Passkeys can work on this install: the site has a name, not just an IP address. */
export const passkeysEnabled = (deps: Pick<AppDeps, 'config'>): boolean => net.isIP(rpId(deps).replace(/^\[|\]$/gu, '')) === 0;

const notAvailable = () => new AppError('FEATURE_DISABLED', 'Passkeys are not available on this address', { reason: 'PASSKEY_NOT_AVAILABLE' });
/** One answer for every refusal at sign-in: nothing about any account is revealed. */
const signInFailed = () => new AppError('UNAUTHENTICATED', 'The passkey sign-in did not work', { reason: 'PASSKEY_SIGNIN_FAILED' });
const addFailed = () => invalid('The passkey could not be added', { reason: 'PASSKEY_ADD_FAILED' });

interface Pending {
  kind: 'register' | 'signin';
  challenge: string;
  userId: string | null;
  /** A registration: the session that was re-authenticated when it started (third pass, D-210). */
  sessionId: string | null;
  /** A registration: the account's recovery counter when it started; a lost-device recovery moves it. */
  epoch: number;
  exp: number;
}

const seal = (deps: AppDeps, p: Pending) => sealSecret(deps.config.SECRET_PEPPER, SEAL_PURPOSE, SEAL_AAD, JSON.stringify(p));

function openPending(deps: AppDeps, cookie: string | undefined, kind: Pending['kind']): Pending | null {
  const raw = openSecret(deps.config.SECRET_PEPPER, SEAL_PURPOSE, SEAL_AAD, cookie);
  if (!raw) return null;
  try {
    const p = JSON.parse(raw) as Partial<Pending>;
    if (p.kind !== kind || typeof p.challenge !== 'string' || typeof p.exp !== 'number' || p.exp < deps.now()) return null;
    return {
      kind,
      challenge: p.challenge,
      userId: typeof p.userId === 'string' ? p.userId : null,
      sessionId: typeof p.sessionId === 'string' ? p.sessionId : null,
      epoch: typeof p.epoch === 'number' ? p.epoch : 0,
      exp: p.exp,
    };
  } catch {
    return null;
  }
}

const CLAIM_PREFIX = 'passkey_challenge:';

/**
 * Use up a challenge, once (S44 review, D-232). The marker is a row of `auth_attempts` keyed by the hash
 * of the challenge (`updatedAt` holds the moment the challenge expires), written with one
 * insert-or-ignore statement before anything is awaited, so of two finishes with the same cookie exactly
 * one gets it. A try that fails afterwards is spent too: one try per challenge. Expired markers are
 * deleted in the same step (a challenge past its expiry is refused before it gets this far).
 */
function claimChallenge(deps: AppDeps, p: Pending): boolean {
  const now = deps.now();
  const key = CLAIM_PREFIX + createHash('sha256').update(p.challenge).digest('hex');
  return tx(deps.db, () => {
    deps.db.delete(authAttempts).where(and(gte(authAttempts.key, CLAIM_PREFIX), lt(authAttempts.key, `${CLAIM_PREFIX.slice(0, -1)};`), lt(authAttempts.updatedAt, now))).run();
    return deps.db.insert(authAttempts).values({ key, failures: 1, lockedUntil: null, updatedAt: p.exp }).onConflictDoNothing().run().changes === 1;
  });
}

const EPOCH_PREFIX = 'passkey_reg_epoch:';

/** The account's recovery counter: a registration started before a lost-device recovery must not finish after it. */
const registrationEpoch = (db: Db, userId: string): number => db.select({ n: authAttempts.failures }).from(authAttempts).where(eq(authAttempts.key, EPOCH_PREFIX + userId)).get()?.n ?? 0;

/**
 * Lost-device recovery (D-210): registrations that were started but not finished can no longer finish,
 * whether or not the account had keys or live sessions to remove. Called inside the recovery's transaction.
 */
export function invalidatePendingRegistrations(db: Db, userId: string, now: number) {
  db.insert(authAttempts)
    .values({ key: EPOCH_PREFIX + userId, failures: 1, lockedUntil: null, updatedAt: now })
    .onConflictDoUpdate({ target: authAttempts.key, set: { failures: sql`${authAttempts.failures} + 1`, updatedAt: now } })
    .run();
}

/** `crossOrigin: true` in the client data: the ceremony ran inside a frame of another site. */
function isCrossOrigin(response: unknown): boolean {
  try {
    const raw = (response as { response?: { clientDataJSON?: unknown } } | null)?.response?.clientDataJSON;
    if (typeof raw !== 'string') return true;
    return (JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) as { crossOrigin?: unknown }).crossOrigin === true;
  } catch {
    return true;
  }
}

export const passkeyDto = (r: PasskeyRow) => ({ id: r.id, name: r.name, createdAt: r.createdAt, lastUsedAt: r.lastUsedAt, backedUp: r.backedUp });

const ofUser = (db: Db, userId: string) => db.select().from(passkeys).where(eq(passkeys.userId, userId)).orderBy(desc(passkeys.createdAt)).all();

export const listPasskeys = (db: Db, userId: string) => ofUser(db, userId).map(passkeyDto);

export const passkeyCount = (db: Db, userId: string): number => db.select({ n: sql<number>`count(*)` }).from(passkeys).where(eq(passkeys.userId, userId)).get()?.n ?? 0;

// ---------------------------------------------------------------- adding a passkey
export async function startRegistration(deps: AppDeps, user: UserRow, session: SessionRow) {
  if (!passkeysEnabled(deps)) throw notAvailable();
  const existing = ofUser(deps.db, user.id);
  if (existing.length >= PASSKEYS_PER_ACCOUNT) throw invalid('Remove a passkey first', { reason: 'PASSKEY_LIMIT' });
  const options = await generateRegistrationOptions({
    rpName: RP_NAME,
    rpID: rpId(deps),
    userName: user.login,
    userDisplayName: user.displayName,
    userID: new TextEncoder().encode(user.id),
    attestationType: 'none',
    // The same authenticator is not added twice.
    excludeCredentials: existing.map((p) => ({ id: p.credentialId, transports: p.transportsJson })),
    authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
  });
  const epoch = registrationEpoch(deps.db, user.id);
  return { options, cookie: seal(deps, { kind: 'register', challenge: options.challenge, userId: user.id, sessionId: session.id, epoch, exp: deps.now() + PASSKEY_CHALLENGE_TTL_MS }) };
}

const cleanName = (name: string | undefined, now: number) => name?.trim().slice(0, 60) || `Passkey ${new Date(now).toISOString().slice(0, 10)}`;

export async function finishRegistration(deps: AppDeps, user: UserRow, session: SessionRow, cookie: string | undefined, response: unknown, name: string | undefined) {
  if (!passkeysEnabled(deps)) throw notAvailable();
  const pending = openPending(deps, cookie, 'register');
  // The challenge belongs to the account AND to the session that re-authenticated to start it.
  if (!pending || pending.userId !== user.id || pending.sessionId !== session.id || !claimChallenge(deps, pending) || isCrossOrigin(response)) throw addFailed();
  let info;
  try {
    const v = await verifyRegistrationResponse({
      response: response as RegistrationResponseJSON,
      expectedChallenge: pending.challenge,
      expectedOrigin: deps.config.origins.main,
      expectedRPID: rpId(deps),
      requireUserVerification: true,
    });
    if (!v.verified) throw addFailed();
    info = v.registrationInfo;
  } catch {
    throw addFailed();
  }
  const now = deps.now();
  return tx(deps.db, () => {
    // The verification awaited: a lost-device recovery, a deactivation or the person ending this session
    // may have happened since the registration began, and a new key must not bring a sign-in method back
    // (third pass, D-210). The account must be active, the authorizing session live, and no recovery since.
    const owner = deps.db.select({ disabledAt: users.disabledAt }).from(users).where(eq(users.id, user.id)).get();
    if (!owner || owner.disabledAt !== null || !isUserSessionLive(deps.db, user.id, session.id, now)) throw new AppError('UNAUTHENTICATED', 'Your session has ended. Sign in again.');
    if (registrationEpoch(deps.db, user.id) !== pending.epoch) throw addFailed();
    if (deps.db.select({ id: passkeys.id }).from(passkeys).where(eq(passkeys.credentialId, info.credential.id)).get()) throw invalid('This passkey is already added', { reason: 'PASSKEY_EXISTS' });
    if (passkeyCount(deps.db, user.id) >= PASSKEYS_PER_ACCOUNT) throw invalid('Remove a passkey first', { reason: 'PASSKEY_LIMIT' });
    const row: PasskeyRow = {
      id: newId(),
      userId: user.id,
      credentialId: info.credential.id,
      publicKey: Buffer.from(info.credential.publicKey).toString('base64url'),
      counter: info.credential.counter,
      transportsJson: info.credential.transports ?? [],
      name: cleanName(name, now),
      backedUp: info.credentialBackedUp,
      createdAt: now,
      lastUsedAt: null,
    };
    deps.db.insert(passkeys).values(row).run();
    endPhoneApprovals(deps.db, user.id);
    audit(deps.db, actorFor(user), { action: 'auth.passkey_add', entity: 'user', entityId: user.id, after: { passkeyId: row.id, backedUp: row.backedUp } }, now);
    return passkeyDto(row);
  });
}

/** A session that a yes on a phone made needs a proof (D-357): the passkey may be the owner's only way in. */
export async function removePasskey(deps: AppDeps, user: UserRow, session: SessionRow, passkeyId: string, given: GivenProof) {
  await assertPhoneSessionProof(deps, user, session, given);
  tx(deps.db, () => {
    assertAccountStillAsVerified(deps.db, user, session, deps.now());
    const row = deps.db.select().from(passkeys).where(and(eq(passkeys.id, passkeyId), eq(passkeys.userId, user.id))).get();
    if (!row) throw notFound('Passkey');
    deps.db.delete(passkeys).where(eq(passkeys.id, row.id)).run();
    endPhoneApprovals(deps.db, user.id);
    audit(deps.db, actorFor(user), { action: 'auth.passkey_remove', entity: 'user', entityId: user.id, before: { passkeyId: row.id } }, deps.now());
  });
}

/** An administrator removes every passkey of an account (a lost or stolen device). Returns how many. */
export function removeAllPasskeys(db: Db, actor: Actor, userId: string, now: number): number {
  const n = passkeyCount(db, userId);
  if (!n) return 0;
  db.delete(passkeys).where(eq(passkeys.userId, userId)).run();
  audit(db, actor, { action: 'auth.passkey_remove_admin', entity: 'user', entityId: userId, before: { count: n } }, now);
  return n;
}

// ---------------------------------------------------------------- the offer after a sign-in
/**
 * Offer a passkey now? Only right after a sign-in that proved the person without a password (the same
 * sessions that count as re-authentication, so adding needs no further step), while the account has
 * none and has not switched the offer off.
 */
export const shouldOfferPasskey = (deps: AppDeps, user: UserRow, session: SessionRow): boolean =>
  passkeysEnabled(deps) && isFreshEmailSession(session, deps.now()) && passkeyCount(deps.db, user.id) === 0 && getUserSetting(deps.db, user.id, 'passkeys.offer');

export function dismissPasskeyOffer(deps: AppDeps, user: UserRow) {
  setUserSetting(deps.db, user.id, 'passkeys.offer', false, deps.now());
}

// ---------------------------------------------------------------- signing in
export async function startSignIn(deps: AppDeps) {
  if (!passkeysEnabled(deps)) throw notAvailable();
  // No list of credentials: the browser offers the passkeys it holds for this site (no username needed).
  const options = await generateAuthenticationOptions({ rpID: rpId(deps), userVerification: 'required' });
  return { options, cookie: seal(deps, { kind: 'signin', challenge: options.challenge, userId: null, sessionId: null, epoch: 0, exp: deps.now() + PASSKEY_CHALLENGE_TTL_MS }) };
}

/**
 * A finished passkey sign-in (S48, D-283; S49, D-288): signed in, or the choice between the passkey's own
 * account and "another account on this address" (never named), with the sealed choice.
 */
export type PasskeySignInResult = { kind: 'signed_in'; signedIn: SignedIn } | { kind: 'choose'; choose: [Choice]; otherAccounts: true; cookie: string };

const CHOICE_PURPOSE = 'passkey-choice';
const CHOICE_AAD = 'choice';
interface PendingPasskeyChoice {
  p: 'passkey';
  /** The account the passkey proved, and the passkey (it must still be there with that owner). */
  proven: string;
  passkeyId: string;
  /** The proven account's verified address (lower case). */
  email: string;
  exp: number;
}

/**
 * Does a person who just proved `owner` with a passkey get "Another account on this address" (D-283,
 * D-288)? Only while the owner's address is verified and email links work, and another active email-link
 * account carries that same address (any case). Those accounts are opened only by the address's sign-in
 * email, never by this passkey, and are not named before its link or code.
 */
function hasSameAddressAccounts(deps: AppDeps, owner: UserRow): boolean {
  const email = owner.email?.toLowerCase();
  if (!email || owner.emailVerifiedAt === null || !emailLinkEnabled(deps)) return false;
  return Boolean(
    deps.db
      .select({ id: users.id })
      .from(users)
      .where(and(ne(users.id, owner.id), isNull(users.disabledAt), eq(users.signInMethod, 'email_link'), sql`lower(${users.email}) = ${email}`))
      .get(),
  );
}

function signInWithPasskey(deps: AppDeps, user: UserRow, now: number): SignedIn {
  const s = createSession(deps, { kind: 'user', userId: user.id }, now, SESSION_ABSOLUTE_MS, 'passkey');
  audit(deps.db, actorFor(user), { action: 'auth.login', entity: 'user', entityId: user.id, after: { method: 'passkey' } }, now);
  return { user, session: s.session, token: s.token };
}

export async function finishSignIn(deps: AppDeps, cookie: string | undefined, response: unknown): Promise<PasskeySignInResult> {
  if (!passkeysEnabled(deps)) throw notAvailable();
  const pending = openPending(deps, cookie, 'signin');
  if (!pending) throw signInFailed();
  // Claimed before the first await and before any look at the answer's shape: a replay or a second finish
  // in flight finds it spent, and a malformed answer spends it too (one try per challenge, third pass D-232).
  if (!claimChallenge(deps, pending)) throw signInFailed();
  const credentialId = (response as { id?: unknown } | null)?.id;
  if (typeof credentialId !== 'string' || isCrossOrigin(response)) throw signInFailed();
  const row = deps.db.select().from(passkeys).where(eq(passkeys.credentialId, credentialId)).get();
  if (!row) throw signInFailed();
  // A key found without a username must name its owner: the user handle of the answer is the owner's id.
  const handle = (response as { response?: { userHandle?: unknown } }).response?.userHandle;
  if (typeof handle !== 'string' || Buffer.from(handle, 'base64url').toString('utf8') !== row.userId) throw signInFailed();
  let newCounter: number;
  try {
    const v = await verifyAuthenticationResponse({
      response: response as AuthenticationResponseJSON,
      expectedChallenge: pending.challenge,
      expectedOrigin: deps.config.origins.main,
      expectedRPID: rpId(deps),
      credential: { id: row.credentialId, publicKey: new Uint8Array(Buffer.from(row.publicKey, 'base64url')), counter: row.counter, transports: row.transportsJson as never },
      requireUserVerification: true,
    });
    if (!v.verified) throw signInFailed();
    newCounter = v.authenticationInfo.newCounter;
  } catch {
    throw signInFailed();
  }
  return tx(deps.db, () => {
    const now = deps.now();
    // The key must still be there, with the same owner and the counter that was verified: removed (or
    // used by another finish) while the signature was being checked, it opens nothing.
    const moved = deps.db
      .update(passkeys)
      .set({ counter: newCounter, lastUsedAt: now })
      .where(and(eq(passkeys.id, row.id), eq(passkeys.userId, row.userId), eq(passkeys.counter, row.counter)))
      .run().changes;
    if (moved !== 1) throw signInFailed();
    const user = deps.db.select().from(users).where(eq(users.id, row.userId)).get();
    if (!user || user.disabledAt) throw signInFailed();
    // Other accounts on the same verified address (D-283, D-288): the person chooses; nothing is signed in
    // yet, and the other accounts are not named.
    if (!hasSameAddressAccounts(deps, user)) return { kind: 'signed_in' as const, signedIn: signInWithPasskey(deps, user, now) };
    const pending: PendingPasskeyChoice = { p: 'passkey', proven: user.id, passkeyId: row.id, email: user.email!.toLowerCase(), exp: now + CHOICE_TTL_MS };
    audit(deps.db, actorFor(user), { action: 'auth.account_choice', entity: 'user', entityId: user.id, after: { method: 'passkey', passkeyId: row.id } }, now);
    return {
      kind: 'choose' as const,
      choose: [{ id: user.id, displayName: user.displayName, role: user.role }] as [Choice],
      otherAccounts: true as const,
      cookie: sealSecret(deps.config.SECRET_PEPPER, CHOICE_PURPOSE, CHOICE_AAD, JSON.stringify(pending)),
    };
  });
}

function openChoice(deps: AppDeps, cookie: string | undefined): PendingPasskeyChoice | null {
  const raw = openSecret(deps.config.SECRET_PEPPER, CHOICE_PURPOSE, CHOICE_AAD, cookie);
  if (!raw) return null;
  try {
    const p = JSON.parse(raw) as Partial<PendingPasskeyChoice>;
    if (p.p !== 'passkey' || typeof p.proven !== 'string' || typeof p.passkeyId !== 'string' || typeof p.email !== 'string' || typeof p.exp !== 'number') return null;
    return p as PendingPasskeyChoice;
  } catch {
    return null;
  }
}

/** What the person chose after a passkey: the passkey's own account, or another account on its address. */
export type PasskeyPick = { userId: string } | { otherAccounts: true };

/**
 * The person chose after a passkey sign-in (D-283, D-288). A missing, tampered or expired choice, or an id
 * that is not the passkey's own account, answers like a failed passkey (`spent()` clears a choice that
 * cannot work). The passkey's own account signs in if it is still active and the passkey is still its
 * own. "Another account on this address" sends the address's ordinary sign-in email (D-282: one mail
 * that names nobody; its link or code lists the accounts) while the passkey's account is still active
 * with its passkey and that verified address; the answer is the request id for the code typed on this
 * device. Otherwise the choice stays for another try.
 */
export function choosePasskeyAccount(deps: AppDeps, cookie: string | undefined, pick: PasskeyPick, spent: () => void): { kind: 'signed_in'; signedIn: SignedIn } | { kind: 'emailed'; requestId: string } {
  const pending = openChoice(deps, cookie);
  const now = deps.now();
  if (!pending || pending.exp < now) {
    spent();
    throw signInFailed();
  }
  if ('userId' in pick) {
    if (pick.userId !== pending.proven) throw signInFailed();
    return tx(deps.db, () => {
      const again = deps.db.select().from(users).where(eq(users.id, pick.userId)).get();
      const keyThere = deps.db.select({ id: passkeys.id }).from(passkeys).where(and(eq(passkeys.id, pending.passkeyId), eq(passkeys.userId, pick.userId))).get();
      if (!again || again.disabledAt !== null || !keyThere) throw accountUnavailable();
      return { kind: 'signed_in' as const, signedIn: signInWithPasskey(deps, again, deps.now()) };
    });
  }
  const owner = deps.db.select().from(users).where(eq(users.id, pending.proven)).get();
  const keyThere = deps.db.select({ id: passkeys.id }).from(passkeys).where(and(eq(passkeys.id, pending.passkeyId), eq(passkeys.userId, pending.proven))).get();
  if (!owner || owner.disabledAt !== null || !keyThere || owner.emailVerifiedAt === null || owner.email?.toLowerCase() !== pending.email || !emailLinkEnabled(deps)) throw accountUnavailable();
  const mail = mailSignInFor(deps, pending.email);
  if (!mail.matched) throw accountUnavailable();
  if (!mail.mailed) throw new AppError('RATE_LIMITED', 'Too many emails. Try again later.');
  audit(deps.db, actorFor(owner), { action: 'auth.passkey_choice_email', entity: 'user', entityId: owner.id, after: { passkeyId: pending.passkeyId } }, now);
  return { kind: 'emailed', requestId: mail.requestId };
}
