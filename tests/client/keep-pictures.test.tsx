// @vitest-environment jsdom
/**
 * A picture theme's non-critical pictures stay available offline (S56e, D-329; UX-11): after an update that
 * takes over without a reload (the page's pictures went into the old worker's cache, which is deleted) and on
 * a first visit (no worker yet). The real worker code runs on fake caches; the page's requests go through the
 * worker that controls it. The picture theme is a test patch over a built-in key (fictional URLs).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setDisplay } from '../../src/client/lib/display.ts';
import { cacheNameOf, installWorker } from '../../src/client/sw/appWorker.ts';
import { drawnPictures, useKeepPictures } from '../../src/client/themes/keepPictures.ts';
import { themeOf } from '../../src/client/themes/registry.ts';
import { setReviewState } from '../../src/client/themes/reviewState.ts';
import type { DecoLevel, ThemePictures } from '../../src/shared/themePackage/slots.ts';
import { FakeCaches, fakeScope, ORIGIN } from './appWorkerFakes.ts';

const P = (name: string) => `/assets/${name}-T3st.webp`;
const CRITICAL = ['scene.back', 'pattern', 'frame.cornerAccent', 'mascot.idle'].map(P);
const POSES = ['mascot.cheer', 'mascot.thinking', 'mascot.celebrate', 'mascot.sleepy'].map(P);
const ILLUSTRATIONS = [P('illustration.emptyState'), P('illustration.endLesson')];
const FULL_ONLY = ['texture', 'topBand', 'counter.empty', 'counter.filled', 'ambient.sprites.0'].map(P);
const BURST = [P('celebration.sprites.0'), P('celebration.sprites.1')];
const REST = [...POSES, ...ILLUSTRATIONS, ...FULL_ONLY, ...BURST];
const PICTURES: ThemePictures = {
  ...Object.fromEntries(['mascot.idle', 'mascot.cheer', 'mascot.thinking', 'mascot.celebrate', 'mascot.sleepy', 'illustration.emptyState', 'illustration.endLesson', 'scene.back', 'scene.strip', 'pattern', 'texture', 'topBand', 'counter.empty', 'counter.filled', 'frame.cornerAccent'].map((s) => [s, P(s)])),
  // The same bytes as the end of lesson: one built file, asked for once.
  'illustration.celebration': P('illustration.endLesson'),
  'ambient.sprites': [P('ambient.sprites.0')],
  'celebration.sprites': BURST,
};
const pictureTheme = (level: DecoLevel, pictures = PICTURES) => setReviewState({ on: true, level: null, patches: new Map([['deepsea', { level, pictures }]]) });

type Worker = ReturnType<typeof fakeScope>;
let caches: FakeCaches;
let online: boolean;
let refused: string[];
let network: string[];
/** Paths the page itself asked for with `fetch()`. */
let asked: string[];
let sw: EventTarget & { controller: Worker | null };

beforeEach(() => {
  caches = new FakeCaches();
  online = true;
  refused = [];
  network = [];
  asked = [];
  sw = Object.assign(new EventTarget(), { controller: null });
  Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: sw });
  vi.stubGlobal('caches', caches);
  vi.stubGlobal(
    'Request',
    class {
      url: string;
      constructor(u: string) {
        this.url = new URL(u, ORIGIN).href;
      }
    },
  );
  // The page passes a path, the worker a request.
  vi.stubGlobal('fetch', async (r: string | Request) => {
    if (typeof r === 'string') {
      asked.push(r);
      if (sw.controller) return (await sw.controller.fetchEvent(r, 'cors', '/classroom'))!;
    }
    const { pathname } = new URL(typeof r === 'string' ? r : r.url, ORIGIN);
    if (!online || refused.includes(pathname)) throw new TypeError('Failed to fetch');
    network.push(pathname);
    return new Response(`bytes of ${pathname}`, { status: 200, headers: { 'content-type': 'image/webp' } });
  });
  vi.stubGlobal('requestIdleCallback', (cb: () => void) => setTimeout(cb, 0));
  vi.stubGlobal('cancelIdleCallback', (id: number) => clearTimeout(id));
  setDisplay({ theme: 'deepsea', classScreen: true, simpleLook: false });
});
afterEach(() => {
  cleanup();
  delete (navigator as { serviceWorker?: unknown }).serviceWorker;
  setReviewState({ on: false, level: null, patches: new Map() });
  setDisplay({ theme: 'explorer', classScreen: false, simpleLook: false });
  vi.unstubAllGlobals();
});

