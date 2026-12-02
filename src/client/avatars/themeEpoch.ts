/**
 * "The theme changed" signal for avatars (S53, D-309): a counter that goes up when a `data-theme` attribute
 * changes anywhere on the page or a style element in the head changes (a theme package arrives or is edited),
 * so every drawn avatar re-reads the `--cc-avatar-*` colours. Needs no theme code: avatars are drawn on
 * the student page, the hall board and previews, which all have their own theme providers.
 */
import { useSyncExternalStore } from 'react';

let epoch = 0;
let observer: MutationObserver | null = null;
let scheduled = false;
const listeners = new Set<() => void>();

function bump(): void {
  if (scheduled) return;
  scheduled = true;
  const fire = () => {
    scheduled = false;
    epoch++;
    for (const l of listeners) l();
  };
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(fire);
  else setTimeout(fire, 0);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (!observer && typeof MutationObserver !== 'undefined') {
    observer = new MutationObserver(bump);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'], subtree: true });
    observer.observe(document.head, { childList: true, characterData: true, subtree: true });
  }
  return () => {
    listeners.delete(listener);
    if (!listeners.size) {
      observer?.disconnect();
      observer = null;
    }
  };
}

export const useThemeEpoch = (): number =>
  useSyncExternalStore(
    subscribe,
    () => epoch,
    () => 0,
  );
