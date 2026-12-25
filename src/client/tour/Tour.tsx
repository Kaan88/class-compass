/**
 * The guided tour (D-359): one note at a time beside a real control, with Next, Back, Skip and "2 of 5".
 *
 * Not modal on purpose. The note is about a control on the page, so the page must stay reachable: a modal
 * dialog would make that very control inert and hide it from a screen reader. The note takes the focus at
 * each stop (its name is the title, its description the text and the count, so each stop is read out),
 * Tab goes on through its buttons, Escape skips from anywhere, and a press on the page simply works. The
 * tour stays on one page: going to another one unmounts it, and so do the PIN lock and signing out. A
 * dialog of the app that opens ends it.
 */
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useI18n } from '../lib/i18n.tsx';
import { Button } from '../ui/Button.tsx';
import { atEdge, besideTarget, overlaps, sheetHeight, type Box, type Spot } from './place.ts';
import { availableStops, dialogOpen, tourTarget, type TourStop } from './stops.ts';
import './tour.css';

const RING = 6;
/** Below this many rem the note is a sheet along the screen's edge. */
const SHEET_REM = 40;
/** How long after a stop began the page may still be loading and moving by itself. */
const SETTLING_MS = 5000;
const rootPx = () => parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
const isNarrow = () => window.innerWidth < SHEET_REM * rootPx();

function placeFor(target: Box, note: HTMLElement, sheet: boolean): Spot {
  const size = note.getBoundingClientRect();
  const view = { width: window.innerWidth, height: window.innerHeight };
  return (sheet ? null : besideTarget(target, size, view)) ?? atEdge(target, size, view, sheet ? 8 : 16);
}

/** Moves the focus to the heading of the tour's page, when the button that had it is gone. */
export function focusHome(homeId: string) {
  document.getElementById(homeId)?.focus({ preventScroll: true });
}

export interface TourProps {
  stops: readonly TourStop[];
  /** The id of the page's h1 (`tabIndex={-1}`): it gets the focus when the tour ends. */
  homeId: string;
  /** The tour is over: finished, skipped, or ended by the page. */
  onEnd: () => void;
}

export function Tour({ stops, homeId, onEnd }: TourProps) {
  const { t } = useI18n();
  const ids = useId();
  const note = useRef<HTMLDivElement>(null);
  const opener = useRef<Element | null>(null);
  const [key, setKey] = useState<string | null>(null);
  const [place, setPlace] = useState<{ ring: Box; note: Spot; sheet: boolean } | null>(null);
  const end = useRef(onEnd);
  end.current = onEnd;

  const finish = useCallback(() => {
    const back = opener.current;
    end.current();
    if (back instanceof HTMLElement && back !== document.body && back.isConnected) back.focus({ preventScroll: true });
    else focusHome(homeId);
  }, [homeId]);

  /** The next available stop in a direction; Next after the last one ends the tour. */
  const go = useCallback(
    (from: string | null, by: 1 | -1) => {
      for (let i = stops.findIndex((s) => s.key === from) + by; i >= 0 && i < stops.length; i += by) {
        if (tourTarget(stops[i]!.key)) return setKey(stops[i]!.key);
      }
      if (by === 1) finish();
    },
    [stops, finish],
  );

  const started = useRef(false);
  useLayoutEffect(() => {
    if (started.current) return;
    started.current = true;
    opener.current = document.activeElement;
    if (dialogOpen()) end.current();
    else go(null, 1);
  }, [go]);

  useLayoutEffect(() => {
    if (key === null) return;
    let last = '';
    const measure = () => {
      const el = tourTarget(key);
      if (!el || !note.current) return null;
      const r = el.getBoundingClientRect();
      const sheet = isNarrow();
      note.current.classList.toggle('cc-tour--sheet', sheet);
      // With large text a sheet needs all the room its control leaves free.
      note.current.style.maxHeight = sheet ? `${sheetHeight(r.height, window.innerHeight)}px` : '';
      const spot = placeFor(r, note.current, sheet);
      const next = { ring: { left: r.left - RING, top: r.top - RING, width: r.width + 2 * RING, height: r.height + 2 * RING }, note: spot, sheet };
      const now = JSON.stringify(next);
      if (now !== last) {
        last = now;
        setPlace(next);
      }
      return { target: r, spot, size: note.current.getBoundingClientRect() };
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
      // The control into the middle of what is free above the note; near the page's end, below it.
      for (const above of [true, false]) {
        if (!m || !overlaps({ ...m.spot, width: m.size.width, height: m.size.height }, m.target)) break;
        const free = (window.innerHeight - m.size.height) / 2;
        window.scrollBy({ top: m.target.top + m.target.height / 2 - (above ? free : window.innerHeight - free), behavior: 'instant' });
        m = measure();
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
    window.addEventListener('resize', settle);
    const sizes = typeof ResizeObserver === 'function' ? new ResizeObserver(follow) : null;
    sizes?.observe(document.body);
    const changes = new MutationObserver(follow);
    changes.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'inert', 'aria-hidden'] });
    return () => {
      clearTimeout(focus);
      cancelAnimationFrame(frame);
      HANDS.forEach((e) => window.removeEventListener(e, byHand, { capture: true }));
      window.removeEventListener('scroll', follow, { capture: true });
      window.removeEventListener('resize', settle);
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
        className={`cc-tour${place?.sheet ? ' cc-tour--sheet' : ''}`}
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
        <p id={`${ids}-count`} className="cc-tour__count">
          {t('tour.count', { n: n + 1, total: Math.max(1, list.length) })}
        </p>
        <div className="cc-tour__actions">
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

/** The offer: one calm line with two answers, in the page's flow. Nothing opens by itself. */
export function TourOffer({ text, onShow, onLater }: { text: string; onShow: () => void; onLater: () => void }) {
  const { t } = useI18n();
  return (
    <section className="cc-card cc-tour-offer" aria-label={t('tour.offerLabel')} data-testid="tour-offer" data-cc-solid="">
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
