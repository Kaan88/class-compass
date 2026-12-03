/**
 * Avatar renderer (S53, D-309): draws a composition plan (`compose.ts`) on a canvas.
 *
 * - The layers are 512 px WebP files (hashed by Vite, `layers/`), fetched and decoded once each when first
 *   needed and kept for the session. This module, the manifest and the file list are one lazy chunk: the
 *   student page loads it after its first render, so its size budget does not count it (D-151).
 * - A grey layer is tinted by multiplying its pixels with the theme colour (`--cc-avatar-*`, read from the
 *   element the avatar is drawn in, so every theme and package restyles every avatar). The layer is first
 *   drawn at the target size on a scratch canvas, then only the pixels of its own box are multiplied: the
 *   work is proportional to the size shown (a 48 px card costs a few thousand pixels per layer).
 * - Finished avatars are cached by (state, theme colours, pixel size, view) in an LRU bounded by pixels, and
 *   identical requests share one job; drawing is queued and time-sliced (a slice runs jobs for about 8 ms; one job is a whole avatar) so thirty
 *   avatars on the classroom board never block the main thread for long.
 */
import { MANIFEST_PALETTE, faceView, filesOf, FULL_VIEW, paletteSignature, planOf, stateOf, type AvatarPalette, type Op, type Plan, type State, type View } from './compose.ts';
import { type AvatarColour, type AvatarSpecValue, type HairColour } from '../../shared/avatars.ts';

const URLS = import.meta.glob<string>('./layers/*.webp', { eager: true, query: '?url', import: 'default' });
const urlOf = (f: string): string | undefined => URLS[`./layers/${f}.webp`];

