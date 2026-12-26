/**
 * Engine-drawn frames of the picture themes (S56b, D-324, D-325). `FrameOverlay` (`ui/Frame.tsx`) places
 * them; the geometry is `domain/themeOutline.ts`, the CSS `styles/themes/frame.css`.
 *
 * The layers sit BEHIND the content of a big box or dialog, as its siblings, all from one outline:
 * the corner accent (the only frame picture, half tucked behind the corner), the surface (clipped to the
 * outline, its shadow on the layer around it) and the strokes (border, trim). Nothing is put on the box
 * or the content: no clip, no filter, no transform. So no focus ring, menu or timer digit is ever cut and
 * the box never becomes the containing block of a `position: fixed` child.
 *
 * The box owns the surface: the owner of the box sets `data-cc-framed` on it (`useOutline`), and one rule
 * in frame.css makes the module's own root card transparent there. Print and forced colours ignore all of
 * it (frame.css): the module's card is drawn as in a plain theme.
 */
import { useId, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react';
import { accentBox, DASH, edgeAmp, outlinePath } from '../../domain/themeOutline.ts';
import type { BoxKey } from '../../shared/classroomLayout.ts';
import type { OutlineDialogSize, ThemeOutline } from '../../shared/themePackage/frame.ts';
import { SHADOW_PRESETS, type ShadowPreset } from '../../shared/themePackage/presets.ts';
import { drawsAt } from '../../shared/themePackage/slots.ts';
import type { ColorToken } from '../../shared/themePackage/tokens.ts';
import type { ThemeKey } from '../../shared/themes.ts';
import { slotPicture, useDecoLevel, useTheme } from '../themes/index.tsx';

/** The outline the big boxes and dialogs are framed with here, or null: a v1 theme, Calm, Simple look. */
export function useOutline(theme?: ThemeKey): ThemeOutline | null {
  const def = useTheme(theme);
  const level = useDecoLevel(theme);
  return def.pictures && def.outline && drawsAt('balanced', level) ? def.outline : null;
}

/** The student cards and the dock stay plain (D-324): their boxes get no frame. */
export const isFramedBox = (key: BoxKey): boolean => key !== 'core.students' && key !== 'core.dock';

type Size = { w: number; h: number };
const r1 = (n: number) => Math.round(n * 10) / 10;

/**
 * The outer size of an element (0.1 px, its scroll bar included), before the first paint and on every
 * resize; null until it has one.
 */
function useSize<T extends HTMLElement>(): [RefObject<T | null>, Size | null] {
  const ref = useRef<T>(null);
  const [size, setSize] = useState<Size | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      const w = r1(r.width);
      const h = r1(r.height);
      if (w > 0 && h > 0) setSize((old) => (old && old.w === w && old.h === h ? old : { w, h }));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, size];
}

const shapeOf = (o: ThemeOutline, { w, h }: Size) => ({ w, h, radius: o.radius, edge: o.edge, amp: edgeAmp(o, h) });
const clipOf = (o: ThemeOutline, size: Size | null) => (size ? ({ '--cc-outline-clip': `path("${outlinePath(shapeOf(o, size))}")` } as CSSProperties) : undefined);
const token = (t: ColorToken) => `var(--cc-${t})`;
/** A box shadow preset as filters, so the shadow follows the clipped surface instead of its rectangle. */
export const shadowFilter = (p: ShadowPreset): string =>
  p === 'none'
    ? 'none'
    : SHADOW_PRESETS[p]
        .split(', ')
        .map((s) => `drop-shadow(${s})`)
        .join(' ');

/** The stripes of `candyStripe`: two colours at 45°, a 10 px repeat. They run straight (D-336). */
const STRIPE = 10;

/**
 * The layers of one frame. `trim`: this box carries the theme's trim. `dialog`: the stronger border and the
 * dialog shadow. `accent`: the corner picture's URL when this box or dialog carries it.
 */
