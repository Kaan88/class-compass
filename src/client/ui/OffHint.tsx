/**
 * A calm note for a feature that is switched off by someone else (S45, D-233): the screen says that it is
 * off and who can turn it on, instead of leaving the control out without a word. `children` is the
 * sentence that names what is off (one i18n key per place, so the Turkish reads naturally); `who` adds
 * the standard second sentence. Not an error: no alert role, no danger colour, a lock icon and words.
 */
import type { ReactNode } from 'react';
import type { MessageKey } from '../../shared/i18n/index.ts';
import { useI18n } from '../lib/i18n.tsx';
import { IconLock } from './icons.tsx';

/**
 * `you`: the reader owns the switch (a module of one of her own class+subjects). S56i (D-352): `profile`, the
 * reader's own account lacks something (an email address); `server`, the server's operator sets it up (mail).
 */
export type OffHintWho = 'admin' | 'adminModules' | 'adminAi' | 'teacher' | 'you' | 'profile' | 'server';

const WHO: Record<OffHintWho, MessageKey> = {
  admin: 'offHint.who.admin',
  adminModules: 'offHint.who.adminModules',
  adminAi: 'offHint.who.adminAi',
  teacher: 'offHint.who.teacher',
  you: 'offHint.who.you',
  profile: 'offHint.who.profile',
  server: 'offHint.who.server',
};

/** `action`: a link to where it is fixed, after the two sentences; its label is a translated phrase of its own (S56i, D-352). */
export function OffHint({ who = 'admin', children, testId, action }: { who?: OffHintWho; children: ReactNode; testId?: string; action?: ReactNode }) {
  const { t } = useI18n();
  return (
    <p className="cc-off-hint" role="note" data-testid={testId ?? 'off-hint'}>
      <IconLock />
      <span>
        {children} {t(WHO[who])}
        {action ? <> {action}</> : null}
      </span>
    </p>
  );
}
