/**
 * Loads the imported theme a page shows (S14g, D-158), split from `custom.tsx` in S26c (D-191): every
 * entry (classroom, student page, board, scorer) loads this small loader through `installThemeStyles`,
 * while the code that checks a package again and builds its theme (`custom.tsx`: the package schema) is a lazy
 * chunk fetched only when a page really shows an imported theme.
 * The teacher and admin pickers and Admin → Themes import `custom.tsx` directly, as before.
 */
import { publicCustomTheme } from '../../shared/contracts/themes.ts';
import { isThemeKey, isThemeSlug } from '../../shared/themes.ts';
import { ApiError, callConditional } from '../lib/api.ts';
import { getCustomTheme, removeCustomTheme, setCustomTheme, setThemeWaiting } from './registry.ts';

const pending = new Map<string, ReturnType<typeof setTimeout> | undefined>();
const FIRST_LOAD_WAIT_MS = 10_000;
/** ETag of each package this loader registered, for the conditional re-check. */
const etags = new Map<string, { etag: string; registered: ReturnType<typeof getCustomTheme> }>();
/** When each key was last fetched or checked (successfully or not). */
const checkedAt = new Map<string, number>();
/** Keys the server answered 404 for (S58a): not asked for again while the display stays on them. */
const missing = new Set<string>();
const confirmedAt = new Map<string, number>();
const EXPIRES = 7 * 86_400_000;
/** Keys whose last request brought no theme (404, no connection, a package that cannot be drawn): the page stands on the default theme. */
const without = new Set<string>();
let lastKey: string | null = null;

export function noteAvailableTheme(key: string, at: number): void {
  confirmedAt.set(key, Math.max(confirmedAt.get(key) ?? 0, at));
}

/** Only call after a successful, authoritative list response (never with cached or failed query data). */
export function pruneUnavailableThemePictures(keep: string[]): void {
  globalThis.navigator?.serviceWorker?.controller?.postMessage({ type: 'THEME_ASSET_KEYS', keep });
}

/** A shown package is re-checked at most this often (a replaced package then appears without a reload). */
export const THEME_RECHECK_MS = 30_000;

/**
 * Makes sure the imported theme the page shows is registered and current (D-158). Built-in keys are
 * skipped. A key that is not registered yet is fetched; one that is registered is re-checked with a
 * conditional GET (ETag, 304 when unchanged) at most every `THEME_RECHECK_MS`, so a package the
 * administrator replaced reaches open screens. A key the server did not have (404: a draft, a disabled,
 * deleted or removed theme) is asked for once (S58a: no request every 30 s for a theme that is gone) and
 * again when the display switches to another key and back: the server sends the default theme's key for a
 * theme that is not enabled, so enabling it is such a switch. A failed connection or a server error is no
 * answer and is tried again after the interval. Until then `themeOf` shows the default theme: without its
 * pictures or sounds for up to ten seconds during the first request, with both after a failure or timeout.
 * The request keeps running after the timeout so a late package can still take over.
 */
