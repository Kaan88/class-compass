/** Slow, fully planned picture flights (D-369; THM-5, THM-7, THM-8). */
import { useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react';
import * as flightPlanner from '../../domain/ambientFlight.ts';
import { CLIP_CLEAR, FLIGHT_RETRY_MS, flightCap, flightIsClear, flightSweep, type Flight } from '../../domain/ambientFlight.ts';
import { freeRects, intersects, seededRandom, spriteIsClear, type Rect } from '../../domain/themePlacement.ts';
import { SLOTS } from '../../shared/themePackage/slots.ts';
import type { ThemeKey } from '../../shared/themes.ts';
import { useDisplay, useReducedMotion } from '../lib/display.ts';
import { watchAmbientLayout } from './ambientLayout.ts';
import { isThemePictureUrl } from './css.ts';
import { motionMode, useDecoLevel, useTheme } from './index.tsx';
import type { ThemeDefinition } from './types.ts';

/** `still`: the class switched animations off, or the device asks for reduced motion. */
export type AmbientMode = 'full' | 'still';

const subscribeHidden = (fn: () => void) => {
  document.addEventListener('visibilitychange', fn);
  return () => document.removeEventListener('visibilitychange', fn);
};
const isHidden = () => document.visibilityState === 'hidden';

function picturesFor(def: ThemeDefinition) {
  const seen = new Set<string>();
  return (def.pictures['ambient.sprites'] ?? []).slice(0, SLOTS['ambient.sprites'].count).flatMap((url, index) => {
    if (!isThemePictureUrl(def, url) || seen.has(url)) return [];
    seen.add(url);
    return [{ url, move: def.ambientPaths?.[index], ...def.ambientArt?.[index] }];
  });
}

/** Both wing clips use the same decoded bitmap. The split and hinge never move relative to one another. */
function FlyingArt({ url, size, move, bird, mirror }: { url: string; size: number; move: Flight['move']; bird: boolean; mirror: boolean }) {
  const parts = move === 'flap' ? (bird ? ['body', 'wing'] : ['left', 'right']) : ['whole'];
  return (
    <div className="cc-ambient__facing" data-mirrored={mirror || undefined}>
      {parts.map((part) => (
        <img key={part} className="cc-ambient__art" data-part={part} src={url} alt="" width={size} height={size}
          decoding="async" draggable={false} />
      ))}
    </div>
  );
}

const FLIGHT_POINTS = ['--cc-flight-point-0', '--cc-flight-point-1', '--cc-flight-point-2', '--cc-flight-point-3', '--cc-flight-point-4'];

function flightStyle(flight: Flight): CSSProperties {
  return {
    width: flight.size, height: flight.size,
    left: flight.bounds.x - flight.size / 2, top: flight.bounds.y - flight.size / 2,
    '--cc-flight-delay': `${flight.delay}ms`, '--cc-flight-time': `${flight.duration}ms`,
    ...Object.fromEntries(flight.points.map(({ x, y }, i) => [
      FLIGHT_POINTS[i]!, `${x - flight.bounds.x}px, ${y - flight.bounds.y}px`,
    ])),
  } as CSSProperties;
}

function PictureAmbient({ def, contained }: { def: ThemeDefinition; contained: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const finish = useRef<(id: number) => void>(() => {});
  const [flights, setFlights] = useState<readonly Flight[]>([]);
  const hidden = useSyncExternalStore(subscribeHidden, isHidden, () => false);
  useLayoutEffect(() => {
    const layer = ref.current;
    if (!layer) return;
    const pictures = picturesFor(def);
    const random = seededRandom(Math.floor(Math.random() * 2 ** 32));
    const density = def.ambientDensity ?? 'normal';
    const fadeMs = 360;
    const retiring = new Map<number, ReturnType<typeof setTimeout>>();
    let retry: ReturnType<typeof setTimeout> | undefined;
    let active: readonly Flight[] = [];
    let previous: Flight | undefined;
    let nextId = 0;
    let hiddenAt = isHidden() ? performance.now() : undefined;
    let pausedTime = 0;
    let region = { w: 0, h: 0 };
    let solids: Rect[] = [];
    let clip = '';
    const clock = () => (hiddenAt ?? performance.now()) - pausedTime;
    setFlights(active);
    const replan = () => {
      clearTimeout(retry);
      retry = undefined;
      if (isHidden()) return;
      const now = clock();
      const next = flightPlanner.fillFlights({ region, solids, active, previous, nextId, density, contained, pictures, random, now });
      if (next.length !== active.length) {
        nextId += next.length - active.length;
        active = next;
        setFlights(active);
      }
      // No busy loop. A free board with no current fit gets another orientation/size on a later turn.
      // If there is literally no open clip, only a geometry change can help.
      if (!active.length && clip) retry = setTimeout(replan, FLIGHT_RETRY_MS);
    };
    const remove = (id: number) => {
      const ending = active.find((f) => f.id === id);
      if (!ending) return;
      clearTimeout(retiring.get(id));
      retiring.delete(id);
      previous = ending;
      active = active.filter((f) => f !== ending);
      setFlights(active);
    };
    finish.current = (id) => {
      remove(id);
      replan();
    };
    const visibility = () => {
      const now = performance.now();
      if (isHidden()) hiddenAt ??= now;
      else if (hiddenAt !== undefined) { pausedTime += now - hiddenAt; hiddenAt = undefined; }
      // Set immediately so the running clock and compositor pause together.
      layer.dataset.running = String(!isHidden());
    };
    document.addEventListener('visibilitychange', visibility);
    const stop = watchAmbientLayout(layer, ({ solids: measured, guards }) => {
      const nextRegion = { w: layer.clientWidth, h: layer.clientHeight };
      const nextSolids = [...measured, ...guards];
      const changed = nextRegion.w !== region.w || nextRegion.h !== region.h || nextSolids.length !== solids.length ||
        nextSolids.some((box, i) => {
          const old = solids[i];
          return !old || old.x !== box.x || old.y !== box.y || old.w !== box.w || old.h !== box.h;
        });
      if (!changed) {
        if (retry === undefined && !active.length) replan();
        return;
      }
      region = nextRegion;
      solids = nextSolids;
      const open = freeRects(region, measured.map(({ x, y, w, h }) => ({
        x: x - CLIP_CLEAR, y: y - CLIP_CLEAR, w: w + 2 * CLIP_CLEAR, h: h + 2 * CLIP_CLEAR,
      }))).map((r) => `M ${r.x} ${r.y} h ${r.w} v ${r.h} h ${-r.w} z`).join(' ');
      if (open !== clip) {
        clip = open;
        layer.style.clipPath = `path('${clip || 'M 0 0'}')`;
      }
      const cap = flightCap(region, density, contained);
      for (const [i, f] of active.entries()) {
        if (i < cap && flightIsClear(f, region, solids) && !retiring.has(f.id)) continue;
        const el = layer.querySelector<HTMLElement>(`[data-flight="${f.id}"]`);
        const animation = el?.getAnimations?.().find((a) => 'animationName' in a && a.animationName === 'cc-ambient-flight');
        const time = typeof animation?.currentTime === 'number' ? animation.currentTime - f.delay : Number.NaN;
        const out = (r: Rect) => r.x < 0 || r.y < 0 || r.x + r.w > region.w || r.y + r.h > region.h;
        const ahead = Number.isFinite(time) ? flightSweep(f, time, f.duration) : [];
        if (i < cap && !retiring.has(f.id) && ahead.length && ahead.every((r) => !out(r) && spriteIsClear(r, solids))) continue;
        const fade = flightSweep(f, time, time + fadeMs + 48);
        const fadeClear = CLIP_CLEAR + 1; // include the bounded pressed-button nudge between measurements
        if (!(time >= 0 && time < f.duration) || !fade.length || fade.some((r) => out(r) || solids.some((s) =>
          intersects({ x: r.x - fadeClear, y: r.y - fadeClear, w: r.w + 2 * fadeClear, h: r.h + 2 * fadeClear }, s)))) {
          // Already reached, not yet visible, or reached before the fade can finish: fail closed.
          el?.setAttribute('data-unsafe', '');
          remove(f.id);
        } else if (!retiring.has(f.id)) {
          el?.setAttribute('data-retiring', '');
          retiring.set(f.id, setTimeout(() => finish.current(f.id), fadeMs));
        }
      }
      replan();
    });
    return () => {
      stop();
      document.removeEventListener('visibilitychange', visibility);
      clearTimeout(retry);
      for (const t of retiring.values()) clearTimeout(t);
      finish.current = () => {};
    };
  }, [def, contained]);

  const pictures = picturesFor(def);
  return (
    <div ref={ref} className={`cc-ambient cc-ambient--pictures${contained ? ' cc-ambient--contained' : ''}`}
      aria-hidden="true" data-testid="theme-ambient" data-mode="full" data-preset="pictures" data-running={hidden ? 'false' : 'true'}>
      {flights.map((flight) => {
        const picture = pictures[flight.picture];
        return picture ? (
          <div key={flight.id} className="cc-ambient__sprite" data-flight={flight.id} data-move={flight.move}
            style={flightStyle(flight)}
            onAnimationEnd={(e) => {
              if (e.target === e.currentTarget && e.animationName === 'cc-ambient-flight') finish.current(flight.id);
            }}>
            <FlyingArt url={picture.url} size={flight.size} move={flight.move} bird={picture.hinge === 'bird'} mirror={flight.mirror} />
          </div>
        ) : null;
      })}
    </div>
  );
}

/** Full-motion classroom layer, or the positioned Theme preview with its own motion switch. */
export function ThemeAmbient({ theme, contained = false, motion }: { theme?: ThemeKey; contained?: boolean; motion?: AmbientMode }) {
  const def = useTheme(theme);
  const display = useDisplay();
  const reduced = useReducedMotion();
  const level = useDecoLevel(theme);
  const mode = motion ?? motionMode(display);
  return !reduced && mode === 'full' && level === 'full' && picturesFor(def).length
    ? <PictureAmbient key={def.key} def={def} contained={contained} />
    : null;
}
