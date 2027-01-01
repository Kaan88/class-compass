/**
 * Full-screen celebration (S13b, D-110; pictures S56c, D-326; THM-8): fanfare, then clapping and fireworks sounds;
 * the theme mascot in its celebrate pose with the words, and the theme's celebration sprites around it.
 * It never covers a text or a control: the mascot and the banner stand in the largest free rectangle between the
 * solid boxes (`domain/themePlacement.ts`), the sprites on free spots only. When no rectangle fits, the celebration
 * is a short moment (at most 1.5 s): the whole screen steps back behind the theme's scrim, mascot and banner in the
 * middle. The same rule on every screen that mounts the layer (classroom, student page, hall board) and in the preview.
 * - Reduced motion (OS setting): a still picture that comes and goes; one soft chime instead of the fanfare,
 *   clapping and fireworks (`celebrationCues`).
 * - Animations switched off for the class: no overlay at all, and only the soft chime (the sound
 *   switches still decide whether it plays).
 * A celebration that comes while another is on screen waits for its turn (`celebrationQueue.ts`): the scrim never
 * starts again under it, few wait, none for long, and none after the class, the lesson or the account has changed
 * (`lib/audience.ts`).
 * The overlay never takes clicks (pointer-events: none) and is announced once to screen readers.
 * Anything can call `celebrate()`; the layer is mounted once in the root layout.
 */
import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { BEAT_ROOMS, burstSpots, fitMoment, fitPlace, freeSpots, GROUP_GAP, intersects, mascotSideMargin, MASCOT_ROOM, pickBeatPlace, scaleMascotRoom, type BurstSpot, type MascotRoom, type MeasureWords, type Placement, type Rect, type Size, type WordsStyle } from '../../domain/themePlacement.ts';
import { celebrationBeat } from '../../shared/themePackage/motion.ts';
import { audienceNow, onAudienceChange } from '../lib/audience.ts';
import { getDisplay, soundsAllowed, useDisplay } from '../lib/display.ts';
import { useI18n } from '../lib/i18n.tsx';
import { Mascot, motionMode, playThemeSound, slotPicture, ThemeScope, themeOf, useDecoLevel, useTheme, useWarmMascot, type MotionMode } from './index.tsx';
import { BeatingMascot, celebrationPoses, useWarmCelebrationPair } from './CelebrationMascot.tsx';
import { CelebrationQueue, MOMENT_TURNS, type Turn } from './celebrationQueue.ts';
import { slotSprites, solidRects, watchLayout } from './placement.ts';
import { celebrationCues } from './sequences.ts';
import { SOLID_SELECTOR } from './solid.ts';
import type { SoundEvent, ThemeDefinition } from './types.ts';

export const CELEBRATION_MS = 2500;
/** The moment over the whole screen (no free place): gone within 1.5 s of its start (D-326). */
export const MOMENT_MS = 1400;

type Listener = (e: Turn & { place: number | null }) => void;
const listeners = new Set<Listener>();
let seq = 0;

/**
 * The audience a celebration is for, for a caller that has to wait for the server first: taken at the tap and
 * given to `celebrate()`, which then shows nothing if the class, lesson or account has changed meanwhile.
 */
export const celebrationPlace = audienceNow;

/**
 * Starts a celebration on this screen (sounds and overlay follow the class/device settings). `cause`: the ids of
 * what it is for, so that it can be taken back (`takeBackCelebration`) and is not mistaken for another with the
 * same words. `place`: see `celebrationPlace`.
 */
export function celebrate(message: string | null = null, { cause = [], place = null }: { cause?: string | readonly string[]; place?: number | null } = {}) {
  seq += 1;
  for (const l of listeners) l({ id: seq, message, causes: typeof cause === 'string' ? [cause] : cause, place });
}
/** Sprites on a full screen; a smaller region gets fewer. */
const BURST_COUNT = 12;
/** The layer goes in this time (its last part); without motion it goes at once. */
const FADE_OUT_MS = 210;
/** What a preview that is not playing shows. */
const REST: Turn = { id: 0, message: null, causes: [] };

interface Plan extends WordsStyle {
  /** The free place, or null: the moment. */
  place: Placement | null;
  mascot: number;
  /** The motion and its reserved room always use the same factor. */
  amplitude?: number;
  hop?: true;
  /** When this turn ends, in ms after its start. */
  ms: number;
}
type Sprite = BurstSpot & { n: number };

