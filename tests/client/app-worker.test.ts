/**
 * The teacher and classroom app's service worker (S26b, D-190; D-006 offline cold start; UX-11):
 * which requests it answers, that it never caches or answers an API request, how it versions its
 * caches, and how the build turns it into a classic script with the build's file list.
 */
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CARRY_TIMEOUT_MS, THEME_ASSET_CACHE, cacheNameOf, classifyRequest, installWorker, isAppPagePath, isOldAppCache, isPassThroughPath, isShellOfBuild } from '../../src/client/sw/appWorker.ts';
import { buildIdOf, inlinedPictures, precacheList, THEME_PRECACHE_LIMIT, themePictureList, workerScript } from '../../scripts/appWorker.ts';
import { isQuietMoment, pageBuild } from '../../src/client/lib/appWorker.ts';
import { FakeCache, FakeCaches, fakeScope, ORIGIN } from './appWorkerFakes.ts';

const req = (path: string, mode = 'cors', method = 'GET') => ({ url: `${ORIGIN}${path}`, method, mode });

describe('caching rules (D-190)', () => {
  it('never answers an API request, in any mode or method', () => {
    for (const p of ['/api/auth/me', '/api/classroom/layout?contextId=x', '/api/lessons/state', '/api/files/abc', '/api/avatars/pictures/1', '/api/themes/custom/harbour', '/api/themes/custom/harbour?pair=1', '/api/themes/available?motion=1', '/api']) {
      expect(classifyRequest(req(p), ORIGIN), p).toBe('pass');
      expect(classifyRequest(req(p, 'navigate'), ORIGIN), p).toBe('pass');
      expect(classifyRequest(req(p, 'cors', 'POST'), ORIGIN), p).toBe('pass');
    }
  });

  it('leaves the student page, the Super Speakers pages, AI tools and OAuth to the network', () => {
    for (const p of ['/s', '/s/x', '/p', '/p/app', '/p/manifest.webmanifest', '/board', '/mcp', '/oauth/authorize', '/oauth/consent', '/.well-known/oauth-authorization-server', '/healthz', '/robots.txt', '/scorer-sw.js', '/app-sw.js', '/student.html']) {
      expect(classifyRequest(req(p, 'navigate'), ORIGIN), p).toBe('pass');
      expect(classifyRequest(req(p), ORIGIN), p).toBe('pass');
    }
    expect(isPassThroughPath('/s')).toBe(true);
    // Paths that only start like a pass-through path are pages of the app.
    expect(isAppPagePath('/signin-link')).toBe(true);
    expect(isAppPagePath('/settings')).toBe(true);
    expect(isAppPagePath('/pupils')).toBe(true);
  });

  it('answers pages of the main app network first (with the cached shell offline)', () => {
    for (const p of ['/', '/classroom', '/teacher', '/teacher/attendance', '/admin/users', '/login', '/help/en/teacher']) expect(classifyRequest(req(p, 'navigate'), ORIGIN), p).toBe('page');
  });

  it('serves built files cache first, but not source maps, other origins, other methods or other paths', () => {
    expect(classifyRequest(req('/assets/main-abc123.js'), ORIGIN)).toBe('asset');
    expect(classifyRequest(req('/assets/app-abc123.css'), ORIGIN)).toBe('asset');
    expect(classifyRequest(req('/assets/main-abc123.js.map'), ORIGIN)).toBe('pass');
    expect(classifyRequest(req('/assets/'), ORIGIN)).toBe('pass');
    expect(classifyRequest({ url: 'https://cdn.example.org/assets/x.js', method: 'GET', mode: 'cors' }, ORIGIN)).toBe('pass');
    expect(classifyRequest(req('/assets/main-abc123.js', 'cors', 'HEAD'), ORIGIN)).toBe('pass');
    expect(classifyRequest(req('/favicon.ico'), ORIGIN)).toBe('pass');
    expect(classifyRequest({ url: 'not a url', method: 'GET', mode: 'cors' }, ORIGIN)).toBe('pass');
  });

  it('deletes only older caches of this app, never the scorer app shell', () => {
    expect(isOldAppCache('cc-app-old', 'new')).toBe(true);
    expect(isOldAppCache(cacheNameOf('new'), 'new')).toBe(false);
    expect(isOldAppCache('cc-scorer-shell-v2', 'new')).toBe(false);
    expect(isOldAppCache('other', 'new')).toBe(false);
  });

  it('keeps as the offline shell only an HTML page of its own build', () => {
    const res = (over: Partial<{ ok: boolean; status: number; redirected: boolean; type: string; ct: string }> = {}) => ({
      ok: over.ok ?? true,
      status: over.status ?? 200,
      redirected: over.redirected ?? false,
      type: over.type ?? 'basic',
      headers: { get: () => over.ct ?? 'text/html; charset=utf-8' },
    });
    const html = '<head><meta name="cc-build" content="b1" /></head>';
    expect(isShellOfBuild(res(), html, 'b1')).toBe(true);
    expect(isShellOfBuild(res(), html, 'b2')).toBe(false);
    expect(isShellOfBuild(res({ status: 404, ok: false }), html, 'b1')).toBe(false);
    expect(isShellOfBuild(res({ redirected: true }), html, 'b1')).toBe(false);
    expect(isShellOfBuild(res({ ct: 'application/json' }), html, 'b1')).toBe(false);
  });
});

