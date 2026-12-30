/**
 * Service worker of the teacher and classroom app (S26b, D-190; D-006 offline cold start).
 *
 * The build (`scripts/appWorker.ts`) turns this file into `/app-sw.js`: types are stripped, the
 * `export` keywords dropped and `CC_BUILD_ID`, `CC_PRECACHE` and `CC_THEME_PICTURES` defined in front
 * of it. The file has no imports, so the built worker is exactly this code. Tests import the pure rules below.
 *
 * What it does, and only this:
 * - pages of the main app (sign-in, classroom, teacher, admin, help): network first; when the network
 *   fails (or takes longer than NAV_TIMEOUT_MS) the cached page of this build, stored as the server
 *   sent it (with its security headers). The personal student page (`/s`), the Super Speakers pages
 *   (`/p`, `/p/app`, `/board`), the API, AI tools and OAuth are never answered here: the browser
 *   fetches them as if there were no worker;
 * - built files under `/assets/` (content-hashed, so a name never changes its content): cache first.
 *   The worker installs with CC_PRECACHE: every script and style of the main app of its build, every
 *   avatar layer (D-309) and each theme's critical set (scene, pattern,
 *   corner accent, idle mascot; D-329). Any other picture is added when it is first asked for; the page
 *   asks for the rest of the theme in use each time a worker takes control (`themes/keepPictures.ts`).
 *   An HTML answer (the server's page for a file it does not have) is passed on but never stored.
 *   The files of a page left alone (the student page, the hall board: the scope `/` still covers them)
 *   are fetched from the network and never stored;
 * - public, immutable WebP under `/theme-assets/<key>/<hash>.webp`, only for main-app pages:
 *   cache first for seven days after download or online manifest confirmation, in `cc-theme-assets-v1`.
 *   Re-checks retire replaced pictures once their successors are cached; the available-themes list
 *   removes unavailable keys, and activation removes expired entries. Draft pictures are never cached;
 * - nothing under `/api/` is ever cached or answered: lesson state, rosters and avatars that the board
 *   needs offline are kept by the page itself (`lib/offlineClassroom.ts`), cleared on sign-out.
 *
 * Versions: one cache per build (`cc-app-<build>`); activating a build takes over the theme pictures it
 * shares with the older `cc-app-*` caches (CC_THEME_PICTURES, D-329: other classes' themes stay available
 * offline), then deletes those caches (never the scorer's own `cc-scorer-shell-*`). A new build waits until
 * the page says it is a quiet moment (`SKIP_WAITING`, sent by `lib/appWorker.ts`), so a lesson on screen is
 * never reloaded.
 */

declare const CC_BUILD_ID: string;
declare const CC_PRECACHE: readonly string[];
/** Every built-in theme's slot pictures in this build, critical or not (paths under `/assets/`). */
declare const CC_THEME_PICTURES: readonly string[];

/** The shell is stored under this key (every app page is the same `index.html`). */
export const SHELL_KEY = '/';
export const CACHE_PREFIX = 'cc-app-';
/** A navigation that has not answered after this long is served from the cache (flaky school Wi-Fi). */
export const NAV_TIMEOUT_MS = 4000;
/** The longest activation waits for pictures to be copied from the older caches (normally well under a second). */
export const CARRY_TIMEOUT_MS = 2000;

export const cacheNameOf = (build: string) => `${CACHE_PREFIX}${build}`;

/** Caches an activating build deletes: older builds of this app only (never the scorer's caches). */
export const isOldAppCache = (name: string, build: string) => name.startsWith(CACHE_PREFIX) && name !== cacheNameOf(build);

/**
 * Paths this worker never answers, as a page or otherwise: the API (personal data), the student page,
 * the Super Speakers pages and their worker, AI tools and OAuth, health and robots.
 */
export function isPassThroughPath(path: string): boolean {
  if (path.startsWith('/api/') || path === '/api') return true;
  if (/^\/s(?:\/|$)/u.test(path)) return true;
  if (/^\/p(?:\/|$)/u.test(path) || /^\/board(?:\/|$)/u.test(path)) return true;
  if (path === '/mcp' || path.startsWith('/mcp/')) return true;
  // The consent page is part of the app, but it needs the server anyway: never served from the cache.
  if (path.startsWith('/oauth/') || path.startsWith('/.well-known/')) return true;
  if (path === '/healthz' || path === '/robots.txt') return true;
  return false;
}

/** A page of the main app (no file extension in the last part, not a pass-through path). */
export function isAppPagePath(path: string): boolean {
  if (isPassThroughPath(path)) return false;
  const last = path.slice(path.lastIndexOf('/') + 1);
  return !last.includes('.');
}