const boxOf = (group: HTMLElement): Rect[] =>
  // Layout boxes, not `getBoundingClientRect`: the mascot may already be hopping.
  [...group.children].map((c) => c as HTMLElement).map((c) => ({ x: group.offsetLeft + c.offsetLeft, y: group.offsetTop + c.offsetTop, w: c.offsetWidth, h: c.offsetHeight }));

/** Measures the banner itself in a style, whole words only; `restore` puts back what React wrote. */
function wordsMeter(banner: HTMLElement): { measure: MeasureWords; restore: () => void } {
  const before = banner.style.cssText;
  return {
    measure: ({ font, maxWidth }) => {
      banner.style.fontSize = `${font}px`;
      banner.style.maxWidth = `${maxWidth}px`;
      banner.style.overflowWrap = 'normal';
      // Sizes are whole pixels here, the drawn ones are not: one more, but never past the longest line.
      const size = { w: Math.min(banner.offsetWidth + 1, maxWidth), h: banner.offsetHeight + 1 };
      // As narrow as its longest word lets it be.
      banner.style.width = 'min-content';
      banner.style.maxWidth = 'none';
      const word = banner.offsetWidth;
      banner.style.width = '';
      return { ...size, broken: word > maxWidth };
    },
    restore: () => {
      banner.style.cssText = before;
    },
  };
}

/**
 * The celebration, over the screen or in a preview's box: one turn, or several one after the
 * other in the same layer (new words in place; the scrim stays as it is). Measured before the first paint. If
 * the page changes, sprites that a box now touches go, and a placed celebration moves to another free place or
 * becomes the moment. The moment stays one until the layer goes: the screen gets dark once and light once.
 * `gone`: it goes now; its words are away at once, only the scrim fades. `rest`: a preview that is not
 * playing (no motion, no end, no scrim).
 */
