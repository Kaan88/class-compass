/** Observe solid geometry without tying the visibility of the whole layer to an unrelated animation. */
import { SPRITE_CLEAR, type Rect } from '../../domain/themePlacement.ts';
import { AMBIENT_SOLIDS, MEASURE_THROTTLE_MS } from './placement.ts';

const DECORATION = '.cc-ambient, .cc-scene, .cc-outline, .cc-top-band, .cc-celebration__sprite, .cc-mascot';
const PAINT_ONLY = /^(?:offset|computedOffset|easing|composite|opacity|visibility|color|fill|stroke|filter|background\w*|boxShadow|textShadow|outline\w*|border\w*Color)$/u;
const MOVING_MS = 48;
// These React Aria interaction flags only paint, except a pressed button can translate 1 px.
// Ignore these mutations: focus/press fit the reserved clearance. Real geometry still has its own observers.
const BOUNDED_ATTRIBUTES = new Set(['data-hovered', 'data-pressed', 'data-focused', 'data-focus-visible']);
type Sweep = { left: number; right: number; up: number; down: number };

/** Board entry/exit motions translate their boxes. Reserve all possible positions, not just their last sample. */
function translation(frame: unknown, target: Element): { x: number; y: number } | null {
  if (frame === 'none' || frame === undefined) return { x: 0, y: 0 };
  if (typeof frame !== 'string') return null;
  const match = /^translate([XY]?)\((.*)\)$/u.exec(frame);
  if (match) {
    const parts = match[2]!.split(/,\s*|\s+/u);
    const length = (s: string | undefined, horizontal: boolean) => {
      if (s === undefined) return 0;
      const value = Number.parseFloat(s);
      if (s.endsWith('px') || value === 0) return value;
      if (s.endsWith('rem')) return value * parseFloat(getComputedStyle(document.documentElement).fontSize);
      if (s.endsWith('em')) return value * parseFloat(getComputedStyle(target).fontSize);
      if (s.endsWith('%')) return value * (horizontal ? target.clientWidth : target.clientHeight) / 100;
      return Number.NaN;
    };
    const x = match[1] === 'Y' ? 0 : length(parts[0], true);
    const y = length(parts[match[1] === 'Y' ? 0 : 1], false);
    return Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null;
  }
  if (typeof DOMMatrixReadOnly === 'undefined') return null;
  try {
    const m = new DOMMatrixReadOnly(frame);
    return m.is2D && m.a === 1 && m.b === 0 && m.c === 0 && m.d === 1 ? { x: m.e, y: m.f } : null;
  } catch { return null; }
}

function motionSweep(effect: KeyframeEffect, target: Element): Sweep | null {
  const frames = effect.getKeyframes();
  const current = translation(getComputedStyle(target).transform, target);
  if (!current || frames.some((f) => Object.keys(f).some((key) => key !== 'transform' && !PAINT_ONLY.test(key)))) return null;
  const offsets = frames.map((f) => translation(f.transform, target));
  if (offsets.some((p) => !p)) return null;
  const x = offsets.map((p) => p!.x - current.x), y = offsets.map((p) => p!.y - current.y);
  return { left: Math.min(0, ...x), right: Math.max(0, ...x), up: Math.min(0, ...y), down: Math.max(0, ...y) };
}

export interface AmbientGeometry {
  solids: Rect[];
  /** Scrollport and moving-solid reservations, in addition to the measured boxes. */
  guards: Rect[];
}

