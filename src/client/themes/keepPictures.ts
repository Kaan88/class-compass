/**
 * Keeps the pictures of the theme in use for offline (S56e, D-329). The staff app only: the student page
 * and the hall board have no picture cache.
 *
 * The app's worker installs with each theme's critical pictures and caches the others when they pass through
 * it. That alone misses some: on a first visit there is no worker yet, a pose may not have been drawn, and a
 * new worker keeps from the old build's cache only what it could copy. So whenever a worker controls the page
 * (now, and again when another one takes over) the pictures the theme draws are fetched through it, and once
 * more when the connection comes back. What it already has costs no network. `fetch()`, not `new Image()`: the
 * browser may answer an image it already shows from memory, without asking the worker.
 */
import { useEffect } from 'react';
import { drawsAt, SINGLE_PICTURE_SLOTS, SLOTS, SPRITE_SLOTS, type DecoLevel, type PictureSlot } from '../../shared/themePackage/slots.ts';
import { useDisplay } from '../lib/display.ts';
import { whenIdle } from '../lib/whenIdle.ts';
import { isTrustedPictureUrl } from './css.ts';
import { slotPicture, useDecoLevel, useTheme } from './index.tsx';
import type { ThemeDefinition } from './types.ts';

/** Slots the staff app draws outside the classroom screen too. */
const onEveryPage = (slot: PictureSlot) => slot.startsWith('mascot.') || slot.startsWith('illustration.');

/**
 * The built files (`/assets/…`, the only ones the worker stores) a picture theme draws at `level`: all but the
 * student page's strip on the classroom screen, the mascot and illustrations elsewhere. Empty for a v1 theme.
 */
export function drawnPictures(def: ThemeDefinition, level: DecoLevel, classScreen: boolean): string[] {
  if (!def.pictures) return [];
  const here = (slot: PictureSlot) => slot !== 'scene.strip' && (classScreen || onEveryPage(slot));
  const urls = [
    ...SINGLE_PICTURE_SLOTS.filter(here).map((slot) => slotPicture(def, slot, level)),
    ...SPRITE_SLOTS.filter((slot) => here(slot) && drawsAt(SLOTS[slot].level, level)).flatMap((slot) => def.pictures?.[slot] ?? []),
  ];
  return [...new Set(urls.filter((u): u is string => u !== null && u.startsWith('/assets/') && isTrustedPictureUrl(u)))];
}

export function useKeepPictures(): void {
  const def = useTheme();
  const level = useDecoLevel();
  const { classScreen } = useDisplay();
  // The URLs as one string, not an array (built on every render).
  const key = drawnPictures(def, level, classScreen).join(' ');
  useEffect(() => {
    if (!key || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    const sw = navigator.serviceWorker;
    let run = 0;
    let cancel = () => {};
    const fetchAll = async (mine: number, signal: AbortSignal) => {
      for (const url of key.split(' ')) {
        if (mine !== run) return;
        try {
          // Read to the end: the worker stores a copy of the same stream.
          await (await fetch(url, { signal })).arrayBuffer();
        } catch {
          // Offline or refused: asked for again when the connection is back, or cached when it is shown.
        }
      }
    };
    const keep = () => {
      cancel();
      const mine = ++run;
      if (!sw.controller) return;
      // The run before is stopped, the download under way too: a connection that comes and goes never adds up.
      const stop = new AbortController();
      const cancelIdle = whenIdle(() => void fetchAll(mine, stop.signal));
      cancel = () => {
        cancelIdle();
        stop.abort();
      };
    };
    keep();
    sw.addEventListener('controllerchange', keep);
    window.addEventListener('online', keep);
    return () => {
      sw.removeEventListener('controllerchange', keep);
      window.removeEventListener('online', keep);
      cancel();
      run += 1;
    };
  }, [key]);
}
