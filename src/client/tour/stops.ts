/**
 * The guided tour's stops (D-359): what a stop is, and how its control is found on the page.
 *
 * A stop points at a real control that carries `data-tour="<key>"`. A control that is missing, hidden or
 * inert (its module is off, a folded menu, other rights) leaves its stop out, so the tour never points at
 * nothing. A stop's title is the control's own label (the same message key), so the two cannot drift.
 */
import type { MessageKey } from '../../shared/i18n/index.ts';

export interface TourStop {
  /** The `data-tour` marker on the control. */
  key: string;
  /** Lower first. */
  order: number;
  /** The control's own label. */
  title: MessageKey;
  /** One or two plain sentences. */
  text: MessageKey;
}

export const byStopOrder = (stops: readonly TourStop[]): TourStop[] => [...stops].sort((a, b) => a.order - b.order);

function shown(el: HTMLElement): boolean {
  if (el.closest('[inert], [aria-hidden="true"]')) return false;
  if (typeof el.checkVisibility === 'function' && !el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) return false;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0;
}

/** The visible control of a stop, or null. */
export const tourTarget = (key: string): HTMLElement | null => [...document.querySelectorAll<HTMLElement>(`[data-tour="${key}"]`)].find(shown) ?? null;

export const availableStops = (stops: readonly TourStop[]): TourStop[] => stops.filter((s) => tourTarget(s.key) !== null);

/** A dialog of the app is open: the tour neither starts nor stays over it. */
export const dialogOpen = () => document.querySelector('.cc-modal-overlay') !== null;
