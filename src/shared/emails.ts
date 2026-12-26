/**
 * Every email Class Compass sends (S56i, D-352; owner 2026-12-03: "have page to subscribe and unsubscribe
 * from these, for both teacher and admin"). One registry, shared by the server (which asks `mayEmail` in
 * `server/lib/emails.ts` before it queues an optional email) and the Emails page (which lists every kind
 * for the account's role).
 *
 * - **Required** kinds (security and account mail: sign-in links and codes, invitations, confirmation
 *   codes, address changes) are always sent; the page lists them apart, with the reason, and no switch.
 * - **Optional** kinds have a per-account switch with a default. Their emails carry "Stop these emails"
 *   (a signed link to a confirmation page that POSTs) and "Choose your emails" in the footer, and the
 *   RFC 8058 headers `List-Unsubscribe` and `List-Unsubscribe-Post`. Switching one back on happens only on
 *   the signed-in Emails page.
 * - `category`: the email is about notices of this notification category; while the account has that
 *   category off, the email is not sent either (the page says so).
 *
 * A new email kind is one entry here (and its `emails.kind.<key>` / `emails.kind.<key>.hint` strings in the
 * staff dictionary); its sender asks `mayEmail` and renders with `renderEmail({ kind, links })`.
 * Never remove or rename a key: stored switches name it (an unknown stored key is kept and ignored).
 */
import { z } from 'zod';
import type { NotificationCategory } from './notifications.ts';

export type EmailRole = 'teacher' | 'admin';

export interface EmailKindSpec {
  /** The roles that can get it (the page lists it only for them). */
  roles: readonly EmailRole[];
  /** Security and account mail: always sent, no switch, no stop link. */
  required: boolean;
  /** An optional kind's switch before the account chose (required kinds: true). */
  default: boolean;
  /** The notification category the email is about: off there means no email either. */
  category: NotificationCategory | null;
}

export const EMAIL_KINDS = {
  /** The teacher's daily digest of new notifications (S14e3, D-155): counts only; its hour stays in `notifications.settings`. */
  digest: { roles: ['teacher'], required: false, default: false, category: null },
  /** A lesson that ended by itself (S37, D-315). */
  lessonAutoEnded: { roles: ['teacher'], required: false, default: true, category: 'lessonAutoEnded' },
  /** An administrator approved or declined the teacher's theme draft (S56h, D-351). */
  themeDecided: { roles: ['teacher'], required: false, default: true, category: 'themeDecided' },
  /** A teacher's theme draft waits for approval (S56h, D-351). */
  themeApproval: { roles: ['admin'], required: false, default: true, category: null },
  /** The administrators' daily sign-in summary (S43, D-231): counts only. No switch before S56i. */
  signInSummary: { roles: ['admin'], required: false, default: true, category: 'signInAlert' },
  /** Sign-in links and codes, and password reset links. */
  signIn: { roles: ['teacher', 'admin'], required: true, default: true, category: null },
  /** The invitation that sets up an account. */
  invite: { roles: ['teacher', 'admin'], required: true, default: true, category: null },
  /** Codes that confirm a change of sign-in method or of the school's sign-in rules. */
  securityCode: { roles: ['teacher', 'admin'], required: true, default: true, category: null },
  /** The code that confirms a new address, and the note to the old address after a change. */
  emailChange: { roles: ['teacher', 'admin'], required: true, default: true, category: null },
} as const satisfies Record<string, EmailKindSpec>;

export type EmailKind = keyof typeof EMAIL_KINDS;
/** In the registry's order (the page's order). */
export const EMAIL_KIND_KEYS = Object.keys(EMAIL_KINDS) as EmailKind[];
export type OptionalEmailKind = { [K in EmailKind]: (typeof EMAIL_KINDS)[K]['required'] extends false ? K : never }[EmailKind];
export type RequiredEmailKind = Exclude<EmailKind, OptionalEmailKind>;

export const isEmailKind = (k: string): k is EmailKind => Object.hasOwn(EMAIL_KINDS, k);
export const isOptionalEmailKind = (k: string): k is OptionalEmailKind => isEmailKind(k) && !EMAIL_KINDS[k].required;
export const OPTIONAL_EMAIL_KINDS = EMAIL_KIND_KEYS.filter(isOptionalEmailKind);
export const REQUIRED_EMAIL_KINDS = EMAIL_KIND_KEYS.filter((k): k is RequiredEmailKind => EMAIL_KINDS[k].required);

export const EmailKindSchema = z.enum(EMAIL_KIND_KEYS as [EmailKind, ...EmailKind[]]);
export const OptionalEmailKindSchema = z.enum(OPTIONAL_EMAIL_KINDS as [OptionalEmailKind, ...OptionalEmailKind[]]);

/** The kinds an account of this role can get, in the registry's order. */
export const emailKindsFor = (role: EmailRole): EmailKind[] => EMAIL_KIND_KEYS.filter((k) => (EMAIL_KINDS[k].roles as readonly EmailRole[]).includes(role));

/** The Emails page of each role (the email footer's "Choose your emails"). */
export const EMAILS_PAGE: Readonly<Record<EmailRole, string>> = { teacher: '/teacher/emails', admin: '/admin/emails' };

/** The signed stop link's confirmation page (public, no sign-in) and the API address it and the RFC 8058 POST use. */
export const EMAIL_STOP_PAGE = '/email-stop';
export const EMAIL_STOP_API = '/api/email/stop';

/** The kind a stop token names (`<userId>.<kind>.<signature>`), for the confirmation page's wording only; the server checks the signature. */
export function kindOfStopToken(token: string): OptionalEmailKind | null {
  const kind = token.split('.')[1] ?? '';
  return isOptionalEmailKind(kind) ? kind : null;
}

/**
 * Stored per account (user setting `emails.settings`): the switches of optional kinds that have no older
 * home. The digest, lesson and theme switches stay in `notifications.settings`, where they were before
 * S56i, so no stored choice moves or resets (D-352, the S49 lesson of D-289). A key the registry does not
 * know (a kind of a later version) is kept as it is and ignored.
 */
export const EmailSettings = z.object({ kinds: z.record(z.string().max(60), z.boolean()) });
export type EmailSettings = z.infer<typeof EmailSettings>;
export const DEFAULT_EMAIL_SETTINGS: EmailSettings = { kinds: {} };
