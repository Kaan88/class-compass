import type { RequiredEmailKind } from '../../shared/emails.ts';
import { renderEmail, type EmailBlock } from './emailTemplate.ts';
import { translate, type Locale } from './i18n.ts';

type AuthEmail =
  | { kind: 'reset'; link: string }
  | { kind: 'invite'; link: string; login: string }
  | { kind: 'signin'; link: string; code: string; choose?: boolean }
  | { kind: 'methodcode' | 'policycode' | 'emailchange'; code: string }
  | { kind: 'emailchanged' };

/**
 * The registry kind of each account email (S56i, D-352): all are required (always sent, no switch, no stop
 * link). They go to the address the flow names (the new address of an email change, the old one for the
 * note after it), so they do not ask `mayEmail`.
 */
const KIND: Readonly<Record<AuthEmail['kind'], RequiredEmailKind>> = {
  reset: 'signIn',
  signin: 'signIn',
  invite: 'invite',
  methodcode: 'securityCode',
  policycode: 'securityCode',
  emailchange: 'emailChange',
  emailchanged: 'emailChange',
};

export function authEmail(origin: string, user: { locale: Locale; displayName: string; role: 'admin' | 'teacher' }, mail: AuthEmail) {
  const t = (key: string, vars?: Record<string, string>) => translate(user.locale, key, vars);
  const intro = mail.kind === 'signin' && mail.choose ? 'signinChoose' : mail.kind;
  const subject = t(`email.${mail.kind}.subject`);
  const heading = t(`email.${mail.kind}.heading`);
  const blocks: EmailBlock[] = [
    { kind: 'paragraph', text: t(intro === 'signinChoose' ? 'email.greeting.shared' : 'email.greeting', { name: user.displayName }) },
    { kind: 'paragraph', text: t(`email.${intro}.intro`, mail.kind === 'invite' ? { login: mail.login } : {}) },
  ];
  if ('link' in mail) blocks.push({ kind: 'button', label: t(`email.${mail.kind}.action`), url: mail.link });
  if (mail.kind === 'signin') blocks.push({ kind: 'paragraph', text: t('email.signin.codeIntro') });
  if ('code' in mail) blocks.push({ kind: 'code', value: mail.code });
  blocks.push({ kind: 'paragraph', text: t(`email.${mail.kind}.closing`) });
  const settingsPath = mail.kind === 'policycode' ? '/admin/users' : `/${user.role}/profile`;
  return renderEmail(origin, {
    kind: KIND[mail.kind],
    locale: user.locale, subject, preheader: heading, heading, blocks,
    footer: {
      reason: t('email.account.reason'),
      settings: { label: t(mail.kind === 'policycode' ? 'email.accounts.action' : 'email.profile.action'), url: new URL(settingsPath, origin).href },
    },
  });
}
