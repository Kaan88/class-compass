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
 * S47c (D-271): Simple says "Great job, {name}!" after a save on a well-done card (`card`) instead of
 * the line; its OK closes the card on the screen the save returned to. Like the line, the card is never
 * in the address. S49 (D-298): the card has a history entry of its own (the same address, `ccCard` in its
 * state), so the phone's Back closes the card and shows the screen under it, as OK does, instead of
 * leaving that screen too; a place opened from the card takes the card's entry.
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

/**
 * The place a screen (and all its steps) was opened from: the entry just behind its first step. Kept
 * in the entry's history state, so `finish` can tell when the steps return to the very screen they
 * were opened from (New goal from My goals) and leave that entry behind too (S47, D-279).
 */
interface Opener {
  screen: Screen;
  goal: string | null;
}
const openerOf = (state: unknown): Opener | null => {
  const o = state && typeof state === 'object' ? (state as { ccOpener?: unknown }).ccOpener : null;
  if (!o || typeof o !== 'object') return null;
  const { screen, goal } = o as { screen?: unknown; goal?: unknown };
  return typeof screen === 'string' && (SCREENS as readonly string[]).includes(screen) ? { screen: screen as Screen, goal: typeof goal === 'string' ? goal : null } : null;
};
/**
 * The depth of the first entry of the screen's steps (S47, fourth review): `finish` counts the entries
 * the steps really have, not the step number, because a screen can open at a later step (How is it
 * going? from one goal opens at the faces, step 2) or turn step 1 into step 2 in place (one goal).
 * Entries written before this was kept count as if the steps began at step 1.
 */
const startOf = (state: unknown, depth: number, step: number) => {
  const s = state && typeof state === 'object' ? (state as { ccStart?: unknown }).ccStart : undefined;
  return typeof s === 'number' && Number.isInteger(s) && s >= 0 && s <= depth ? s : depth - step + 1;
};
/** The entry of the well-done card (S49, D-298): the screen under it is the entry behind. */
const isCardEntry = (state: unknown) => Boolean(state && typeof state === 'object' && (state as { ccCard?: unknown }).ccCard === true);
/** Push the card's own entry over the current one (same address and state, one deeper). */
const pushCardEntry = () => {
  const state = window.history.state as Record<string, unknown> | null;
  if (isCardEntry(state)) return;
  window.history.pushState({ ...(state ?? {}), ccStudent: depthOf(state) + 1, ccCard: true }, '', window.location.href);
};
/** The history state of one of our entries. */
const entryState = (depth: number, opener: Opener | null, start: number) => (opener ? { ccStudent: depth, ccOpener: opener, ccStart: start } : { ccStudent: depth, ccStart: start });
/** One screen: a step of it is the same place, another screen or another goal is not. */
const samePlace = (a: { screen: Screen; goal: string | null }, b: { screen: Screen; goal: string | null }) => a.screen === b.screen && a.goal === b.goal;
/**
 * A further step of the same screen: the one-goal screen is one place per goal; How is it going? keeps
 * its steps together while the goal is chosen at step 1 (no goal yet, then the goal).
 */
const sameSteps = (a: { screen: Screen; goal: string | null }, b: { screen: Screen; goal: string | null }) => a.screen === b.screen && (a.screen !== 'goal' || a.goal === b.goal);

export interface NavApi {
  nav: StudentNav;
  /**
   * The "Saved" line (S47, D-270): what a finished save says on the screen it returns to (role status),
   * until the child goes somewhere else. Not in the address: a reload or a bookmark never shows it.
   */
  saved: string | null;
  /**
   * The well-done card (Simple, S47c, D-271): what a finished save says, shown in place of the screen it
   * returned to until the child presses OK (`closeCard`) or goes somewhere else. Not in the address.
   */
  card: string | null;
  /** Show the well-done card over the current screen (Simple's "I did it!"). */
  showCard: (line: string) => void;
  /** OK on the well-done card: the screen under it shows again. */
  closeCard: () => void;
  /** Go to a place (a new history entry, or the same entry with `replace`). */
  go: (next: Partial<StudentNav> & { screen: Screen }, opts?: { replace?: boolean }) => void;
  /** One step back in the page's own history, or home when the page was opened here; `saved` is said there. */
  back: (saved?: string) => void;
  /**
   * A short-steps screen is done (saved): leave its step entries behind and show `target` in place of
   * its first step, so Back then goes to where the steps started, not into a finished form. `saved`
   * is the line the target screen shows (D-270); with `card` it is said on the well-done card instead
   * (Simple, D-271). A finish to home, or to the screen the steps were opened from (New goal from My
   * goals, D-279), leaves the entry the steps were opened from behind too, so Back does not land on
   * the same screen again.
   */
  finish: (target: Partial<StudentNav> & { screen: Screen }, saved?: string, opts?: { card?: boolean }) => void;
}