/** `themePictures`: the build's list; left empty, nothing is copied from older caches and the page must refill. */
async function installed(build: string, themePictures: readonly string[] = []): Promise<Worker> {
  const w = fakeScope();
  installWorker(w.scope as never, build, CRITICAL, themePictures);
  await w.lifecycle('install');
  return w;
}
/** The worker activates (older caches go) and controls the page, without a reload. */
async function takeOver(w: Worker) {
  await w.lifecycle('activate');
  sw.controller = w;
  act(() => void sw.dispatchEvent(new Event('controllerchange')));
}
const cached = (build: string) => [...(caches.all.get(cacheNameOf(build))?.store.keys() ?? [])].map((u) => new URL(u).pathname).filter((p) => p !== '/').sort();
const everything = [...CRITICAL, ...REST].sort();
const settle = () => act(() => new Promise<void>((r) => setTimeout(r, 30)));

function Page() {
  useKeepPictures();
  return null;
}

async function expectOffline(w: Worker) {
  online = false;
  for (const p of everything) expect(await (await w.fetchEvent(p, 'no-cors', '/classroom'))!.text(), p).toBe(`bytes of ${p}`);
}

describe('the pictures of the theme in use stay available offline (S56e, D-329)', () => {
  it('after an update that takes over without a reload, even when nothing could be copied: old worker to new worker', async () => {
    pictureTheme('full');
    await takeOver(await installed('old'));
    // The page of the new build loads while the old worker still answers.
    render(<Page />);
    await waitFor(() => expect(cached('old')).toEqual(everything));
    const next = await installed('new');
    expect(cached('new')).toEqual([...CRITICAL].sort());
    await takeOver(next);
    expect(caches.all.has(cacheNameOf('old'))).toBe(false);
    await waitFor(() => expect(cached('new')).toEqual(everything));
    await expectOffline(next);
  });

  it('after an update, for the theme of a class that is not on screen too, without a download', async () => {
    const other = ['mascot.cheer', 'texture', 'celebration.sprites.0'].map((s) => P(`other-${s}`));
    pictureTheme('full');
    const old = await installed('old');
    await takeOver(old);
    for (const p of other) await old.fetchEvent(p, 'no-cors', '/classroom');
    render(<Page />);
    await waitFor(() => expect(cached('old')).toEqual([...everything, ...other].sort()));
    const next = await installed('new', [...everything, ...other]);
    network = [];
    asked = [];
    await takeOver(next);
    await waitFor(() => expect([...asked].sort()).toEqual(everything));
    await settle();
    expect(network).toEqual([]);
    expect(caches.all.has(cacheNameOf('old'))).toBe(false);
    online = false;
    for (const p of other) expect(await (await next.fetchEvent(p, 'no-cors', '/classroom'))!.text(), p).toBe(`bytes of ${p}`);
    await expectOffline(next);
  });

  it('when the connection is lost during the refill and comes back', async () => {
    pictureTheme('full');
    await takeOver(await installed('one'));
    online = false;
    render(<Page />);
    await waitFor(() => expect([...asked].sort()).toEqual(everything));
    await settle();
    expect(cached('one')).toEqual([...CRITICAL].sort());
    online = true;
    act(() => void window.dispatchEvent(new Event('online')));
    await waitFor(() => expect(cached('one')).toEqual(everything));
  });

  it('a connection that comes and goes leaves one download under way, and none after the page has gone', async () => {
    pictureTheme('full');
    await takeOver(await installed('one'));
    const signals: AbortSignal[] = [];
    vi.stubGlobal('fetch', (_url: string, init: { signal: AbortSignal }) => {
      signals.push(init.signal);
      return new Promise((_ok, fail) => init.signal.addEventListener('abort', () => fail(new Error('aborted'))));
    });
    render(<Page />);
    await waitFor(() => expect(signals).toHaveLength(1));
    for (let i = 2; i <= 5; i += 1) {
      act(() => void window.dispatchEvent(new Event('online')));
      await waitFor(() => expect(signals).toHaveLength(i));
    }
    await settle();
    expect(signals.map((s) => s.aborted)).toEqual([true, true, true, true, false]);
    cleanup();
    expect(signals.at(-1)!.aborted).toBe(true);
  });

  it('on a first visit, once the worker controls the page', async () => {
    pictureTheme('full');
    render(<Page />);
    await settle();
    // No worker, nothing to keep them in: nothing is downloaded for it.
    expect(asked).toEqual([]);
    const first = await installed('one');
    await takeOver(first);
    await waitFor(() => expect(cached('one')).toEqual(everything));
    await expectOffline(first);
  });

  it('a later page load asks the worker again but not the network', async () => {
    pictureTheme('full');
    await takeOver(await installed('one'));
    render(<Page />);
    await waitFor(() => expect(cached('one')).toEqual(everything));
    cleanup();
    network = [];
    asked = [];
    render(<Page />);
    await waitFor(() => expect([...asked].sort()).toEqual(everything));
    await settle();
    expect(network).toEqual([]);
  });

  it('one failed picture is left out quietly, and after the page has gone nothing more is asked for', async () => {
    pictureTheme('full');
    refused = [P('mascot.cheer')];
    await takeOver(await installed('one'));
    render(<Page />);
    await waitFor(() => expect(cached('one')).toEqual(everything.filter((p) => p !== P('mascot.cheer'))));
    cleanup();
    asked = [];
    await takeOver(sw.controller!);
    act(() => void window.dispatchEvent(new Event('online')));
    await settle();
    expect(asked).toEqual([]);
  });

  it('asks for nothing with a theme without pictures, or without service workers', async () => {
    await takeOver(await installed('one'));
    render(<Page />);
    await settle();
    expect(asked).toEqual([]);
    cleanup();
    pictureTheme('full');
    delete (navigator as { serviceWorker?: unknown }).serviceWorker;
    render(<Page />);
    await settle();
    expect(asked).toEqual([]);
  });

  it('follows the theme in use and its level', async () => {
    pictureTheme('full');
    setDisplay({ simpleLook: true });
    await takeOver(await installed('one'));
    render(<Page />);
    await waitFor(() => expect(asked).toEqual([P('pattern')]));
    asked = [];
    act(() => setDisplay({ simpleLook: false }));
    await waitFor(() => expect([...asked].sort()).toEqual(everything));
    asked = [];
    act(() => setDisplay({ theme: 'explorer' }));
    await settle();
    expect(asked).toEqual([]);
  });

  it('lists only what the staff app draws: by level, by page, never the student strip or a file the worker does not store', () => {
    const at = (level: DecoLevel, classScreen = true) => drawnPictures(themeOf('deepsea'), level, classScreen).sort();
    pictureTheme('full');
    expect(at('full')).toEqual(everything);
    expect(at('balanced')).toEqual(everything.filter((p) => !FULL_ONLY.includes(p)));
    expect(at('calm')).toEqual([P('pattern')]);
    expect(at('full', false)).toEqual([P('mascot.idle'), ...POSES, ...ILLUSTRATIONS].sort());
    pictureTheme('full', { pattern: '/theme-assets/x.webp', 'mascot.idle': 'https://evil.example.org/x.webp', 'celebration.sprites': ['https://evil.example.org/y.webp', P('ok')] });
    expect(at('full')).toEqual([P('ok')]);
  });

  it('refreshes published manifests for offline restart while a custom theme is in use (UX-11)', () => {
    const classroom = readFileSync(join(import.meta.dirname, '..', '..', 'src', 'client', 'routes', 'Classroom.tsx'), 'utf8');
    expect(classroom).toContain('useThemeManifestList(Boolean(active && !isThemeKey(active.theme)), true)');
  });

  it('the staff app’s root uses it', () => {
    expect(readFileSync(join(import.meta.dirname, '..', '..', 'src', 'client', 'routes', 'Root.tsx'), 'utf8')).toContain('useKeepPictures();');
  });
});
