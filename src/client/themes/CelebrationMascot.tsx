/** The full celebration's paired poses (D-370); other Mascot callers keep their normal motion and art. */
import { useEffect, useState, type CSSProperties } from 'react';
import { celebrationBeatTiming, isCelebrationBeat } from '../../shared/themePackage/motion.ts';
import type { DecoLevel } from '../../shared/themePackage/slots.ts';
import { whenIdle } from '../lib/whenIdle.ts';
import { animationName } from './css.ts';
import { slotPicture, useDecoLevel, useTheme } from './index.tsx';
import type { ThemeDefinition } from './types.ts';

type Poses = readonly [cheer: string, celebrate: string];
type ReadyPair = readonly [cheer: number, celebrate: number];
const decoded = new Map<string, Promise<ReadyPair | null>>();
const ready = new Map<string, ReadyPair>();

/** The unknown, missing or mixed pair never changes the pose partway through a turn. */
export function celebrationPoses(def: ThemeDefinition, level: DecoLevel): Poses | null {
  if (def.mascotPair === false || (def.custom && !def.mascotPair)) return null;
  const cheer = slotPicture(def, 'mascot.cheer', level);
  const celebrate = slotPicture(def, 'mascot.celebrate', level);
  return cheer && celebrate && cheer !== celebrate ? [cheer, celebrate] : null;
}

/** Last substantial opaque row, not a lone antialiased pixel. Never read external pictures. */
function feet(img: HTMLImageElement): number | null {
  const side = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = side;
  const c = canvas.getContext('2d');
  if (!c) return null;
  c.drawImage(img, 0, 0, side, side);
  const { data } = c.getImageData(0, 0, side, side);
  for (let y = side - 1; y >= 0; y--) {
    let opaque = 0;
    for (let x = 0; x < side; x++) if (data[(y * side + x) * 4 + 3]! >= 152 && ++opaque >= 3) return (y + 1) / side;
  }
  return null;
}

function warmPair(poses: Poses) {
  const key = poses.join(' ');
  const known = decoded.get(key);
  if (known) return known;
  const images = poses.map((src) => {
    const img = new Image();
    img.src = src;
    return img;
  });
  if (!images.every((img) => typeof img.decode === 'function')) return;
  const promise = Promise.all(images.map((img) => img.decode())).then(() => {
    const [a, b] = images.map(feet);
    return a != null && b != null ? [a, b] as const : null;
  }).catch(() => null);
  decoded.set(key, promise);
  if (decoded.size > 12) {
    const first = decoded.keys().next().value!;
    decoded.delete(first);
    ready.delete(first);
  }
  void promise.then((pair) => {
    if (decoded.get(key) !== promise) return;
    if (pair) ready.set(key, pair);
    else decoded.delete(key);
  });
  return promise;
}

/** Decode the eligible pair only when idle; the small entries opt in only for budgeted art. */
export function useWarmCelebrationPair(enabled: boolean) {
  const def = useTheme();
  const level = useDecoLevel();
  const poses = enabled && level === 'full' && isCelebrationBeat(def.motion.celebrate.full.keyframes) ? celebrationPoses(def, level) : null;
  const a = poses?.[0], b = poses?.[1];
  useEffect(() => {
    if (!a || !b) return;
    let stopped = false;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let cancelIdle: (() => void) | undefined;
    // Once the timed retry is exhausted, give this pair one more idle attempt on reconnect.
    const online = () => schedule(true, false);
    const schedule = (retried: boolean, listen = true) => {
      cancelIdle = whenIdle(() => {
        void warmPair([a, b])?.then((pair) => {
          if (pair || stopped) return;
          if (!retried) retry = setTimeout(() => schedule(true), 15_000);
          else if (listen) window.addEventListener('online', online, { once: true });
        });
      });
    };
    schedule(false);
    return () => {
      stopped = true;
      cancelIdle?.();
      clearTimeout(retry);
      window.removeEventListener('online', online);
    };
  }, [a, b]);
  return poses !== null;
}

export function BeatingMascot({ def, size, src, poses, available, moment, amplitude = 1, hopLift = 8 }: {
  def: ThemeDefinition; size: number; src: string; poses: Poses | null; available: number; moment: boolean; amplitude?: number; hopLift?: number;
}) {
  const animation = def.motion.celebrate.full;
  // Snapshot once, before the opening crouch. A slow decode never switches art in the current turn.
  const [atStart] = useState(() => {
    const pair = poses && ready.get(poses.join(' '));
    return pair && poses ? { pair, poses } : null;
  });
  const [failed, setFailed] = useState(false);
  const [cheerFailed, setCheerFailed] = useState(false);
  if (failed) return null;
  const { ms, times } = celebrationBeatTiming(animation.durationMs, available, moment);
  const pair = !cheerFailed && atStart && poses?.[0] === atStart.poses[0] && src === atStart.poses[1] ? atStart.pair : null;
  const bottom = pair ? Math.max(...pair) : 1;
  const rim = def.borrowedRim && !src.startsWith('/theme-assets/') && !src.startsWith('/api/') ? '' : undefined;
  const style = {
    width: size, height: size,
    transformOrigin: `50% ${bottom * 100}%`,
    animation: `${pair ? animationName(def.key, 'celebrate', false) : 'cc-beat-unpaired-hop'} ${ms}ms ${animation.easing} ${times} both`,
    '--cc-beat-amplitude': amplitude, '--cc-beat-hop-lift': `-${hopLift}%`,
    '--cc-beat-time': `${ms}ms`, '--cc-beat-count': times,
  } as CSSProperties;
  if (!pair || !atStart) return (
    <img className="cc-mascot cc-mascot--beat" data-animate="true" data-pose="celebrate" data-rim={rim} style={style}
      src={src} alt="" aria-hidden="true" onError={() => setFailed(true)} draggable={false} width={size} height={size} />
  );
  return (
    <span className="cc-mascot cc-mascot--beat" data-animate="true" data-beat-pair="" data-rim={rim} style={style} aria-hidden="true">
      <img className="cc-mascot__beat-pose" data-pose="cheer" src={atStart.poses[0]} alt="" draggable={false}
        style={{ transform: `translateY(${(bottom - pair[0]) * 100}%)` }} onError={() => setCheerFailed(true)} />
      <img className="cc-mascot__beat-pose" data-pose="celebrate" src={src} alt="" draggable={false}
        style={{ transform: `translateY(${(bottom - pair[1]) * 100}%)` }} onError={() => setFailed(true)} />
    </span>
  );
}
