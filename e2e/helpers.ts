import { expect, type BrowserContext, type Locator, type Page } from '@playwright/test';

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
 * Open a panel from the classroom board's dock (S14b, D-148): its button opens the panel full screen.
 * Returns the view (a dialog); close it with `closeDock`.
 */
export async function openDock(page: Page, panel: DockPanel) {
  await page.getByTestId(`dock-${panel}`).click();
  const view = page.getByTestId(`dock-view-${panel}`);
  await expect(view).toBeVisible();
  // The dialog fades in: measuring (axe, positions) waits until it has finished.
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
  return view;
}

export async function closeDock(page: Page, panel: DockPanel) {
  const view = page.getByTestId(`dock-view-${panel}`);
  await view.getByTestId('dialog-close').click();
  await expect(view).toHaveCount(0);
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
