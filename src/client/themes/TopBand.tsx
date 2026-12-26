/**
 * The top bar's band picture (S56c, D-326; THM-8): at Full a picture theme's `topBand` stands in the widest
 * gap between the bar's texts and controls, faded at both ends, and nowhere when that gap is too narrow
 * (`bandGap`: the bar is then plain, as on a 1536 px display with the quote of the day). The bar's fill is
 * the `band` token (placement.css). Placed as a child of the bar; it measures the bar it sits in.
 */
import { useLayoutEffect, useRef, useState } from 'react';
import { BAND_FADE, bandGap } from '../../domain/themePlacement.ts';
import { slotPicture, useDecoLevel, useTheme } from './index.tsx';
import { contentElements, watchLayout } from './placement.ts';

type Zone = { left: number; width: number };

export function TopBand() {
  const def = useTheme();
  const on = slotPicture(def, 'topBand', useDecoLevel()) !== null;
  const ref = useRef<HTMLSpanElement>(null);
  const [zone, setZone] = useState<Zone | null>(null);
  useLayoutEffect(() => {
    const bar = ref.current?.parentElement;
    if (!on || !bar) return;
    const content = () => contentElements(bar);
    const measure = () => {
      const b = bar.getBoundingClientRect();
      const next = bandGap(
        b.width,
        content().map((el) => {
          const r = el.getBoundingClientRect();
          return { left: r.left - b.left, right: r.right - b.left };
        }),
      );
      const z = next && { left: Math.ceil(next.left), width: Math.floor(next.width) };
      setZone((old) => (old?.left === z?.left && old?.width === z?.width ? old : z));
    };
    measure();
    return watchLayout(bar, content, measure);
  }, [on]);
  if (!on) return null;
  return <span ref={ref} className="cc-top-band" aria-hidden="true" data-testid="top-band" hidden={!zone} style={zone ? { left: zone.left, width: zone.width, ['--cc-band-fade' as string]: `${BAND_FADE}px` } : undefined} />;
}