// ---------------------------------------------------------------- the worker with fake caches
const CSP = "default-src 'self'; frame-ancestors 'none'";
const page = (build: string) =>
  new Response(`<html><head><meta name="cc-build" content="${build}" /></head></html>`, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': CSP, 'x-frame-options': 'DENY' } });

describe('the worker (fake caches, D-190)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  function setup(build = 'b1', themePictures: readonly string[] = []) {
    const caches = new FakeCaches();
    let online = true;
    const fetched: string[] = [];
    vi.stubGlobal('caches', caches);
    vi.stubGlobal('fetch', async (r: Request | string) => {
      const url = typeof r === 'string' ? new URL(r, ORIGIN).href : new URL(r.url, ORIGIN).href;
      fetched.push(url);
      if (!online) throw new TypeError('Failed to fetch');
      const path = new URL(url).pathname;
      if (path.startsWith('/assets/')) return new Response(`/* ${path} */`, { status: 200, headers: { 'content-type': 'text/javascript' } });
      if (path.startsWith('/api/')) return new Response('{"students":[]}', { status: 200, headers: { 'content-type': 'application/json' } });
      return page(build);
    });
    vi.stubGlobal('Request', class {
      url: string;
      constructor(u: string) {
        this.url = new URL(u, ORIGIN).href;
      }
    });
    const w = fakeScope();
    installWorker(w.scope as never, build, ['/assets/main-1.js', '/assets/app-1.css'], themePictures);
    return { caches, w, fetched, setOnline: (v: boolean) => (online = v) };
  }

  it('installs with the build files and the page, and answers them offline (UX-11)', async () => {
    const { caches, w, setOnline } = setup();
    await w.lifecycle('install');
    const cache = caches.all.get(cacheNameOf('b1'))!;
    expect([...cache.store.keys()].sort()).toEqual([`${ORIGIN}/`, `${ORIGIN}/assets/app-1.css`, `${ORIGIN}/assets/main-1.js`]);
    setOnline(false);
    const shell = await w.fetchEvent('/classroom', 'navigate');
    expect(await shell!.text()).toContain('content="b1"');
    expect(await (await w.fetchEvent('/assets/main-1.js'))!.text()).toContain('main-1.js');
  });

  it('never answers or stores an API request, online or offline', async () => {
    const { caches, w, setOnline } = setup();
    await w.lifecycle('install');
    expect(await w.fetchEvent('/api/lessons/state?contextId=c1')).toBeNull();
    expect(await w.fetchEvent('/api/classroom/avatars', 'navigate')).toBeNull();
    setOnline(false);
    expect(await w.fetchEvent('/api/auth/me')).toBeNull();
    for (const c of caches.all.values()) for (const k of c.store.keys()) expect(k).not.toContain('/api/');
  });

  it('does not answer the student page or the Super Speakers pages', async () => {
    const { w } = setup();
    await w.lifecycle('install');
    for (const p of ['/s', '/p', '/p/app', '/board']) expect(await w.fetchEvent(p, 'navigate'), p).toBeNull();
  });

  it('keeps the newest page of its own build, not a newer build’s page', async () => {
    const { caches, w } = setup('b1');
    await w.lifecycle('install');
    vi.stubGlobal('fetch', async () => page('b2'));
    await w.fetchEvent('/classroom', 'navigate');
    const shell = await caches.all.get(cacheNameOf('b1'))!.match('/');
    expect(await shell!.text()).toContain('content="b1"');
  });

  it('activating deletes older builds of the app but never the scorer shell; it waits for SKIP_WAITING', async () => {
    const { caches, w } = setup('b2');
    await caches.open('cc-app-b1');
    await caches.open('cc-scorer-shell-v2');
    await w.lifecycle('install');
    expect(w.scope.skipWaiting).not.toHaveBeenCalled();
    await w.lifecycle('activate');
    expect((await caches.keys()).sort()).toEqual([cacheNameOf('b2'), 'cc-scorer-shell-v2']);
    const waits: Promise<unknown>[] = [];
    w.handlers.get('message')!({ data: { type: 'SKIP_WAITING' }, ports: [], waitUntil: (p: Promise<unknown>) => waits.push(p) });
    await Promise.all(waits);
    expect(w.scope.skipWaiting).toHaveBeenCalledOnce();
  });

  it('serves the offline page with the server’s security headers (review of S26b)', async () => {
    const { w, setOnline } = setup();
    await w.lifecycle('install');
    // The first online visit replaces the installed shell; it keeps the headers too.
    expect(await (await w.fetchEvent('/teacher', 'navigate'))!.text()).toContain('content="b1"');
    setOnline(false);
    const shell = (await w.fetchEvent('/classroom', 'navigate'))!;
    expect(shell.headers.get('content-security-policy')).toBe(CSP);
    expect(shell.headers.get('x-frame-options')).toBe('DENY');
    expect(await shell.text()).toContain('content="b1"');
  });

  it('never stores the files of the student page or the hall board (review of S26b)', async () => {
    const { caches, w, fetched, setOnline } = setup();
    await w.lifecycle('install');
    const cache = caches.all.get(cacheNameOf('b1'))!;
    for (const client of ['/s', '/s/x', '/board']) {
      const res = await w.fetchEvent(`/assets/student-7${client.replace(/\//gu, '-')}.js`, 'cors', client);
      expect(await res!.text()).toContain('/assets/student-7');
    }
    expect([...cache.store.keys()].filter((k) => k.includes('student-7'))).toEqual([]);
    // Not even a file of this build that is cached: those pages get the network's answer.
    const before = fetched.length;
    await w.fetchEvent('/assets/main-1.js', 'cors', '/s');
    expect(fetched.length).toBe(before + 1);
    // The same file asked for by the classroom is cached.
    await w.fetchEvent('/assets/student-7-shared.js', 'cors', '/classroom');
    expect(cache.store.has(`${ORIGIN}/assets/student-7-shared.js`)).toBe(true);
    setOnline(false);
    expect(await (await w.fetchEvent('/assets/student-7-shared.js', 'cors', '/classroom'))!.text()).toContain('student-7-shared');
  });

  it('S59 THM-7: caches only public content-addressed theme images and prunes obsolete revisions', async () => {
    const { caches, w } = setup();
    const first = 'a'.repeat(64), second = 'b'.repeat(64);
    const url = (sha: string) => `/theme-assets/test-theme/${sha}.webp`;
    const draft = `/api/admin/themes/test-theme/revisions/1/pictures/${first}.webp`;
    expect(classifyRequest(req(url(first)), ORIGIN)).toBe('themeAsset');
    expect(classifyRequest(req(url(first), 'navigate'), ORIGIN)).toBe('pass');
    expect(classifyRequest(req(draft), ORIGIN)).toBe('pass');
    const fetchImage = vi.fn(async () => new Response('picture', { headers: {
      'content-type': 'image/webp', 'cache-control': 'private, max-age=2592000, immutable', date: new Date().toUTCString(),
    } }));
    vi.stubGlobal('fetch', fetchImage);
    await w.fetchEvent(url(first), 'cors', '/classroom');
    await w.fetchEvent(url(second), 'cors', '/board');
    const cache = await caches.open(THEME_ASSET_CACHE);
    expect(cache.store.has(`${ORIGIN}${url(second)}`)).toBe(false);
    await w.lifecycle('activate');
    expect((await caches.keys()).includes(THEME_ASSET_CACHE)).toBe(true);
    expect(await (await w.fetchEvent(url(first), 'cors', '/classroom'))?.text()).toBe('picture');
    expect(fetchImage).toHaveBeenCalledTimes(2);
    await w.message({ type: 'THEME_ASSETS', key: 'test-theme', keep: [second] });
    expect([...cache.store.keys()]).toEqual([`${ORIGIN}${url(second)}`]);
    expect(await (await cache.match(url(second)))?.text()).toBe('picture');
    expect(await w.fetchEvent(draft, 'cors', '/classroom')).toBeNull();
  });

  const day = 86_400_000;
  const customUrl = (key: string, letter: string) => `/theme-assets/${key}/${letter.repeat(64)}.webp`;
  const webp = (text: string, date = Date.now()) => new Response(text, { headers: {
    'content-type': 'image/webp', 'cache-control': 'private, immutable', date: new Date(date).toUTCString(),
  } });

  it('D-343: manifest re-checks restart the seven-day offline window without downloading again', async () => {
    const { caches, w } = setup();
    const start = Date.parse('2026-12-01T00:00:00Z');
    const clock = vi.spyOn(Date, 'now').mockReturnValue(start);
    const path = customUrl('renew-theme', 'a');
    const download = vi.fn().mockResolvedValueOnce(webp('still here')).mockRejectedValue(new Error('offline'));
    vi.stubGlobal('fetch', download);
    await w.fetchEvent(path, 'cors', '/classroom');
    clock.mockReturnValue(start + 6 * day);
    await w.message({ type: 'THEME_ASSETS', key: 'renew-theme', keep: ['a'.repeat(64)] });
    clock.mockReturnValue(start + 12 * day);
    expect(await (await w.fetchEvent(path, 'cors', '/classroom'))?.text()).toBe('still here');
    expect(download).toHaveBeenCalledOnce();
    clock.mockReturnValue(start + 14 * day);
    await expect(w.fetchEvent(path, 'cors', '/classroom')).rejects.toThrow('offline');
    // A failed refresh does not erase the existing bytes.
    expect(await (await (await caches.open(THEME_ASSET_CACHE)).match(path))?.text()).toBe('still here');
  });

  it('D-343: retains replaced hashes until the new pictures are cached and only prunes unavailable keys on a list', async () => {
    const { caches, w } = setup();
    const old = customUrl('replace-theme', 'a'), next = customUrl('replace-theme', 'b');
    const stale = customUrl('expired-theme', 'c'), disabled = customUrl('disabled-theme', 'd');
    const cache = await caches.open(THEME_ASSET_CACHE);
    await cache.put(old, webp('old'));
    await cache.put(stale, webp('expired', Date.now() - 8 * day));
    await cache.put(disabled, webp('disabled'));
    await w.lifecycle('activate');
    expect(await cache.match(stale)).toBeUndefined();
    expect(await cache.match(disabled)).toBeDefined();
    const message = { type: 'THEME_ASSETS', key: 'replace-theme', keep: ['b'.repeat(64)] };
    vi.stubGlobal('fetch', vi.fn().mockRejectedValueOnce(new Error('offline')).mockImplementation(async () => webp('replacement')));
    await w.message(message);
    expect(await cache.match(next)).toBeUndefined();
    expect(await (await cache.match(old))?.text()).toBe('old');
    vi.spyOn(cache, 'put').mockRejectedValueOnce(new Error('storage is full'));
    await w.message(message);
    expect(await cache.match(next)).toBeUndefined();
    expect(await (await cache.match(old))?.text()).toBe('old');
    await w.message(message);
    expect(await (await cache.match(next))?.text()).toBe('replacement');
    expect(await cache.match(old)).toBeUndefined();
    expect(await cache.match(disabled)).toBeDefined();
    await w.message({ type: 'THEME_ASSET_KEYS', keep: ['replace-theme'] });
    expect(await cache.match(disabled)).toBeUndefined();
    expect(await cache.match(next)).toBeDefined();
  });

  describe('theme pictures of the older caches (S56e, D-329)', () => {
    const image = (body: string, init: ResponseInit = {}) => new Response(body, { status: 200, headers: { 'content-type': 'image/webp' }, ...init });
    const A = '/assets/pose-a.webp';
    const B = '/assets/pose-b.webp';
    const paths = (c: FakeCache) => [...c.store.keys()].map((u) => u.slice(ORIGIN.length)).sort();
    const INSTALLED = ['/', '/assets/app-1.css', '/assets/main-1.js'];
    /** The new worker b2 installed beside an old cache that holds `entries`. */
    async function update(entries: Record<string, Response>, pictures: string[]) {
      const s = setup('b2', pictures);
      const old = await s.caches.open('cc-app-b1');
      for (const [p, r] of Object.entries(entries)) await old.put(p, r);
      await s.w.lifecycle('install');
      return { ...s, old, cache: s.caches.all.get(cacheNameOf('b2'))!, installRequests: s.fetched.length };
    }
    const cleanedUp = async (s: Awaited<ReturnType<typeof update>>) => {
      expect(await s.caches.keys()).toEqual([cacheNameOf('b2')]);
      expect(s.w.scope.clients.claim).toHaveBeenCalledOnce();
    };

    it('takes over those of the new build without a download, and nothing else', async () => {
      const s = await update({ [A]: image('a'), '/assets/gone.webp': image('not in the new build'), '/assets/old-main.js': new Response('js') }, [A, B]);
      await s.w.lifecycle('activate');
      expect(paths(s.cache)).toEqual([...INSTALLED, A].sort());
      expect(await (await s.cache.match(A))!.text()).toBe('a');
      expect(s.fetched).toHaveLength(s.installRequests);
      await cleanedUp(s);
    });

    it('takes over only real pictures, and never replaces an installed file', async () => {
      const html = '/assets/html.webp', missing = '/assets/missing.webp', untyped = '/assets/untyped.webp', installed = '/assets/main-1.js';
      const s = await update({ [html]: page('b1'), [missing]: image('x', { status: 404 }), [untyped]: new Response(new Uint8Array(3)), [installed]: image('old'), [A]: image('a') }, [html, missing, untyped, installed, A]);
      await s.w.lifecycle('activate');
      expect(paths(s.cache)).toEqual([...INSTALLED, A].sort());
      expect(await (await s.cache.match(installed))!.text()).toContain('main-1.js');
      await cleanedUp(s);
    });

    it('looks further when one older cache holds a bad answer', async () => {
      const s = await update({ [A]: page('b1') }, [A]);
      await (await s.caches.open('cc-app-b0')).put(A, image('good'));
      await s.w.lifecycle('activate');
      expect(await (await s.cache.match(A))!.text()).toBe('good');
      await cleanedUp(s);
    });

    it('a copy that fails (storage full, a broken entry) still activates, cleans up and keeps the rest', async () => {
      const s = await update({ [A]: image('a'), [B]: image('b'), '/assets/pose-c.webp': image('c') }, [A, B, '/assets/pose-c.webp']);
      const put = s.cache.put.bind(s.cache);
      vi.spyOn(s.cache, 'put').mockImplementation(async (r, res) => {
        if (r === A) throw new DOMException('full', 'QuotaExceededError');
        return put(r, res);
      });
      const match = s.old.match.bind(s.old);
      vi.spyOn(s.old, 'match').mockImplementation(async (r) => {
        if (r === B) throw new Error('broken entry');
        return match(r);
      });
      await s.w.lifecycle('activate');
      expect(paths(s.cache)).toEqual([...INSTALLED, '/assets/pose-c.webp'].sort());
      await cleanedUp(s);
    });

    it('an older cache that cannot be opened, or deleted, does not stop activation', async () => {
      const s = await update({ [A]: image('a') }, [A]);
      const open = s.caches.open.bind(s.caches);
      vi.spyOn(s.caches, 'open').mockImplementation(async (name) => {
        if (name === 'cc-app-b1') throw new Error('cannot open');
        return open(name);
      });
      await s.w.lifecycle('activate');
      await cleanedUp(s);
      const t = await update({ [A]: image('a') }, [A]);
      vi.spyOn(t.caches, 'delete').mockRejectedValue(new Error('cannot delete'));
      await t.w.lifecycle('activate');
      expect(paths(t.cache)).toEqual([...INSTALLED, A].sort());
      expect(t.w.scope.clients.claim).toHaveBeenCalledOnce();
    });

    it('a build without theme pictures opens no cache to activate, so slow storage holds nothing up', async () => {
      const s = await update({ [A]: image('a') }, []);
      const open = vi.spyOn(s.caches, 'open');
      await s.w.lifecycle('activate');
      expect(open).not.toHaveBeenCalled();
      expect(paths(s.cache)).toEqual(INSTALLED);
      await cleanedUp(s);
    });

    it('a copy that starts after its time limit does not make the deleted caches again', async () => {
      const s = await update({ [A]: image('a') }, [A]);
      const open = s.caches.open.bind(s.caches);
      let ready = () => {};
      vi.spyOn(s.caches, 'open').mockImplementation(async (name) => {
        if (name === cacheNameOf('b2')) await new Promise<void>((r) => (ready = r));
        return open(name);
      });
      vi.useFakeTimers();
      try {
        const done = s.w.lifecycle('activate');
        await vi.advanceTimersByTimeAsync(CARRY_TIMEOUT_MS);
        await done;
        ready();
        await vi.advanceTimersByTimeAsync(10);
      } finally {
        vi.useRealTimers();
      }
      await cleanedUp(s);
    });

    it('a copy that hangs holds activation up only until its time limit', async () => {
      const s = await update({ [A]: image('a') }, [A]);
      vi.spyOn(s.old, 'match').mockImplementation(() => new Promise(() => undefined));
      vi.useFakeTimers();
      try {
        const done = s.w.lifecycle('activate');
        await vi.advanceTimersByTimeAsync(CARRY_TIMEOUT_MS - 1);
        expect(s.caches.all.has('cc-app-b1')).toBe(true);
        expect(s.w.scope.clients.claim).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1);
        await cleanedUp(s);
        await done;
      } finally {
        vi.useRealTimers();
      }
      expect(paths(s.cache)).toEqual(INSTALLED);
    });
  });

  it('passes on but never stores the HTML page the server sends for a missing file (S56e review)', async () => {
    const { caches, w } = setup();
    await w.lifecycle('install');
    const file = '/assets/pose-a.webp';
    vi.stubGlobal('fetch', async () => page('b1'));
    expect(await (await w.fetchEvent(file, 'no-cors', '/classroom'))!.text()).toContain('<html>');
    expect(caches.all.get(cacheNameOf('b1'))!.store.has(`${ORIGIN}${file}`)).toBe(false);
    // Once the file is there, it is stored.
    vi.stubGlobal('fetch', async () => new Response('picture', { status: 200, headers: { 'content-type': 'image/webp' } }));
    expect(await (await w.fetchEvent(file, 'no-cors', '/classroom'))!.text()).toBe('picture');
    expect(caches.all.get(cacheNameOf('b1'))!.store.has(`${ORIGIN}${file}`)).toBe(true);
  });

  it('fills the cache with a built file on first use', async () => {
    const { caches, w } = setup();
    await w.lifecycle('install');
    await w.fetchEvent('/assets/guide-picture-9.png');
    expect(caches.all.get(cacheNameOf('b1'))!.store.has(`${ORIGIN}/assets/guide-picture-9.png`)).toBe(true);
  });
});

