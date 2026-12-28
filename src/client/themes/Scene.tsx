/**
 * Theme scene (S17a, D-166; pictures S56a, D-320): the theme's viewport-scale artwork, fixed behind the app (or
 * inside a preview with `contained`). Decorative only: `aria-hidden`, `pointer-events: none`, below the tile
 * pattern and the ambient layer. Text never sits on it: boxes and bars keep their surfaces and headings on the page
 * get the `scene-scrim` panel (app.css, `html[data-scene]`).
 *
 * It is the `scene.back` picture: one `<img>` covering the box, anchored at the bottom (detail at the edges, the
 * middle quiet), from Balanced and never on a phone (the student page has its own strip crop, S56d). No picture,
 * Calm, or a phone: no scene (plain). A theme with `sceneEdges` (S57c, D-333) draws the same file twice more, held
 * at the left and the right side and cut to its outer part, so a 16:9 screen does not cut off what stands there.
 */
import { useEffect, useSyncExternalStore } from 'react';
import type { ThemeKey } from '../../shared/themes.ts';
import { slotPicture, useDecoLevel, useTheme } from './index.tsx';
import type { SceneEdgePoint, SceneEdges } from './types.ts';

/** The phone breakpoint of the app (the `max-width: 40rem` block of app.css). */
export const SMALL_SCREEN_QUERY = '(max-width: 40rem)';

function subscribeSmall(fn: () => void): () => void {
  if (typeof matchMedia !== 'function') return () => undefined;
  const mq = matchMedia(SMALL_SCREEN_QUERY);
  mq.addEventListener('change', fn);
  return () => mq.removeEventListener('change', fn);
}
const isSmall = () => typeof matchMedia === 'function' && matchMedia(SMALL_SCREEN_QUERY).matches;

/** Whether the viewport is below the phone breakpoint (re-renders when it changes). */
export function useSmallScreen(): boolean {
  return useSyncExternalStore(subscribeSmall, isSmall, () => false);
}

const SCENE = { width: 1920, height: 879 } as const;
const percent = (px: number, of: number) => `${Number(((px / of) * 100).toFixed(3))}%`;
/** The part of the scene picture that the box cuts off on each side (CSS, as a share of the picture's width; see base.css). */
const SHIFT = '(50% - 50cqw)';

function edgeX(x: SceneEdgePoint[0]): string {
  if (typeof x === 'number') return percent(x, SCENE.width);
  const moves = x.slice(1).map(([shift, to], i) => {
    const [fromShift, from] = x[i]!;
    const by = to - from;
    if (by === 0) return '';
    const rate = Number((by / (shift - fromShift)).toFixed(4));
    return ` + clamp(${percent(Math.min(0, by), SCENE.width)}, (${SHIFT} - ${percent(fromShift, SCENE.width)}) * ${rate}, ${percent(Math.max(0, by), SCENE.width)})`;
  });
  return `calc(${percent(x[0]![1], SCENE.width)}${moves.join('')})`;
}

/** The `clip-path` of one side of the scene (S57c, D-333): the outline, closed along the outer edge of the picture. */
export function sceneEdgeClip(side: keyof SceneEdges, outline: readonly SceneEdgePoint[]): string {
  const outer = side === 'left' ? '0%' : '100%';
  return `polygon(${[`${outer} 0%`, ...outline.map(([x, y]) => `${edgeX(x)} ${percent(y, SCENE.height)}`), `${outer} 100%`].join(', ')})`;
}

/** The scene picture the theme draws here now: from Balanced, never on a phone; else null (plain). */
export function useScenePicture(theme?: ThemeKey): string | null {
  const def = useTheme(theme);
  const small = useSmallScreen();
  const level = useDecoLevel(theme);
  return small ? null : slotPicture(def, 'scene.back', level);
}

/**
 * The scene of the active theme (or of `theme`). `contained`: inside a positioned preview box instead
 * of fixed to the viewport. `documentFlag`: mark `<html data-scene>` while it is shown, so the page
 * styles give headings a scrim (only the root layout's scene does this, and those of the hall board and
 * the scorer). Those two pages (S56d, D-328) mount it with `theme` once their data is there: a named theme that
 * is not registered yet draws nothing, never the default theme's scene.
 */
export function ThemeScene({ theme, contained = false, documentFlag = false }: { theme?: ThemeKey; contained?: boolean; documentFlag?: boolean }) {
  const def = useTheme(theme);
  const scenePicture = useScenePicture(theme);
  const picture = !theme || def.key === theme ? scenePicture : null;
  const on = picture !== null;
  useEffect(() => {
    if (!documentFlag || typeof document === 'undefined') return;
    const html = document.documentElement;
    if (on) html.dataset.scene = '';
    else delete html.dataset.scene;
    return () => void delete html.dataset.scene;
  }, [documentFlag, on]);
  if (!picture) return null;
  return (
    <div className={`cc-scene cc-scene--picture${def.sceneEdges ? ' cc-scene--edges' : ''}${contained ? ' cc-scene--contained' : ''}`} aria-hidden="true" data-testid="theme-scene" data-layers={1}>
      <img className="cc-scene__picture" src={picture} width={SCENE.width} height={SCENE.height} alt="" decoding="async" draggable={false} />
      {def.sceneEdges
        ? (['left', 'right'] as const).map((side) => (
            <img key={side} className="cc-scene__edge" data-side={side} style={{ clipPath: sceneEdgeClip(side, def.sceneEdges![side]) }} src={picture} width={SCENE.width} height={SCENE.height} alt="" decoding="async" draggable={false} />
          ))
        : null}
    </div>
  );
}
