import { useQueryClient } from '@tanstack/react-query';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { getOutbox } from '../lib/outbox-client.ts';
import { ME_KEY, type Me } from '../lib/session.ts';
import { rememberSignInNext, takeSignInNext } from '../lib/signInNext.ts';
import { homeFor, safeNext } from './guards.ts';

/** Called before starting a sign-in that may finish on another page or tab. */
export function useRememberSignInNext() {
  const search = useSearch({ from: '/login', shouldThrow: false });
  return () => rememberSignInNext(search?.next);
}

/** The area layouts enforce these roles. Skip an incompatible destination after account selection. */
function canOpenArea(me: Me, next: string): boolean {
  const area = decodeURI(next).split(/[/?#]/u, 2)[1]?.toLowerCase();
  if (area === 'admin') return me.role === 'admin';
  if (area === 'teacher' || area === 'classroom') return me.role === 'teacher';
  return true;
}

export function useSignedIn() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const search = useSearch({ from: '/login', shouldThrow: false });
  return async (me: Me) => {
    const stored = takeSignInNext();
    const next = search ? safeNext(search.next) : stored;
    qc.setQueryData(ME_KEY, me);
    void getOutbox().resume(me.id); // only this account's queued commands are sent (ACC-9)
    if (me.mustChangePassword) await navigate({ to: '/change-password' });
    else if (next && canOpenArea(me, next)) await navigate({ href: next });
    else await navigate({ to: homeFor(me) });
  };
}