export function watchAmbientLayout(layer: HTMLElement, update: (geometry: AmbientGeometry) => void) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let last = -Infinity;
  let elements: Element[] = [];
  let moving: KeyframeEffect[] = [];
  const watched = new Set<Element>();

  const scope = layer.classList.contains('cc-ambient--contained') ? layer.parentElement : null;
  const follow = () => {
    // The preview clips to its parent and scrolls with it; outside controls cannot enter it.
    elements = [...(scope ?? document).querySelectorAll(AMBIENT_SOLIDS)].filter((el) => !el.contains(layer));
    if (!resize) return;
    const next = new Set([layer, document.body, ...elements]);
    for (const el of watched) if (!next.has(el)) { resize.unobserve(el); watched.delete(el); }
    for (const el of next) if (!watched.has(el)) { resize.observe(el); watched.add(el); }
  };
  const run = () => {
    clearTimeout(timer);
    timer = undefined;
    if (document.visibilityState === 'hidden') return;
    last = performance.now();
    moving = (document.getAnimations?.() ?? []).flatMap((a) => {
      const effect = a.effect as KeyframeEffect | null;
      const target = effect?.target;
      return (a.playState === 'running' || a.pending) && effect && target instanceof Element &&
        !target.closest(DECORATION) && !effect.pseudoElement && elements.some((el) => target.contains(el)) &&
        effect.getKeyframes().some((frame) => Object.keys(frame).some((prop) => !PAINT_ONLY.test(prop))) ? [effect] : [];
    });
    const sweeps = moving.map((effect) => ({ target: effect.target!, bounds: motionSweep(effect, effect.target!) }));
    const origin = layer.getBoundingClientRect();
    const rect = (el: Element): Rect => {
      const r = el.getBoundingClientRect();
      return { x: r.left - origin.left, y: r.top - origin.top, w: r.width, h: r.height };
    };
    const styleCache = new Map<Element, CSSStyleDeclaration>();
    const style = (el: Element) => {
      let s = styleCache.get(el);
      if (!s) { s = getComputedStyle(el); styleCache.set(el, s); }
      return s;
    };
    const solids: Rect[] = [], guards: Rect[] = [];
    const ports = new Set<Element>();
    const root = document.scrollingElement;
    const rootX = root ? Math.max(0, root.scrollWidth - root.clientWidth) : 0;
    const rootY = root ? Math.max(0, root.scrollHeight - root.clientHeight) : 0;
    for (const el of elements) {
      if (el.checkVisibility && !el.checkVisibility({ visibilityProperty: true })) continue;
      const r = rect(el);
      if (r.w <= 1 || r.h <= 1) continue;
      solids.push(r);
      let envelope = r;
      let fixed = false;
      let sticky = false;
      // Reserve positions that can be reached even by programmatic scroll between two samples.
      // A scrollport with only a few pixels of overflow does not make the whole board solid.
      for (let parent: Element | null = el; parent && parent !== root; parent = parent.parentElement) {
        if (parent === scope) { fixed = true; break; }
        const css = style(parent);
        if (css.position === 'fixed') { fixed = true; break; }
        sticky ||= css.position === 'sticky';
        if (parent === el) continue;
        const x = /auto|scroll|hidden/u.test(css.overflowX) ? Math.max(0, parent.scrollWidth - parent.clientWidth) : 0;
        const y = /auto|scroll|hidden/u.test(css.overflowY) ? Math.max(0, parent.scrollHeight - parent.clientHeight) : 0;
        if (!x && !y) continue;
        if (!sticky && x <= SPRITE_CLEAR && y <= SPRITE_CLEAR && css.direction !== 'rtl' &&
            !css.flexDirection.endsWith('-reverse') && !/vertical|sideways/u.test(css.writingMode)) {
          // Reserve the complete reachable extent along each scrollable axis, not a speed estimate.
          envelope = {
            x: envelope.x + (x ? parent.scrollLeft - x : 0),
            y: envelope.y + (y ? parent.scrollTop - y : 0), w: envelope.w + x, h: envelope.h + y,
          };
        } else {
          if (ports.has(parent)) { envelope = { x: 0, y: 0, w: 0, h: 0 }; fixed = true; break; }
          ports.add(parent);
          envelope = rect(parent);
        }
      }
      if (!fixed && root && (rootX || rootY)) {
        envelope = { x: sticky && rootX ? 0 : envelope.x + root.scrollLeft - rootX,
          y: sticky && rootY ? 0 : envelope.y + root.scrollTop - rootY,
          w: sticky && rootX ? layer.clientWidth : envelope.w + rootX,
          h: sticky && rootY ? layer.clientHeight : envelope.h + rootY };
      }
      if (envelope !== r && envelope.w > 0) guards.push(envelope);
      const motion = sweeps.filter((a) => a.target.contains(el));
      if (motion.length) {
        let sweep = { left: 0, right: 0, up: 0, down: 0 };
        for (const { bounds } of motion) {
          if (!bounds) {
            // An unsupported layout animation on a solid (not an icon or artwork) has unknown reach.
            // Fail closed only then. Replacements fade in normally once measurements are safe again.
            sweep = { left: -layer.clientWidth, right: layer.clientWidth, up: -layer.clientHeight, down: layer.clientHeight };
            break;
          }
          sweep.left += bounds.left;
          sweep.right += bounds.right;
          sweep.up += bounds.up;
          sweep.down += bounds.down;
        }
        const pad = SPRITE_CLEAR;
        guards.push({ x: r.x + sweep.left - pad, y: r.y + sweep.up - pad,
          w: r.w + sweep.right - sweep.left + 2 * pad, h: r.h + sweep.down - sweep.up + 2 * pad });
      }
    }
    update({ solids, guards });
    if (moving.length) timer = setTimeout(run, MOVING_MS);
  };
  const schedule = () => {
    if (timer === undefined && document.visibilityState !== 'hidden')
      timer = setTimeout(run, Math.max(0, last + MEASURE_THROTTLE_MS - performance.now()));
  };
  const refresh = () => { follow(); run(); };
  const resize = typeof ResizeObserver === 'function' ? new ResizeObserver(run) : undefined;
  const changed = new MutationObserver((changes) => {
    const relevant = changes.filter((m) => (!scope || scope.contains(m.target) || m.target.contains(scope)) && !layer.contains(m.target) &&
      !(m.target instanceof Element && m.target.closest(DECORATION)));
    // Clock/timer text alone cannot move boxes without changing a measured size. Observe the sizes,
    // not every tick; DOM insertions and attribute changes can move a box without changing its size.
    if (relevant.some((m) => m.type === 'childList' && [...m.addedNodes, ...m.removedNodes].some((n) => n instanceof Element))) refresh();
    else if (relevant.some((m) => m.type === 'attributes' && !BOUNDED_ATTRIBUTES.has(m.attributeName ?? ''))) refresh();
  });
  changed.observe(document.documentElement, { subtree: true, attributes: true, childList: true });
  const motion = ['animationstart', 'animationend', 'animationcancel', 'transitionrun', 'transitionend', 'transitioncancel'] as const;
  const motionChange = (event: Event) => {
    const target = event.target;
    if (!(target instanceof Element) || target.closest(DECORATION) || !elements.some((el) => target.contains(el))) return;
    if ('propertyName' in event && PAINT_ONLY.test((event as TransitionEvent).propertyName.replace(/-([a-z])/gu, (_, c: string) => c.toUpperCase()))) return;
    // The start can introduce a new reach before the next paint. An end can only release
    // the existing reservation; cancellation can snap, so treat it as a new start.
    if (event.type.endsWith('end')) schedule();
    else run();
  };
  for (const name of motion) document.addEventListener(name, motionChange, true);
  window.addEventListener('scroll', schedule, { capture: true, passive: true });
  window.addEventListener('resize', run);
  document.addEventListener('visibilitychange', run);
  document.fonts?.addEventListener('loadingdone', run);
  refresh();
  return () => {
    clearTimeout(timer);
    changed.disconnect();
    resize?.disconnect();
    for (const name of motion) document.removeEventListener(name, motionChange, true);
    window.removeEventListener('scroll', schedule, true);
    window.removeEventListener('resize', run);
    document.removeEventListener('visibilitychange', run);
    document.fonts?.removeEventListener('loadingdone', run);
  };
}