function PictureCelebration({ queue, turn, gone, mode, rest = false, preview = false, allowPair = false }: {
  queue: CelebrationQueue; turn: Turn; gone: boolean; mode: MotionMode; rest?: boolean; preview?: boolean; allowPair?: boolean;
}) {
  const { t } = useI18n();
  const def = useTheme();
  const level = useDecoLevel();
  const portrait = slotPicture(def, 'mascot.celebrate', level);
  const hasMascot = portrait !== null;
  const sprites = slotSprites(def, 'celebration.sprites', level);
  const rootRef = useRef<HTMLDivElement>(null);
  const groupRef = useRef<HTMLDivElement>(null);
  const clock = useRef<{ id: number; first: number | null; moment: number | null }>({ id: -1, first: null, moment: null });
  /** Since when the screen is dark (null: it is not), and the turns shown on it. */
  const dark = useRef<{ since: number | null; turns: Set<number> } | null>(null);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [spots, setSpots] = useState<readonly Sprite[]>([]);
  const [leaving, setLeaving] = useState(false);
  const moving = mode === 'full' && level === 'full' && !rest;
  const requestedBeat = moving ? celebrationBeat(def.motion.celebrate.full.keyframes) : undefined;
  const preferredRoom = requestedBeat ? BEAT_ROOMS[requestedBeat] : MASCOT_ROOM;
  const amplitude = plan?.amplitude ?? 1;
  const beat = requestedBeat;
  const hop = plan?.hop;
  const mascotRoom = useMemo(() => hop ? MASCOT_ROOM : amplitude === 1 ? preferredRoom : scaleMascotRoom(preferredRoom, amplitude),
    [preferredRoom, amplitude, hop]);
  const message = turn.message ?? t('celebration.wellDone');

  useLayoutEffect(() => {
    const root = rootRef.current;
    const banner = groupRef.current?.lastElementChild as HTMLElement | null | undefined;
    if (gone || !root || !banner) return;
    if (clock.current.id !== turn.id) clock.current = { id: turn.id, first: null, moment: null };
    let now: { plan: Plan; region: Size } | null = null;
    const measure = () => {
      const region = { w: root.clientWidth, h: root.clientHeight };
      const solids = solidRects(root);
      if (now) setSpots((s) => freeSpots(s, solids));
      const g = now?.plan.place?.group;
      const same = now?.region.w === region.w && now.region.h === region.h;
      if (now && !rest && same && (!g || !solids.some((s) => intersects(s, g)))) return;
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      const seen = clock.current.first === null ? 0 : performance.now() - clock.current.first;
      const meter = wordsMeter(banner);
      const fit = (mascotRoom: MascotRoom) => fitPlace({
        region, solids, font: 1.5 * rem, minFont: 1.2 * rem, lineWidths: [22 * rem, 40 * rem],
        measure: meter.measure, mascot: hasMascot, mascotRoom,
      });
      const choice = dark.current ? null : pickBeatPlace(fit, requestedBeat && hasMascot ? preferredRoom : undefined);
      let next: Plan;
      if (choice) {
        const { placed, amplitude, hop } = choice;
        next = { ...placed, mascot: placed.place.mascot, amplitude, hop, ms: CELEBRATION_MS };
      } else if (now?.plan.place && !rest && seen >= MOMENT_MS) {
        // Its place is gone, and it was there as long as a moment is: it ends, the screen does not get dark for it.
        next = { ...now.plan, ms: 0 };
      } else {
        const fit = fitMoment({ region, font: Math.min(Math.max(1.4 * rem, region.w * 0.03), 2.5 * rem), lineWidth: 40 * rem, measure: meter.measure, mascot: hasMascot, mascotRoom: preferredRoom });
        // A turned phone writes the same moment anew; it does not start again.
        next = { ...fit, place: null, ms: now && !now.plan.place ? now.plan.ms : (dark.current ? 0 : Math.round(seen)) + MOMENT_MS };
        if (!rest) {
          dark.current ??= { since: null, turns: new Set() };
          dark.current.turns.add(turn.id);
        }
      }
      meter.restore();
      now = { plan: next, region };
      setPlan(next);
    };
    measure();
    return watchLayout(document.body, () => document.querySelectorAll(SOLID_SELECTOR), measure);
  }, [gone, hasMascot, preferredRoom, message, requestedBeat, rest, turn.id]);

  // The sprites last: they keep clear of the mascot and the banner where these really are.
  const count = sprites.length;
  useLayoutEffect(() => {
    const root = rootRef.current;
    const group = groupRef.current;
    if (!plan || !root || !group || count === 0) return setSpots([]);
    const region = { w: root.clientWidth, h: root.clientHeight };
    const room = Math.ceil(plan.mascot * Math.max(mascotRoom.top, mascotRoom.side));
    const own = plan.place ? [plan.place.group] : boxOf(group).map((r) => ({ x: r.x - room, y: r.y - room, w: r.w + 2 * room, h: r.h + 2 * room }));
    const found = burstSpots({ region, blocked: [...solidRects(root), ...own], count: Math.min(BURST_COUNT, Math.max(4, Math.round((region.w * region.h) / 60_000))), seed: turn.id + 1 });
    setSpots(found.map((s, n) => ({ ...s, n })));
  }, [plan, count, mascotRoom, turn.id]);

  /** Its last part has begun, with or without another turn after it. */
  const goes = useRef(false);
  const ms = plan?.ms;
  const moment = plan?.place === null;
  useLayoutEffect(() => {
    if (rest || (ms === undefined && !gone)) return;
    const end = () => {
      const since = dark.current?.since;
      queue.end(since == null ? 0 : performance.now() - since);
    };
    if (gone) {
      setLeaving(true);
      const at = clock.current.moment;
      const fade = at === null ? FADE_OUT_MS : Math.max(0, Math.min(FADE_OUT_MS, at + MOMENT_MS - performance.now()));
      const h = setTimeout(end, fade);
      return () => clearTimeout(h);
    }
    const turnClock = clock.current;
    let h: ReturnType<typeof setTimeout> | undefined;
    let frame: number | undefined;
    const start = () => {
      const now = performance.now();
      turnClock.first ??= now;
      if (moment) {
        turnClock.moment ??= now;
        if (dark.current) dark.current.since ??= now;
      }
      const deadline = moment ? turnClock.moment! + MOMENT_MS : turnClock.first + ms!;
      const left = () => Math.max(0, deadline - performance.now());
      h = setTimeout(() => {
        const more = !goes.current && queue.fade((dark.current?.turns.size ?? 0) < MOMENT_TURNS);
        goes.current = !more;
        if (!more) setLeaving(true);
        h = setTimeout(() => (more ? queue.next() : end()), left());
      }, Math.max(0, left() - FADE_OUT_MS));
    };
    const hidden = () => {
      if (!document.hidden || frame === undefined) return;
      cancelAnimationFrame(frame);
      frame = undefined;
      start();
    };
    // A committed plan may wait behind a stalled main thread before it can actually be drawn.
    // A hidden tab gets no animation frame, so finish it by timer instead, also if it hides while waiting.
    if (document.hidden || (moment ? turnClock.moment : turnClock.first) !== null) start();
    else {
      frame = requestAnimationFrame(() => {
        frame = undefined;
        start();
      });
      document.addEventListener('visibilitychange', hidden);
    }
    return () => {
      if (frame !== undefined) cancelAnimationFrame(frame);
      document.removeEventListener('visibilitychange', hidden);
      clearTimeout(h);
    };
  }, [gone, moment, ms, queue, rest, turn.id]);

  const layout = !plan ? 'measuring' : plan.place ? 'placed' : 'moment';
  const side = plan?.place?.side ?? false;
  const g = plan?.place?.group;
  const base = preview ? 'cc-celebration-preview' : 'cc-celebration';
  return (
    <div
      ref={rootRef}
      className={`${base} ${base}--picture`}
      style={{ ['--cc-celebration-ms' as string]: `${ms ?? CELEBRATION_MS}ms`, ['--cc-celebration-out' as string]: `${FADE_OUT_MS}ms` }}
      data-mode={mode}
      data-sprite-style={def.celebration.style}
      data-layout={layout}
      data-still={moving ? undefined : ''}
      data-rest={rest ? '' : undefined}
      data-leaving={leaving ? '' : undefined}
      data-testid={preview ? 'celebration-preview' : 'celebration'}
      role={preview ? undefined : 'status'}
    >
      {(gone ? [] : spots).map((s) => (
        <img key={`${turn.id}-${s.n}`} className="cc-celebration__sprite" src={sprites[s.n % count]} alt="" aria-hidden="true" draggable={false} width={s.size} height={s.size} style={{ left: s.x, top: s.y, animationDelay: moving ? `${(s.n % 6) * 60}ms` : undefined }} />
      ))}
      {gone ? null : (
        <div
          ref={groupRef}
          className="cc-celebration__group"
          data-testid="celebration-group"
          data-side={side ? '' : undefined}
          style={{ ['--cc-mascot-side-room' as string]: `${mascotSideMargin(plan?.mascot ?? 0, side, mascotRoom)}px`, gap: GROUP_GAP, ...(g ? { left: g.x, top: g.y, width: g.w, height: g.h, paddingBottom: side ? Math.ceil(plan!.mascot * mascotRoom.bottom) : undefined } :
            beat && plan?.mascot ? { paddingTop: plan.mascot * mascotRoom.top, paddingBottom: plan.mascot * mascotRoom.bottom } : {}) }}
        >
          {plan && plan.mascot > 0 && portrait ? (
            beat ?
              <BeatingMascot key={`${turn.id}:${portrait}:${moment}`} def={def} src={portrait} size={plan.mascot}
                amplitude={amplitude} hopLift={Math.min(8, mascotRoom.top * 100)}
                poses={allowPair && !hop ? celebrationPoses(def, level) : null}
                available={(moment ? MOMENT_MS : CELEBRATION_MS) - FADE_OUT_MS} moment={moment} /> :
              <Mascot key={`${turn.id}:${portrait}:${moment}`} pose="celebrate" size={plan.mascot} motion={moving ? 'celebrate' : undefined} />
          ) : null}
          <p className="cc-celebration__message" style={plan ? { fontSize: `${plan.font}px`, maxWidth: `${plan.maxWidth}px` } : undefined}>
            {message}
          </p>
        </div>
      )}
    </div>
  );
}

