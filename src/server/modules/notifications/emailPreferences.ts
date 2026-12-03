/**
 * The Emails page and the signed stop link (S56i, D-352; THM-14).
 *
 * - `getEmails` / `setEmails` (`account` access, the caller's own account only): every kind of the
 *   registry for the account's role, the optional ones with their switch (`emailChoices`, which keeps the
 *   older switches in `notifications.settings` where they were), the digest's hour and names switch for
 *   teachers. Switching a kind back on happens only here, signed in.
 * - `stopFromLink` (`emailLink` access): the token names one account and one optional kind
 *   (`readStopToken`, HMAC with the server secret). A valid token of an active account of the kind's role
 *   switches that kind off and writes the audit row `email.stop` (only when the switch was on). The answer is
 *   the same for every token, valid or not, so the link never says whether an account exists.
 */
import { and, eq, isNull } from 'drizzle-orm';
import type { z } from 'zod';
import type * as C from '../../../shared/contracts/emails.ts';
import { EMAIL_KINDS, emailKindsFor, isOptionalEmailKind, type EmailRole, type OptionalEmailKind } from '../../../shared/emails.ts';
import { categoryOn } from '../../../shared/notifications.ts';
import { tx } from '../../db/client.ts';
import { users } from '../../db/schema.ts';
import { audit } from '../../lib/audit.ts';
import { requireUser, type RequestContext } from '../../lib/context.ts';
import { emailChoices, readStopToken, setEmailChoices } from '../../lib/emails.ts';
import { AppError } from '../../lib/errors.ts';
import { getUserSetting, setUserSetting } from '../../lib/userSettings.ts';

type In<T extends { input: z.ZodType }> = z.infer<T['input']>;

function view(ctx: RequestContext, userId: string, role: EmailRole, email: string | null): C.EmailsView {
  const choices = emailChoices(ctx.db, userId);
  const notificationSettings = getUserSetting(ctx.db, userId, 'notifications.settings');
  return {
    kinds: emailKindsFor(role).map((kind) => {
      const spec = EMAIL_KINDS[kind];
      const category = spec.category;
      return {
        kind,
        required: spec.required,
        on: isOptionalEmailKind(kind) ? choices[kind] : true,
        categoryOff: category && !categoryOn(notificationSettings, category) ? category : null,
      };
    }),
    digest: role === 'teacher' ? { hour: notificationSettings.digest.hour, includeNames: notificationSettings.digest.includeNames } : null,
    hasEmail: Boolean(email),
    emailReady: Boolean(ctx.mailer),
  };
}

export function getEmails(ctx: RequestContext): C.EmailsView {
  const user = requireUser(ctx);
  return view(ctx, user.id, user.role, user.email);
}

export function setEmails(ctx: RequestContext, input: In<typeof C.setEmails>): C.EmailsView {
  const user = requireUser(ctx);
  const mine = emailKindsFor(user.role);
  const patch = input.kinds ?? {};
  // A kind of another role is refused, not ignored: the page never sends one.
  for (const kind of Object.keys(patch)) if (!(mine as string[]).includes(kind)) throw new AppError('FORBIDDEN', 'Not an email of this account');
  if (input.digest && user.role !== 'teacher') throw new AppError('FORBIDDEN', 'Only teachers get the daily email');
  return tx(ctx.db, () => {
    const now = ctx.now();
    setEmailChoices(ctx.db, user.id, patch, now);
    if (input.digest && (input.digest.hour !== undefined || input.digest.includeNames !== undefined)) {
      // Read after the switches were written: the digest's switch lives in the same setting.
      const stored = getUserSetting(ctx.db, user.id, 'notifications.settings');
      setUserSetting(ctx.db, user.id, 'notifications.settings', { ...stored, digest: { ...stored.digest, ...input.digest } }, now);
    }
    return view(ctx, user.id, user.role, user.email);
  });
}

/** Switches the kind the token names off. Always resolves; it never says whether the token was any good. */
export function stopFromLink(ctx: RequestContext, token: string | undefined): void {
  const read = token ? readStopToken(ctx.config.SECRET_PEPPER, token) : null;
  if (!read) return;
  tx(ctx.db, () => {
    const user = ctx.db.select({ id: users.id, role: users.role }).from(users).where(and(eq(users.id, read.userId), isNull(users.disabledAt))).get();
    if (!user || !(EMAIL_KINDS[read.kind].roles as readonly EmailRole[]).includes(user.role)) return;
    const kind: OptionalEmailKind = read.kind;
    const now = ctx.now();
    if (!setEmailChoices(ctx.db, user.id, { [kind]: false }, now).length) return;
    audit(ctx.db, ctx.actor, { action: 'email.stop', entity: 'user', entityId: user.id, after: { kind, on: false, via: 'emailLink' } }, now);
  });
}
