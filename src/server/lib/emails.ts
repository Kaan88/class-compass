/**
 * Email choices and the signed stop link (S56i, D-352). The registry is `shared/emails.ts`; this file is the
 * only reader and writer of the switches (and of the digest's hour and names switch) and the only maker of
 * stop links. `tests/server/email-preferences.test.ts` scans `src/server` for any other file that names a
 * switch field.
 *
 * - `emailChoices(db, userId)`: the switch of every optional kind for the account. The digest, lesson and
 *   theme switches stay in `notifications.settings` (their home before S56i: nothing moves, nothing resets,
 *   the S49 lesson of D-289); every other optional kind is in `emails.settings`; a kind with nothing stored
 *   reads its registry default.
 * - `setEmailChoices(db, userId, patch, now)`: writes each changed switch to its home, keeping everything
 *   else stored in both settings (unknown keys of a later version included). Call it inside a transaction.
 * - `digestDetails` / `setDigestDetails`: the daily email's hour and names switch (teachers).
 * - `assertNotificationSettingsEmailFields` / `notificationSettingsEmailFields`: reject stale legacy snapshots;
 *   the notification settings response still reports the stored preferences.
 * - `mayQueueEmail(db, userId, kind)`: the same yes or no as `mayEmail` without the links, for a writer that
 *   only queues a job (the lesson-end email, queued inside the notification sink).
 * - `mayEmail(deps, userId, kind)`: asked by every sender of an optional kind before it queues mail. Yes
 *   only for an active account of a role the kind is for, with an address, the switch on and (when the kind
 *   names one) the notification category on. The answer carries the address, the language and the links the
 *   email's footer and headers need (`EmailLinks`, made only here).
 * - The stop token `<userId>.<kind>.<signature>`: an HMAC of the account and the kind with `SECRET_PEPPER`
 *   (purpose `email-stop:v1`). No expiry: it can only switch one kind off for one account, and changing the
 *   pepper revokes every link (as it ends sessions).
 */
import { and, eq, isNull } from 'drizzle-orm';
import { EMAIL_KINDS, EMAIL_STOP_API, EMAIL_STOP_PAGE, EMAILS_PAGE, isOptionalEmailKind, OPTIONAL_EMAIL_KINDS, type EmailRole, type OptionalEmailKind } from '../../shared/emails.ts';
import { categoryOn, type DigestSettings, type NotificationSettings, type NotificationSettingsInput } from '../../shared/notifications.ts';
import type { Db } from '../db/client.ts';
import { users } from '../db/schema.ts';
import { timingSafeEqualStr, tokenHash } from './crypto.ts';
import { conflict } from './errors.ts';
import type { Locale } from './i18n.ts';
import { getUserSetting, setUserSetting } from './userSettings.ts';

/** The switches that live in `notifications.settings` since before S56i (D-155, D-315, D-351). */
const OLDER_HOME: { readonly [K in OptionalEmailKind]?: { read: (s: NotificationSettings) => boolean; write: (s: NotificationSettings, on: boolean) => NotificationSettings } } = {
  digest: { read: (s) => s.digest.enabled, write: (s, on) => ({ ...s, digest: { ...s.digest, enabled: on } }) },
  lessonAutoEnded: { read: (s) => s.lessonAutoEndedEmail, write: (s, on) => ({ ...s, lessonAutoEndedEmail: on }) },
  themeDecided: { read: (s) => s.themeDecidedEmail, write: (s, on) => ({ ...s, themeDecidedEmail: on }) },
  themeApproval: { read: (s) => s.themeApprovalEmail, write: (s, on) => ({ ...s, themeApprovalEmail: on }) },
};

export type EmailChoices = Record<OptionalEmailKind, boolean>;

/** The switch of every optional kind (stored value, else the registry default). */
export function emailChoices(db: Db, userId: string): EmailChoices {
  const older = getUserSetting(db, userId, 'notifications.settings');
  const own = getUserSetting(db, userId, 'emails.settings').kinds;
  const out = {} as EmailChoices;
  for (const kind of OPTIONAL_EMAIL_KINDS) {
    const home = OLDER_HOME[kind];
    const stored = home ? home.read(older) : own[kind];
    out[kind] = typeof stored === 'boolean' ? stored : EMAIL_KINDS[kind].default;
  }
  return out;
}