// ---------------------------------------------------------------- the build
const chunk = (fileName: string, name: string, over: Partial<{ isEntry: boolean; imports: string[]; dynamicImports: string[]; css: string[] }> = {}) => ({
  type: 'chunk' as const,
  fileName,
  name,
  isEntry: over.isEntry ?? false,
  imports: over.imports ?? [],
  dynamicImports: over.dynamicImports ?? [],
  viteMetadata: { importedCss: new Set(over.css ?? []) },
});

describe('the build of the worker (D-190)', () => {
  const bundle = {
    'assets/main-1.js': chunk('assets/main-1.js', 'main', { isEntry: true, imports: ['assets/vendor-1.js'], dynamicImports: ['assets/School-1.js'], css: ['assets/app-1.css'] }),
    'assets/vendor-1.js': chunk('assets/vendor-1.js', 'vendor'),
    'assets/School-1.js': chunk('assets/School-1.js', 'School', { imports: ['assets/vendor-1.js'] }),
    'assets/student-1.js': chunk('assets/student-1.js', 'student', { isEntry: true, imports: ['assets/vendor-1.js', 'assets/student-only-1.js'] }),
    'assets/student-only-1.js': chunk('assets/student-only-1.js', 'student-only'),
    'assets/scorer-1.js': chunk('assets/scorer-1.js', 'scorer', { isEntry: true }),
    'assets/main-1.js.map': { type: 'asset' as const, fileName: 'assets/main-1.js.map' },
    'index.html': { type: 'asset' as const, fileName: 'index.html' },
  };

  it('precaches what the main entry loads, never the student page’s or the scorer’s own files', () => {
    expect(precacheList(bundle)).toEqual(['/assets/School-1.js', '/assets/app-1.css', '/assets/main-1.js', '/assets/vendor-1.js']);
  });

  const picture = (source: string, bytes = 1000, hash = 'Ab1_x') => {
    const fileName = `assets/${source.slice(source.lastIndexOf('/') + 1).replace(/\.webp$/u, '')}-${hash}.webp`;
    return { [fileName]: { type: 'asset' as const, fileName, originalFileNames: [source], source: new Uint8Array(bytes) } };
  };
  const pictures = (list: string[]) => list.filter((f) => f.endsWith('.webp'));

  it('precaches the critical set of every picture theme, told apart by source path, and none of its other pictures (S56e, D-329)', () => {
    const themes = ['arena', 'deepsea'];
    const critical = ['scene.back', 'pattern', 'frame.cornerAccent', 'mascot.idle'];
    const other = ['scene.strip', 'texture', 'topBand', 'mascot.cheer', 'illustration.endLesson', 'counter.empty', 'ambient.sprites.0', 'celebration.sprites.3'];
    const all = Object.assign({ ...bundle }, ...themes.flatMap((t) => [...critical, ...other].map((s) => picture(`src/client/themes/${t}/pictures/${s}.webp`, 1000, t))));
    expect(pictures(precacheList(all))).toEqual(themes.flatMap((t) => critical.map((s) => `/assets/${s}-${t}.webp`)).sort());
    // The list a new worker keeps from the older caches has all of them, and no other picture.
    expect(themePictureList(Object.assign(all, picture('src/client/themes/mascots/compy-idle.webp'), picture('src/client/other.webp')))).toEqual(themes.flatMap((t) => [...critical, ...other].map((s) => `/assets/${s}-${t}.webp`)).sort());
    // A critical picture whose bytes equal another file's shares one built file, named after either.
    const shared = { type: 'asset' as const, fileName: 'assets/texture-same.webp', originalFileNames: ['src/client/themes/arena/pictures/texture.webp', 'src/client/themes/arena/pictures/pattern.webp'] };
    expect(precacheList({ ...bundle, [shared.fileName]: shared })).toContain('/assets/texture-same.webp');
  });

  it('refuses a build whose critical pictures together outgrow the precache limit (D-329)', () => {
    const six = (bytes: number) => Object.assign({ ...bundle }, ...['a', 'b', 'c', 'd', 'e', 'f'].map((t) => picture(`src/client/themes/${t}/pictures/scene.back.webp`, bytes, t)));
    expect(pictures(precacheList(six(THEME_PRECACHE_LIMIT / 6)))).toHaveLength(6);
    expect(() => precacheList(six(THEME_PRECACHE_LIMIT / 6 + 1))).toThrow(/over the precache limit/u);
  });

  it('finds a WebP inlined into a script or a stylesheet (S56e, D-329)', () => {
    expect(inlinedPictures(bundle)).toEqual([]);
    const uri = 'data:image/webp;base64,UklGRg==';
    expect(inlinedPictures({ ...bundle, 'assets/x.js': { ...chunk('assets/x.js', 'x'), code: `const a="${uri}"` }, 'assets/x.css': { type: 'asset', fileName: 'assets/x.css', source: `a{background:url(${uri})}` } })).toEqual(['assets/x.js', 'assets/x.css']);
  });
  it('precaches the lazy avatar renderer and every packaged avatar layer, including all 24 S55 straps', () => {
    const dir = join(import.meta.dirname, '..', '..', 'src', 'client', 'avatars', 'layers');
    const pictures = readdirSync(dir).filter((f) => f.endsWith('.webp')).map((f) => `assets/${f.replace(/\.webp$/u, '')}-Ab1_x.webp`);
    expect(pictures.filter((f) => /accessory-backpack-.+-strap-/u.test(f))).toHaveLength(24);
    const render = 'assets/render-Ab1_x.js';
    const withAvatars = {
      ...bundle,
      'assets/School-1.js': chunk('assets/School-1.js', 'School', { imports: ['assets/vendor-1.js'], dynamicImports: [render] }),
      [render]: chunk(render, 'render'),
      ...Object.fromEntries(pictures.map((fileName) => [fileName, { type: 'asset' as const, fileName }])),
    };
    const list = precacheList(withAvatars);
    expect(list).toContain(`/${render}`);
    expect(list.filter((f) => f.endsWith('.webp'))).toEqual(pictures.map((f) => `/${f}`).sort());
  });

  it('has a build id that changes with the files and the worker code', () => {
    const id = buildIdOf(bundle, 'code');
    expect(id).toMatch(/^[0-9a-f]{16}$/u);
    expect(buildIdOf(bundle, 'code')).toBe(id);
    expect(buildIdOf(bundle, 'other')).not.toBe(id);
    expect(buildIdOf({ ...bundle, 'assets/main-2.js': chunk('assets/main-2.js', 'x') }, 'code')).not.toBe(id);
  });

  it('is a classic script with the build id and file list, without exports or types', async () => {
    const { readFileSync } = await import('node:fs');
    const { WORKER_SOURCE } = await import('../../scripts/appWorker.ts');
    const code = await workerScript(readFileSync(WORKER_SOURCE, 'utf8'), 'abc', ['/assets/main-1.js'], ['/assets/pose-a.webp']);
    expect(code).not.toMatch(/^export /mu);
    expect(code).toContain('const CC_BUILD_ID = "abc";');
    expect(code).toContain('const CC_PRECACHE = ["/assets/main-1.js"];');
    expect(code).toContain('const CC_THEME_PICTURES = ["/assets/pose-a.webp"];');
    // Runs as a classic script: it installs its listeners on `self`.
    const types: string[] = [];
    const self = { location: { origin: ORIGIN }, addEventListener: (t: string) => types.push(t), clients: {}, skipWaiting: () => undefined };
    vm.runInNewContext(code, { self, URL, Response, Request, setTimeout, clearTimeout });
    expect(types.sort()).toEqual(['activate', 'fetch', 'install', 'message']);
  });
});