// ---------------------------------------------------------------- the theme's colours
let probe: CanvasRenderingContext2D | null = null;
/** `#RRGGBB` from any CSS colour the browser understands (a theme token is normally `#rrggbb`). */
function toHex(value: string): string | null {
  const v = value.trim();
  if (/^#[0-9a-f]{6}([0-9a-f]{2})?$/iu.test(v)) return v.slice(0, 7).toUpperCase();
  if (/^#[0-9a-f]{3}$/iu.test(v)) return ('#' + [...v.slice(1)].map((c) => c + c).join('')).toUpperCase();
  if (!v) return null;
  probe ??= document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  if (!probe) return null;
  probe.clearRect(0, 0, 1, 1);
  probe.fillStyle = 'black';
  probe.fillStyle = v;
  probe.fillRect(0, 0, 1, 1);
  const d = probe.getImageData(0, 0, 1, 1).data;
  return '#' + [d[0]!, d[1]!, d[2]!].map((n) => n.toString(16).padStart(2, '0')).join('').toUpperCase();
}

/** The active theme's avatar colours as seen by `el` (tokens inherit down the tree). Missing tokens fall back to the default theme. */
export function paletteOf(el: Element): AvatarPalette {
  const cs = getComputedStyle(el);
  const read = (name: string, fallback: string) => toHex(cs.getPropertyValue(`--cc-avatar-${name}`)) ?? fallback;
  return {
    colour: (c: AvatarColour) => read(c, MANIFEST_PALETTE.colour(c)),
    skin: (tone) => read(`skin-${tone}`, MANIFEST_PALETTE.skin(tone)),
    hair: (h: HairColour) => read(`hair-${h}`, MANIFEST_PALETTE.hair(h)),
    white: read('white', MANIFEST_PALETTE.white),
  };
}

// ---------------------------------------------------------------- pictures
type Picture = HTMLImageElement;
const pictures = new Map<string, Promise<Picture | null>>();
function loadPicture(f: string): Promise<Picture | null> {
  let p = pictures.get(f);
  if (!p) {
    const url = urlOf(f);
    if (!url) return Promise.resolve(null);
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    p = img
      .decode()
      .then(() => img)
      .catch(() => {
        pictures.delete(f); // offline or a hiccup: the next draw tries again
        return null;
      });
    pictures.set(f, p);
  }
  return p;
}

// ---------------------------------------------------------------- drawing
const canvasOf = (px: number, readback = false) => {
  const c = document.createElement('canvas');
  c.width = c.height = px;
  const ctx = c.getContext('2d', readback ? { willReadFrequently: true } : undefined);
  // Null happens under canvas memory pressure (iOS): the job fails (resolves null) instead of throwing on.
  if (!ctx) throw new Error('canvas context unavailable');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  return { c, ctx };
};

/** One scratch canvas for tinting, reused by every draw (a draw only touches the box it clears again), grown when a larger size is asked. */
let scratchCanvas: ReturnType<typeof canvasOf> | null = null;
function scratchFor(px: number): ReturnType<typeof canvasOf> {
  if (!scratchCanvas || scratchCanvas.c.width < px) {
    scratchCanvas = null; // let the old one go before asking for a bigger one
    scratchCanvas = canvasOf(px, true);
  }
  return scratchCanvas;
}

/** Sets `ctx` so a point of the 1024 canvas lands where the op puts it. */
function place(ctx: CanvasRenderingContext2D, op: Op, view: View, k: number): void {
  ctx.setTransform(k, 0, 0, k, -view.x * k, -view.y * k);
  ctx.translate(op.target[0], op.target[1]);
  ctx.rotate((op.angle * Math.PI) / 180);
  ctx.scale(op.sx, op.sy);
  ctx.translate(-op.source[0], -op.source[1]);
}

/** The part of a tile (512 px picture, drawn at 2x on the 1024 canvas) an op draws: the whole, or one half for creature eyes. */
function slice(op: Op, img: Picture): { sx: number; sw: number; dx: number } | null {
  const mid = 512;
  let sx = 0;
  let sw = img.naturalWidth;
  if (op.side === 'left') sw = Math.min(sw, Math.max(0, (mid - op.x) / 2));
  if (op.side === 'right') {
    sx = Math.min(sw, Math.max(0, (mid - op.x) / 2));
    sw -= sx;
  }
  return sw > 0 ? { sx, sw, dx: op.x + sx * 2 } : null;
}

/** Pixel box (clamped) a placed tile can touch, padded by one pixel. */
function boxOf(op: Op, img: Picture, s: { sw: number; dx: number }, view: View, k: number, px: number): { x: number; y: number; w: number; h: number } | null {
  const cos = Math.cos((op.angle * Math.PI) / 180);
  const sin = Math.sin((op.angle * Math.PI) / 180);
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity;
  for (const cx of [s.dx, s.dx + s.sw * 2])
    for (const cy of [op.y, op.y + img.naturalHeight * 2]) {
      const dx = (cx - op.source[0]) * op.sx;
      const dy = (cy - op.source[1]) * op.sy;
      const x = (op.target[0] + cos * dx - sin * dy - view.x) * k;
      const y = (op.target[1] + sin * dx + cos * dy - view.y) * k;
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
    }
  const x = Math.max(0, Math.floor(x0) - 1);
  const y = Math.max(0, Math.floor(y0) - 1);
  const w = Math.min(px, Math.ceil(x1) + 1) - x;
  const h = Math.min(px, Math.ceil(y1) + 1) - y;
  return w > 0 && h > 0 ? { x, y, w, h } : null;
}

/** Draws a plan at `px` x `px` (the whole avatar in a circle, or a face close-up as a square). */
export function drawPlan(plan: Plan, images: ReadonlyMap<string, Picture>, px: number, view: View): HTMLCanvasElement {
  const { c: out, ctx } = canvasOf(px);
  const k = px / view.side;
  ctx.fillStyle = plan.bg;
  ctx.fillRect(0, 0, px, px);
  const veil = () => {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = plan.veil!.opacity;
    ctx.fillStyle = plan.veil!.color;
    ctx.fillRect(0, 0, px, px);
    ctx.globalAlpha = 1;
  };
  plan.ops.forEach((op, i) => {
    if (i === plan.veilBefore) veil();
    const img = images.get(op.f);
    const s = img ? slice(op, img) : null;
    if (!img || !s) return;
    const dw = s.sw * 2;
    const dh = img.naturalHeight * 2;
    if (!op.tint) {
      place(ctx, op, view, k);
      ctx.globalAlpha = op.opacity;
      ctx.drawImage(img, s.sx, 0, s.sw, img.naturalHeight, s.dx, op.y, dw, dh);
      ctx.globalAlpha = 1;
      return;
    }
    const box = boxOf(op, img, s, view, k, px);
    if (!box) return;
    const scratch = scratchFor(px);
    const sc = scratch.ctx;
    sc.setTransform(1, 0, 0, 1, 0, 0);
    sc.clearRect(box.x, box.y, box.w, box.h);
    place(sc, op, view, k);
    sc.drawImage(img, s.sx, 0, s.sw, img.naturalHeight, s.dx, op.y, dw, dh);
    sc.setTransform(1, 0, 0, 1, 0, 0);
    // Multiply the colour channels (alpha untouched): v * tint / 255, rounded to the nearest.
    const data = sc.getImageData(box.x, box.y, box.w, box.h);
    const px4 = data.data;
    const r = parseInt(op.tint.slice(1, 3), 16);
    const g = parseInt(op.tint.slice(3, 5), 16);
    const b = parseInt(op.tint.slice(5, 7), 16);
    for (let j = 0; j < px4.length; j += 4) {
      if (px4[j + 3] === 0) continue;
      px4[j] = Math.round((px4[j]! * r) / 255);
      px4[j + 1] = Math.round((px4[j + 1]! * g) / 255);
      px4[j + 2] = Math.round((px4[j + 2]! * b) / 255);
    }
    sc.putImageData(data, box.x, box.y);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = op.opacity;
    ctx.drawImage(scratch.c, box.x, box.y, box.w, box.h, box.x, box.y, box.w, box.h);
    ctx.globalAlpha = 1;
    sc.clearRect(box.x, box.y, box.w, box.h);
  });
  if (plan.veilBefore >= plan.ops.length && plan.veil) veil();
  if (view === FULL_VIEW) {
    // The picture is a circle (the manifest's crop): the corners are transparent.
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'destination-in';
    ctx.beginPath();
    ctx.arc(px / 2, px / 2, px / 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalCompositeOperation = 'source-over';
  }
  return out;
}

// ---------------------------------------------------------------- queue and cache
const queue: Array<() => void> = [];
let pumping = false;
function enqueue(job: () => void): void {
  queue.push(job);
  if (pumping) return;
  pumping = true;
  const slice = () => {
    const t0 = performance.now();
    try {
      while (queue.length && performance.now() - t0 < 8) {
        try {
          queue.shift()!();
        } catch {
          // a job that throws must not stop the others (a job settles itself, see renderState)
        }
      }
    } finally {
      if (queue.length) setTimeout(slice, 0);
      else pumping = false;
    }
  };
  setTimeout(slice, 0);
}

/** Pixels of finished avatars kept: 24 million (about 96 MB), a third of that on a touch device or one with 4 GB or less. */
export const pixelBudgetFor = (coarsePointer: boolean, memoryGb: number | undefined): number => (coarsePointer || (memoryGb !== undefined && memoryGb <= 4) ? 8_000_000 : 24_000_000);
const PIXEL_BUDGET = pixelBudgetFor(
  typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches,
  typeof navigator === 'undefined' ? undefined : (navigator as Navigator & { deviceMemory?: number }).deviceMemory,
);
const cache = new Map<string, HTMLCanvasElement>();
let cachedPixels = 0;
function remember(key: string, c: HTMLCanvasElement): void {
  cache.set(key, c);
  cachedPixels += c.width * c.height;
  for (const [old, oc] of cache) {
    if (cachedPixels <= PIXEL_BUDGET || old === key) break;
    cache.delete(old);
    cachedPixels -= oc.width * oc.height;
  }
}
/** A drawing in progress. `refs` counts the callers that still want it: a caller with a signal lets go when it aborts, one without never does. */
type Job = { promise: Promise<HTMLCanvasElement | null>; refs: number };
const jobs = new Map<string, Job>();

/**
 * A finished avatar canvas (cached), or null when a picture could not be loaded, the canvas could not be made, or
 * every caller gave up. Abort `signal` when the component no longer shows this avatar: a job nobody wants is
 * skipped, so stale previews never delay the current ones.
 */
export const renderAvatar = (spec: AvatarSpecValue, palette: AvatarPalette, px: number, zoom: boolean, signal?: AbortSignal): Promise<HTMLCanvasElement | null> =>
  renderState(stateOf(spec), palette, px, zoom, signal);

/** The same for the manifest's own options (the fixture check draws specs a person cannot make in the creator). */
export function renderState(state: State, palette: AvatarPalette, px: number, zoom: boolean, signal?: AbortSignal): Promise<HTMLCanvasElement | null> {
  if (signal?.aborted) return Promise.resolve(null);
  const key = `${JSON.stringify(state)}|${paletteSignature(state, palette)}|${px}|${zoom ? 'f' : 'a'}`;
  const hit = cache.get(key);
  if (hit) {
    cache.delete(key); // most recently used goes last
    cache.set(key, hit);
    return Promise.resolve(hit);
  }
  let job = jobs.get(key);
  if (!job) {
    const plan = planOf(state, palette);
    const view = zoom ? faceView(state) : FULL_VIEW;
    const files = filesOf(plan);
    const mine: Job = { promise: Promise.resolve(null), refs: 0 };
    mine.promise = Promise.all(files.map(loadPicture)).then(
      (loaded) =>
        new Promise<HTMLCanvasElement | null>((resolve) => {
          if (mine.refs <= 0 || loaded.some((p) => p === null)) return resolve(null);
          const images = new Map(files.map((f, i) => [f, loaded[i]!]));
          enqueue(() => {
            if (mine.refs <= 0) return resolve(null); // nobody wants it any more
            try {
              const c = drawPlan(plan, images, px, view);
              remember(key, c);
              resolve(c);
            } catch {
              resolve(null);
            }
          });
        }),
    );
    job = mine;
    jobs.set(key, mine);
    void mine.promise.finally(() => {
      if (jobs.get(key) === mine) jobs.delete(key);
    });
  }
  job.refs++;
  if (signal) {
    const held = job;
    signal.addEventListener('abort', () => void held.refs--, { once: true });
  }
  return job.promise;
}
