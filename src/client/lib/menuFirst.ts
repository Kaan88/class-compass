import { useSyncExternalStore } from 'react';
import { defaultParseSearch } from '@tanstack/react-router';
import { safeNext } from './signInNext.ts';

/**
 * PIN-4: after a PIN unlock the teacher menu must be shown before any sensitive page. The lock screen
 * sets this flag before unlocking; sensitive areas keep showing the lock screen until the teacher
 * menu has mounted (which clears the flag). This also stops a deep-linked page from flashing while
 * the router moves to the menu.
 */
let pending = false;
const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};
const changed = () => listeners.forEach((l) => l());

export function setMenuFirst(v: boolean) {
  if (pending === v) return;
  pending = v;
  changed();
}

export const isMenuFirstPending = () => pending;

export function useMenuFirstPending(): boolean {
  return useSyncExternalStore(subscribe, isMenuFirstPending, isMenuFirstPending);
}

/** The plain menu has no search or fragment. Its fill-in URL opens a separate flow. */
export const isPlainTeacherMenu = (href: string) => href === '/teacher' || href === '/teacher/';

type PinDestination = { href: string; page: string | undefined; expiresAt: number };
const DESTINATION_TTL_MS = 10 * 60_000;
let remembered: PinDestination | null = null;
let offered: PinDestination | null = null;
let expiryTimer: ReturnType<typeof setTimeout> | undefined;

/** Keep the validated destination in this tab's memory until the lock is lifted or the request is abandoned. */
export function rememberPinDestination(next: string) {
  clearPinDestination();
  const href = safeNext(next);
  if (!href) return;
  const url = new URL(href, 'https://example.org');
  let pathname: string;
  try {
    pathname = decodeURI(url.pathname);
  } catch {
    return; // A malformed escape in a link: no Continue button, never a broken lock screen.
  }
  const path = /^\/teacher(?:\/([^/]+))?\/?$/iu.exec(pathname);
  if (!path) return;
  const page = path[1];
  const { fillIn } = defaultParseSearch(url.search) as Record<string, unknown>;
  if (!page && (typeof fillIn !== 'string' || !fillIn)) return;
  remembered = { href, page, expiresAt: Date.now() + DESTINATION_TTL_MS };
  expiryTimer = setTimeout(clearPinDestination, DESTINATION_TTL_MS);
}

export function offerPinDestination() {
  if (!remembered || remembered.expiresAt <= Date.now()) return clearPinDestination();
  if (offered === remembered) return;
  offered = remembered;
  changed();
}

export function clearPinDestination() {
  clearTimeout(expiryTimer);
  expiryTimer = undefined;
  remembered = null;
  if (offered === null) return;
  offered = null;
  changed();
}

export function takePinDestination(): string | null {
  const href = offered && offered.expiresAt > Date.now() ? offered.href : null;
  clearPinDestination();
  return href;
}

const getOfferedDestination = () => offered;
export function usePinDestination() {
  return useSyncExternalStore(subscribe, getOfferedDestination, getOfferedDestination);
}
