/** Ignores the second tap of a double tap, and a held key, on a confirmation that has just appeared (D-356). */
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent, type RefObject } from 'react';

/** How long a guarded confirmation ignores presses. */
export const PRESS_GUARD_MS = 700;

/**
 * Ignores presses while a confirmation is new: a tap or key that started in that time does nothing, wherever it lands and
 * whenever it ends, and a held Enter or Space never presses a button. The buttons stay enabled, so focus and the
 * keyboard order do not change; `settling` lets them look not ready meanwhile. Capture handlers of its own
 * element.
 */
export function usePressGuard(section: RefObject<HTMLElement | null>, guarded: boolean) {
  const readyAt = useRef(Infinity);
  const blocked = useRef(false);
  const tooSoon = (timeStamp: number) => {
    if (!guarded) return false;
    const now = performance.now();
    // Zero or a timestamp from a different clock (e.g. epoch milliseconds) cannot date the press.
    const pressedAt = timeStamp > 0 && timeStamp <= now ? timeStamp : now;
    return pressedAt < readyAt.current;
  };
  const [settling, setSettling] = useState(guarded);
  useLayoutEffect(() => {
    if (!guarded) return;
    // Start at DOM commit, not when rendering begins. Before commit the guard is closed.
    readyAt.current = performance.now() + PRESS_GUARD_MS;
    setSettling(true);
    const id = window.setTimeout(() => setSettling(false), PRESS_GUARD_MS);
    return () => {
      window.clearTimeout(id);
      readyAt.current = Infinity;
      blocked.current = false;
    };
  }, [guarded]);
  // A press that ends without a click here (let go elsewhere, or taken over by a scroll) is over: it must not
  // swallow the next one.
  useEffect(() => {
    const over = (e: Event) => {
      if (e.type === 'pointercancel' || !section.current?.contains(e.target as Node | null)) blocked.current = false;
    };
    window.addEventListener('pointerup', over, true);
    window.addEventListener('pointercancel', over, true);
    return () => {
      window.removeEventListener('pointerup', over, true);
      window.removeEventListener('pointercancel', over, true);
    };
  }, [section]);
  return {
    settling: guarded && settling,
    handlers: {
      onPointerDownCapture: (e: PointerEvent) => {
        // Only the main button makes a click: a right click has nothing to block.
        blocked.current = tooSoon(e.timeStamp) && !(e.button > 0);
        if (blocked.current) e.stopPropagation();
      },
      onClickCapture: (e: MouseEvent) => {
        // A keyboard or assistive click (detail 0) does not belong to an earlier pointer press.
        if ((e.detail > 0 && blocked.current) || tooSoon(e.timeStamp)) {
          e.preventDefault();
          e.stopPropagation();
        }
        blocked.current = false;
      },
      onKeyDownCapture: (e: KeyboardEvent) => {
        blocked.current = false;
        if (e.key !== 'Enter' && e.key !== ' ') return;
        if (e.target instanceof HTMLTextAreaElement || (e.target instanceof HTMLInputElement && e.target.type === 'text')) return;
        if (e.repeat || tooSoon(e.timeStamp)) {
          e.preventDefault();
          e.stopPropagation();
        }
      },
    },
  };
}
