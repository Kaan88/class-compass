/**
 * SPIKE: draws the engine's frame for the box or dialog it sits in (its parent element). It measures the
 * parent, computes the outline path once, and from that path sets the clip (a CSS variable the card uses),
 * draws the border and the inset trim as strokes, sets the shadow on the wrapper, and places the corner picture.
 */
import { useLayoutEffect, useRef, useState } from 'react';
import type { ThemePictures } from '../types.ts';
import { cornerPoint, DASH, outlinePath, type EdgePreset } from './outline.ts';

const CARD = ':scope > .cc-lesson-box__body > .cc-card, :scope > .cc-lesson-box__body > .cc-counter-panel > .cc-card';

export function OutlineFrame({ pics, boxKey, dialog }: { pics: ThemePictures; boxKey?: string; dialog: boolean }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const spec = pics.frame;
  const override = typeof localStorage !== 'undefined' ? (localStorage.getItem('cc.spike.edge') as EdgePreset | null) : null;
  const preset: EdgePreset = override === 'straight' || override === 'softWave' || override === 'deckled' ? override : spec.edge.preset;
  useLayoutEffect(() => {
    const parent = ref.current?.parentElement;
    if (!parent) return;
    if (!dialog && !parent.querySelector(CARD)) return;
    const measure = () => {
      const w = Math.round(parent.clientWidth);
      const h = Math.round(parent.clientHeight);
      if (w > 0 && h > 0) setSize((o) => (o && o.w === w && o.h === h ? o : { w, h }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(parent);
    return () => ro.disconnect();
  }, [dialog]);
  const clip = size ? outlinePath(size.w, size.h, spec.radius, 0, preset, spec.edge.amp) : null;
  useLayoutEffect(() => {
    const parent = ref.current?.parentElement;
    if (!parent || !clip) return;
    parent.style.setProperty('--cc-outline-clip', `path('${clip}')`);
    parent.style.setProperty('--cc-outline-shadow', `drop-shadow(${spec.shadow} var(--cc-shadow-color))`);
    parent.dataset.picOutline = '';
    return () => {
      parent.style.removeProperty('--cc-outline-clip');
      parent.style.removeProperty('--cc-outline-shadow');
      delete parent.dataset.picOutline;
    };
  }, [clip, spec.shadow]);
  if (!size || !clip) return <><span ref={ref} hidden /></>;
  const bw = spec.border.weight;
  const border = outlinePath(size.w, size.h, spec.radius, bw / 2, preset, spec.edge.amp);
  const trim = outlinePath(size.w, size.h, spec.radius, spec.trim.offset, preset, spec.edge.amp);
  const dash = DASH[spec.trim.preset];
  const corner = dialog || (boxKey !== undefined && spec.cornerOn.includes(boxKey));
  const size42 = Math.max(34, Math.min(48, spec.radius * 2));
  const cp = cornerPoint(size.w, spec.radius);
  return (
    <>
      <span ref={ref} hidden />
      <svg className="cc-frame cc-pic-outline" width={size.w} height={size.h} viewBox={`0 0 ${size.w} ${size.h}`} aria-hidden="true" focusable="false">
        <path d={border} fill="none" stroke={`var(--cc-${spec.border.token})`} strokeWidth={bw} />
        <path className="cc-pic-trimline" d={trim} fill="none" stroke={`var(--cc-${spec.trim.token})`} strokeOpacity={spec.trim.opacity} strokeWidth={spec.trim.weight} strokeDasharray={dash.dash} strokeLinecap={dash.cap} />
      </svg>
      {corner ? <img className="cc-frame cc-frame--under cc-pic-accent" src={pics.cornerSoft} alt="" aria-hidden="true" draggable={false} style={{ width: size42, height: size42, left: cp.x - size42 / 2, top: cp.y - size42 / 2 }} /> : null}
    </>
  );
}