type AnswerLike = { ok: boolean; status: number; headers: { get(name: string): string | null } };
const typeOf = (res: AnswerLike) => (res.headers.get('content-type') ?? '').toLowerCase();

/** May this network answer for a built file be stored? The server answers a file it does not have with its HTML page and status 200. */
export const isStorableAsset = (res: AnswerLike): boolean => res.ok && res.status === 200 && !typeOf(res).startsWith('text/html');

/** Is this cached answer a real picture (older workers could store that HTML page under a picture's name)? */
export const isPictureAnswer = (res: AnswerLike): boolean => res.ok && res.status === 200 && typeOf(res).startsWith('image/');

export const THEME_ASSET_CACHE = 'cc-theme-assets-v1';
const THEME_ASSET_PATH = /^\/theme-assets\/([a-z][a-z0-9-]{2,31})\/([a-f0-9]{64})\.webp$/u;
const THEME_ASSET_AGE = 7 * 86_400_000;
const THEME_CONFIRMED = 'x-cc-theme-confirmed';
const THEME_KEY = /^[a-z][a-z0-9-]{2,31}$/u;
const THEME_HASH = /^[a-f0-9]{64}$/u;

function freshThemePicture(hit: Response | undefined): hit is Response {
  if (!hit || !isPictureAnswer(hit)) return false;
  const stamp = hit.headers.get(THEME_CONFIRMED);
  const age = Date.now() - (stamp === null ? Date.parse(hit.headers.get('date') ?? '') : Number(stamp));
  return age >= 0 && age <= THEME_ASSET_AGE;
}

function confirmedPicture(res: Response): Response {
  const headers = new Headers(res.headers);
  headers.set(THEME_CONFIRMED, String(Date.now()));
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

function publishedPicture(res: Response): boolean {
  return res.ok && res.status === 200 && !res.redirected &&
    res.headers.get('content-type') === 'image/webp' &&
    res.headers.get('cache-control')?.split(',').some((part) => part.trim() === 'immutable') === true;
}

const fetchThemePicture = (url: string) => fetch(new Request(url, { cache: 'reload', credentials: 'same-origin' }));
export type RequestKind = 'page' | 'asset' | 'themeAsset' | 'pass';

/**
 * What the worker does with a request: `page` (network first, cached shell offline), `asset` (cache
 * first) or `pass` (not touched: the browser fetches it as if there were no worker).
 */
export function classifyRequest(req: { url: string; method: string; mode: string }, origin: string): RequestKind {
  if (req.method !== 'GET') return 'pass';
  let url: URL;
  try {
    url = new URL(req.url);
  } catch {
    return 'pass';
  }
  if (url.origin !== origin) return 'pass';
  if (isPassThroughPath(url.pathname)) return 'pass';
  if (url.pathname.startsWith('/theme-assets/')) {
    return req.mode !== 'navigate' && !url.search && THEME_ASSET_PATH.test(url.pathname) ? 'themeAsset' : 'pass';
  }
  if (req.mode === 'navigate') return isAppPagePath(url.pathname) ? 'page' : 'pass';
  if (url.pathname.startsWith('/assets/') && url.pathname.length > '/assets/'.length && !url.pathname.endsWith('.map')) return 'asset';
  return 'pass';
}

/** Is this network answer the app page of this build (so it may become the offline shell)? */
export function isShellOfBuild(res: { ok: boolean; status: number; redirected: boolean; type: string; headers: { get(name: string): string | null } }, html: string, build: string): boolean {
  if (!res.ok || res.status !== 200 || res.redirected || (res.type !== 'basic' && res.type !== 'default')) return false;
  if (!(res.headers.get('content-type') ?? '').startsWith('text/html')) return false;
  return html.includes(`<meta name="cc-build" content="${build}"`);
}

// ---------------------------------------------------------------- the worker itself
interface WorkerEvent {
  waitUntil(p: Promise<unknown>): void;
}
interface FetchEventLike extends WorkerEvent {
  request: Request;
  /** The page that made the request (empty for navigations and worker requests). */
  clientId?: string;
  respondWith(r: Response | Promise<Response>): void;
}
interface MessageEventLike extends WorkerEvent {
  data: unknown;
  ports: readonly MessagePort[];
}
interface WorkerScope {
  location: { origin: string };
  skipWaiting(): Promise<void>;
  clients: { claim(): Promise<void>; get(id: string): Promise<{ url: string } | undefined> };
  addEventListener(type: 'install' | 'activate', fn: (e: WorkerEvent) => void): void;
  addEventListener(type: 'fetch', fn: (e: FetchEventLike) => void): void;
  addEventListener(type: 'message', fn: (e: MessageEventLike) => void): void;
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const h = setTimeout(() => reject(new Error('timeout')), ms);
    p.then(
      (v) => {
        clearTimeout(h);
        resolve(v);
      },
      (e: unknown) => {
        clearTimeout(h);
        reject(e instanceof Error ? e : new Error(String(e)));
      },
    );
  });
}