export function OutlineLayers({ outline: o, trim = false, dialog = false, accent = null }: { outline: ThemeOutline; trim?: boolean; dialog?: boolean; accent?: string | null }) {
  const [ref, size] = useSize<HTMLSpanElement>();
  const stripeId = `cc-stripe-${useId().replace(/[^A-Za-z0-9_-]/gu, '')}`;
  const weight = dialog ? (o.border.strongWeight ?? o.border.weight) : o.border.weight;
  const line = token(dialog ? (o.border.strongToken ?? 'border-strong') : o.border.token);
  const shape = size ? shapeOf(o, size) : null;
  const t = trim && o.trim && o.trim.preset !== 'none' ? o.trim : null;
  const at = size && accent && o.cornerAccent ? accentBox(o.cornerAccent, size.w, o.radius) : null;
  const vars = {
    '--cc-outline-line': line,
    '--cc-outline-weight': `${weight}px`,
    '--cc-outline-radius': `${o.radius}px`,
    '--cc-outline-shadow': shadowFilter(dialog ? o.shadowDialog : o.shadow),
    ...clipOf(o, size),
  } as CSSProperties;
  return (
    <span ref={ref} className="cc-outline" aria-hidden="true" data-edge={o.edge} data-measured={size ? '' : undefined} style={vars}>
      {at ? (
        <span className="cc-outline__accent-room">
          <img className="cc-outline__accent" src={accent!} alt="" width={at.size} height={at.size} style={{ left: `calc(var(--cc-outline-room) + ${at.left}px)`, top: `max(${at.top}px, -1 * var(--cc-outline-rise))` }} data-side={o.cornerAccent!.side} decoding="async" draggable={false} />
        </span>
      ) : null}
      <span className="cc-outline__shadow">
        <span className="cc-outline__surface" />
      </span>
      {shape ? (
        <svg className="cc-outline__lines" width={shape.w} height={shape.h} viewBox={`0 0 ${shape.w} ${shape.h}`} focusable="false">
          {t?.preset === 'candyStripe' ? (
            <defs>
              <pattern id={stripeId} width={STRIPE} height={STRIPE} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                <rect width={STRIPE} height={STRIPE} fill={token(t.token2 ?? 'surface')} />
                <rect width={STRIPE / 2} height={STRIPE} fill={token(t.token)} />
              </pattern>
            </defs>
          ) : null}
          <path className="cc-outline__border" d={outlinePath(shape)} />
          {t ? (
            <path
              className="cc-outline__trim"
              data-trim={t.preset}
              d={outlinePath(t.preset === 'candyStripe' ? { ...shape, edge: 'straight' } : shape, t.offset)}
              stroke={t.preset === 'candyStripe' ? `url(#${stripeId})` : token(t.token)}
              strokeWidth={t.weight}
              strokeDasharray={DASH[t.preset].dash}
              strokeLinecap={DASH[t.preset].cap}
              opacity={t.opacity}
            />
          ) : null}
        </svg>
      ) : null}
    </span>
  );
}

/** The frame of a board box (`boxKey`) or a dialog (`dialogSize`) in the theme that applies here. */
export function OutlineFrame({ boxKey, dialogSize, theme }: { boxKey?: BoxKey; dialogSize?: OutlineDialogSize; theme?: ThemeKey }) {
  const def = useTheme(theme);
  const level = useDecoLevel(theme);
  const o = useOutline(theme);
  if (!o || (boxKey && !isFramedBox(boxKey))) return null;
  const corner = o.cornerAccent;
  const carries = corner && ((dialogSize && corner.dialogs.includes(dialogSize)) || (boxKey && corner.boxes.includes(boxKey)));
  return <OutlineLayers outline={o} dialog={dialogSize !== undefined} trim={boxKey !== undefined && o.trimOn.includes(boxKey)} accent={carries ? slotPicture(def, 'frame.cornerAccent', level) : null} />;
}

/**
 * The scrolling part of a framed dialog. The dialog itself keeps its overflow visible (its frame and corner
 * accent stand still around it), so the content scrolls in here, clipped to the same outline: a scrolled
 * line never shows in the wave or outside the round corners. Without a frame it is no box at all
 * (`display: contents`) and the dialog scrolls as always; it is there in every theme, so a theme change
 * never remounts an open dialog.
 */
export function DialogScroll({ children }: { children: ReactNode }) {
  const o = useOutline();
  const [ref, size] = useSize<HTMLDivElement>();
  return (
    <div ref={ref} className="cc-modal__scroll" style={o ? clipOf(o, size) : undefined}>
      {children}
    </div>
  );
}
