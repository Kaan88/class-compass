/**
 * Full-screen celebration (S13b, D-110): fanfare, then clapping and fireworks sounds; the theme mascot
 * in its celebrate pose fills the screen for about 2.5 s with canvas fireworks in the theme's
 * celebration colours (tokens, read from the CSS variables).
 * - Reduced motion (OS setting): no flying particles; the mascot and a few still stars fade in and
 *   out; one soft chime instead of the fanfare, clapping and fireworks (`celebrationCues`).
 * - Animations switched off for the class: no overlay at all, and only the soft chime (the sound
 *   switches still decide whether it plays).
 * A picture theme (S56c, D-326; THM-8) never covers a text or a control: the mascot and the banner stand
 * in the largest free rectangle between the solid boxes (`domain/themePlacement.ts`), its sprites on free
 * spots only. When no rectangle fits, the celebration is a short moment (at most 1.5 s): the whole screen
 * steps back behind the theme's scrim, mascot and banner in the middle. The same rule on every screen that
 * mounts the layer (classroom, student page, hall board) and in the preview. A celebration that comes while
 * another is on screen waits for its turn (`celebrationQueue.ts`): the scrim never starts again under it, few
 * wait, none for long, and none after the class, the lesson or the account has changed (`lib/audience.ts`).
 * The overlay never takes clicks (pointer-events: none) and is announced once to screen readers.
 * Anything can call `celebrate()`; the layer is mounted once in the root layout.
 */
import { useContext, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { burstSpots, fitMoment, fitPlace, freeSpots, GROUP_GAP, intersects, MASCOT_ROOM, type BurstSpot, type MeasureWords, type Placement, type Rect, type Size, type WordsStyle } from '../../domain/themePlacement.ts';
import { audienceNow, onAudienceChange } from '../lib/audience.ts';
import { getDisplay, soundsAllowed, useDisplay } from '../lib/display.ts';
import { useI18n } from '../lib/i18n.tsx';
import { Mascot, motionMode, playThemeSound, slotPicture, ThemeScope, themeOf, useDecoLevel, useTheme, useWarmMascot, type MotionMode } from './index.tsx';
import { CelebrationQueue, MOMENT_TURNS, type Turn } from './celebrationQueue.ts';
import { slotSprites, solidRects, watchLayout } from './placement.ts';
import { celebrationCues } from './sequences.ts';
import { SOLID_SELECTOR } from './solid.ts';
import type { ColorToken, SoundEvent, ThemeDefinition } from './types.ts';

export const CELEBRATION_MS = 2500;
/** The moment over the whole screen (no free place): gone within 1.5 s of its start (D-326). */
export const MOMENT_MS = 1400;

type Listener = (e: Turn & { place: number | null }) => void;
const listeners = new Set<Listener>();
let seq = 0;

/**
 * The audience a celebration is for, for a caller that has to wait for the server first: taken at the tap and
 * given to `celebrate()`, which then shows nothing if the class, lesson or account has changed meanwhile. In every
 * theme: the class at the tap and the class now may have different ones.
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
interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  color: string;
  born: number;
}

/** Colour values of tokens where `el` is drawn (inside a theme preview they are the preview's). */
function tokenColors(tokens: readonly ColorToken[], el: Element): string[] {
  const css = getComputedStyle(el);
  const out = tokens.map((t) => css.getPropertyValue(`--cc-${t}`).trim()).filter(Boolean);
  return out.length ? out : ['currentColor'];
}

/** Canvas fireworks: five bursts over the celebration, gravity, fading trails. */
function Fireworks({ colors }: { colors: readonly ColorToken[] }) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const palette = tokenColors(colors, canvas);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const resize = () => {
      canvas.width = canvas.clientWidth * dpr;
      canvas.height = canvas.clientHeight * dpr;
    };
    resize();
    const parts: Particle[] = [];
    const start = performance.now();
    let bursts = 0;
    let frame = 0;
    const burst = (now: number) => {
      const cx = canvas.width * (0.2 + ((bursts * 0.37) % 0.6));
      const cy = canvas.height * (0.2 + ((bursts * 0.23) % 0.3));
      for (let i = 0; i < 42; i++) {
        const a = (i / 42) * Math.PI * 2;
        const speed = (2.2 + (i % 5) * 0.5) * dpr;
        parts.push({ x: cx, y: cy, vx: Math.cos(a) * speed, vy: Math.sin(a) * speed, color: palette[(i + bursts) % palette.length]!, born: now });
      }
      bursts += 1;
    };
    const tick = (now: number) => {
      const t = now - start;
      if (bursts < 5 && t > bursts * 420) burst(now);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      for (const p of parts) {
        const age = (now - p.born) / 1100;
        if (age >= 1) continue;
        p.vy += 0.05 * dpr;
        p.x += p.vx;
        p.y += p.vy;
        ctx.globalAlpha = 1 - age;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 3 * dpr, 0, Math.PI * 2);
        ctx.fill();
      }
      if (t < CELEBRATION_MS) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [colors]);
  return <canvas ref={ref} className="cc-celebration__fireworks" aria-hidden="true" />;
}