export async function loadThemePackage(key: string | null | undefined, now: number = Date.now()): Promise<void> {
  if (!key) return;
  if (key !== lastKey) {
    // The display moved to another theme (a built-in one too): earlier "not found" answers may be stale.
    if (lastKey !== null && !getCustomTheme(lastKey)) checkedAt.delete(lastKey);
    if (!getCustomTheme(key)) checkedAt.delete(key);
    missing.clear();
    without.clear();
    lastKey = key;
  }
  if (isThemeKey(key) || !isThemeSlug(key) || pending.has(key)) return;
  // Registered meanwhile by a picker: checked again like any other.
  if (missing.has(key) && !getCustomTheme(key)) return;
  const last = checkedAt.get(key);
  if (last !== undefined && now - last < THEME_RECHECK_MS) return;
  const known = getCustomTheme(key);
  // A package registered by a picker (useAvailableThemes) has no ETag here: the first check fetches it.
  const previous = etags.get(key);
  const etag = previous && previous.registered === known ? previous.etag : null;
  // A later try leaves the page as it is: the default's pictures and sounds do not go and come back.
  const wait = !known && !without.has(key);
  const timeout = wait ? setTimeout(() => setThemeWaiting(key, false), FIRST_LOAD_WAIT_MS) : undefined;
  pending.set(key, timeout);
  checkedAt.set(key, now);
  if (wait) setThemeWaiting(key, true);
  try {
    const r = await callConditional(publicCustomTheme, { key, pair: '1' }, etag);
    const keep = (pictures: Record<string, string | readonly string[]>) => Object.values(pictures).flatMap((urls) => typeof urls === 'string' ? [urls] : urls)
      .filter((url) => url.startsWith(`/theme-assets/${key}/`)).map((url) => url.slice(-69, -5));
    const prune = (hashes: string[]) => globalThis.navigator?.serviceWorker?.controller?.postMessage({ type: 'THEME_ASSETS', key, keep: hashes });
    if (r.notModified) {
      confirmedAt.set(key, now);
      if (known) prune(keep(known.pictures));
      return;
    }
    // S26c (D-191): the package code is a lazy chunk (the student page budget, D-151).
    const { definitionFromPackage } = await import('./custom.tsx');
    const definition = definitionFromPackage(r.data, 'enabled');
    const next = definition && { ...definition, idleCelebrationPair: r.data.idleCelebrationPair === true };
    if (!next || next.key !== key) {
      removeCustomTheme(key);
      etags.delete(key);
      prune([]);
      return;
    }
    const path = globalThis.location?.pathname ?? '';
    const main = !/^\/(?:s|p|board)(?:\/|$)/u.test(path);
    const slots = main ? ['scene.back', 'frame.cornerAccent', 'pattern', 'mascot.idle'] as const : ['pattern'] as const;
    const urls = slots.flatMap((slot) => {
      const url = next.pictures[slot];
      return url?.startsWith(`/theme-assets/${key}/`) ? [url] : [];
    });
    if (main && typeof Image !== 'undefined' && urls.length) {
      const ready = await new Promise<boolean>((resolve) => {
        const timer = setTimeout(() => resolve(false), 5000);
        void Promise.allSettled(urls.map(async (url) => {
          const img = new Image();
          img.src = url;
          await img.decode();
        })).then((results) => {
          clearTimeout(timer);
          resolve(results.every((result) => result.status === 'fulfilled'));
        });
      });
      // A changed manifest is not enough to replace a working scene during a connection failure.
      if (!ready && known) throw new Error('Theme pictures not ready');
    }
    confirmedAt.set(key, now);
    prune(keep(next.pictures));
    setCustomTheme(next);
    if (r.etag) etags.set(key, { etag: r.etag, registered: next });
  } catch (e) {
    // Not found or offline: keep what is registered (screens fall back to the default for unknown keys).
    // An answer that arrives after the display moved on says nothing about its next visit.
    if (e instanceof ApiError && e.status === 404) {
      removeCustomTheme(key);
      etags.delete(key);
      confirmedAt.delete(key);
      globalThis.navigator?.serviceWorker?.controller?.postMessage({ type: 'THEME_ASSETS', key, keep: [] });
      if (key === lastKey) missing.add(key);
    } else if (confirmedAt.has(key) && now - confirmedAt.get(key)! > EXPIRES) {
      removeCustomTheme(key);
      etags.delete(key);
    }
  } finally {
    clearTimeout(timeout);
    pending.delete(key);
    if (!getCustomTheme(key)) without.add(key);
    setThemeWaiting(key, false);
  }
}

/** Forgets what the loader knows (tests). */
export function resetThemeLoader(): void {
  pending.forEach((timeout, key) => {
    clearTimeout(timeout);
    setThemeWaiting(key, false);
  });
  pending.clear();
  without.clear();
  etags.clear();
  checkedAt.clear();
  confirmedAt.clear();
  missing.clear();
  lastKey = null;
}
