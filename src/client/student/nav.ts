/**
 * Where the student is on their page (S14d, D-151): screens live in the QUERY STRING,
 * `/s?screen=…&subject=…&goal=…&step=n`, with `pushState` and `popstate`, so the phone's Back button,
 * a reload and a bookmark all work.
 *
 * The URL fragment is never used here: `main.tsx` reads the link's token from it and removes it before
 * anything renders, so a token can never be taken for a screen and a screen never ends up in the
 * fragment. Unknown screens and malformed values fall back to the home screen.
 * S47 (D-266, D-270): `goal` is the one-goal screen (`goal` names it; `step` 2 and on are its "Add my
 * work" steps). A finished save leaves a "Saved" line for the screen it returns to (`saved`), kept
 * out of the address so a reload never repeats it.
 */
import { useCallback, useEffect, useRef, useState } from 'react';

export const SCREENS = ['home', 'goals', 'goal', 'newGoal', 'howIsItGoing', 'showMyWork', 'points', 'achievements', 'homework', 'avatar', 'avatarPicture', 'help'] as const;
export type Screen = (typeof SCREENS)[number];

export interface StudentNav {
  screen: Screen;
  /** The subject the screen is about (the home screen's subject switch). */
  subject: string | null;
  /** The goal a screen is about: the one-goal screen (S47, D-266), or a goal chosen in an earlier step (How is it going?). */
  goal: string | null;
  /** The step of a short-steps screen, from 1. */
  step: number;
}

export const HOME: StudentNav = { screen: 'home', subject: null, goal: null, step: 1 };
export const MAX_STEP = 9;

/** Ids are UUIDs: anything else in the address is ignored. */
const ID = /^[0-9A-Za-z-]{1,64}$/u;

export function readNav(search: string): StudentNav {
  const q = new URLSearchParams(search);
  const screen = q.get('screen') ?? 'home';
  const subject = q.get('subject');
  const goal = q.get('goal');
  const step = Number(q.get('step') ?? '1');
  return {
    screen: (SCREENS as readonly string[]).includes(screen) ? (screen as Screen) : 'home',
    subject: subject && ID.test(subject) ? subject : null,
    goal: goal && ID.test(goal) ? goal : null,
    step: Number.isInteger(step) && step >= 1 && step <= MAX_STEP ? step : 1,
  };
}

/** The query string of a place (home with no subject is the bare `/s`). */
export function navSearch(nav: StudentNav): string {
  const q = new URLSearchParams();
  if (nav.screen !== 'home') q.set('screen', nav.screen);
  if (nav.subject) q.set('subject', nav.subject);
  if (nav.goal) q.set('goal', nav.goal);
  if (nav.step > 1) q.set('step', String(nav.step));
  const s = q.toString();
  return s ? `?${s}` : '';
}

/** The page address of a place: path + query, never a fragment. */
export const navHref = (nav: StudentNav, pathname = typeof window === 'undefined' ? '/s' : window.location.pathname) => `${pathname}${navSearch(nav)}`;

/** How many of our own entries are behind this one in the tab's history (0 = the page was opened here). */
const depthOf = (state: unknown) => (state && typeof state === 'object' && typeof (state as { ccStudent?: unknown }).ccStudent === 'number' ? (state as { ccStudent: number }).ccStudent : 0);

export interface NavApi {
  nav: StudentNav;
  /**
   * The "Saved" line (S47, D-270): what a finished save says on the screen it returns to (role status),
   * until the child goes somewhere else. Not in the address: a reload or a bookmark never shows it.
   */
  saved: string | null;
  /** Go to a place (a new history entry, or the same entry with `replace`). */
  go: (next: Partial<StudentNav> & { screen: Screen }, opts?: { replace?: boolean }) => void;
  /** One step back in the page's own history, or home when the page was opened here; `saved` is said there. */
  back: (saved?: string) => void;
  /**
   * A short-steps screen is done (saved): leave its step entries behind and show `target` in place of
   * its first step, so Back then goes to where the steps started, not into a finished form. `saved`
   * is the line the target screen shows (D-270).
   */
  finish: (target: Partial<StudentNav> & { screen: Screen }, saved?: string) => void;
}

export function useStudentNav(): NavApi {
  const [nav, setNav] = useState<StudentNav>(() => readNav(window.location.search));
  const [saved, setSaved] = useState<string | null>(null);
  const pending = useRef<StudentNav | null>(null);
  /** The "Saved" line for the screen a history move (Back, finish) is about to show. */
  const pendingSaved = useRef<string | null>(null);
  useEffect(() => {
    // Mark the entry the page opened on, so Back knows where our own history starts.
    if (depthOf(window.history.state) === 0) window.history.replaceState({ ccStudent: 0 }, '', navHref(readNav(window.location.search)));
    const onPop = () => {
      const target = pending.current;
      pending.current = null;
      if (target) window.history.replaceState({ ccStudent: depthOf(window.history.state) }, '', navHref(target));
      // The phone's own Back carries no line: the line belongs to the screen it was said on.
      setSaved(pendingSaved.current);
      pendingSaved.current = null;
      setNav(readNav(window.location.search));
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  const go = useCallback<NavApi['go']>((next, opts = {}) => {
    const target: StudentNav = { subject: null, goal: null, step: 1, ...next };
    const depth = depthOf(window.history.state);
    if (opts.replace) window.history.replaceState({ ccStudent: depth }, '', navHref(target));
    else window.history.pushState({ ccStudent: depth + 1 }, '', navHref(target));
    // A step change inside one screen (a redirect with `replace`) keeps the line; a new place drops it.
    if (!opts.replace) setSaved(null);
    setNav(readNav(window.location.search));
  }, []);
  const back = useCallback<NavApi['back']>((line) => {
    if (depthOf(window.history.state) > 0) {
      pendingSaved.current = line ?? null;
      window.history.back();
    } else {
      const here = readNav(window.location.search);
      const target: StudentNav = { ...HOME, subject: here.subject };
      window.history.replaceState({ ccStudent: 0 }, '', navHref(target));
      setSaved(line ?? null);
      setNav(target);
    }
  }, []);
  const finish = useCallback<NavApi['finish']>((next, line) => {
    const target: StudentNav = { subject: null, goal: null, step: 1, ...next };
    // Our own entries behind this one that belong to the finished steps (never past the page's first entry).
    const steps = Math.min(readNav(window.location.search).step - 1, depthOf(window.history.state));
    if (steps <= 0) {
      window.history.replaceState({ ccStudent: depthOf(window.history.state) }, '', navHref(target));
      setSaved(line ?? null);
      setNav(target);
      return;
    }
    pending.current = target;
    pendingSaved.current = line ?? null;
    window.history.go(-steps);
  }, []);
  return { nav, saved, go, back, finish };
}