export function useStudentNav(): NavApi {
  const [nav, setNav] = useState<StudentNav>(() => readNav(window.location.search));
  const [saved, setSaved] = useState<string | null>(null);
  const [card, setCard] = useState<string | null>(null);
  const pending = useRef<StudentNav | null>(null);
  /** The "Saved" line for the screen a history move (Back, finish) is about to show. */
  const pendingSaved = useRef<string | null>(null);
  /** The well-done card a finish is about to show (Simple, D-271). */
  const pendingCard = useRef<string | null>(null);
  useEffect(() => {
    // Mark the entry the page opened on, so Back knows where our own history starts.
    if (depthOf(window.history.state) === 0) window.history.replaceState(entryState(0, openerOf(window.history.state), 0), '', navHref(readNav(window.location.search)));
    // A reload on a card's entry: the card is gone (it is never kept), so its entry is left for the screen under it.
    else if (isCardEntry(window.history.state)) window.history.back();
    const onPop = () => {
      const target = pending.current;
      pending.current = null;
      // The entry keeps where it was opened from: the place behind it did not change.
      if (target) {
        const depth = depthOf(window.history.state);
        window.history.replaceState(entryState(depth, openerOf(window.history.state), startOf(window.history.state, depth, readNav(window.location.search).step)), '', navHref(target));
      }
      // The phone's own Back carries no line: the line belongs to the screen it was said on.
      setSaved(pendingSaved.current);
      pendingSaved.current = null;
      setCard(pendingCard.current);
      if (pendingCard.current !== null) pushCardEntry();
      pendingCard.current = null;
      setNav(readNav(window.location.search));
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  const go = useCallback<NavApi['go']>((next, opts = {}) => {
    const target: StudentNav = { subject: null, goal: null, step: 1, ...next };
    const depth = depthOf(window.history.state);
    const here = readNav(window.location.search);
    // From the well-done card, the new place takes the card's entry (one deeper than the screen under it),
    // so Back from it shows that screen once (S49, D-298).
    const onCard = isCardEntry(window.history.state);
    // A further step of the same screen keeps the place its first step was opened from, and where its
    // steps began; a new place was opened from here and begins with its new entry.
    const further = opts.replace || sameSteps(here, target);
    const opener = further ? openerOf(window.history.state) : { screen: here.screen, goal: here.goal };
    const start = further ? startOf(window.history.state, depth, here.step) : onCard ? depth : depth + 1;
    if (opts.replace || onCard) window.history.replaceState(entryState(depth, opener, start), '', navHref(target));
    else window.history.pushState(entryState(depth + 1, opener, start), '', navHref(target));
    // A step change inside one screen (a redirect with `replace`) keeps the line; a new place drops it.
    if (!opts.replace) {
      setSaved(null);
      setCard(null);
    }
    setNav(readNav(window.location.search));
  }, []);
  const back = useCallback<NavApi['back']>((line) => {
    setCard(null);
    if (depthOf(window.history.state) > 0) {
      pendingSaved.current = line ?? null;
      window.history.back();
    } else {
      const here = readNav(window.location.search);
      const target: StudentNav = { ...HOME, subject: here.subject };
      window.history.replaceState(entryState(0, null, 0), '', navHref(target));
      setSaved(line ?? null);
      setNav(target);
    }
  }, []);
  const finish = useCallback<NavApi['finish']>((next, line, opts = {}) => {
    const target: StudentNav = { subject: null, goal: null, step: 1, ...next };
    const asCard = opts.card === true;
    // Our own entries behind this one that belong to the finished steps (never past the page's first
    // entry); back home, or back to the very screen the steps were opened from (New goal from My
    // goals, D-279), the entry they were opened from too, so Back never shows the same screen twice.
    // The steps' own entries are counted from where they began, not from the step number: How is it
    // going? from one goal begins at step 2 (S47, fourth review).
    const opener = openerOf(window.history.state);
    const leaveOpener = target.screen === 'home' || (opener !== null && samePlace(opener, target));
    const depth = depthOf(window.history.state);
    const start = startOf(window.history.state, depth, readNav(window.location.search).step);
    const steps = Math.min(depth - start + 1 - (leaveOpener ? 0 : 1), depth);
    if (steps <= 0) {
      window.history.replaceState(entryState(depth, opener, start), '', navHref(target));
      if (asCard && line) pushCardEntry();
      setSaved(asCard ? null : (line ?? null));
      setCard(asCard ? (line ?? null) : null);
      setNav(target);
      return;
    }
    pending.current = target;
    pendingSaved.current = asCard ? null : (line ?? null);
    pendingCard.current = asCard ? (line ?? null) : null;
    window.history.go(-steps);
  }, []);
  const showCard = useCallback<NavApi['showCard']>((line) => {
    pushCardEntry();
    setSaved(null);
    setCard(line);
  }, []);
  // OK (and the top bar's Back) on the card: its entry is left, as the phone's Back would (S49, D-298).
  const closeCard = useCallback(() => {
    if (isCardEntry(window.history.state)) window.history.back();
    else setCard(null);
  }, []);
  return { nav, saved, card, showCard, closeCard, go, back, finish };
}
