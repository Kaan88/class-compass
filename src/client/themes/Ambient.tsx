/**
 * Theme ambient animation (S17a, D-166; pictures S56c, D-327): the theme's `ambient.sprites` between the scene and
 * the content. They move slowly by CSS transforms, at Full and with full motion only (nothing at all otherwise),
 * paused while the page is hidden, and clipped to the free space around the solid boxes, so no sprite ever passes
 * under text or a control (THM-8). A sprite shows only while all of it is clear of every box and fades otherwise: the
 * clip alone left slices of it between two boxes. Follows a reduced-motion change while the page is open
 * (`useReducedMotion`). Its own layer: app.css dims it while a celebration is on screen.
 */
import { useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { freeRects, spriteIsClear, type Rect } from '../../domain/themePlacement.ts';
import type { ThemeKey } from '../../shared/themes.ts';
import { useDisplay, useReducedMotion } from '../lib/display.ts';
import { motionMode, useDecoLevel, useTheme } from './index.tsx';
import { slotSprites, solidRects, watchLayout } from './placement.ts';
import { SOLID_SELECTOR } from './solid.ts';
import type { ThemeDefinition } from './types.ts';

/** `still`: the class switched animations off, or the device asks for reduced motion. */
export type AmbientMode = 'full' | 'still';

const subscribeHidden = (fn: () => void) => {
  document.addEventListener('visibilitychange', fn);
  return () => document.removeEventListener('visibilitychange', fn);
};
const isHidden = () => document.visibilityState === 'hidden';

/** Where the sprites travel, how long they take and how big they are: few, slow and spread out. */
const LANES = [
  { across: '14%', up: '9%', size: 60, seconds: 74 },
  { across: '58%', up: '88%', size: 48, seconds: 91 },
  { across: '34%', up: '62%', size: 54, seconds: 83 },
  { across: '76%', up: '30%', size: 42, seconds: 102 },
] as const;

/** How often the sprites' places are compared with the boxes (they move about 30 px a second). */
const SPRITE_CHECK_MS = 250;

/** The sprites: transforms only, clipped to the free space. */
function PictureAmbient({ sprites, paths, contained }: { sprites: readonly string[]; paths: ThemeDefinition['ambientPaths']; contained: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const [clip, setClip] = useState('');
  const hidden = useSyncExternalStore(subscribeHidden, isHidden, () => false);
  useLayoutEffect(() => {
    const layer = ref.current;
    if (!layer) return;
    let solids: Rect[] = [];
    const show = () => {
      if (document.visibilityState === 'hidden') return;
      const o = layer.getBoundingClientRect();
      for (const el of layer.children) {
        const r = el.getBoundingClientRect();
        el.toggleAttribute('data-shown', spriteIsClear({ x: r.left - o.left, y: r.top - o.top, w: r.width, h: r.height }, solids));
      }
    };
    const measure = () => {
      solids = solidRects(layer);
      setClip(freeRects({ w: layer.clientWidth, h: layer.clientHeight }, solids).map((r) => `M${r.x} ${r.y}h${r.w}v${r.h}h${-r.w}z`).join(''));
      show();
    };
    measure();
    const timer = setInterval(show, SPRITE_CHECK_MS);
    const stop = watchLayout(document.body, () => document.querySelectorAll(SOLID_SELECTOR), measure);
    return () => {
      clearInterval(timer);
      stop();
    };
  }, []);
  return (
    <div
      ref={ref}
      className={`cc-ambient cc-ambient--pictures${contained ? ' cc-ambient--contained' : ''}`}
      style={{ clipPath: `path('${clip || 'M0 0'}')` }}
      aria-hidden="true"
      data-testid="theme-ambient"
      data-mode="full"
      data-preset="pictures"
      data-running={hidden ? 'false' : 'true'}
    >
      {LANES.map((lane, i) => {
        const at = i % sprites.length;
        const path = paths?.[at] ?? 'drift';
        return (
          <img
            key={i}
            className={`cc-ambient__sprite cc-ambient__sprite--${path}`}
            src={sprites[at]}
            width={lane.size}
            height={lane.size}
            alt=""
            decoding="async"
            draggable={false}
            // A negative delay: each one is already on its way, at its own place, when the screen opens.
            style={{ ...(path === 'drift' ? { top: lane.across } : path === 'twinkle' ? { top: lane.across, left: lane.up } : { left: lane.up }), animationDuration: `${lane.seconds}s`, animationDelay: `${-(12 + i * 23)}s` }}
          />
        );
      })}
    </div>
  );
}

/**
 * The ambient layer of the active theme (or of `theme`). `motion` overrides the class switch (the
 * Admin → Themes preview's Motion on/off); `contained` keeps it inside a positioned preview box.
 */
export function ThemeAmbient({ theme, contained = false, motion }: { theme?: ThemeKey; contained?: boolean; motion?: AmbientMode }) {
  const def = useTheme(theme);
  const display = useDisplay();
  // Subscribed so a reduced-motion switch re-renders (motionMode reads the media query).
  const reduced = useReducedMotion();
  const mode: AmbientMode = motion ?? (!reduced && motionMode(display) === 'full' ? 'full' : 'still');
  const level = useDecoLevel(theme);
  const sprites = mode === 'full' ? slotSprites(def, 'ambient.sprites', level) : [];
  return sprites.length ? <PictureAmbient sprites={sprites} paths={def.ambientPaths} contained={contained} /> : null;
}