/** Draws the queue's celebration (D-326). A preview shows its still picture while nothing plays. */
function PictureShow({ queue, mode, preview = false, allowPair = false }: { queue: CelebrationQueue; mode: MotionMode; preview?: boolean; allowPair?: boolean }) {
  const { turn, run, gone } = useSyncExternalStore(queue.subscribe, queue.now, queue.now);
  if (!turn && !preview) return null;
  return <PictureCelebration key={`${run}${turn ? '' : '-rest'}`} queue={queue} turn={turn ?? REST} gone={gone} rest={!turn} preview={preview} mode={mode} allowPair={allowPair} />;
}

/** Plays a celebration's cues now, in the theme `themeNow` gives when each one sounds; returns their length in ms. */
function startCues(pending: Set<ReturnType<typeof setTimeout>>, themeNow: () => ThemeDefinition): number {
  // A cue sounds only when sound was allowed as the celebration started AND still is when the cue
  // plays: a classroom with sounds off stays silent even when leaving it turns the switches back on
  // (Classroom.tsx) before the clapping, and sound switched off meanwhile silences the rest.
  // A package loading at the start must not play only the tail of the sequence when it arrives.
  const pack = themeNow().sounds;
  if (!pack || !soundsAllowed(getDisplay())) return 0;
  const play = (event: SoundEvent) => playThemeSound(getDisplay(), themeNow(), event);
  let length = 0;
  for (const cue of celebrationCues(motionMode(getDisplay()))) {
    length = Math.max(length, ...pack[cue.event].map((n) => cue.at + n.at + n.dur));
    if (cue.at === 0) play(cue.event);
    else {
      const h = setTimeout(() => {
        pending.delete(h);
        play(cue.event);
      }, cue.at);
      pending.add(h);
    }
  }
  return length;
}

