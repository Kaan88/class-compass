/**
 * Full-screen celebration (S13b, D-110): fanfare, then clapping and fireworks sounds; the theme mascot
 * in its celebrate pose fills the screen for about 2.5 s with canvas fireworks in the theme's
 * celebration colours (tokens, read from the CSS variables).
 * - Reduced motion (OS setting): no flying particles; the mascot and a few still stars fade in and
 *   out; one soft chime instead of the fanfare, clapping and fireworks (`celebrationCues`).
 * - Animations switched off for the class: no overlay at all, and only the soft chime (the sound
 *   switches still decide whether it plays).
 * The overlay never takes clicks (pointer-events: none) and is announced once to screen readers.
 * Anything can call `celebrate()`; the layer is mounted once in the root layout.
 */
import { useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { getDisplay, soundsAllowed, useDisplay } from '../lib/display.ts';
import { useI18n } from '../lib/i18n.tsx';
import { Mascot, motionMode, playThemeSound, ThemeScope, themeOf, useTheme, useWarmMascot } from './index.tsx';
import { celebrationCues } from './sequences.ts';
import type { ColorToken, SoundEvent } from './types.ts';

export const CELEBRATION_MS = 2500;
/** SPIKE: the full-screen moment shown when no free rectangle fits the mascot. */
const MOMENT_MS = 1500;

type Listener = (e: { id: number; message: string | null }) => void;
const listeners = new Set<Listener>();
let seq = 0;

/** Starts a celebration on this screen (sounds and overlay follow the class/device settings). */
export function celebrate(message: string | null = null) {
  seq += 1;
  for (const l of listeners) l({ id: seq, message });
}

// SPIKE: lets the screenshot script trigger the same celebrate() a Class Points give uses.
if (typeof window !== 'undefined') (window as unknown as { __ccCelebrate: typeof celebrate }).__ccCelebrate = celebrate;

/**
 * SPIKE round 4: where the mascot and the banner may stand. Measured once when a celebration starts: every card, name,
 * control, dock and bar is blocked (8 px grid); the largest mascot size from 260 down to 140 px that fits in a free
 * rectangle (with a banner under it) wins. No such rectangle: null, and the layer shows a brief full-screen moment.
 */
const BLOCK_SELECTOR = '.cc-card, .cc-student-card, .cc-classroom-bar, .cc-dock, .cc-btn, button, a, input, select, textarea, .cc-students-box__head, .cc-focus-empty, .cc-student-tile, .cc-menu-tile, .cc-chip, h1, h2, h3, p, label';
interface Placement {
  x: number;
  y: number;
  w: number;
  h: number;
  m: number;
  /** Banner beside the mascot (when the free rectangle is wide but not tall). */
  side: boolean;
}
const BANNER_W = 230;
const BANNER_H = 72;
function findFreeSpot(): Placement | null {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const C = 8;
  const cols = Math.ceil(vw / C);
  const rows = Math.ceil(vh / C);
  const grid = new Uint8Array(rows * cols);
  const mark = (l: number, t: number, r: number, b: number) => {
    const c0 = Math.max(0, Math.floor(l / C));
    const c1 = Math.min(cols - 1, Math.floor((r - 0.01) / C));
    const r0 = Math.max(0, Math.floor(t / C));
    const r1 = Math.min(rows - 1, Math.floor((b - 0.01) / C));
    for (let y = r0; y <= r1; y++) for (let x = c0; x <= c1; x++) grid[y * cols + x] = 1;
  };
  const pad = 8;
  document.querySelectorAll(BLOCK_SELECTOR).forEach((el) => {
    if (el.closest('.cc-celebration')) return;
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) mark(r.left - pad, r.top - pad, r.right + pad, r.bottom + pad);
  });
  mark(0, 0, vw, 6);
  mark(0, vh - 6, vw, vh);
  mark(0, 0, 6, vh);
  mark(vw - 6, 0, vw, vh);
  const sum = new Int32Array((rows + 1) * (cols + 1));
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) sum[(y + 1) * (cols + 1) + x + 1] = grid[y * cols + x]! + sum[y * (cols + 1) + x + 1]! + sum[(y + 1) * (cols + 1) + x]! - sum[y * (cols + 1) + x]!;
  const empty = (x: number, y: number, w: number, h: number) => sum[(y + h) * (cols + 1) + x + w]! - sum[y * (cols + 1) + x + w]! - sum[(y + h) * (cols + 1) + x]! + sum[y * (cols + 1) + x]! === 0;
  for (let m = 260; m >= 140; m -= 20) {
    for (const side of [false, true]) {
      const w = Math.ceil((side ? m + 12 + BANNER_W : Math.max(m, BANNER_W)) / C);
      const h = Math.ceil((side ? m : m + 8 + BANNER_H) / C);
      let best: { x: number; y: number; d: number } | null = null;
      for (let y = 0; y + h <= rows; y++)
        for (let x = 0; x + w <= cols; x++)
          if (empty(x, y, w, h)) {
            const d = Math.abs(x + w / 2 - cols / 2) + Math.abs(y + h / 2 - rows / 2);
            if (!best || d < best.d) best = { x, y, d };
          }
      if (best) return { x: best.x * C, y: best.y * C, w: w * C, h: h * C, m, side };
    }
  }
  return null;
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

