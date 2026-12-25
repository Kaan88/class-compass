import { expect, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { drawnKey, isSkeletonTheme } from '../src/shared/themes.ts';

/** Fixed, test-only password of every demo account (see e2e/server.ts). Fictional data only. */
export const PASSWORD = process.env.E2E_PASSWORD ?? 'e2e-only-Passw0rd!';
export const PIN = '482913';

/** Same-origin JSON API call that shares the page's cookies (like the app's own fetch). */
/** A literal text as a regular expression source: every special character escaped (not only the dots). */
export const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');

export async function api(page: Page, method: string, path: string, body?: unknown) {
  const res = await page.request.fetch(path, {
    method,
    headers: { 'x-cc-csrf': '1', ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
    ...(body !== undefined ? { data: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  return { status: res.status(), body: text ? JSON.parse(text) : null };
}

/**
 * Marks the teacher's "Your themes" decision notices read (S56h, D-351). An administrator's delete of a
 * teacher's draft in a spec's cleanup sends that teacher a "declined" notice; on the shared e2e database it
 * would otherwise show as unread in later specs and screenshots.
 */
export async function markThemeDecisionsRead(teacher: Page) {
  const mine = (await api(teacher, 'GET', '/api/teacher/notifications')).body?.items as Array<{ id: string; category: string }> | undefined;
  const ids = (mine ?? []).filter((i) => i.category === 'themeDecided').map((i) => i.id);
  if (ids.length) await api(teacher, 'POST', '/api/teacher/notifications/read', { ids });
}

/**
 * Click "Sign in" on the filled form. The e2e server raises the sign-in rate limit through the
 * test-only CC_TEST_LOGIN_RATE_LIMIT (ignored outside NODE_ENV=test), so no test waits for a new
 * rate-limit window any more.
 */
export async function submitSignIn(page: Page) {
  const answered = page.waitForResponse((r) => r.url().endsWith('/api/auth/login'));
  // The sign-in page follows the browser's language before sign-in (D-142): English or Turkish.
  await page.getByRole('button', { name: /^(Sign in|Giriş yap)$/u }).click();
  expect((await answered).status()).not.toBe(429);
}

export async function login(page: Page, user: string, password = PASSWORD) {
  await page.goto('/login');
  await page.getByLabel(/^(Username|Kullanıcı adı)$/u).fill(user);
  await page.getByLabel(/^(Password|Şifre)$/u).fill(password);
  await submitSignIn(page);
  await expect(page).not.toHaveURL(/\/login/);
}

/** Make sure the teacher has our test PIN (idempotent; the PIN can always be re-set with the password). */
export async function ensurePin(page: Page) {
  const r = await api(page, 'POST', '/api/auth/pin', { currentPassword: PASSWORD, pin: PIN });
  expect(r.status).toBe(200);
}

/** Panels that live in the classroom board's dock by default (S14b, D-148). */
export type DockPanel = 'classPoints' | 'assistant' | 'secret' | 'groups' | 'homework' | 'achievements' | 'counters' | 'routine' | 'focus';

/**
 * Waits until nothing on the page is still fading or sliding. Only the ambient layer is left out: the sprites
 * of a picture theme drift for minutes behind the board (S56c, D-327), so they never settle.
 */
export async function settled(page: Page) {
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || Boolean((a.effect as KeyframeEffect | null)?.target?.closest('.cc-ambient'))));
}

/**
 * Open a panel from the classroom board's dock (S14b, D-148): its button opens the panel full screen.
 * Returns the view (a dialog); close it with `closeDock`.
 */
export async function openDock(page: Page, panel: DockPanel) {
  await page.getByTestId(`dock-${panel}`).click();
  const view = page.getByTestId(`dock-view-${panel}`);
  await expect(view).toBeVisible();
  // The dialog fades in: measuring (axe, positions) waits until it has finished.
  await settled(page);
  return view;
}

export async function closeDock(page: Page, panel: DockPanel) {
  const view = page.getByTestId(`dock-view-${panel}`);
  await view.getByTestId('dialog-close').click();
  await expect(view).toHaveCount(0);
}

/** End lesson shows this part, and has stopped ignoring presses (a new part does for 700 ms, D-356). */
export async function endPartReady(page: Page, part: 'class' | 'cover' | 'teacher') {
  await expect(page.getByTestId('end-lesson')).toHaveAttribute('data-part', part);
  await page.waitForTimeout(800);
}

/**
 * From an open End lesson to its teacher part (D-356): over the class part (if it has one) and the cover, in
 * English or Turkish.
 */
export async function openTeacherPart(page: Page) {
  const flow = page.getByTestId('end-lesson');
  await expect(flow).toBeVisible();
  if ((await flow.getAttribute('data-part')) === 'class') await flow.getByRole('button', { name: /^(Finish the class part|Sınıf bölümünü bitir)$/u }).click();
  await endPartReady(page, 'cover');
  await flow.getByRole('button', { name: /^(Continue to the teacher part|Öğretmen bölümüne geç)$/u }).click();
  await endPartReady(page, 'teacher');
}

/** Visible text of the whole document (what a pupil could read on the display). */
export const bodyText = (page: Page) => page.evaluate(() => document.body.innerText);

/** A student's permanent link (S13b2, D-115), read from the teacher's class links list. */
export async function studentLinkUrl(page: Page, classId: string, studentId: string): Promise<string> {
  const r = await api(page, 'GET', `/api/teacher/classes/${classId}/student-links`);
  expect(r.status).toBe(200);
  const row = (r.body.students as Array<{ id: string; link: { url: string | null } | null }>).find((s) => s.id === studentId);
  const url = row?.link?.url;
  expect(url, 'the student has a working link').toBeTruthy();
  return url!;
}

/**
 * Mouse drag-and-drop from `source` onto `target` (S14c, D-150) with both on screen first: the
 * target is scrolled into view and the source must be visible too, so nothing scrolls while the
 * button is down (a scroll mid-drag makes Chromium drag whatever is under the pointer then).
 */
export async function dragInView(page: Page, source: Locator, target: Locator) {
  await target.scrollIntoViewIfNeeded();
  await source.scrollIntoViewIfNeeded();
  const vp = page.viewportSize()!;
  const a = (await source.boundingBox())!;
  const b = (await target.boundingBox())!;
  const inView = (r: { x: number; y: number; width: number; height: number }) => r.y + r.height / 2 > 0 && r.y + r.height / 2 < vp.height && r.x + r.width / 2 > 0 && r.x + r.width / 2 < vp.width;
  expect(inView(a) && inView(b), 'source and target are both on screen').toBe(true);
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(a.x + a.width / 2 + 8, a.y + a.height / 2 + 8, { steps: 3 });
  await page.mouse.move(b.x + b.width / 2, b.y + Math.min(b.height / 2, 24), { steps: 12 });
  await page.mouse.up();
}

/**
 * The same device voices everywhere (S47d, D-274): the student page's Listen shows only where the device
 * has a voice for the page's language, and Windows, Linux and headless browsers differ. A stand-in with
 * an English and a Turkish voice (it says nothing) keeps pictures of the student page the same on every
 * machine.
 */
export async function withVoices(ctx: BrowserContext) {
  await ctx.addInitScript(() => {
    const voices = ['en-GB', 'tr-TR'].map((lang) => ({ lang, name: `Fictional ${lang}`, localService: true, default: false, voiceURI: lang }));
    const synth = { getVoices: () => voices, speak: () => undefined, cancel: () => undefined, addEventListener: () => undefined, removeEventListener: () => undefined };
    Object.defineProperty(window, 'speechSynthesis', { value: synth, configurable: true });
    Object.defineProperty(window, 'SpeechSynthesisUtterance', { value: class {}, configurable: true });
  });
}

/**
 * The words inside the matched elements that are broken across two lines (hyphenated or cut), e.g.
 * "achieve- / ments" or "düşünüyoru / m" (S47 fifth review). Empty: every word sits whole on one line.
 */
export function splitWords(page: Page, selector: string): Promise<string[]> {
  return page.evaluate((sel) => {
    const out: string[] = [];
    for (const el of document.querySelectorAll(sel)) {
      const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      const chars: { c: string; top: number | null }[] = [];
      for (let n = walk.nextNode() as Text | null; n; n = walk.nextNode() as Text | null) {
        for (let i = 0; i < n.data.length; i++) {
          const r = document.createRange();
          r.setStart(n, i);
          r.setEnd(n, i + 1);
          const box = r.getClientRects()[0];
          chars.push({ c: n.data[i]!, top: box ? Math.round(box.top) : null });
        }
        chars.push({ c: ' ', top: null });
      }
      let word: typeof chars = [];
      for (const ch of [...chars, { c: ' ', top: null }]) {
        if (!/\s/u.test(ch.c)) {
          word.push(ch);
          continue;
        }
        if (new Set(word.map((x) => x.top).filter((x) => x !== null)).size > 1) out.push(word.map((x) => x.c).join(''));
        word = [];
      }
    }
    return out;
  }, selector);
}

/**
 * The text size as the app sets it (`applyDisplay` in `src/client/lib/display.ts`): the scale variable and,
 * from 150 %, `data-text="large"`, which lets a long word break anywhere on a phone (S48, D-286).
 */
export function setTextScale(page: Page, scale: number) {
  return page.evaluate((s) => {
    document.documentElement.style.setProperty('--cc-text-scale', String(s));
    document.documentElement.dataset.text = s >= 1.5 ? 'large' : 'normal';
  }, scale);
}

/** A word broken across two lines somewhere on the page (S48, D-286). */
export interface WordBreak {
  /** The whole word as it is written, e.g. "achievements". */
  word: string;
  /** Its parts as the screen draws them, line by line, e.g. ["achieve", "ments"]. */
  parts: string[];
  /** A short path to the element (tag.class > tag.class) and its text (at most 80 characters). */
  where: string;
  text: string;
  /** The wrapping styles of the element that holds the text: overflow-wrap / word-break / hyphens. */
  wrap: string;
  /** The outermost ancestor with the same overflow-wrap (where it is set, since it is inherited). */
  wrapFrom: string;
}

/**
 * Every normal word on the page that the screen breaks in the middle, with or without a hyphen (S48,
 * D-286): "achieve- / ments", "düşünüyoru / m", a single letter alone on a line. A word here is a run
 * of letters (and digits, apostrophes) between spaces, hyphens, slashes and dashes, the places where a
 * line may break anyway. Left out: what is not drawn (hidden, zero size, `aria-hidden` art), form
 * fields, words of more than 24 characters and tokens with `@`, `.`, `:` or `_` inside (addresses,
 * links, file names), which may break where nothing else fits. It reads what the screen draws now: call
 * it after the page has settled. `root` limits it to one element (default: the whole document).
 */
export function wordBreaks(page: Page, root = 'body'): Promise<WordBreak[]> {
  return page.evaluate((rootSel) => {
    const out: WordBreak[] = [];
    const base = document.querySelector(rootSel);
    if (!base) return out;
    const SKIP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEXTAREA', 'INPUT', 'SELECT', 'OPTION', 'svg', 'SVG', 'CODE', 'PRE']);
    const pathOf = (el: Element) => {
      const bits: string[] = [];
      for (let e: Element | null = el, i = 0; e && e !== document.body && i < 4; e = e.parentElement, i++) {
        const cls = [...e.classList].filter((c) => c.startsWith('cc-')).slice(0, 2).join('.');
        const tid = e.getAttribute('data-testid');
        bits.unshift(`${e.tagName.toLowerCase()}${cls ? `.${cls}` : ''}${tid ? `[${tid}]` : ''}`);
      }
      return bits.join(' > ');
    };
    const walk = document.createTreeWalker(base, NodeFilter.SHOW_TEXT, {
      acceptNode(n) {
        const el = n.parentElement;
        if (!el || !n.textContent?.trim()) return NodeFilter.FILTER_REJECT;
        if (el.closest('[aria-hidden="true"]')) return NodeFilter.FILTER_REJECT;
        for (let e: Element | null = el; e; e = e.parentElement) if (SKIP.has(e.tagName)) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      },
    });
    for (let n = walk.nextNode() as Text | null; n; n = walk.nextNode() as Text | null) {
      const whole = document.createRange();
      whole.selectNodeContents(n);
      // One line box only: no word of this text can be broken.
      if (whole.getClientRects().length < 2) continue;
      const el = n.parentElement!;
      const style = getComputedStyle(el);
      if (style.visibility === 'hidden') continue;
      const data = n.data;
      const mids: Array<number | null> = [];
      for (let i = 0; i < data.length; i++) {
        const r = document.createRange();
        r.setStart(n, i);
        r.setEnd(n, i + 1);
        const box = r.getClientRects()[0];
        mids.push(box && box.width > 0 ? box.top + box.height / 2 : null);
      }
      const re = /[^\s\-/–—]+/gu;
      const inWord = /[\p{L}\p{N}'’]/u;
      const SOFT_HYPHEN = String.fromCharCode(0xad);
      for (let m = re.exec(data); m; m = re.exec(data)) {
        const word = m[0];
        const letters = word.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
        if (letters.length < 2 || word.length > 24 || /[@.:_]/u.test(letters) || !/\p{L}/u.test(letters)) continue;
        const parts: string[] = [];
        let line: number | null = null;
        let cur = '';
        for (let i = m.index; i < m.index + word.length; i++) {
          const mid = mids[i];
          // A new line: this character's middle is clearly below the last one's. It counts only between two
          // letters or digits (a line may break before "(" or after a quote mark), and never at a soft hyphen
          // the text itself offers.
          if (mid !== null && mid !== undefined) {
            if (line !== null && mid - line > 4) {
              const before = cur.at(-1) ?? '';
              if (inWord.test(before) && inWord.test(data[i]!) && !before.includes(SOFT_HYPHEN)) {
                parts.push(cur);
                cur = '';
              }
            }
            line = mid;
          }
          cur += data[i];
        }
        parts.push(cur);
        if (parts.length > 1) {
          let from: Element = el;
          while (from.parentElement && getComputedStyle(from.parentElement).overflowWrap === style.overflowWrap) from = from.parentElement;
          out.push({ word, parts, where: pathOf(el), text: data.trim().replace(/\s+/gu, ' ').slice(0, 80), wrap: `${style.overflowWrap}/${style.wordBreak}/${style.hyphens}`, wrapFrom: pathOf(from) });
        }
      }
    }
    return out;
  }, root);
}

/**
 * The student page's size floors (S47 review, D-268), measured on what the screen draws now: nothing a
 * child reads under 14 px; every main action (a button that is not small, a tile, a choice) at least
 * 56 px high; the top bar's small buttons at least 46 px. Returns what breaks them (empty: all good).
 * Art (SVG) and what is not drawn (visually hidden, hidden) are left out.
 */
export function studentSizeProblems(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    const root = document.querySelector('[data-testid="student-page"]');
    const bar = document.querySelector('.cc-student__bar');
    const drawn = (el: Element) => {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      return r.width > 1 && r.height > 1 && cs.visibility !== 'hidden' && cs.display !== 'none';
    };
    const name = (el: Element) => `${el.tagName.toLowerCase()}.${String(el.getAttribute('class') ?? '').split(' ').join('.')} "${(el.textContent ?? '').trim().slice(0, 30)}"`;
    for (const scope of [root, bar]) {
      if (!scope) continue;
      const walk = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT);
      for (let n = walk.nextNode(); n; n = walk.nextNode()) {
        const el = n.parentElement;
        if (!el || !n.textContent?.trim() || el.closest('svg') || !drawn(el)) continue;
        const px = parseFloat(getComputedStyle(el).fontSize);
        if (px < 13.95) out.push(`text ${px}px: ${name(el)}`);
      }
    }
    for (const b of root?.querySelectorAll('.cc-btn:not(.cc-btn--small), .cc-student-tile, .cc-student-choice') ?? []) {
      const h = b.getBoundingClientRect().height;
      if (drawn(b) && h < 55.5) out.push(`main action ${Math.round(h)}px: ${name(b)}`);
    }
    for (const b of bar?.querySelectorAll('.cc-btn') ?? []) {
      const h = b.getBoundingClientRect().height;
      if (drawn(b) && h < 45.5) out.push(`top bar ${Math.round(h)}px: ${name(b)}`);
    }
    return out;
  });
}

/**
 * Class theme for a loop over every built-in key (S56g, D-321). The server refuses a hidden skeleton, so a
 * skeleton is not written: `drawSkeleton` shows it instead. Returns whether the key was written.
 */
export async function putClassTheme(admin: Page, classId: string, theme: string): Promise<boolean> {
  if (isSkeletonTheme(theme)) return false;
  expect((await api(admin, 'PATCH', `/api/admin/classes/${classId}`, { theme })).status).toBe(200);
  return true;
}

const CONTEXTS_URL = /\/api\/teacher\/contexts$/u;
/**
 * Makes the classroom of this page or browser context draw `theme` when it is a hidden skeleton, by naming
 * the key it is drawn under (`drawnKey`, also the page's `data-theme`) in the class list the page receives
 * (test only: the server never sends that key). For any other key it removes that again. Call it before the
 * page loads the classroom.
 */
export async function drawSkeleton(target: Page | BrowserContext, theme: string): Promise<void> {
  await target.unroute(CONTEXTS_URL);
  if (!isSkeletonTheme(theme)) return;
  await target.route(CONTEXTS_URL, async (route) => {
    try {
      const res = await route.fetch();
      const body = (await res.json()) as { contexts?: Array<Record<string, unknown>> };
      await route.fulfill({ response: res, json: body.contexts ? { ...body, contexts: body.contexts.map((c) => ({ ...c, theme: drawnKey(theme) })) } : body });
    } catch {
      // The page closed while its class list was on the way.
    }
  });
}

/**
 * Calls a function of the page's own loaded app modules (S56c, D-326): the built chunks are imported again
 * by their address, which gives the very instances the page runs, and the function is known by its source
 * (exports are renamed in a build). So a test needs no global on `window` and no switch in the app. Exactly
 * one function must match.
 */
async function callAppFunction(page: Page, source: string, arg: unknown): Promise<void> {
  const found = await page.evaluate(
    async ({ source, arg }) => {
      // Every chunk is in the page as its entry script or a preload (a lazy one adds its own preload).
      const urls = [...new Set([...document.querySelectorAll('script[type="module"][src], link[rel="modulepreload"]')].map((e) => (e as HTMLScriptElement).src || (e as HTMLLinkElement).href))];
      const hits = new Set<(a: unknown) => void>();
      for (const url of urls) {
        const mod = (await import(url)) as Record<string, unknown>;
        for (const f of Object.values(mod)) if (typeof f === 'function' && new RegExp(source, 'u').test(Function.prototype.toString.call(f))) hits.add(f as (a: unknown) => void);
      }
      const patches = arg && typeof arg === 'object' && 'patches' in arg ? new Map(Object.entries(arg.patches as object)) : null;
      if (hits.size === 1) [...hits][0]!(patches ? { ...(arg as object), patches } : arg);
      return hits.size;
    },
    { source, arg },
  );
  expect(found, `functions of the page matching ${source}`).toBe(1);
}

/** Starts a celebration on this page, as a give or a new achievement does (`celebrate()` in `themes/Celebration.tsx`). */
export const celebrateOn = (page: Page, message: string | null = null) => callAppFunction(page, String.raw`\(\{id:[\w$]+,message:[\w$]+,causes:typeof `, message);

/**
 * Shows a picture theme on a page that has no review signal of its own (the student page, the hall board):
 * the review store's state is set directly (`setReviewState`). The classroom takes the same patches through
 * `GET /api/auth/me` (S56a). Picture URLs must be under `/__review-art/`; the test serves them.
 */
export const reviewThemeOn = (page: Page, patches: Record<string, unknown>) =>
  callAppFunction(page, String.raw`^function [\w$]*\(([\w$]+)\)\{[\w$]+=\1[,;][\w$]+\.clear\(\)`, { on: true, level: null, patches });
