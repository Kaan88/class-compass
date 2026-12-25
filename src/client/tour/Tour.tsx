/**
 * The guided tour (D-359): one note at a time beside a real control, with Next, Back, Skip and "2 of 5".
 *
 * Not modal on purpose. The note is about a control on the page, so the page must stay reachable: a modal
 * dialog would make that very control inert and hide it from a screen reader. The note takes the focus at
 * each stop (its name is the title, its description the text and the count, so each stop is read out),
 * Tab goes on through its buttons, Escape skips from anywhere, and a press on the page simply works. The
 * tour stays on one page: going to another one unmounts it. Its owner is told each stop (`onStop`) and may
 * bring the tour back later, at the stop after that one (`after`). A dialog of the app that opens ends it.
 */
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useI18n } from '../lib/i18n.tsx';
import { Button } from '../ui/Button.tsx';
import { AIR, atEdge, besideTarget, GAP, hiddenOf, noteHeight, sideRoom, wantedTop, type Box, type Spot } from './place.ts';
import { availableStops, dialogOpen, tourTarget, type TourStop } from './stops.ts';
import './tour.css';

const RING = 6;
/** Below this many rem the note is a sheet along the screen's edge. */
const SHEET_REM = 40;
/** How long after a stop began the page may still be loading and moving by itself. */
const SETTLING_MS = 5000;
const rootPx = () => parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
const isNarrow = () => window.innerWidth < SHEET_REM * rootPx();
/** The narrowest note that may stand at the side of its control. */
const SIDE_REM = 15;

/**
 * The note's size for this control and screen. Its title and at least three lines of its words are always to
 * be seen; the buttons stay in sight under them where there is room for both, else they follow the words
 * (`cc-tour--flow`). Where it fits neither above nor under the control it is made narrow enough for its side.
 */
function shape(note: HTMLElement, target: Box): { sheet: boolean; flow: boolean } {
  const view = { width: window.innerWidth, height: window.innerHeight };
  const sheet = isNarrow();
  const read = note.scrollTop;
  note.classList.toggle('cc-tour--sheet', sheet);
  note.classList.remove('cc-tour--flow');
  note.style.width = '';
  note.style.maxHeight = '';
  const text = note.querySelector<HTMLElement>('.cc-tour__text')!;
  const actions = note.querySelector<HTMLElement>('.cc-tour__actions')!;
  const line = parseFloat(getComputedStyle(text).lineHeight) || 0;
  const words = () => text.offsetTop + Math.min(text.offsetHeight, Math.ceil(3 * line)) + 14;
  const room = view.height - target.height - 2 * GAP;
  const side = sideRoom(target, view);
  let most = noteHeight(target.height, words(), view.height);
  if (!sheet && note.offsetHeight > room && side >= SIDE_REM * rootPx()) {
    note.style.width = `${Math.min(note.offsetWidth, Math.floor(side))}px`;
    most = view.height - 24;
  }
  const flow = note.offsetHeight > most && words() + actions.offsetHeight > most;
  note.classList.toggle('cc-tour--flow', flow);
  note.style.maxHeight = `${most}px`;
  note.scrollTop = read;
  return { sheet, flow };
}

function placeFor(target: Box, note: HTMLElement, sheet: boolean): Spot {
  const size = note.getBoundingClientRect();
  const view = { width: window.innerWidth, height: window.innerHeight };
  return (sheet ? null : besideTarget(target, size, view)) ?? atEdge(target, size, view, sheet ? 8 : 16);
}

/** Moves the focus to the heading of the tour's page, when the button that had it is gone, and brings it into view. */
export function focusHome(homeId: string) {
  const title = document.getElementById(homeId);
  title?.focus({ preventScroll: true });
  title?.scrollIntoView?.({ block: 'nearest', behavior: 'instant' });
}

export interface TourProps {
  stops: readonly TourStop[];
  /** The id of the page's h1 (`tabIndex={-1}`): it gets the focus when the tour ends. */
  homeId: string;
  /** Start at the stop after this one (a tour that was left by using the page); null or absent: at the first. */
  after?: string | null;
  /** Told at each stop, so that the owner can go on after it. */
  onStop?: (key: string) => void;
  /** The tour is over: finished, skipped, or ended by the page. */
  onEnd: () => void;
}