export function installWorker(scope: WorkerScope, build: string, precache: readonly string[], themePictures: readonly string[]): void {
  const CACHE = cacheNameOf(build);

  /** The path of the page that made a request, or null when unknown (no page, or it is gone). */
  const clientPath = async (id: string | undefined): Promise<string | null> => {
    if (!id) return null;
    try {
      const client = await scope.clients.get(id);
      return client ? new URL(client.url).pathname : null;
    } catch {
      return null;
    }
  };

  scope.addEventListener('install', (event) => {
    // Every script and style of this build, and the page. `reload` skips the HTTP cache. No
    // skipWaiting here: an update waits for the page's quiet moment (D-190).
    event.waitUntil(
      caches.open(CACHE).then(async (cache) => {
        await cache.addAll(precache.map((u) => new Request(u, { cache: 'reload' })));
        const res = await fetch(new Request(SHELL_KEY, { cache: 'reload', credentials: 'same-origin' }));
        const html = await res.clone().text();
        if (isShellOfBuild(res, html, build)) await cache.put(SHELL_KEY, res);
      }),
    );
  });

  /**
   * Copies this build's theme pictures out of the older caches (the same hashed name is the same bytes), so
   * nothing is downloaded. Only names of this build, so the cache never grows past one build's pictures; only
   * what is not there yet, so an installed file is never replaced. A copy that fails is left out.
   */
  const carryPictures = async (olderCaches: readonly string[], stopped: () => boolean): Promise<void> => {
    const cache = await caches.open(CACHE);
    // Past the time limit the older caches are gone: opening one now would make it again, empty.
    if (stopped()) return;
    const older = await Promise.all(olderCaches.map((k) => caches.open(k)));
    const carry = async (url: string) => {
      if (await cache.match(url)) return;
      for (const from of older) {
        const hit = await from.match(url).catch(() => undefined);
        if (hit && isPictureAnswer(hit)) return cache.put(url, hit);
      }
    };
    await Promise.allSettled(themePictures.map(carry));
  };

  // Serialize manifest re-checks and pruning; normal image downloads still run in parallel.
  let themeWork: Promise<unknown> = Promise.resolve();
  let availabilityEpoch = 0;
  function themeCacheWork<T>(work: () => Promise<T>): Promise<T> {
    const next = themeWork.then(work);
    themeWork = next.catch(() => undefined);
    return next;
  }

  const pruneThemeCache = async (remove: (key: string, hit: Response | undefined) => boolean) => {
    if (!(await caches.keys()).includes(THEME_ASSET_CACHE)) return;
    const cache = await caches.open(THEME_ASSET_CACHE);
    for (const req of await cache.keys()) {
      const key = THEME_ASSET_PATH.exec(new URL(req.url).pathname)?.[1];
      if (!key || remove(key, await cache.match(req))) await cache.delete(req);
    }
  };

  scope.addEventListener('activate', (event) => {
    // Copy, delete, claim. The copy must come before the delete (its source), and both inside `waitUntil`, or
    // the browser may stop the worker halfway. Every request of a page this worker controls waits until that
    // promise settles, so the copy is local only (no network) and has a time limit; whatever it did not reach
    // is fetched again by the page (`themes/keepPictures.ts`) or when shown. Claiming comes last: until then a
    // page no worker controls still loads from the network instead of waiting too. No failure on the way
    // (storage full, a broken entry) stops the steps after it.
    event.waitUntil(
      (async () => {
        const older = (await caches.keys()).filter((k) => isOldAppCache(k, build));
        // A build without theme pictures has nothing to copy, so it opens no cache and waits for none.
        if (older.length && themePictures.length) {
          let stopped = false;
          await withTimeout(carryPictures(older, () => stopped), CARRY_TIMEOUT_MS).catch(() => undefined);
          stopped = true;
        }
        await Promise.allSettled(older.map((k) => caches.delete(k)));
        await pruneThemeCache((_key, hit) => !freshThemePicture(hit)).catch(() => undefined);
        await scope.clients.claim();
      })(),
    );
  });

  scope.addEventListener('message', (event) => {
    const data = event.data as { type?: string; key?: unknown; keep?: unknown } | null;
    if (data?.type === 'THEME_ASSETS' && typeof data.key === 'string' && THEME_KEY.test(data.key) &&
        Array.isArray(data.keep) && data.keep.length <= 64 && data.keep.every((h) => typeof h === 'string' && THEME_HASH.test(h))) {
      const { key, keep } = data;
      if (!keep.length) availabilityEpoch++;
      event.waitUntil(themeCacheWork(async () => {
        if (!(await caches.keys()).includes(THEME_ASSET_CACHE)) return;
        const cache = await caches.open(THEME_ASSET_CACHE);
        const obsolete: Request[] = [];
        for (const req of await cache.keys()) {
          const match = THEME_ASSET_PATH.exec(new URL(req.url).pathname);
          if (match?.[1] !== key) continue;
          if (!keep.includes(match[2])) obsolete.push(req);
          else {
            const hit = await cache.match(req);
            // The successful manifest check confirms this exact content hash again, even if expired.
            if (hit && publishedPicture(hit)) await cache.put(req, confirmedPicture(hit));
          }
        }
        if (!obsolete.length) return;
        const ready = await Promise.allSettled([...new Set<string>(keep)].map(async (sha) => {
          const url = `${scope.location.origin}/theme-assets/${key}/${sha}.webp`;
          if (freshThemePicture(await cache.match(url))) return true;
          const res = await withTimeout(fetchThemePicture(url), NAV_TIMEOUT_MS);
          if (!publishedPicture(res)) return false;
          await cache.put(url, confirmedPicture(res));
          return true;
        }));
        if (ready.every((result) => result.status === 'fulfilled' && result.value)) {
          for (const req of obsolete) await cache.delete(req);
        }
      }).catch(() => undefined));
    }
    if (data?.type === 'THEME_ASSET_KEYS' && Array.isArray(data.keep) &&
        data.keep.every((key) => typeof key === 'string' && THEME_KEY.test(key))) {
      const keys = new Set(data.keep);
      availabilityEpoch++;
      event.waitUntil(themeCacheWork(() => pruneThemeCache((key) => !keys.has(key))).catch(() => undefined));
    }
    if (data?.type === 'SKIP_WAITING') event.waitUntil(scope.skipWaiting());
    if (data?.type === 'BUILD') event.ports[0]?.postMessage({ build });
  });

  scope.addEventListener('fetch', (event) => {
    const req = event.request;
    const kind = classifyRequest(req, scope.location.origin);
    if (kind === 'pass') return;
    if (kind === 'themeAsset') {
      event.respondWith((async () => {
        const source = await clientPath(event.clientId);
        if (!source || isPassThroughPath(source)) return fetch(req);
        const cache = await caches.open(THEME_ASSET_CACHE).catch(() => null);
        const hit = await cache?.match(req).catch(() => undefined);
        if (freshThemePicture(hit)) return hit;
        const epoch = availabilityEpoch;
        const res = await fetchThemePicture(req.url);
        if (cache && publishedPicture(res)) {
          // A request sent before a removal notice cannot put the removed picture back after it.
          await themeCacheWork(async () => {
            if (epoch === availabilityEpoch) await cache.put(req, confirmedPicture(res.clone()));
          }).catch(() => undefined);
        }
        return res;
      })());
      return;
    }
    if (kind === 'page') {
      event.respondWith(
        withTimeout(fetch(req), NAV_TIMEOUT_MS)
          .then((res) => {
            // Keep the newest page of THIS build as the offline shell (a newer build's page would ask
            // for files this build's cache does not hold).
            // The server's answer itself is stored, with its security headers (Content-Security-Policy,
            // frame-ancestors): the page served offline runs under the same policy as online.
            const copy = res.clone();
            const keep = res.clone();
            event.waitUntil(
              copy
                .text()
                .then((html) => (isShellOfBuild(copy, html, build) ? caches.open(CACHE).then((c) => c.put(SHELL_KEY, keep)) : undefined))
                .catch(() => undefined),
            );
            return res;
          })
          .catch(() => caches.open(CACHE).then((c) => c.match(SHELL_KEY)).then((hit) => hit ?? fetch(req))),
      );
      return;
    }
    // A file asked for by a page this worker leaves alone (the student page, the hall board): the
    // network, as with no worker, and never stored in this app's cache.
    event.respondWith(
      clientPath(event.clientId).then((path) =>
        path !== null && isPassThroughPath(path)
          ? fetch(req)
          : caches
              .open(CACHE)
              .then((c) => c.match(req))
              .then(
                (hit) =>
                  hit ??
                  fetch(req).then((res) => {
                    if (isStorableAsset(res)) {
                      const copy = res.clone();
                      event.waitUntil(caches.open(CACHE).then((c) => c.put(req, copy)));
                    }
                    return res;
                  }),
              ),
      ),
    );
  });
}

// Runs only inside the built worker (CC_BUILD_ID is defined there), never in tests or the page.
if (typeof CC_BUILD_ID === 'string') installWorker(self as unknown as WorkerScope, CC_BUILD_ID, CC_PRECACHE, CC_THEME_PICTURES);