/** Still stars for reduced motion (no movement, only the layer's fade). */
function Stars({ colors }: { colors: readonly ColorToken[] }) {
  const spots = [
    [12, 18],
    [82, 14],
    [24, 70],
    [74, 64],
    [50, 10],
    [90, 82],
    [8, 88],
  ];
  return (
    <svg className="cc-celebration__stars" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true" focusable="false">
      {spots.map(([x, y], i) => (
        <circle key={i} cx={x} cy={y} r="1.6" style={{ fill: `var(--cc-${colors[i % colors.length]})` }} />
      ))}
    </svg>
  );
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
 * A picture theme's celebration, over the screen or in a preview's box: one turn, or several one after the
 * other in the same layer (new words in place; the scrim stays as it is). Measured before the first paint. If
 * the page changes, sprites that a box now touches go, and a placed celebration moves to another free place or
 * becomes the moment. The moment stays one until the layer goes: the screen gets dark once and light once.
 * `gone`: it goes now; its words are away at once, only the scrim fades. `rest`: a preview that is not
 * playing (no motion, no end, no scrim).
 */
function PictureCelebration({ queue, turn, gone, mode, rest = false, preview = false }: { queue: CelebrationQueue; turn: Turn; gone: boolean; mode: MotionMode; rest?: boolean; preview?: boolean }) {
  const { t } = useI18n();
  const def = useTheme();
  const level = useDecoLevel();
  const hasMascot = slotPicture(def, 'mascot.celebrate', level) !== null;
  const sprites = slotSprites(def, 'celebration.sprites', level);
  const rootRef = useRef<HTMLDivElement>(null);
  const groupRef = useRef<HTMLDivElement>(null);
  const began = useRef({ id: -1, at: 0 });
  /** Since when the screen is dark (null: it is not), and the turns shown on it. */
  const dark = useRef<{ since: number; turns: Set<number> } | null>(null);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [spots, setSpots] = useState<readonly Sprite[]>([]);
  const [leaving, setLeaving] = useState(false);
  const moving = mode === 'full' && !rest;
  const message = turn.message ?? t('celebration.wellDone');

  useLayoutEffect(() => {
    const root = rootRef.current;
    const banner = groupRef.current?.lastElementChild as HTMLElement | null | undefined;
    if (gone || !root || !banner) return;
    if (began.current.id !== turn.id) began.current = { id: turn.id, at: performance.now() };
    let now: { plan: Plan; region: Size } | null = null;
    const measure = () => {
      const region = { w: root.clientWidth, h: root.clientHeight };
      const solids = solidRects(root);
      if (now) setSpots((s) => freeSpots(s, solids));
      const g = now?.plan.place?.group;
      const same = now?.region.w === region.w && now.region.h === region.h;
      if (now && !rest && same && (!g || !solids.some((s) => intersects(s, g)))) return;
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      const seen = performance.now() - began.current.at;
      const meter = wordsMeter(banner);
      const placed = dark.current ? null : fitPlace({ region, solids, font: 1.5 * rem, minFont: 1.2 * rem, lineWidths: [22 * rem, 40 * rem], measure: meter.measure, mascot: hasMascot });
      let next: Plan;
      if (placed) next = { ...placed, mascot: placed.place.mascot, ms: CELEBRATION_MS };
      else if (now?.plan.place && !rest && seen >= MOMENT_MS) {
        // Its place is gone, and it was there as long as a moment is: it ends, the screen does not get dark for it.
        next = { ...now.plan, ms: seen };
      } else {
        const fit = fitMoment({ region, font: Math.min(Math.max(1.4 * rem, region.w * 0.03), 2.5 * rem), lineWidth: 40 * rem, measure: meter.measure, mascot: hasMascot });
        // A turned phone writes the same moment anew; it does not start again.
        next = { ...fit, place: null, ms: now && !now.plan.place ? now.plan.ms : (dark.current ? 0 : Math.round(seen)) + MOMENT_MS };
        if (!rest) {
          dark.current ??= { since: performance.now(), turns: new Set() };
          dark.current.turns.add(turn.id);
        }
      }
      meter.restore();
      now = { plan: next, region };
      setPlan(next);
    };
    measure();
    return watchLayout(document.body, () => document.querySelectorAll(SOLID_SELECTOR), measure);
  }, [gone, hasMascot, message, rest, turn.id]);

  // The sprites last: they keep clear of the mascot and the banner where these really are.
  const count = sprites.length;
  useLayoutEffect(() => {
    const root = rootRef.current;
    const group = groupRef.current;
    if (!plan || !root || !group || count === 0) return setSpots([]);
    const region = { w: root.clientWidth, h: root.clientHeight };
    const room = Math.ceil(plan.mascot * MASCOT_ROOM.top);
    const own = plan.place ? [plan.place.group] : boxOf(group).map((r) => ({ x: r.x - room, y: r.y - room, w: r.w + 2 * room, h: r.h + 2 * room }));
    const found = burstSpots({ region, blocked: [...solidRects(root), ...own], count: Math.min(BURST_COUNT, Math.max(4, Math.round((region.w * region.h) / 60_000))), seed: turn.id + 1 });
    setSpots(found.map((s, n) => ({ ...s, n })));
  }, [plan, count, turn.id]);

  /** Its last part has begun, with or without another turn after it. */
  const goes = useRef(false);
  const ms = plan?.ms;
  useEffect(() => {
    if (rest || (ms === undefined && !gone)) return;
    const end = () => queue.end(dark.current ? performance.now() - dark.current.since : 0);
    if (gone) {
      setLeaving(true);
      const h = setTimeout(end, FADE_OUT_MS);
      return () => clearTimeout(h);
    }
    const left = () => Math.max(0, began.current.at + ms! - performance.now());
    let h = setTimeout(
      () => {
        const more = !goes.current && queue.fade((dark.current?.turns.size ?? 0) < MOMENT_TURNS);
        goes.current = !more;
        if (!more) setLeaving(true);
        h = setTimeout(() => (more ? queue.next() : end()), left());
      },
      Math.max(0, left() - FADE_OUT_MS),
    );
    return () => clearTimeout(h);
  }, [gone, ms, queue, rest, turn.id]);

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
          style={{ gap: GROUP_GAP, ...(g ? { left: g.x, top: g.y, width: g.w, height: g.h, paddingBottom: side ? Math.ceil(plan!.mascot * MASCOT_ROOM.bottom) : undefined } : {}) }}
        >
          {plan && plan.mascot > 0 ? <Mascot pose="celebrate" size={plan.mascot} motion={moving ? 'celebrate' : undefined} /> : null}
          <p className="cc-celebration__message" style={plan ? { fontSize: `${plan.font}px`, maxWidth: `${plan.maxWidth}px` } : undefined}>
            {message}
          </p>
        </div>
      )}
    </div>
  );
}

