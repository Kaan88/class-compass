/**
 * The Emails page and the signed stop link (S56i, D-352; THM-14). The page is an `account` endpoint pair (a
 * teacher or an administrator, their own account only; PIN-gated in classroom mode): every email kind of the
 * account's role, the optional ones with their switch. The stop link is `emailLink` (the signed token is the
 * only credential): a GET only leads to the confirmation page, and a POST (the page's button, or a mail
 * provider's RFC 8058 one-click request) switches one kind off. The POST answers the same whatever the token
 * holds, so it never says whether an account exists.
 */
import { z } from 'zod';
import { EMAIL_STOP_API, EmailKindSchema, OptionalEmailKindSchema } from '../emails.ts';
import { NotificationCategory } from '../notifications.ts';
import { endpoint, Empty } from './define.ts';

export const EmailKindView = z.object({
  kind: EmailKindSchema,
  /** Security and account mail: always sent, no switch. */
  required: z.boolean(),
  /** The switch (always true for a required kind). */
  on: z.boolean(),
  /** The notification category this email needs, when the account has it off (the page says so); null otherwise. */
  categoryOff: NotificationCategory.nullable(),
});
export type EmailKindView = z.infer<typeof EmailKindView>;

export const EmailsView = z.object({
  /** Every kind for the account's role, in the registry's order. */
  kinds: z.array(EmailKindView),
  /** The daily digest's hour and names switch (teachers only; null for administrators). */
  digest: z.object({ hour: z.number().int().min(0).max(23), includeNames: z.boolean() }).nullable(),
  /** The account has an email address. */
  hasEmail: z.boolean(),
  /** The school sends email (outgoing mail is set up). */
  emailReady: z.boolean(),
});
export type EmailsView = z.infer<typeof EmailsView>;

export const getEmails = endpoint({
  method: 'GET',
  path: '/api/account/emails',
  access: 'account',
  input: Empty,
  output: EmailsView,
});

export const setEmails = endpoint({
  method: 'PUT',
  path: '/api/account/emails',
  access: 'account',
  input: z.object({
    /** Optional kinds only; a kind of another role is refused. Kinds left out keep their switch. */
    kinds: z.partialRecord(OptionalEmailKindSchema, z.boolean()).optional(),
    /** Teachers only: the digest's hour and names switch; fields left out keep their value. */
    digest: z.object({ hour: z.number().int().min(0).max(23), includeNames: z.boolean() }).partial().optional(),
  }),
  output: EmailsView,
});

/** The token as the link carries it (`?t=`). A missing or malformed one gets the same answer as a bad one. */
const StopInput = z.object({ t: z.string().max(400).optional() });

/** A GET of the `List-Unsubscribe` address (a person opening it): a 303 to the confirmation page (token in the fragment), never a change. */
export const emailStopRedirect = endpoint({
  method: 'GET',
  path: EMAIL_STOP_API,
  access: 'emailLink',
  input: StopInput,
  output: Empty,
});

/** The confirmation page's button and the RFC 8058 one-click POST: the kind the token names is switched off. */
export const emailStop = endpoint({
  method: 'POST',
  path: EMAIL_STOP_API,
  access: 'emailLink',
  input: StopInput,
  output: z.object({ ok: z.literal(true) }),
});
