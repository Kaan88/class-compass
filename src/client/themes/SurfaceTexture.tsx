/**
 * The surface texture of a picture theme (S56d, D-328; THM-7): at Full the cards and student cards of the
 * classroom screen show the theme's near-white tile under their surface colour. This component only marks
 * `<html data-texture>` while the slot draws; `styles/themes/surfaces.css` then sets `--cc-surface-fill`,
 * the one background those cards read. The root layout mounts it on the classroom screen only: the student
 * page's picture budget (D-320) has no texture, and tables and forms stay plain.
 */
import { useEffect } from 'react';
import { slotPicture, useDecoLevel, useTheme } from './index.tsx';

export function SurfaceTexture() {
  const def = useTheme();
  const level = useDecoLevel();
  const on = slotPicture(def, 'texture', level) !== null;
  useEffect(() => {
    if (!on) return;
    const html = document.documentElement;
    html.dataset.texture = '';
    return () => void delete html.dataset.texture;
  }, [on]);
  return null;
}