/** Writes the changed switches to their homes; everything else stored is kept. Returns the kinds that changed. */
export function setEmailChoices(db: Db, userId: string, patch: Partial<Record<OptionalEmailKind, boolean>>, now: number): OptionalEmailKind[] {
  const before = emailChoices(db, userId);
  let older = getUserSetting(db, userId, 'notifications.settings');
  const own = { ...getUserSetting(db, userId, 'emails.settings').kinds };
  const changed: OptionalEmailKind[] = [];
  let olderChanged = false;
  let ownChanged = false;
  for (const kind of OPTIONAL_EMAIL_KINDS) {
    const on = patch[kind];
    if (typeof on !== 'boolean' || on === before[kind]) continue;
    changed.push(kind);
    const home = OLDER_HOME[kind];
    if (home) {
      older = home.write(older, on);
      olderChanged = true;
    } else {
      own[kind] = on;
      ownChanged = true;
    }
  }
  if (olderChanged) setUserSetting(db, userId, 'notifications.settings', older, now);
  if (ownChanged) setUserSetting(db, userId, 'emails.settings', { kinds: own }, now);
  return changed;
}

/** The daily email's hour and names switch (its on/off switch is the optional kind `digest`). */
export type DigestDetails = Pick<DigestSettings, 'hour' | 'includeNames'>;

export function digestDetails(db: Db, userId: string): DigestDetails {
  const { hour, includeNames } = getUserSetting(db, userId, 'notifications.settings').digest;
  return { hour, includeNames };
}

/** Writes the fields given; the switch and everything else stored is kept. Call it inside a transaction. */
export function setDigestDetails(db: Db, userId: string, patch: Partial<DigestDetails>, now: number): void {
  if (patch.hour === undefined && patch.includeNames === undefined) return;
  const stored = getUserSetting(db, userId, 'notifications.settings');
  const digest = { ...stored.digest, ...(patch.hour !== undefined ? { hour: patch.hour } : {}), ...(patch.includeNames !== undefined ? { includeNames: patch.includeNames } : {}) };
  setUserSetting(db, userId, 'notifications.settings', { ...stored, digest }, now);
}

/**
 * The email fields an older notification settings request may still carry (the page sent them before S56i;
 * scripts and a page cached before the update may still). They are read-only here: an old snapshot
 * cannot turn mail or student names back on. A field left out keeps its stored value.
 */
export function assertNotificationSettingsEmailFields(db: Db, userId: string, input: Pick<NotificationSettingsInput, 'digest' | 'lessonAutoEndedEmail' | 'themeDecidedEmail'>): void {
  const stored = notificationSettingsEmailFields(db, userId);
  const differs = (next: unknown, current: unknown) => next !== undefined && next !== current;
  if (
    differs(input.lessonAutoEndedEmail, stored.lessonAutoEndedEmail) ||
    differs(input.themeDecidedEmail, stored.themeDecidedEmail) ||
    differs(input.digest?.enabled, stored.digest.enabled) ||
    differs(input.digest?.hour, stored.digest.hour) ||
    differs(input.digest?.includeNames, stored.digest.includeNames)
  ) throw conflict('Reload this page; email preferences are now saved on the Emails page', { reason: 'EMAIL_SETTINGS_CHANGED' });
}

/**
 * The email fields the teacher notification settings endpoint still answers with (a page or script from before
 * S56i reads them), read here like every other switch, so a switch whose home moves later moves there too. The
 * administrator's theme approval switch is not among them.
 */
export function notificationSettingsEmailFields(db: Db, userId: string): Pick<NotificationSettings, 'digest' | 'lessonAutoEndedEmail' | 'themeDecidedEmail'> {
  const choices = emailChoices(db, userId);
  return { digest: { enabled: choices.digest, ...digestDetails(db, userId) }, lessonAutoEndedEmail: choices.lessonAutoEnded, themeDecidedEmail: choices.themeDecided };
}

