// @vitest-environment jsdom
/**
 * The avatar renderer's job queue (S53 review M1, M4): a job that throws (no canvas context, as on a phone under
 * memory pressure) must not stop later drawings, a job nobody wants is skipped, a shared job survives one caller
 * leaving, and the cache budget is smaller on small devices. jsdom has no canvas: a recording stand-in is used.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MANIFEST_PALETTE, stateOf } from '../../src/client/avatars/compose.ts';
import { generatedAvatar } from '../../src/shared/avatars.ts';

let contextless = false;
const made: number[] = []; // widths of the canvases asked for

function fakeContext() {
  const store: Record<string | symbol, unknown> = {};
  return new Proxy(store, {
    get: (t, k) => (k in t ? t[k] : k === 'getImageData' ? (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }) : () => undefined),
    set: (t, k, v) => ((t[k] = v), true),
  });
}

let realCreate: typeof document.createElement;
beforeEach(() => {
  contextless = false;
  made.length = 0;
  vi.resetModules();
  realCreate = document.createElement.bind(document);
  vi.spyOn(document, 'createElement').mockImplementation(((tag: string, o?: ElementCreationOptions) => {
    if (tag !== 'canvas') return realCreate(tag, o);
    const c = { width: 0, height: 0, getContext: () => (contextless ? null : fakeContext()) };
    made.push(0);
    Object.defineProperty(c, 'width', {
      get: () => (c as unknown as { w: number }).w ?? 0,
      set: (v: number) => {
        (c as unknown as { w: number }).w = v;
        made[made.length - 1] = v;
      },
    });
    return c as unknown as HTMLCanvasElement;
  }) as typeof document.createElement);
  vi.stubGlobal(
    'Image',
    class {
      decoding = '';
      naturalWidth = 64;
      naturalHeight = 64;
      src = '';
      decode() {
        return Promise.resolve();
      }
    },
  );
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const stateFor = (id: string) => stateOf(generatedAvatar(id));
const load = () => import('../../src/client/avatars/render.ts');
const tick = () => new Promise((r) => setTimeout(r, 30));

describe('avatar render queue (S53 review M1, M4)', () => {
  it('a job that cannot get a canvas context resolves null and the next one still draws', async () => {
    const r = await load();
    contextless = true;
    expect(await r.renderState(stateFor('a'), MANIFEST_PALETTE, 48, false)).toBeNull();
    contextless = false;
    const next = await r.renderState(stateFor('b'), MANIFEST_PALETTE, 48, false);
    expect(next).not.toBeNull();
  });

  it('a job whose callers all aborted is skipped; the next one is drawn', async () => {
    const r = await load();
    const ctl = new AbortController();
    const stale = r.renderState(stateFor('stale'), MANIFEST_PALETTE, 32, false, ctl.signal);
    ctl.abort();
    const current = r.renderState(stateFor('current'), MANIFEST_PALETTE, 64, false);
    expect(await stale).toBeNull();
    expect(await current).not.toBeNull();
    expect(made.includes(32)).toBe(false); // no canvas was made for the skipped one
    expect(made.includes(64)).toBe(true);
  });

  it('a signal that is already aborted draws nothing at all', async () => {
    const r = await load();
    const ctl = new AbortController();
    ctl.abort();
    expect(await r.renderState(stateFor('x'), MANIFEST_PALETTE, 96, false, ctl.signal)).toBeNull();
    await tick();
    expect(made.length).toBe(0);
  });

  it('a shared job is still drawn when one of two callers leaves', async () => {
    const r = await load();
    const ctl = new AbortController();
    const leaving = r.renderState(stateFor('same'), MANIFEST_PALETTE, 128, false, ctl.signal);
    const staying = r.renderState(stateFor('same'), MANIFEST_PALETTE, 128, false);
    ctl.abort();
    expect(await staying).not.toBeNull();
    expect(await leaving).toBe(await staying);
  });

  it('the tint scratch canvas is made once and reused', async () => {
    const r = await load();
    await r.renderState(stateFor('one'), MANIFEST_PALETTE, 48, false);
    const afterFirst = made.length;
    await r.renderState(stateFor('two'), MANIFEST_PALETTE, 48, false);
    expect(made.length - afterFirst).toBe(1); // only the avatar's own canvas
  });

  it('the cache keeps fewer pixels on a touch device or one with 4 GB or less', async () => {
    const r = await load();
    expect(r.pixelBudgetFor(false, 8)).toBe(24_000_000);
    expect(r.pixelBudgetFor(false, undefined)).toBe(24_000_000);
    expect(r.pixelBudgetFor(true, 8)).toBeLessThan(24_000_000);
    expect(r.pixelBudgetFor(false, 4)).toBeLessThan(24_000_000);
  });
});