/** The line of celebrations, for the life of the component. */
function useQueue(themeNow: () => ThemeDefinition): CelebrationQueue {
  const [queue] = useState(() => {
    const pending = new Set<ReturnType<typeof setTimeout>>();
    return new CelebrationQueue({
      start: () => startCues(pending, themeNow),
      stop: () => {
        pending.forEach(clearTimeout);
        pending.clear();
      },
    });
  });
  useEffect(() => {
    queue.open();
    return () => queue.close();
  }, [queue]);
  return queue;
}

/**
 * The celebration inside a box, in the theme of the nearest ThemeProvider (Admin → Themes preview, S14g), with the
 * rules, sounds and length of the full-screen layer. Plays only from a button press (never on load, also when it is
 * mounted anew for another theme while the button's count is above 0).
 */
export function CelebrationPreview({ play }: { play: number }) {
  useWarmCelebrationPair(true);
  const theme = useTheme();
  const mode = motionMode(useDisplay());
  const themeRef = useRef(theme);
  useLayoutEffect(() => {
    themeRef.current = theme;
  }, [theme]);
  const queue = useQueue(() => themeRef.current);
  const played = useRef(play);
  const chime = useRef(new Set<ReturnType<typeof setTimeout>>());
  useEffect(() => {
    if (play === played.current) return;
    played.current = play;
    // With animations off nothing is drawn and the still picture stays, but the soft chime plays.
    if (mode === 'none') startCues(chime.current, () => themeRef.current);
    else queue.add({ id: play, message: null, causes: [] });
    // Only a new press starts it; display or theme changes do not replay it.
  }, [play]);
  useEffect(() => () => chime.current.forEach(clearTimeout), []);
  return <PictureShow preview queue={queue} mode={mode} allowPair />;
}

/**
 * Staff warms all poses; student and hall can warm a budgeted pair after first view. Those two start on the default
 * theme until their data says which one they have: `themeKnown` keeps its poses from being loaded for nothing (D-328).
 */
export function CelebrationLayer({ warm = 'celebrate', themeKnown = true }: { warm?: 'all' | 'celebrate'; themeKnown?: boolean }) {
  const mode = motionMode(useDisplay());
  const def = useTheme();
  const allowPair = warm === 'all' || !def.custom || def.idleCelebrationPair === true;
  const pairHandled = useWarmCelebrationPair(themeKnown && allowPair && mode === 'full');
  useWarmMascot(warm, pairHandled);
  // The listener stays registered for the layer's whole life: re-adding it whenever the theme or display
  // changed left a gap in which a celebrate() from a component's effect in the same commit (the student
  // page's new achievements, once its language and theme arrive) was lost. It reads the display store
  // itself, not values from the last render: the student page sets its class theme and celebrates in one
  // effect pass, before this layer has rendered with that theme, so a copy taken at render time gave the
  // sounds the default theme while the overlay showed the class theme. Each delayed cue reads the store
  // again when it plays (the same theme as the overlay, and a sound switched off meanwhile stays off).
  const scope = useContext(ThemeScope);
  const scopeRef = useRef(scope);
  useLayoutEffect(() => {
    scopeRef.current = scope;
  }, [scope]);
  const themeNow = () => themeOf(scopeRef.current ?? getDisplay().theme);
  const queue = useQueue(themeNow);
  useEffect(() => {
    const pending = new Set<ReturnType<typeof setTimeout>>();
    const l: Listener = ({ place, ...turn }) => {
      if (place !== null && place !== audienceNow()) return;
      if (motionMode(getDisplay()) !== 'none') return queue.add(turn);
      startCues(pending, themeNow);
    };
    listeners.add(l);
    return () => {
      listeners.delete(l);
      pending.forEach(clearTimeout);
    };
  }, []);
  // The one place where celebrations are cleared (D-326): the screen belongs to somebody or something else now, or
  // its animations were switched off.
  useEffect(() => onAudienceChange(() => queue.leave()), [queue]);
  useLayoutEffect(() => {
    if (mode === 'none') queue.leave();
  }, [mode, queue]);
  return <PictureShow queue={queue} mode={mode} allowPair={allowPair} />;
}
