/**
 * The avatar picture (S53, D-309; before it the avatars were drawn as SVG, S13c to S17c). A canvas that
 * shows the owner's picture layers composed for a spec (`compose.ts` decides which layers and where,
 * `render.ts` tints and draws them; both are a lazy chunk, so the student page's entry stays small).
 * Decorative unless it has a `title`, which becomes its accessible name: the name always sits next to it.
 *
 * The canvas has the pixel size of its box times the device pixel ratio (rounded up to a few steps, so
 * boxes of about the same size share one drawing), is redrawn when the spec, the size or the theme's
 * colours change, and shows the previous picture until the new one is ready (no flicker). `zoom="face"`
 * shows only the face (the creator's buttons for eyes, mouth, brows, glasses and cheeks). Nothing moves, so
 * reduced motion has nothing to switch off.
 */
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { normaliseAvatar, type AvatarSpecValue } from '../../shared/avatars.ts';
import { useThemeEpoch } from './themeEpoch.ts';

/** Pixel sizes an avatar is drawn at: a few steps, so boxes of about the same size share one drawing. */
const PIXEL_STEPS = [32, 48, 64, 96, 128, 192, 256, 384, 512];
const pixelSizeFor = (cssPx: number, dpr: number): number => PIXEL_STEPS.find((s) => s >= cssPx * dpr - 1) ?? 512;

/** jsdom has no canvas: the component renders its element and draws nothing there. */
const canDraw = () => typeof document !== 'undefined' && typeof navigator !== 'undefined' && !/jsdom/iu.test(navigator.userAgent);

export const AvatarArt = memo(function AvatarArt({ spec, size, title, zoom }: { spec: AvatarSpecValue; size?: number | string; title?: string; zoom?: 'face' }) {
  const key = JSON.stringify(spec);
  const shown = useMemo(() => normaliseAvatar(spec), [key]);
  const ref = useRef<HTMLCanvasElement>(null);
  const epoch = useThemeEpoch();
  const [px, setPx] = useState(0);

  // The pixel size of the box. 0 (hidden) draws nothing until the box has a size.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !canDraw()) return;
    const measure = () => {
      const css = el.clientWidth;
      setPx(css ? pixelSizeFor(css, window.devicePixelRatio || 1) : 0);
    };
    measure();
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    ro?.observe(el);
    return () => ro?.disconnect();
  }, []);

  useEffect(() => {
    if (!px || !canDraw()) return;
    let alive = true;
    void import('./render.ts')
      .then(async (r) => {
        const el = ref.current;
        if (!el) return;
        const done = await r.renderAvatar(shown, r.paletteOf(el), px, zoom === 'face');
        const target = ref.current;
        if (!alive || !done || !target) return;
        if (target.width !== px) target.width = target.height = px;
        const ctx = target.getContext('2d');
        if (!ctx) return;
        ctx.clearRect(0, 0, px, px);
        ctx.drawImage(done, 0, 0);
      })
      .catch(() => undefined); // offline and not cached yet: the box stays empty until the next try
    return () => {
      alive = false;
    };
  }, [shown, px, zoom, epoch]);

  const css = size ?? '100%';
  return <canvas ref={ref} className="cc-avatar-art" style={{ width: css, height: css }} role={title ? 'img' : undefined} aria-hidden={title ? undefined : true} aria-label={title} data-zoom={zoom} />;
});