/** Draws the queue's celebration (D-326). A preview shows its still picture while nothing plays. */
function PictureShow({ queue, mode, preview = false }: { queue: CelebrationQueue; mode: MotionMode; preview?: boolean }) {
  const { turn, run, gone } = useSyncExternalStore(queue.subscribe, queue.now, queue.now);
  if (!turn && !preview) return null;
  return <PictureCelebration key={`${run}${turn ? '' : '-rest'}`} queue={queue} turn={turn ?? REST} gone={gone} rest={!turn} preview={preview} mode={mode} />;
}

/** Plays a celebration's cues now, in the theme `themeNow` gives when each one sounds; returns their length in ms. */
function startCues(pending: Set<ReturnType<typeof setTimeout>>, themeNow: () => ThemeDefinition): number {
  // A cue sounds only when sound was allowed as the celebration started AND still is when the cue
  // plays: a classroom with sounds off stays silent even when leaving it turns the switches back on
  // (Classroom.tsx) before the clapping, and sound switched off meanwhile silences the rest.
  if (!soundsAllowed(getDisplay())) return 0;
  const play = (event: SoundEvent) => playThemeSound(getDisplay(), themeNow(), event);
  let length = 0;
  for (const cue of celebrationCues(motionMode(getDisplay()))) {
    length = Math.max(length, ...(themeNow().sounds?.[cue.event] ?? []).map((n) => cue.at + n.at + n.dur));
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

/** A picture theme's line of celebrations, for the life of the component. */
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
 * The celebration inside a box, in the theme of the nearest ThemeProvider (Admin → Themes preview,
 * S14g): the same mascot, motion, fireworks or still stars and sounds as the full-screen layer, for
 * CELEBRATION_MS after `play` changes. Plays only from a button press (never on load, also when it is
 * mounted anew for another theme while the button's count is above 0).
 */
export function CelebrationPreview({ play }: { play: number }) {
  const { t } = useI18n();
  const display = useDisplay();
  const theme = useTheme();
  const [active, setActive] = useState(0);
  const mode = motionMode(display);
  const themeRef = useRef(theme);
  useLayoutEffect(() => {
    themeRef.current = theme;
  }, [theme]);
  const queue = useQueue(() => themeRef.current);
  const played = useRef(play);
  useEffect(() => {
    if (play === played.current) return;
    played.current = play;
    const m = motionMode(display);
    // A picture theme's celebration has the line's rules, sounds included, and ends itself.
    if (theme.pictures && m !== 'none') return queue.add({ id: play, message: null, causes: [] });
    const timers = celebrationCues(m).map((cue) => setTimeout(() => playThemeSound(display, theme, cue.event), cue.at));
    setActive(play);
    const h = setTimeout(() => setActive(0), CELEBRATION_MS);
    return () => {
      timers.forEach(clearTimeout);
      clearTimeout(h);
    };
    // Only a new press starts it; display or theme changes do not replay it.
  }, [play]);
  if (theme.pictures) return <PictureShow preview queue={queue} mode={mode} />;
  return (
    <div className={['cc-celebration-preview', mode === 'reduced' ? 'cc-motion-reduced' : ''].join(' ')} data-testid="celebration-preview" data-mode={mode}>
      {active && mode === 'full' ? <Fireworks key={active} colors={theme.celebration.colors} /> : <Stars colors={theme.celebration.colors} />}
      <div className="cc-celebration__mascot">
        <Mascot key={active} pose="celebrate" size={140} motion={active && mode === 'full' ? 'celebrate' : undefined} />
        <p className="cc-celebration-preview__message">{t('celebration.wellDone')}</p>
      </div>
    </div>
  );
}

/** `warm`: which mascot pictures to fetch when idle (the staff app all five, the student page and board only `celebrate`). */
export function CelebrationLayer({ warm = 'celebrate' }: { warm?: 'all' | 'celebrate' }) {
  const { t } = useI18n();
  useWarmMascot(warm);
  const display = useDisplay();
  const theme = useTheme();
  /** A v1 theme's: it shows the newest at once. */
  const [active, setActive] = useState<Turn | null>(null);
  const mode = motionMode(display);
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
      const m = motionMode(getDisplay());
      if (m !== 'none' && themeNow().pictures) return queue.add(turn);
      startCues(pending, themeNow);
      if (m !== 'none') setActive(turn);
    };
    listeners.add(l);
    return () => {
      listeners.delete(l);
      pending.forEach(clearTimeout);
    };
  }, []);
  const pictures = Boolean(theme.pictures);
  useEffect(() => {
    if (!active) return;
    if (pictures) return setActive(null);
    const h = setTimeout(() => setActive(null), CELEBRATION_MS);
    return () => clearTimeout(h);
  }, [active, pictures]);
  // The one place where a picture theme's celebrations are cleared (D-326): the screen belongs to somebody or
  // something else now, its theme has no pictures any more, or its animations were switched off.
  useEffect(() => onAudienceChange(() => queue.leave()), [queue]);
  useLayoutEffect(() => {
    if (!pictures || mode === 'none') queue.leave();
  }, [mode, pictures, queue]);
  return (
    <>
      <PictureShow queue={queue} mode={mode} />
      {active && !pictures ? (
        <div key={active.id} className={['cc-celebration', mode === 'reduced' ? 'cc-motion-reduced' : ''].join(' ')} data-mode={mode} data-testid="celebration" role="status">
          {mode === 'full' ? <Fireworks colors={theme.celebration.colors} /> : <Stars colors={theme.celebration.colors} />}
          <div className="cc-celebration__mascot">
            <Mascot pose="celebrate" size={260} motion={mode === 'full' ? 'celebrate' : undefined} />
            <p className="cc-celebration__message">{active.message ?? t('celebration.wellDone')}</p>
          </div>
        </div>
      ) : null}
    </>
  );
}