/**
 * SPIKE: picture sprites pop up and bob in place, only on spots that no box, card, button or the mascot covers
 * (the rects of what is under the overlay are measured when it opens).
 */
function PictureBurst({ sprites }: { sprites: readonly string[] }) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [spots, setSpots] = useState<Array<{ x: number; y: number; s: number; src: string; d: number }>>([]);
  useLayoutEffect(() => {
    const root = ref.current;
    if (!root) return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const blocked: DOMRect[] = [];
    document.querySelectorAll('.cc-card, .cc-student-card, .cc-classroom-bar, .cc-btn, .cc-students-box__head, .cc-focus-empty, .cc-celebration__mascot, .cc-celebration__message, h1, h2, h3').forEach((el) => {
      if (root.contains(el)) {
        if (!(el as HTMLElement).matches('.cc-celebration__mascot, .cc-celebration__message')) return;
      }
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) blocked.push(r);
    });
    const free = (x: number, y: number, s: number) => {
      const pad = 10;
      if (x < 6 || y < 6 || x + s > vw - 6 || y + s > vh - 6) return false;
      return !blocked.some((r) => x < r.right + pad && x + s > r.left - pad && y < r.bottom + pad && y + s > r.top - pad);
    };
    const out: Array<{ x: number; y: number; s: number; src: string; d: number }> = [];
    let seed = 12345;
    const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
    for (let i = 0; i < 600 && out.length < 12; i++) {
      const s = 44 + Math.floor(rnd() * 3) * 10;
      const x = rnd() * (vw - s);
      const y = rnd() * (vh - s);
      if (!free(x, y, s)) continue;
      if (out.some((o) => Math.abs(o.x - x) < 56 && Math.abs(o.y - y) < 56)) continue;
      out.push({ x, y, s, src: sprites[out.length % sprites.length]!, d: (out.length % 6) * 90 });
    }
    setSpots(out);
  }, [sprites]);
  return (
    <div className="cc-pic-burst" ref={ref} aria-hidden="true">
      {spots.map((p, i) => (
        <img key={i} src={p.src} alt="" draggable={false} className="cc-pic-burst__sprite" style={{ left: p.x, top: p.y, width: p.s, animationDelay: `${p.d}ms` }} />
      ))}
    </div>
  );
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

/**
 * The celebration inside a box, in the theme of the nearest ThemeProvider (Admin → Themes preview,
 * S14g): the same mascot, motion, fireworks or still stars and sounds as the full-screen layer, for
 * CELEBRATION_MS after `play` changes. Plays only from a button press (never on load).
 */