export function Tour({ stops, homeId, after = null, onStop, onEnd }: TourProps) {
  const { t } = useI18n();
  const ids = useId();
  const note = useRef<HTMLDivElement>(null);
  const opener = useRef<Element | null>(null);
  const [key, setKey] = useState<string | null>(null);
  const [place, setPlace] = useState<{ ring: Box; note: Spot; sheet: boolean; flow: boolean } | null>(null);
  const end = useRef(onEnd);
  end.current = onEnd;
  const told = useRef(onStop);
  told.current = onStop;

  const finish = useCallback(() => {
    const back = opener.current;
    end.current();
    if (back instanceof HTMLElement && back !== document.body && back.id !== homeId && back.isConnected) back.focus();
    else focusHome(homeId);
  }, [homeId]);

  /** The next available stop in a direction; Next after the last one ends the tour. */
  const go = useCallback(
    (from: string | null, by: 1 | -1) => {
      for (let i = stops.findIndex((s) => s.key === from) + by; i >= 0 && i < stops.length; i += by) {
        if (tourTarget(stops[i]!.key)) return setKey(stops[i]!.key);
      }
      if (by !== 1) return;
      // Nothing was shown (the last stop's control was used, and the person came back): end it quietly.
      if (note.current) finish();
      else end.current();
    },
    [stops, finish],
  );

  const started = useRef(false);
  useLayoutEffect(() => {
    if (started.current) return;
    started.current = true;
    opener.current = document.activeElement;
    if (dialogOpen()) end.current();
    else go(after, 1);
  }, [go, after]);
  useEffect(() => {
    if (key !== null) told.current?.(key);
  }, [key]);

  useLayoutEffect(() => {
    if (key === null) return;
    let last = '';
    let shaped = { for: '', sheet: false, flow: false };
    const measure = () => {
      const el = tourTarget(key);
      if (!el || !note.current) return null;
      const r = el.getBoundingClientRect();
      const size = [window.innerWidth, window.innerHeight, rootPx(), r.left, r.width, r.height].map(Math.round).join('/');
      if (shaped.for !== size) shaped = { for: size, ...shape(note.current, r) };
      const { sheet, flow } = shaped;
      const spot = placeFor(r, note.current, sheet);
      const next = { ring: { left: r.left - RING, top: r.top - RING, width: r.width + 2 * RING, height: r.height + 2 * RING }, note: spot, sheet, flow };
      const now = JSON.stringify(next);
      if (now !== last) {
        last = now;
        setPlace(next);
      }
      const { width, height } = note.current.getBoundingClientRect();
      return { target: r, height, hidden: hiddenOf(r, { ...spot, width, height }, { width: window.innerWidth, height: window.innerHeight }) };
    };
    /** Where the page and the control stood when the note was last settled. */
    let settled = '';
    const standing = () => {
      const el = tourTarget(key);
      return el ? `${Math.round(window.scrollY)}/${Math.round(el.getBoundingClientRect().top)}` : '';
    };
    /** Brings the control into the part of the screen the note leaves free (at once: nothing glides). */
    const settle = () => {
      tourTarget(key)?.scrollIntoView?.({ block: 'center', inline: 'nearest', behavior: 'instant' });
      let m = measure();
      // Into what is free above the note; near the page's end, below it. The place that hides least of the
      // control wins; for one taller than the free space that is the first, which shows its top part.
      let best = { y: window.scrollY, hidden: m?.hidden ?? 0 };
      for (const low of [true, false]) {
        if (!m || best.hidden <= 0) break;
        window.scrollBy({ top: m.target.top - wantedTop(m.target.height, m.height, window.innerHeight, low), behavior: 'instant' });
        m = measure();
        if (m && m.hidden < best.hidden + (low ? AIR + 1 : 0)) best = { y: window.scrollY, hidden: m.hidden };
      }
      if (window.scrollY !== best.y) {
        window.scrollTo({ top: best.y, behavior: 'instant' });
        measure();
      }
      settled = standing();
    };
    settle();
    // The page can still move by itself: the router scrolls a new page to its top, lists load above the
    // control. The note settles again then, but never against a person who scrolls.
    const since = performance.now();
    let moved = false;
    const byHand = () => {
      moved = true;
    };
    const HANDS = ['wheel', 'touchmove', 'pointerdown', 'keydown'] as const;
    HANDS.forEach((e) => window.addEventListener(e, byHand, { passive: true, capture: true }));
    // A phone's address bar comes and goes while a person scrolls: that changes only the height, and must not
    // pull the page back under their finger. A new width (a phone turned round) moves everything: settle again.
    let width = window.innerWidth;
    const onResize = () => {
      const turned = window.innerWidth !== width;
      width = window.innerWidth;
      if (turned || !moved) settle();
      else measure();
    };
    // After the page's own effects of this render (the student page moves the focus to its h1).
    const focus = setTimeout(() => note.current?.focus({ preventScroll: true }), 0);

    let frame = 0;
    const follow = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        if (dialogOpen()) return end.current();
        // The control has gone (a module's tile once the classes have loaded): on to the next one.
        if (!measure()) return go(key, 1);
        if (!moved && performance.now() - since < SETTLING_MS && standing() !== settled) settle();
      });
    };
    window.addEventListener('scroll', follow, { passive: true, capture: true });
    window.addEventListener('resize', onResize);
    const sizes = typeof ResizeObserver === 'function' ? new ResizeObserver(follow) : null;
    sizes?.observe(document.body);
    const changes = new MutationObserver(follow);
    changes.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'inert', 'aria-hidden'] });
    return () => {
      clearTimeout(focus);
      cancelAnimationFrame(frame);
      HANDS.forEach((e) => window.removeEventListener(e, byHand, { capture: true }));
      window.removeEventListener('scroll', follow, { capture: true });
      window.removeEventListener('resize', onResize);
      sizes?.disconnect();
      changes.disconnect();
    };
  }, [key, go]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || dialogOpen()) return;
      e.preventDefault();
      finish();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [finish]);

  const stop = stops.find((s) => s.key === key);
  if (!stop) return null;
  // Counted anew at every stop: what is on the page now.
  const list = availableStops(stops);
  const n = Math.max(0, list.findIndex((s) => s.key === stop.key));
  const isLast = n >= list.length - 1;
  return createPortal(
    <>
      {place ? <div className="cc-tour__ring" style={place.ring} aria-hidden="true" data-testid="tour-ring" /> : null}
      <div
        // A new note per stop: it is read out as a new dialog and starts at its top.
        key={stop.key}
        ref={note}
        className={`cc-tour${place?.sheet ? ' cc-tour--sheet' : ''}${place?.flow ? ' cc-tour--flow' : ''}`}
        style={place ? place.note : { left: 0, top: 0 }}
        role="dialog"
        aria-modal="false"
        aria-labelledby={`${ids}-title`}
        aria-describedby={`${ids}-text ${ids}-count`}
        tabIndex={-1}
        data-testid="tour"
        data-stop={stop.key}
        data-cc-solid=""
      >
        <h2 id={`${ids}-title`} className="cc-h2 cc-tour__title">
          {t(stop.title)}
        </h2>
        <p id={`${ids}-text`} className="cc-tour__text">
          {t(stop.text)}
        </p>
        {/* "1 / 5" could be spoken as a division: the words are for the ear, once; Listen leaves both out. */}
        <p className="cc-tour__count" data-say="no">
          <span aria-hidden="true">{t('tour.count', { n: n + 1, total: Math.max(1, list.length) })}</span>
          <span id={`${ids}-count`} className="cc-visually-hidden">
            {t('tour.countSay', { n: n + 1, total: Math.max(1, list.length) })}
          </span>
        </p>
        <div className="cc-tour__actions" data-say="no">
          <Button variant="primary" onPress={() => go(stop.key, 1)}>
            {t(isLast ? 'tour.done' : 'tour.next')}
          </Button>
          {n > 0 ? <Button onPress={() => go(stop.key, -1)}>{t('tour.back')}</Button> : null}
          {isLast ? null : (
            <Button variant="ghost" onPress={finish}>
              {t('tour.skip')}
            </Button>
          )}
        </div>
      </div>
    </>,
    document.body,
  );
}

/**
 * The offer: one calm line with two answers, in the page's flow. Nothing opens by itself. `waiting` keeps its
 * place, unseen and out of reach, until it is known that it may show, so the page under it does not jump.
 */
export function TourOffer({ text, onShow, onLater, waiting = false }: { text: string; onShow: () => void; onLater: () => void; waiting?: boolean }) {
  const { t } = useI18n();
  return (
    <section className="cc-card cc-tour-offer" style={waiting ? { visibility: 'hidden' } : undefined} aria-label={t('tour.offerLabel')} data-testid={waiting ? 'tour-offer-waiting' : 'tour-offer'} data-cc-solid="">
      <p className="cc-tour-offer__text">{text}</p>
      <div className="cc-tour__actions">
        <Button variant="primary" onPress={onShow}>
          {t('tour.show')}
        </Button>
        <Button onPress={onLater}>{t('tour.later')}</Button>
      </div>
    </section>
  );
}
