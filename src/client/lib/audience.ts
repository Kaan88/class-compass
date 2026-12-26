/**
 * Who a screen belongs to now (S56c, D-326): the signed-in account and its lock, and what is on screen (the
 * class and its running lesson, a student's own page, the hall board). Whatever may still name a child later
 * and by itself (a celebration that waits for its turn) belongs to the audience it was made for: every change
 * gives a new number, and what was made for an older one is not shown any more. One key for all reasons
 * (another account, sign-out, an ended session, the lock, another class, an ended lesson, another page), so a
 * new reason is one more part of the key, never a special case where the names are shown.
 */
import { useLayoutEffect } from 'react';

type Part = 'account' | 'screen';
const parts: Record<Part, string> = { account: '', screen: '' };
const listeners = new Set<() => void>();
let version = 0;

export function setAudience(part: Part, value: string) {
  if (parts[part] === value) return;
  parts[part] = value;
  version += 1;
  listeners.forEach((l) => l());
}
/** The present audience's number; never used again once it has changed, also when the same class comes back. */
export const audienceNow = () => version;
export function onAudienceChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

/**
 * Says whose screen this is while the component is on it. A layout effect: the new audience is known before
 * any passive effect of the same render (a board that celebrates as it opens celebrates for its own class).
 */
export function useAudience(part: Part, value: string) {
  useLayoutEffect(() => {
    setAudience(part, value);
  }, [part, value]);
  useLayoutEffect(() => () => setAudience(part, ''), [part]);
}