export function CelebrationPreview({ play }: { play: number }) {
  const { t } = useI18n();
  const display = useDisplay();
  const theme = useTheme();
  const [active, setActive] = useState(0);
  const mode = motionMode(display);
  useEffect(() => {
    if (play === 0) return;
    const m = motionMode(display);
    const timers = celebrationCues(m).map((cue) => setTimeout(() => playThemeSound(display, theme, cue.event), cue.at));
    setActive(play);
    const h = setTimeout(() => setActive(0), CELEBRATION_MS);
    return () => {
      timers.forEach(clearTimeout);
      clearTimeout(h);
    };
    // Only a new press starts it; display or theme changes do not replay it.
  }, [play]);
  return (
    <div className={['cc-celebration-preview', mode === 'reduced' ? 'cc-motion-reduced' : ''].join(' ')} data-testid="celebration-preview" data-mode={mode}>
      {active && mode === 'full' ? theme.pictures ? <PictureBurst key={active} sprites={theme.pictures.celebration} /> : <Fireworks key={active} colors={theme.celebration.colors} /> : <Stars colors={theme.celebration.colors} />}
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
  const [active, setActive] = useState<{ id: number; message: string | null; place: Placement | null; picture: boolean } | null>(null);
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
  useEffect(() => {
    const pending = new Set<ReturnType<typeof setTimeout>>();
    const play = (event: SoundEvent) => {
      const d = getDisplay();
      playThemeSound(d, themeOf(scopeRef.current ?? d.theme), event);
    };
    const l: Listener = (e) => {
      const start = getDisplay();
      const m = motionMode(start);
      // A cue sounds only when sound was allowed as the celebration started AND still is when the cue
      // plays: a classroom with sounds off stays silent even when leaving it turns the switches back on
      // (Classroom.tsx) before the clapping, and sound switched off meanwhile silences the rest.
      if (soundsAllowed(start))
        for (const cue of celebrationCues(m)) {
          if (cue.at === 0) play(cue.event);
          else {
            const h = setTimeout(() => {
              pending.delete(h);
              play(cue.event);
            }, cue.at);
            pending.add(h);
          }
        }
      const picture = Boolean(themeOf(scopeRef.current ?? start.theme).pictures);
      if (m !== 'none') setActive({ ...e, picture, place: picture ? findFreeSpot() : null });
    };
    listeners.add(l);
    return () => {
      listeners.delete(l);
      pending.forEach(clearTimeout);
    };
  }, []);
  useEffect(() => {
    if (!active) return;
    const h = setTimeout(() => setActive(null), active.picture && !active.place ? MOMENT_MS : CELEBRATION_MS);
    return () => clearTimeout(h);
  }, [active]);
  if (!active) return null;
  const placed = active.picture && active.place;
  const moment = active.picture && !active.place;
  const pl = active.place;
  return (
    <div
      key={active.id}
      className={['cc-celebration', mode === 'reduced' ? 'cc-motion-reduced' : '', placed ? 'cc-celebration--placed' : '', moment ? 'cc-celebration--moment' : ''].join(' ')}
      data-mode={mode}
      data-layout={placed && pl?.side ? 'side' : undefined}
      data-testid="celebration"
      role="status"
    >
      {mode === 'full' ? theme.pictures ? <PictureBurst sprites={theme.pictures.celebration} /> : <Fireworks colors={theme.celebration.colors} /> : active.picture ? null : <Stars colors={theme.celebration.colors} />}
      <div className="cc-celebration__mascot" style={placed && pl ? { left: pl.x, top: pl.y, width: pl.w, height: pl.h } : undefined}>
        <Mascot pose="celebrate" size={placed && pl ? pl.m : 260} motion={mode === 'full' ? 'celebrate' : undefined} />
        <p className="cc-celebration__message">{active.message ?? t('celebration.wellDone')}</p>
      </div>
    </div>
  );
}
