/**
 * The measuring side of the placement engine (S56c, D-326; THM-8): where text and controls are on the
 * screen right now. The geometry is `domain/themePlacement.ts`; `TopBand`, `Celebration` and `Ambient` draw.
 */
import type { Rect } from '../../domain/themePlacement.ts';
import { drawsAt, SLOTS, type DecoLevel, type SpriteSlot } from '../../shared/themePackage/slots.ts';
import { isThemePictureUrl } from './css.ts';
import { SOLID_SELECTOR } from './solid.ts';
import type { ThemeDefinition } from './types.ts';

/** The celebration's own banner is text too, but never in its own way. */
const OWN = '.cc-celebration, .cc-celebration-preview';
export const AMBIENT_SOLIDS = SOLID_SELECTOR + ', .cc-celebration__message';

const visible = (el: Element) => typeof el.checkVisibility !== 'function' || el.checkVisibility({ visibilityProperty: true });

/**
 * The border boxes of every visible solid element, relative to the top left corner of `origin`. An element
 * around `origin` (a preview in a card or a dialog) is not in its way.
 */
export function solidRects(origin: Element, ambient = false): Rect[] {
  const o = origin.getBoundingClientRect();
  const out: Rect[] = [];
  for (const el of document.querySelectorAll(ambient ? AMBIENT_SOLIDS : SOLID_SELECTOR)) {
    if ((!ambient && el.closest(OWN)) || el.contains(origin)) continue;
    const r = el.getBoundingClientRect();
    // Screen-reader-only text (1 px) is not drawn.
    if (r.width > 1 && r.height > 1 && visible(el)) out.push({ x: r.left - o.left, y: r.top - o.top, w: r.width, h: r.height });
  }
  return out;
}

const CONTROL = 'button, a[href], input, select, textarea, [role="button"]';

/**
 * The elements of `root` that show text or are a control. The top bar's solid blocks grow into the free
 * space between them, so the band asks for the boxes of what is in them. A control counts whole; an icon
 * outside a control counts too. The theme's own band picture in the bar does not.
 */
export function contentElements(root: Element): Element[] {
  const out: Element[] = [];
  const walk = (el: Element) => {
    if (el.matches('.cc-top-band')) return;
    const ownText = [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && (n.textContent ?? '').trim() !== '');
    if (ownText || el.matches(CONTROL) || el instanceof SVGElement || el instanceof HTMLImageElement) out.push(el);
    else for (const c of el.children) walk(c);
  };
  for (const c of root.children) walk(c);
  return out;
}

/** The most a layout change waits before the page is measured again. */
export const MEASURE_THROTTLE_MS = 200;

/**
 * Calls `measure` when something under `root` changes size, comes or goes, or scrolls: at once after a quiet
 * time, at most once per `MEASURE_THROTTLE_MS`, and once more after the last change (a dialog that slides in
 * is then at rest). The caller has just measured when it starts this. `targets` names what to watch for size,
 * asked again after every change. Returns the stop function.
 */
export function watchLayout(root: Element, targets: () => Iterable<Element>, measure: () => void): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let last = performance.now();
  let changed = false;
  const watched = new Set<Element>();
  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => later()) : null;
  const follow = () => {
    if (!ro) return;
    const now = new Set<Element>([root, ...targets()]);
    for (const el of watched) if (!now.has(el)) ro.unobserve(el);
    for (const el of now) if (!watched.has(el)) ro.observe(el);
    watched.clear();
    for (const el of now) watched.add(el);
  };
  const wait = () => {
    timer = setTimeout(run, Math.max(0, last + MEASURE_THROTTLE_MS - performance.now()));
  };
  const run = () => {
    const again = changed;
    changed = false;
    timer = undefined;
    last = performance.now();
    follow();
    measure();
    if (again) wait();
  };
  const later = () => {
    changed = true;
    if (timer === undefined) wait();
  };
  const mo = typeof MutationObserver === 'function' ? new MutationObserver(later) : null;
  follow();
  mo?.observe(root, { childList: true, subtree: true });
  window.addEventListener('resize', later);
  window.addEventListener('scroll', later, { capture: true, passive: true });
  return () => {
    clearTimeout(timer);
    ro?.disconnect();
    mo?.disconnect();
    window.removeEventListener('resize', later);
    window.removeEventListener('scroll', later, { capture: true });
  };
}

/** The trusted pictures of a sprite slot that the level draws ([] when the slot is empty: plain, D-320). */
export function slotSprites(def: ThemeDefinition, slot: SpriteSlot, level: DecoLevel): readonly string[] {
  if (!drawsAt(SLOTS[slot].level, level)) return [];
  return (def.pictures[slot] ?? []).filter((url) => isThemePictureUrl(def, url)).slice(0, SLOTS[slot].count);
}