declare const LINKS: unique symbol;
/** The footer links and the RFC 8058 address of one optional email (made only by `emailLinks`). */
export interface EmailLinks {
  /** The confirmation page (public, a button that POSTs): "Stop these emails", the token in the fragment (`#t=`). */
  readonly stop: string;
  /** The address for `List-Unsubscribe` (an RFC 8058 one-click POST switches the kind off; a GET leads to the page). */
  readonly oneClick: string;
  /** The account's Emails page: "Choose your emails". */
  readonly choose: string;
  readonly [LINKS]: true;
}

/** What the links need from the configuration: the server secret and the main origin. */
export interface EmailLinkConfig {
  SECRET_PEPPER: string;
  origins: { main: string };
}

const STOP_PURPOSE = 'email-stop:v1';
const signature = (pepper: string, userId: string, kind: OptionalEmailKind) => tokenHash(pepper, `${STOP_PURPOSE}:${userId}:${kind}`);

/** The signed stop token of one account and one optional kind. */
export const stopToken = (pepper: string, userId: string, kind: OptionalEmailKind) => `${userId}.${kind}.${signature(pepper, userId, kind)}`;

/** The account and kind a stop token names, or null when it is malformed, tampered with or signed with another pepper. */
export function readStopToken(pepper: string, token: string): { userId: string; kind: OptionalEmailKind } | null {
  if (token.length > 200) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [userId, kind, sig] = parts as [string, string, string];
  if (!/^[0-9a-f-]{36}$/u.test(userId) || !isOptionalEmailKind(kind)) return null;
  return timingSafeEqualStr(sig, signature(pepper, userId, kind)) ? { userId, kind } : null;
}

export function emailLinks(config: EmailLinkConfig, userId: string, role: EmailRole, kind: OptionalEmailKind): EmailLinks {
  const origin = config.origins.main;
  const token = stopToken(config.SECRET_PEPPER, userId, kind);
  // The page's token is in the fragment, so opening the link never sends it to the server or into a log; only
  // the RFC 8058 address carries it in the query, because a mail provider's POST must (D-352).
  const stop = new URL(EMAIL_STOP_PAGE, origin);
  stop.hash = new URLSearchParams({ t: token }).toString();
  const oneClick = new URL(EMAIL_STOP_API, origin);
  oneClick.searchParams.set('t', token);
  return { stop: stop.href, oneClick: oneClick.href, choose: new URL(EMAILS_PAGE[role], origin).href } as EmailLinks;
}

/** Yes to an optional email: where it goes, in which language, and the links its footer and headers carry. */
export interface EmailPermit {
  kind: OptionalEmailKind;
  userId: string;
  to: string;
  locale: Locale;
  displayName: string;
  links: EmailLinks;
}

type Recipient = { id: string; email: string; role: EmailRole; locale: Locale; displayName: string };

/** The account, when an email of this kind may go to it (see `mayEmail`); null otherwise. */
function recipientOf(db: Db, userId: string, kind: OptionalEmailKind): Recipient | null {
  const user = db.select({ id: users.id, email: users.email, role: users.role, locale: users.locale, displayName: users.displayName }).from(users)
    .where(and(eq(users.id, userId), isNull(users.disabledAt))).get();
  const spec = EMAIL_KINDS[kind];
  if (!user?.email || !(spec.roles as readonly EmailRole[]).includes(user.role)) return null;
  if (!emailChoices(db, userId)[kind]) return null;
  if (spec.category && !categoryOn(getUserSetting(db, userId, 'notifications.settings'), spec.category)) return null;
  return { ...user, email: user.email };
}

/** The same yes or no as `mayEmail`, without the links: for a writer that queues a job whose sender asks `mayEmail` again. */
export const mayQueueEmail = (db: Db, userId: string, kind: OptionalEmailKind): boolean => recipientOf(db, userId, kind) !== null;

/**
 * Asked by every sender of an optional kind before it queues mail (and again right before a deferred send).
 * Null when the account is gone, disabled, of another role or without an address, or when the switch or the
 * kind's notification category is off. It never says why.
 */
export function mayEmail(deps: { db: Db; config: EmailLinkConfig }, userId: string, kind: OptionalEmailKind): EmailPermit | null {
  const user = recipientOf(deps.db, userId, kind);
  if (!user) return null;
  return { kind, userId, to: user.email, locale: user.locale, displayName: user.displayName, links: emailLinks(deps.config, user.id, user.role, kind) };
}