describe('moving to a new build (D-190)', () => {
  it('reloads only at a quiet moment: never with a lesson or a flow on screen, waiting commands or offline', () => {
    const base = { screen: 'idle' as const, hidden: false, pending: 0, online: true };
    expect(isQuietMoment(base)).toBe(true);
    expect(isQuietMoment({ ...base, pending: 1 })).toBe(false);
    expect(isQuietMoment({ ...base, online: false })).toBe(false);
    expect(isQuietMoment({ ...base, screen: 'lesson' })).toBe(false);
    expect(isQuietMoment({ ...base, screen: 'lesson', hidden: true })).toBe(false);
    expect(isQuietMoment({ ...base, screen: 'flow', hidden: true })).toBe(false);
    expect(isQuietMoment({ ...base, screen: null })).toBe(false);
    // A teacher page in a background tab may hold a typed draft: never reloaded (review of S26b).
    expect(isQuietMoment({ screen: null, hidden: true, pending: 0, online: true })).toBe(false);
    expect(isQuietMoment({ ...base, hidden: true })).toBe(true);
  });

  it('reads the page’s build from its meta tag', () => {
    const doc = { querySelector: () => ({ getAttribute: () => 'b9' }) } as unknown as Document;
    expect(pageBuild(doc)).toBe('b9');
    expect(pageBuild({ querySelector: () => null } as unknown as Document)).toBeNull();
  });
});
