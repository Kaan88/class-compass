/**
 * SPIKE: draws the engine's frame for the box or dialog it sits in (its parent element). It measures the
 * parent, computes the outline path once, and from that path sets the clip (a CSS variable the card uses),
 * draws the border and the inset trim as strokes, sets the shadow on the wrapper, and places the corner picture.
 * Dialogs keep their own rounded border and shadow: the engine only adds the (straight) trim inside them.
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
  const preset: EdgePreset = dialog ? 'straight' : override === 'straight' || override === 'softWave' || override === 'deckled' ? override : spec.edge.preset;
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
    if (!parent || !clip || dialog) return;
    parent.style.setProperty('--cc-outline-clip', `path('${clip}')`);
    parent.style.setProperty('--cc-outline-shadow', `drop-shadow(${spec.shadow} var(--cc-shadow-color))`);
    parent.dataset.picOutline = '';
    return () => {
      parent.style.removeProperty('--cc-outline-clip');
      parent.style.removeProperty('--cc-outline-shadow');
      delete parent.dataset.picOutline;
    };
  }, [clip, spec.shadow, dialog]);
  if (!size || !clip) return <><span ref={ref} hidden /></>;
  const bw = spec.border.weight;
  const border = outlinePath(size.w, size.h, spec.radius, bw / 2, preset, spec.edge.amp);
  const showTrim = spec.trim.preset !== 'none' && (dialog || !spec.trimOn || (boxKey !== undefined && spec.trimOn.includes(boxKey)));
  const trim = outlinePath(size.w, size.h, spec.radius, spec.trim.offset, preset, spec.edge.amp);
  const dash = DASH[spec.trim.preset];
  const corner = !dialog && boxKey !== undefined && spec.cornerOn.includes(boxKey);
  const side = spec.cornerSide ?? 'right';
  const sz = Math.max(40, Math.min(56, spec.radius * 2.6));
  const cp = cornerPoint(size.w, spec.radius, side);
  const svg = (
    <svg className="cc-frame cc-pic-outline" width={size.w} height={size.h} viewBox={`0 0 ${size.w} ${size.h}`} aria-hidden="true" focusable="false">
      {dialog ? null : <path d={border} fill="none" stroke={`var(--cc-${spec.border.token})`} strokeWidth={bw} />}
      {showTrim ? <path className="cc-pic-trimline" d={trim} fill="none" stroke={`var(--cc-${spec.trim.token})`} strokeOpacity={spec.trim.opacity} strokeWidth={spec.trim.weight} strokeDasharray={dash.dash} strokeLinecap={dash.cap} /> : null}
    </svg>
  );
  return (
    <>
      <span ref={ref} hidden />
      {dialog ? <span className="cc-pic-sticky">{svg}</span> : svg}
      {corner ? <img className="cc-frame cc-frame--under cc-pic-accent" src={pics.cornerSoft} alt="" aria-hidden="true" draggable={false} style={{ width: sz, height: sz, left: cp.x - sz / 2, top: cp.y - sz / 2, transform: side === 'left' ? 'scaleX(-1)' : undefined }} /> : null}
    </>
  );
}

/**
 * The top band: the bar keeps a plain themed colour; the band's picture is placed only in the largest free
 * gap between the bar's contents (class name, quote, date and clock, buttons), scaled to fit it. If no gap is big
 * enough there is no picture at all, so nothing decorative is ever under text or a control.
 */
export function PictureBand({ pics }: { pics: ThemePictures }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [zone, setZone] = useState<{ left: number; width: number; height: number; top: number } | null>(null);
  useLayoutEffect(() => {
    const bar = ref.current?.parentElement;
    if (!bar) return;
    const measure = () => {
      const br = bar.getBoundingClientRect();
      const iv: Array<[number, number]> = [];
      for (const child of Array.from(bar.children)) {
        if (child === ref.current) continue;
        const rg = document.createRange();
        rg.selectNodeContents(child);
        for (const r of Array.from(rg.getClientRects())) if (r.width > 0 && r.height > 0) iv.push([r.left - br.left - 14, r.right - br.left + 14]);
      }
      iv.sort((a, b) => a[0] - b[0]);
      const merged: Array<[number, number]> = [];
      for (const [a, b] of iv) {
        const last = merged[merged.length - 1];
        if (last && a <= last[1]) last[1] = Math.max(last[1], b);
        else merged.push([a, b]);
      }
      const gaps: Array<[number, number]> = [];
      let at = 0;
      for (const [a, b] of merged) {
        if (a > at) gaps.push([at, a]);
        at = Math.max(at, b);
      }
      if (br.width > at) gaps.push([at, br.width]);
      gaps.sort((x, y) => y[1] - y[0] - (x[1] - x[0]));
      const g = gaps[0];
      // Round 4: a free zone narrower than 240 px gets no art at all; the art fades in and out inside the zone (48 px each side).
      if (!g || g[1] - g[0] < 240) setZone(null);
      else setZone({ left: Math.round(g[0]), width: Math.round(g[1] - g[0]), height: Math.round(br.height), top: 0 });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(bar);
    for (const c of Array.from(bar.children)) ro.observe(c);
    return () => ro.disconnect();
  }, []);
  return (
    <>
      <span ref={ref} hidden />
      {zone ? <span className="cc-frame cc-frame--under cc-pic-band" aria-hidden="true" style={{ left: zone.left, top: zone.top, width: zone.width, height: zone.height, backgroundImage: `url(${pics.band})` }} /> : null}
    </>
  );
}
