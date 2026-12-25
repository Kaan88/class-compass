/** Ignores the second tap of a double tap, and a held key, on what has just appeared (D-356). */
import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent, type RefObject } from 'react';

/**
 * How long something new under the finger ignores presses (D-356): the parts of End Lesson, a question that deletes.
 * The second tap of a double tap on "Finish the class part" would otherwise land on a button of the cover that moved
 * under the finger, and Finish later cannot be undone.
 */
export const PRESS_GUARD_MS = 700;

/**
 * Ignores presses while a part (or a question) is new: a tap or key that started in that time does nothing, wherever it lands and
 * whenever it ends, and a held Enter or Space never presses a button. The buttons stay enabled, so focus and the
 * keyboard order do not change; `settling` lets them look not ready meanwhile. Capture handlers of its own
 * element.
 */
export function usePressGuard(section: RefObject<HTMLElement | null>, startsNew: boolean, noteInput: () => void) {
  const shownAt = useRef(startsNew ? performance.now() : -Infinity);
  const blocked = useRef(false);
  const tooSoon = () => performance.now() - shownAt.current < PRESS_GUARD_MS;
  /** Which new part this is, and the last one that has settled. */
  const [shown, setShown] = useState(startsNew ? 1 : 0);
  const [settled, setSettled] = useState(0);
  useEffect(() => {
    if (shown === 0) return;
    const id = window.setTimeout(() => setSettled(shown), PRESS_GUARD_MS);
    return () => window.clearTimeout(id);
  }, [shown]);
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
    settling: shown !== settled,
    restart: () => {
      shownAt.current = performance.now();
      setShown((n) => n + 1);
    },
    handlers: {
      onPointerDownCapture: (e: PointerEvent) => {
        noteInput();
        // Only the main button makes a click: a right click has nothing to block.
        blocked.current = tooSoon() && !(e.button > 0);
        if (blocked.current) e.stopPropagation();
      },
      onClickCapture: (e: MouseEvent) => {
        if (blocked.current || tooSoon()) {
          e.preventDefault();
          e.stopPropagation();
        }
        blocked.current = false;
      },
      onKeyDownCapture: (e: KeyboardEvent) => {
        noteInput();
        blocked.current = false;
        if (e.key !== 'Enter' && e.key !== ' ') return;
        if (e.target instanceof HTMLTextAreaElement || (e.target instanceof HTMLInputElement && e.target.type === 'text')) return;
        if (e.repeat || tooSoon()) {
          e.preventDefault();
          e.stopPropagation();
        }
      },
    },
  };
}
