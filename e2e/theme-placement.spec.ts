/**
 * The placement engine on real screens (S56c, D-326, D-327; THM-8): nothing decorative covers a text or a
 * control. On the classroom board, the student page (390×844) and the hall board, in a picture theme:
 * - the top band stands only in a gap of the bar of at least `BAND_MIN_GAP`, and never at 1536×703;
 * - a celebration's mascot, banner and sprites never touch a `data-cc-solid` box in any frame, or it is the
 *   moment: the theme's scrim over the whole screen, gone within 1.5 s; with reduced motion nothing moves;
 * - celebrations that come fast never make the screen flash (THM-5) nor keep it dark; few wait, and none is
 *   shown after the class, the lesson, the screen or the account has changed;
 * - the words are whole and on the screen, also a whole class's names and at 200 % text on a small phone;
 * - the ambient sprites are clipped to the free space, dimmed in a celebration, absent with reduced motion;
 * - print and forced colours draw no band, no ambient and no sprites;
 * - the composite check: with pictures on and off, the pixels inside every text and control box and of
 *   every focus ring are the same;
 * - the focus ring of a control on the scene, or at a card's edge, stands on a halo of the surface colour.
 * The picture theme is a test patch over the class theme: flat magenta pictures served here, so a leak
 * shows at once (no art is committed before S57). Fictional demo data only; the class theme, the lesson and
 * the board link are put back at the end.
 */
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import sharp from 'sharp';
import { expect, test, type Browser, type BrowserContext, type BrowserContextOptions, type Page } from '@playwright/test';
import { CLIP_CLEAR } from '../src/domain/ambientFlight.ts';
import { BAND_CLEAR, BAND_MIN_GAP, findFreeSpot, fitPlace, fontSteps, MOMENT_EDGE } from '../src/domain/themePlacement.ts';
import type { ThemeAcceptance } from '../src/client/themes/acceptance.ts';
import { THEME_KEYS } from '../src/shared/themes.ts';
import { SOLID_SELECTOR } from '../src/client/themes/solid.ts';
import { QUOTES_EN, QUOTES_TR } from '../src/shared/quotes.ts';
import { api, celebrateOn, ensurePin, login, PIN, putClassTheme, reviewThemeOn, setTextScale, splitWords, studentLinkUrl } from './helpers.ts';

// Grey text edges only: Chromium drops coloured (LCD) edges where a layer below is moving, picture or not.
test.use({ launchOptions: { args: ['--disable-lcd-text'] } });

type Ctx = { id: string; classId: string; className: string; subjectName: { en: string } };
type Box = { x: number; y: number; w: number; h: number };

const THEME = 'explorer';
const THEME_DIR = join(import.meta.dirname, '..', 'src', 'client', 'themes');
/** The brief's classroom displays (section 6). */
const BRIEF_BOARDS = [{ width: 1536, height: 703 }, { width: 1536, height: 864 }, { width: 1440, height: 787 }];
const art = (name: string) => `/__review-art/test/${name}.png`;
const PICTURES = {
  'mascot.idle': art('mascot'),
  'mascot.cheer': art('mascot'),
  'mascot.thinking': art('mascot'),
  'mascot.celebrate': art('mascot'),
  'mascot.sleepy': art('mascot'),
  'scene.back': art('scene'),
  pattern: art('tile'),
  topBand: art('band'),
  'ambient.sprites': [art('sprite')],
  'celebration.sprites': [art('sprite')],
};
const FULL = { level: 'full', pictures: PICTURES, patternOpacity: 0.2 };
/** The same theme with every picture fully transparent (the composite check's other side): same boxes, no picture. */
const blank = (url: string) => url.replace('/test/', '/blank/');
const CLEAR = { ...FULL, pictures: Object.fromEntries(Object.entries(PICTURES).map(([slot, v]) => [slot, Array.isArray(v) ? v.map(blank) : blank(v as string)])) };

const BOARD: BrowserContextOptions = { viewport: { width: 1536, height: 703 }, hasTouch: true, locale: 'en-GB', serviceWorkers: 'block' };
const PHONE: BrowserContextOptions = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, locale: 'en-GB', serviceWorkers: 'block' };

/** Serves the magenta pictures; the classroom also gets the theme patch on its boot response (S56a). */
async function pictureContext(browser: Browser, options: BrowserContextOptions): Promise<BrowserContext> {
  const ctx = await browser.newContext(options);
  const size: Record<string, [number, number]> = { band: [3072, 180], scene: [1920, 879], tile: [512, 512] };
  await ctx.route('**/__review-art/**', async (route) => {
    const [width, height] = size[/([a-z]+)\.png$/u.exec(route.request().url())?.[1] ?? ''] ?? [128, 128];
    await route.fulfill({ contentType: 'image/png', body: await sharp({ create: { width, height, channels: 4, background: route.request().url().includes('/blank/') ? '#ff00ff00' : '#ff00ff' } }).png().toBuffer() });
  });
  await ctx.route('**/api/auth/me', async (route) => {
    const res = await route.fetch();
    const body = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || body.testHooks !== true) return route.fulfill({ response: res });
    return route.fulfill({ response: res, json: { ...body, review: { patches: { [THEME]: FULL } } } });
  });
  return ctx;
}

async function endActiveLessons(page: Page) {
  const active = await api(page, 'GET', '/api/classroom/lessons/active');
  for (const l of (active.body?.lessons ?? []) as Array<{ contextId: string; lessonId: string }>) {
    await api(page, 'POST', '/api/commands', { commands: [{ opId: randomUUID(), type: 'lesson.end', contextId: l.contextId, lessonId: l.lessonId, payload: { contextId: l.contextId, lessonId: l.lessonId, steps: {} } }] });
  }
}
async function startLesson(page: Page): Promise<string> {
  await endActiveLessons(page);
  const r = await api(page, 'POST', '/api/commands', { commands: [{ opId: randomUUID(), type: 'lesson.start', contextId, payload: { contextId, othersPresent: true } }] });
  expect(r.body.results[0].ok).toBe(true);
  return r.body.results[0].result.lessonId as string;
}

/** The reminder box and its + on the student cards of 3-A. Returns what was set before. */
async function setReminderBoxes(page: Page, on: boolean): Promise<boolean> {
  const mods = (await api(page, 'GET', `/api/teacher/contexts/${contextId}/modules`)).body.modules as Array<{ module: string; enabled: boolean; config: Record<string, unknown> | null }>;
  const m = mods.find((x) => x.module === 'counters')!;
  expect((await api(page, 'PUT', `/api/teacher/contexts/${contextId}/modules/counters`, { enabled: m.enabled, config: { ...(m.config ?? {}), showReminderBoxes: on } })).status).toBe(200);
  return m.config?.showReminderBoxes !== false;
}

async function settle(page: Page) {
  await page.addStyleTag({ content: '.cc-toast { visibility: hidden !important; }' });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForFunction(() => [...document.images].every((i) => i.complete));
  await page.waitForTimeout(500);
}
/** The board of 3-A in the picture theme, during a lesson. */
async function openBoard(ctx: BrowserContext): Promise<Page> {
  const d = await ctx.newPage();
  await login(d, 'english');
  await d.goto('/classroom');
  await d.getByRole('button', { name: /^3-A · English/u }).first().click();
  await expect(d.getByTestId('lesson-dashboard')).toBeVisible();
  await expect(d.locator('.cc-student-card').first()).toBeVisible();
  await expect(d.getByTestId('theme-scene')).toBeVisible();
  await settle(d);
  return d;
}
async function hideStudents(d: Page) {
  await d.getByRole('button', { name: 'Hide students', exact: true }).click();
  await expect(d.locator('.cc-student-card')).toHaveCount(0);
  await d.waitForTimeout(500);
}
const setQuote = async (d: Page, text: string) => {
  await d.evaluate((q) => {
    document.querySelector('.cc-classroom-bar .cc-quote__text')!.textContent = q;
  }, text);
  await d.waitForTimeout(500);
};

interface Watched {
  mode: string;
  /** What ran, for the failure message. */
  animations: string[];
  layouts: string[];
  /** Solid boxes touched in some frame: by anything in a free place, by a sprite in a moment. */
  touched: string[];
  /** The longest time one part stayed on one solid box, in ms (a box that comes is noticed within two measurings). */
  stuck: number;
  /** Milliseconds from the first frame with the layer to the first one without it. */
  ms: number;
  scrim: string;
  covers: boolean;
  /** Most animations running at once. */
  moving: number;
  sprites: number;
  /** The largest step of the mascot or a sprite between two frames, in pixels. */
  moved: number;
  /** The ambient layer's lowest opacity meanwhile, or null without one. */
  ambient: number | null;
}

/** A box that comes is measured within 200 ms, once more when it is at rest; the rest is room for a slow frame. */
const SOON = 500;

/** Watches the next celebration frame by frame, from before it starts until it is gone. */
async function watchCelebration(page: Page, start: () => Promise<unknown> | void): Promise<Watched> {
  const watching = page.evaluate(
    (solid) =>
      new Promise<Watched>((resolve) => {
        const out: Watched = { mode: '', animations: [], layouts: [], touched: [], stuck: 0, ms: 0, scrim: '', covers: false, moving: 0, sprites: 0, moved: 0, ambient: null };
        const touched = new Set<string>();
        let since = new Map<Element, Map<Element, number>>();
        const last = new Map<Element, DOMRect>();
        let first = 0;
        const frame = () => {
          const layer = document.querySelector<HTMLElement>('[data-testid="celebration"]');
          if (!layer) {
            if (!first) return void requestAnimationFrame(frame);
            out.ms = performance.now() - first;
            out.touched = [...touched];
            return resolve(out);
          }
          first ||= performance.now();
          const layout = layer.dataset.layout ?? '';
          if (out.layouts.at(-1) !== layout) out.layouts.push(layout);
          const box = layer.getBoundingClientRect();
          out.covers = box.left <= 0 && box.top <= 0 && box.right >= document.documentElement.clientWidth && box.bottom >= window.innerHeight;
          out.scrim = getComputedStyle(layer).backgroundColor;
          out.mode = layer.dataset.mode ?? '';
          const running = layer.getAnimations({ subtree: true }).filter((a) => a.playState === 'running');
          if (running.length > out.moving) out.animations = running.map((a) => `${(a as CSSAnimation).animationName ?? (a as CSSTransition).transitionProperty} on ${((a.effect as KeyframeEffect).target as Element).getAttribute('class')}`);
          out.moving = Math.max(out.moving, running.length);
          const sprites = [...layer.querySelectorAll('.cc-celebration__sprite')];
          out.sprites = Math.max(out.sprites, sprites.length);
          const ambient = document.querySelector('[data-testid="theme-ambient"]');
          if (ambient) out.ambient = Math.min(out.ambient ?? 1, Number(getComputedStyle(ambient).opacity));
          const placed = [...layer.querySelectorAll('.cc-mascot, .cc-celebration__message')];
          for (const el of [...sprites, ...placed]) {
            const r = el.getBoundingClientRect();
            const before = last.get(el);
            if (before) out.moved = Math.max(out.moved, Math.abs(r.left - before.left), Math.abs(r.top - before.top), Math.abs(r.width - before.width));
            last.set(el, r);
          }
          const checked = layout === 'placed' ? [...sprites, ...placed] : sprites;
          const still = new Map<Element, Map<Element, number>>();
          for (const s of document.querySelectorAll(solid)) {
            const b = s.getBoundingClientRect();
            if (b.width <= 1 || b.height <= 1 || !s.checkVisibility({ visibilityProperty: true })) continue;
            for (const el of checked) {
              const r = el.getBoundingClientRect();
              if (!(r.left < b.right && b.left < r.right && r.top < b.bottom && b.top < r.bottom)) continue;
              touched.add(`${el.getAttribute('class')} on ${s.tagName.toLowerCase()}.${s.getAttribute('class') ?? ''}`);
              const from = since.get(el)?.get(s) ?? performance.now();
              still.set(el, (still.get(el) ?? new Map<Element, number>()).set(s, from));
              out.stuck = Math.max(out.stuck, performance.now() - from);
            }
          }
          since = still;
          requestAnimationFrame(frame);
        };
        frame();
      }),
    SOLID_SELECTOR,
  );
  await start();
  return watching;
}

/** The theme's scrim as the page computes it. */
const scrimColour = (page: Page) =>
  page.evaluate(() => {
    const probe = document.createElement('div');
    probe.style.background = 'var(--cc-celebration-scrim)';
    document.body.append(probe);
    const colour = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return colour;
  });

async function expectMoment(page: Page, w: Watched, screen: string) {
  expect(w.layouts, screen).toEqual(['moment']);
  expect(w.covers, `${screen}: the scrim covers the whole screen`).toBe(true);
  expect(w.scrim, `${screen}: the theme's own scrim`).toBe(await scrimColour(page));
  expect(w.scrim).toMatch(/rgba\(.+, 0\.\d+\)/u);
  expect(w.ms, `${screen}: over within 1.5 s`).toBeLessThanOrEqual(1500);
  expect(w.touched, `${screen}: no sprite on a box`).toEqual([]);
}
function expectPlaced(w: Watched, screen: string) {
  expect(w.layouts, screen).toEqual(['placed']);
  expect(w.touched, `${screen}: nothing touches a solid box`).toEqual([]);
  expect(w.scrim, `${screen}: no scrim`).toBe('rgba(0, 0, 0, 0)');
}

/**
 * The form a celebration must take on this screen now, from the boxes on it and the size of its banner: the
 * page is measured here, not asked. `message` is written as the celebration writes it.
 */
async function expectedForm(page: Page, message: string): Promise<'placed' | 'moment'> {
  const rem = await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize));
  const fonts = fontSteps(1.5 * rem, 1.2 * rem);
  const widths = [22 * rem, 40 * rem].map((w) => Math.min(w, page.viewportSize()!.width - 16));
  const { sizes, solids } = await page.evaluate(
    ({ message, styles, solid }) => {
      const probe = document.createElement('div');
      probe.className = 'cc-celebration cc-celebration--picture';
      probe.style.visibility = 'hidden';
      probe.innerHTML = '<div class="cc-celebration__group"><p class="cc-celebration__message"></p></div>';
      const words = probe.querySelector<HTMLElement>('p')!;
      words.textContent = message;
      document.body.append(probe);
      const sizes = styles.map(({ font, maxWidth }) => {
        Object.assign(words.style, { fontSize: `${font}px`, maxWidth: `${maxWidth}px`, overflowWrap: 'normal' });
        return { font, maxWidth, w: Math.min(words.offsetWidth + 1, maxWidth), h: words.offsetHeight + 1, broken: false };
      });
      probe.remove();
      const solids = [...document.querySelectorAll(solid)].filter((el) => el.checkVisibility({ visibilityProperty: true })).map((el) => el.getBoundingClientRect()).filter((r) => r.width > 1 && r.height > 1).map((r) => ({ x: r.left, y: r.top, w: r.width, h: r.height }));
      return { sizes, solids };
    },
    { message, styles: fonts.flatMap((font) => widths.map((maxWidth) => ({ font, maxWidth }))), solid: SOLID_SELECTOR },
  );
  const { width, height } = page.viewportSize()!;
  const place = fitPlace({ region: { w: width, h: height }, solids, font: 1.5 * rem, minFont: 1.2 * rem, lineWidths: widths, mascot: true, measure: (s) => sizes.find((x) => x.font === s.font && Math.abs(x.maxWidth - s.maxWidth) < 1)! });
  return place ? 'placed' : 'moment';
}
/** Celebrates and checks the form this screen must give it. */
async function celebrateAsExpected(page: Page, message: string, screen: string): Promise<{ watched: Watched; form: 'placed' | 'moment' }> {
  const form = await expectedForm(page, message);
  const watched = await watchCelebration(page, () => celebrateOn(page, message));
  if (form === 'moment') await expectMoment(page, watched, screen);
  else expectPlaced(watched, screen);
  return { watched, form };
}

interface Sampled {
  /** When the whole screen began to get clearly darker or lighter, in ms. */
  changes: number[];
  /** The words shown, in order. */
  words: string[];
  /** When the screen was dark, from and to. */
  dark: Array<[number, number]>;
}
/**
 * Samples the scrim (its colour's opacity times its layer's) in every frame while `run` celebrates, until
 * nothing has been on screen for 5 s (longer than any clear time between two). One change is a swing of more than 15 % of the scrim in one direction.
 */
async function sampleScrim(page: Page, run: () => Promise<unknown>): Promise<Sampled> {
  await page.evaluate(() => {
    document.documentElement.dataset.sampling = '';
  });
  const sampling = page.evaluate(
    () =>
      new Promise<Sampled>((resolve) => {
        const out: Sampled = { changes: [], words: [], dark: [] };
        const start = performance.now();
        let extreme = 0;
        let direction = 0;
        let isDark = false;
        let quietSince = start;
        const frame = () => {
          const now = performance.now();
          const layer = document.querySelector<HTMLElement>('[data-testid="celebration"]');
          let scrim = 0;
          if (layer) {
            quietSince = now;
            const css = getComputedStyle(layer);
            const alpha = /rgba\(.+, ([\d.]+)\)/u.exec(css.backgroundColor)?.[1];
            scrim = (alpha === undefined ? 1 : Number(alpha) / 0.55) * Number(css.opacity);
            const text = layer.textContent ?? '';
            if (out.words.at(-1) !== text) out.words.push(text);
          }
          const move = scrim - extreme;
          if (direction !== 0 && Math.sign(move) === direction) extreme = scrim;
          else if (Math.abs(move) > 0.15) {
            direction = Math.sign(move);
            extreme = scrim;
            out.changes.push(Math.round(now - start));
          }
          if (scrim > 0.15) {
            if (!isDark) out.dark.push([now - start, 0]);
            isDark = true;
            out.dark.at(-1)![1] = now - start;
          } else isDark = false;
          if (document.documentElement.dataset.sampling === 'stop' && now - quietSince > 5000) return resolve(out);
          requestAnimationFrame(frame);
        };
        frame();
      }),
  );
  await run();
  await page.evaluate(() => {
    document.documentElement.dataset.sampling = 'stop';
  });
  return sampling;
}
const mostInOneSecond = (times: readonly number[]) => Math.max(0, ...times.map((t) => times.filter((x) => x >= t && x < t + 1000).length));
/** `onPage`: no surface under it, so the page's own ground (its colour and faint pattern) shows. */
type NamedBox = Box & { name: string; onPage: boolean };
/** Boxes of every drawn text line and control on the screen, cut to what is visible of them. */
function textAndControlBoxes(page: Page): Promise<NamedBox[]> {
  return page.evaluate((solid) => {
    const CONTROL = 'button, a[href], input:not([type="hidden"]), select, textarea, [role="button"], [role="tab"], [role="checkbox"], [role="radio"], [role="switch"]';
    const out: Array<{ x: number; y: number; w: number; h: number; name: string; onPage: boolean }> = [];
    const pen = document.createElement('canvas').getContext('2d')!;
    const surface = (el: Element) => {
      const c = getComputedStyle(el).backgroundColor;
      return c !== 'transparent' && !/^rgba\(.*, 0(?:\.\d+)?\)$/u.test(c);
    };
    for (const el of document.querySelectorAll<HTMLElement>(`${solid}, ${solid} *`)) {
      if (el.closest('svg, .cc-celebration, .cc-toast')) continue;
      const text = [...el.childNodes].filter((n): n is Text => n.nodeType === Node.TEXT_NODE && (n.textContent ?? '').trim() !== '');
      // A control that paints nothing of its own (the name on a student card) is checked by its words.
      const control = el.matches(CONTROL) && (surface(el) || parseFloat(getComputedStyle(el).borderTopWidth) > 0 || !(el.textContent ?? '').trim());
      if ((!text.length && !control) || !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
      let onPage = true;
      for (let p: Element | null = el; p && p !== document.body && onPage; p = p.parentElement) onPage = !surface(p);
      // A line's box is as high as its font, also where the line height is less (the timer's digits), so it can
      // stand out over the card with nothing in it. It is cut to the height of the letters (of the capitals too, one pixel more).
      const ink = (r: DOMRect, words: string) => {
        const cs = getComputedStyle(el);
        pen.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
        const m = pen.measureText(words + words.toLocaleUpperCase(document.documentElement.lang || 'en'));
        const base = r.top + m.fontBoundingBoxAscent;
        const top = Math.max(r.top, base - m.actualBoundingBoxAscent - 1);
        return new DOMRect(r.left, top, r.width, Math.min(r.bottom, base + m.actualBoundingBoxDescent + 1) - top);
      };
      const lines = text.flatMap((n) => {
        const r = document.createRange();
        r.selectNodeContents(n);
        return [...r.getClientRects()].map((line) => ink(line, n.data));
      });
      for (const r of control ? [el.getBoundingClientRect()] : lines) {
        // The corners outside a rounded control show what is behind it: they are not part of the control.
        const round = control ? Math.min(parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0, r.height / 2) : 0;
        const inset = control ? Math.ceil(round * 0.3) + 1 : 0;
        let [left, top, right, bottom] = [Math.max(0, r.left + inset), Math.max(0, r.top + inset), Math.min(window.innerWidth, r.right - inset), Math.min(window.innerHeight, r.bottom - inset)];
        // Cut by what clips it (screen-reader-only words are cut to nothing by their own box).
        for (let p: HTMLElement | null = control ? el.parentElement : el; p && p !== document.body; p = p.parentElement) {
          if (getComputedStyle(p).overflow === 'visible') continue;
          const c = p.getBoundingClientRect();
          [left, top, right, bottom] = [Math.max(left, c.left), Math.max(top, c.top), Math.min(right, c.right), Math.min(bottom, c.bottom)];
        }
        const [x, y] = [Math.ceil(left), Math.ceil(top)];
        const [w, h] = [Math.floor(right) - x, Math.floor(bottom) - y];
        if (w < 2 || h < 2) continue;
        out.push({ x, y, w, h, onPage, name: `${el.tagName.toLowerCase()}.${(el.getAttribute('class') ?? '').split(' ')[0]} "${(el.textContent ?? '').trim().slice(0, 30)}"` });
      }
    }
    return out;
  }, SOLID_SELECTOR);
}

type Pixels = { data: Buffer; width: number };
const pixels = async (page: Page): Promise<Pixels> => {
  // CSS pixels: the boxes are measured in them.
  const { data, info } = await sharp(await page.screenshot({ scale: 'css' })).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data, width: info.width };
};
const pixel = (p: Pixels, x: number, y: number) => p.data.readUIntBE((y * p.width + x) * 3, 3);
const differs = (a: Pixels, b: Pixels) => Buffer.compare(a.data, b.data) !== 0;
/**
 * The boxes with a different pixel inside. `slack`: the most levels of a channel that count as the smoothing of an edge
 * beside the text (a letter close to a card's rounded corner), as for the focus rings below; more is a leak.
 */
function changed(a: Pixels, b: Pixels, boxes: readonly NamedBox[], slack = 0): string[] {
  const out: string[] = [];
  for (const r of boxes) {
    let n = 0;
    let most = 0;
    for (let y = r.y; y < r.y + r.h; y++)
      for (let x = r.x; x < r.x + r.w; x++) {
        if (pixel(a, x, y) === pixel(b, x, y)) continue;
        const at = (y * a.width + x) * 3;
        const by = Math.max(...[0, 1, 2].map((c) => Math.abs(a.data[at + c]! - b.data[at + c]!)));
        if (by <= slack) continue;
        n++;
        most = Math.max(most, by);
      }
    if (n) out.push(`${r.name} at ${r.x},${r.y} ${r.w}×${r.h}: ${n} pixels, at most ${most} of 255`);
  }
  return out;
}

let classId = '';
let contextId = '';
let original = '';

test.beforeAll(async ({ browser }) => {
  const teacher = await (await browser.newContext()).newPage();
  await login(teacher, 'english');
  await ensurePin(teacher);
  const c3A = ((await api(teacher, 'GET', '/api/teacher/contexts')).body.contexts as Ctx[]).find((c) => c.className === '3-A' && c.subjectName.en === 'English')!;
  ({ classId, id: contextId } = c3A);
  await teacher.context().close();
  const admin = await (await browser.newContext()).newPage();
  await login(admin, 'admin');
  original = ((await api(admin, 'GET', '/api/admin/classes')).body.classes as Array<{ id: string; theme: string }>).find((c) => c.id === classId)!.theme;
  await putClassTheme(admin, classId, THEME);
  await admin.context().close();
});
/** Puts 3-A in `theme`. */
async function classTheme(browser: Browser, theme: string) {
  const admin = await (await browser.newContext()).newPage();
  await login(admin, 'admin');
  await putClassTheme(admin, classId, theme);
  await admin.context().close();
}
test.afterAll(async ({ browser }) => {
  if (!original) return;
  const admin = await (await browser.newContext()).newPage();
  await login(admin, 'admin');
  await api(admin, 'PATCH', `/api/admin/classes/${classId}`, { theme: original });
  await admin.context().close();
});

test('the top band stands only in a free zone wide enough for it (THM-8)', async ({ page, browser }) => {
  test.setTimeout(120_000);
  await login(page, 'english');
  await startLesson(page);
  const ctx = await pictureContext(browser, { ...BOARD, viewport: { width: 1920, height: 1080 }, reducedMotion: 'reduce' });
  try {
    const d = await openBoard(ctx);
    /** The band, the widest free gap of the bar as the screen has it, and what the band touches. */
    const read = () =>
      d.evaluate(() => {
        const bar = document.querySelector('.cc-classroom-bar')!;
        const band = bar.querySelector<HTMLElement>('.cc-top-band')!;
        const b = bar.getBoundingClientRect();
        const boxes = [...bar.querySelectorAll('*')]
          .filter((el) => !el.closest('.cc-top-band') && (el.matches('button, a, svg, img') || [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && (n.textContent ?? '').trim() !== '')))
          .map((el) => el.getBoundingClientRect())
          .filter((r) => r.width > 0)
          .sort((x, y) => x.left - y.left);
        let gap = 0;
        let at = b.left;
        for (const r of [...boxes, new DOMRect(b.right, 0, 0, 0)]) {
          gap = Math.max(gap, r.left - at);
          at = Math.max(at, r.right);
        }
        const s = band.getBoundingClientRect();
        return { shown: s.width > 0, width: s.width, gap, touches: boxes.filter((r) => s.width > 0 && r.left < s.right && s.left < r.right).length, fade: getComputedStyle(band).getPropertyValue('--cc-band-fade') };
      });
    // The bar's fill is the theme's `band` token (waited for: under reduced motion a change takes 0.01 ms).
    const bar = d.locator('.cc-classroom-bar');
    await bar.evaluate((el: HTMLElement) => el.style.setProperty('--cc-band', 'rgb(1, 2, 3)'));
    await expect(bar).toHaveCSS('background-color', 'rgb(1, 2, 3)');
    await bar.evaluate((el: HTMLElement) => el.style.removeProperty('--cc-band'));
    await setQuote(d, 'Be kind.');
    const wide = await read();
    expect(wide.gap).toBeGreaterThan(BAND_MIN_GAP + 2);
    expect(wide).toMatchObject({ shown: true, touches: 0, fade: '48px' });
    // The gap between two boxes, less what stays clear on both sides.
    expect(Math.abs(wide.width - (wide.gap - 2 * BAND_CLEAR))).toBeLessThan(3);
    // A long quote fills the bar: plain, without a reload.
    await setQuote(d, 'A long quote of the day that needs all the room the bar has. '.repeat(4));
    const long = await read();
    expect(long.gap).toBeLessThan(BAND_MIN_GAP);
    expect(long.shown).toBe(false);
    // Every width on the way: the band is there exactly when the gap is wide enough.
    await setQuote(d, 'Small steps every day.');
    for (const width of [1920, 1700, 1600, 1536, 1440, 1366, 1280, 1024]) {
      await d.setViewportSize({ width, height: 800 });
      await d.waitForTimeout(700);
      const at = await read();
      expect(at.touches, `${width} px: the band touches a text or a control`).toBe(0);
      if (at.shown) expect(at.gap, `${width} px`).toBeGreaterThan(BAND_MIN_GAP - 1);
      else expect(at.gap, `${width} px: no band although there is room`).toBeLessThan(BAND_MIN_GAP + 1);
    }
    // 3-A English at 1536×703 stays plain with every quote of the day (the brief's visual gate).
    await d.setViewportSize({ width: 1536, height: 703 });
    await d.waitForTimeout(700);
    const gapWith = (quotes: readonly string[]) =>
      d.evaluate((all) => {
        const bar = document.querySelector('.cc-classroom-bar')!;
        const quote = bar.querySelector('.cc-quote__text')!;
        const word = bar.querySelector('.cc-classroom-bar__class')!;
        const date = bar.querySelector('.cc-classroom-bar__date')!.closest('.cc-classroom-bar__when')!;
        const edge = (el: Element) => Math.max(...[...el.querySelectorAll('*')].map((x) => x.getBoundingClientRect().right));
        const range = document.createRange();
        return Math.max(
          ...all.map((q) => {
            quote.textContent = q;
            range.selectNodeContents(quote);
            const box = quote.getBoundingClientRect();
            const first = [...date.querySelectorAll('*')].reduce((n, x) => Math.min(n, x.getBoundingClientRect().left), Infinity);
            return Math.max(box.left - edge(word), first - box.right);
          }),
        );
      }, quotes);
    const widest = await gapWith([...QUOTES_EN, ...QUOTES_TR]);
    expect(widest).toBeGreaterThan(200);
    expect(widest, 'the widest gap any quote leaves at 1536 px').toBeLessThan(BAND_MIN_GAP);
    console.log(`the widest gap at 1536 px, ${THEME}: ${widest.toFixed(1)} px`);
    // Borders and fonts are the theme's, so every finished picture theme is measured with its own.
    for (const key of FINISHED.filter((k) => k !== THEME)) {
      await classTheme(browser, key);
      await d.reload();
      await expect(d.locator('html')).toHaveAttribute('data-theme', key);
      await expect(d.locator('.cc-student-card').first()).toBeVisible();
      // A reload silences the page: the button that says so takes room in the bar until it is pressed.
      await d.getByRole('button', { name: /Turn sound on/u }).click();
      await expect(d.getByRole('button', { name: /Turn sound on/u })).toHaveCount(0);
      await settle(d);
      const own = await gapWith([...QUOTES_EN, ...QUOTES_TR]);
      console.log(`the widest gap at 1536 px, ${key}: ${own.toFixed(1)} px`);
      expect(own, key).toBeGreaterThan(200);
      expect(own, `${key}: the widest gap any quote leaves at 1536 px`).toBeLessThan(BAND_MIN_GAP);
    }
  } finally {
    await ctx.close();
    await classTheme(browser, THEME);
    await endActiveLessons(page);
  }
});

test('classroom board: a full board gets the moment, a free place is used without touching anything (THM-8)', async ({ page, browser }) => {
  test.setTimeout(180_000);
  await login(page, 'english');
  await startLesson(page);
  const ctx = await pictureContext(browser, BOARD);
  try {
    const d = await openBoard(ctx);
    const full = await watchCelebration(d, () => celebrateOn(d, 'Well done, everyone!'));
    await expectMoment(d, full, 'full board');
    expect(full.moving).toBeGreaterThan(0);
    // The ambient sprites step back while it is on.
    expect(full.ambient).toBeLessThan(0.5);

    await hideStudents(d);
    const free = await watchCelebration(d, () => celebrateOn(d, 'Well done, everyone!'));
    expectPlaced(free, 'students hidden');
    expect(free.sprites).toBeGreaterThan(0);
    expect(free.moved).toBeGreaterThan(0);
    // The words are the screen reader's too.
    await celebrateOn(d, 'Well done, everyone!');
    await expect(d.getByRole('status').filter({ hasText: 'Well done, everyone!' })).toBeVisible();
  } finally {
    await ctx.close();
    await endActiveLessons(page);
  }
});

test('reduced motion: a still picture, nothing moves, no ambient (THM-5, THM-8)', async ({ page, browser }) => {
  test.setTimeout(120_000);
  await login(page, 'english');
  await startLesson(page);
  const ctx = await pictureContext(browser, { ...BOARD, reducedMotion: 'reduce' });
  try {
    const d = await openBoard(ctx);
    await expect(d.getByTestId('theme-ambient')).toHaveCount(0);
    const full = await watchCelebration(d, () => celebrateOn(d));
    await expectMoment(d, full, 'full board');
    await hideStudents(d);
    const free = await watchCelebration(d, () => celebrateOn(d));
    expectPlaced(free, 'students hidden');
    for (const w of [full, free]) expect(w).toMatchObject({ mode: 'reduced', animations: [], moving: 0, moved: 0 });
    expect(free.sprites).toBeGreaterThan(0);
  } finally {
    await ctx.close();
    await endActiveLessons(page);
  }
});

test('student page at 390×844: the opening celebration and a later one keep off every text and button (THM-8)', async ({ page, browser }) => {
  test.setTimeout(180_000);
  await login(page, 'english');
  const roster = (await api(page, 'GET', `/api/classroom/contexts/${contextId}/roster`)).body.students as Array<{ id: string }>;
  const student = roster[16]!.id;
  const url = await studentLinkUrl(page, classId, student);
  const lessonId = await startLesson(page);
  const badges = (await api(page, 'GET', `/api/classroom/contexts/${contextId}/achievements?lessonId=${lessonId}`)).body.badges as Array<{ id: string }>;
  // The first badge this child does not have yet: one from an earlier test is no news.
  let isNew = false;
  for (const badge of badges) {
    const given = await api(page, 'POST', '/api/commands', { commands: [{ opId: randomUUID(), type: 'achievements.award', contextId, lessonId, payload: { contextId, lessonId, achievementId: badge.id, studentIds: [student] } }] });
    expect(given.body.results[0].ok, JSON.stringify(given.body.results[0])).toBe(true);
    isNew = given.body.results[0].result.studentIds.length === 1;
    if (isNew) break;
  }
  expect(isNew, 'a new badge for this child').toBe(true);
  try {
    for (const reducedMotion of ['no-preference', 'reduce'] as const) {
      const ctx = await pictureContext(browser, { ...PHONE, reducedMotion });
      try {
        const p = await ctx.newPage();
        // The page's data waits until the picture theme is there, as it will be with a real one.
        let release = () => {};
        const ready = new Promise<void>((r) => (release = r));
        await p.route('**/api/student/page', async (route) => {
          await ready;
          await route.continue();
        });
        const asked = p.waitForRequest('**/api/student/page');
        await p.goto(url);
        await asked;
        await reviewThemeOn(p, { [THEME]: FULL });
        if (reducedMotion === 'no-preference') {
          // The new achievement is celebrated as the page opens (D-122).
          const seen = p.waitForResponse((r) => r.url().endsWith('/api/student/achievements/seen'));
          const opening = await watchCelebration(p, () => release());
          expect(opening.stuck, `opening: ${opening.touched.join('; ')}`).toBeLessThan(SOON);
          // The page is as good as full when it opens: the moment (it may still load, so its end is not timed here).
          expect(opening.layouts.at(-1), 'opening').toBe('moment');
          expect(opening.scrim).toBe(await scrimColour(p));
          expect((await seen).status()).toBe(200);
        } else release();
        await expect(p.getByTestId('student-page')).toBeVisible();
        await settle(p);
        const { watched: later, form } = await celebrateAsExpected(p, 'A new achievement: Kind Friend!', 'student page');
        expect(form, 'a phone full of cards').toBe('moment');
        // On a short page there is room under the last tile: the same rule, the other answer.
        await p.addStyleTag({ content: '[data-testid="student-page"] > :nth-child(n + 2) { display: none !important; }' });
        await p.waitForTimeout(500);
        const short = await watchCelebration(p, () => celebrateOn(p));
        expectPlaced(short, 'short student page');
        if (reducedMotion === 'reduce') for (const w of [later, short]) expect(w).toMatchObject({ mode: 'reduced', animations: [], moving: 0, moved: 0 });
      } finally {
        await ctx.close();
      }
    }
  } finally {
    await endActiveLessons(page);
  }
});

test('hall board: a celebration keeps off the podium and the class totals (THM-8)', async ({ page, browser }) => {
  test.setTimeout(120_000);
  await login(page, 'admin');
  const before = (await api(page, 'GET', '/api/admin/speakers')).body as { enabled: boolean };
  let boardId: string | undefined;
  try {
    expect((await api(page, 'PUT', '/api/admin/module-policies/superSpeakers', { availability: 'enabled' })).status).toBe(200);
    const board = await api(page, 'POST', '/api/admin/speakers/displays', { label: `Placement hall ${Date.now().toString(36)}` });
    expect(board.status).toBe(200);
    boardId = board.body.id;
    for (const [reducedMotion, viewport] of [
      ['no-preference', { width: 1920, height: 1080 }],
      ['no-preference', { width: 1280, height: 720 }],
      ['reduce', { width: 1920, height: 1080 }],
    ] as const) {
      const ctx = await pictureContext(browser, { viewport, reducedMotion, serviceWorkers: 'block' });
      try {
        const hall = await ctx.newPage();
        await hall.goto(board.body.url);
        await expect(hall.getByTestId('board')).toBeVisible();
        const theme = await hall.evaluate(() => document.documentElement.dataset.theme!);
        await reviewThemeOn(hall, { [theme]: FULL });
        await settle(hall);
        const { watched: w } = await celebrateAsExpected(hall, 'New on the podium!', `hall board ${viewport.width}×${viewport.height} ${reducedMotion}`);
        if (reducedMotion === 'reduce') expect(w).toMatchObject({ mode: 'reduced', animations: [], moving: 0, moved: 0 });
      } finally {
        await ctx.close();
      }
    }
  } finally {
    if (boardId) await api(page, 'POST', `/api/admin/speakers/displays/${boardId}/revoke`);
    if (!before.enabled) await api(page, 'PUT', '/api/admin/module-policies/superSpeakers', { availability: 'disabled' });
  }
});

test('celebrations that come fast: the screen never flashes and is never dark for more than half of the time; three wait (THM-5)', async ({ page, browser }) => {
  test.setTimeout(240_000);
  await login(page, 'english');
  await startLesson(page);
  for (const reducedMotion of ['no-preference', 'reduce'] as const) {
    const ctx = await pictureContext(browser, { ...BOARD, reducedMotion });
    try {
      const d = await openBoard(ctx);
      /** `words`: what may be shown, in this order; the first one always is. */
      const check = (s: Sampled, words: string[], name: string) => {
        const what = `${name}, ${reducedMotion}: changes at ${s.changes.join(', ')} ms, shown ${s.words.join(' | ')}`;
        expect(s.words, what).toEqual(words.filter((w) => s.words.includes(w)));
        expect(s.words[0], what).toBe(words[0]);
        expect(mostInOneSecond(s.changes), what).toBeLessThanOrEqual(3);
        expect(s.changes.length % 2, what).toBe(0);
        for (const [i, [from, to]] of s.dark.entries()) {
          expect(to - from, what).toBeLessThan(3 * 1400 + 100);
          // Then clear for as long as it was dark (some room for a slow frame).
          const next = s.dark[i + 1];
          if (next) expect(next[0] - to, what).toBeGreaterThan(to - from - 100);
        }
      };
      // "Celebrate again" pressed over and over: the same words are one moment.
      const again = await sampleScrim(d, async () => {
        for (let i = 0; i < 8; i++) {
          await celebrateOn(d, 'Well done, Ada!');
          await d.waitForTimeout(60);
        }
      });
      expect(again.changes).toHaveLength(2);
      check(again, ['Well done, Ada!'], 'the same words');
      const names = (n: number, from = 0) => Array.from({ length: n }, (_, i) => `Well done, child ${from + i}!`);
      const burst = await sampleScrim(d, async () => {
        for (const m of names(7)) {
          await celebrateOn(d, m);
          await d.waitForTimeout(60);
        }
      });
      expect(burst.words, 'one on screen and three waiting').toEqual(names(4));
      check(burst, names(7), 'seven at once');
      // At every point of a moment: while it comes, stays and goes, and in the pause after it.
      const steady = await sampleScrim(d, async () => {
        for (const m of names(6, 10)) {
          await celebrateOn(d, m);
          await d.waitForTimeout(1250);
        }
      });
      expect(steady.words.length).toBeGreaterThanOrEqual(4);
      check(steady, names(6, 10), 'one after the other');
      // Between a free place and the moment: the students are hidden and shown meanwhile.
      await hideStudents(d);
      const mixed = await sampleScrim(d, async () => {
        for (const [i, m] of names(5, 20).entries()) {
          await celebrateOn(d, m);
          await d.waitForTimeout(250);
          await d.getByRole('button', { name: i % 2 ? 'Hide students' : 'Show students', exact: true }).click();
          await d.waitForTimeout(250);
        }
      });
      expect(mixed.words.length).toBeGreaterThanOrEqual(3);
      check(mixed, names(5, 20), 'free place and moment');
    } finally {
      await ctx.close();
    }
  }
  await endActiveLessons(page);
});

/**
 * Four celebrations with full names (fictional), then `leave`; from the first frame in which `left` holds, no
 * name may be anywhere in the page for 15 s. Returns the names seen before and after, and the empty layers' text.
 */
async function namesAfter(page: Page, leave: () => Promise<unknown>, left: string): Promise<{ before: string[]; after: string[]; waited: number }> {
  const names = ['Ada Sönmezoğlu', 'Can Öztürkmen', 'Efe Yıldızeli', 'Nil Çakıroğlu'];
  const watching = page.evaluate(
    ({ names, left }) =>
      new Promise<{ before: string[]; after: string[]; waited: number }>((resolve) => {
        const before = new Set<string>();
        const after = new Set<string>();
        const start = performance.now();
        let since = 0;
        const frame = () => {
          const now = performance.now();
          // The page as a whole: its text, its attributes and what a screen reader is told.
          const html = document.documentElement.outerHTML;
          if (!since && document.querySelector(left)) since = now;
          for (const n of names) if (html.includes(n)) (since ? after : before).add(n);
          if ((since && now - since > 15_000) || now - start > 40_000) return resolve({ before: [...before], after: [...after], waited: since && since - start });
          requestAnimationFrame(frame);
        };
        frame();
      }),
    { names, left },
  );
  for (const n of names) await celebrateOn(page, `Well done, ${n}!`);
  await leave();
  return watching;
}
test('leaving with celebrations waiting: no name is shown to another class, on another screen or after the sign-out (THM-8)', async ({ page, browser }) => {
  test.setTimeout(240_000);
  await login(page, 'english');
  const lessonId = await startLesson(page);
  const ctx = await pictureContext(browser, BOARD);
  const open3A = async (d: Page) => {
    await d.getByRole('button', { name: /^3-A · English/u }).first().click();
    await expect(d.locator('.cc-student-card').first()).toBeVisible();
    await expect(d.getByTestId('theme-scene')).toBeVisible();
    await settle(d);
  };
  /** The classroom is not on screen any more (the address changes a moment earlier). */
  const GONE = 'body:not(:has([data-testid="classroom-shell"]))';
  const expectNone = (r: { before: string[]; after: string[]; waited: number }, what: string) => {
    expect(r.waited, `${what}: happened while names still waited`).toBeGreaterThan(0);
    expect(r.waited, what).toBeLessThan(8000);
    // The first one was on screen (so the names would have come), and not all had their turn.
    expect(r.before, what).toContain('Ada Sönmezoğlu');
    expect(r.before.length, what).toBeLessThan(4);
    expect(r.after, what).toEqual([]);
  };
  try {
    const d = await openBoard(ctx);
    expectNone(await namesAfter(d, () => d.getByRole('button', { name: /^2-D · English/u }).first().click(), '.cc-class-switcher button:first-child[aria-pressed="true"]'), 'another class');
    await open3A(d);
    expectNone(await namesAfter(d, () => d.getByRole('button', { name: 'Teacher area' }).click(), GONE), 'the classroom left');
    await d.goto('/classroom');
    await open3A(d);
    // Ended on another device: the board learns it with its next poll.
    expectNone(
      await namesAfter(d, () => api(page, 'POST', '/api/commands', { commands: [{ opId: randomUUID(), type: 'lesson.end', contextId, lessonId, payload: { contextId, lessonId, steps: {} } }] }), '[data-testid="no-lesson"]'),
      'the lesson ended',
    );
    await startLesson(page);
    await d.reload();
    await open3A(d);
    const other = await ctx.newPage();
    await other.goto('/login');
    await d.bringToFront();
    expectNone(await namesAfter(d, () => api(other, 'POST', '/api/auth/logout', {}), GONE), 'signed out');
    await expect(d).toHaveURL(/\/login/u);
  } finally {
    await ctx.close();
    await endActiveLessons(page);
  }
});

test('a PIN lock clears the active and waiting celebrations (THM-8, D-326)', async ({ browser }) => {
  const ctx = await pictureContext(browser, BOARD);
  try {
    const d = await ctx.newPage();
    await login(d, 'english');
    await d.goto('/classroom');
    await expect(d.getByTestId('classroom-shell')).toBeVisible();
    await d.goto('/teacher');
    await expect(d.getByTestId('lock-screen')).toBeVisible();
    await d.getByLabel('Enter your PIN').fill(PIN);
    await d.getByRole('button', { name: 'Unlock', exact: true }).click();
    await expect(d.getByTestId('teacher-menu')).toBeVisible();
    const lock = d.getByRole('button', { name: 'Lock', exact: true });
    await expect(lock).toBeVisible();
    const result = await namesAfter(d, async () => {
      await expect(d.getByTestId('celebration')).toContainText('Ada Sönmezoğlu');
      await lock.click();
    }, '[data-testid="lock-screen"]');
    await expect(d.getByTestId('lock-screen')).toBeVisible();
    await expect(d).toHaveURL(/\/teacher$/u);
    expect(result.waited).toBeGreaterThan(0);
    expect(result.before).toContain('Ada Sönmezoğlu');
    expect(result.before.length).toBeLessThan(4);
    expect(result.after).toEqual([]);
    await expect(d.getByTestId('celebration')).toHaveCount(0);
  } finally {
    await ctx.close();
  }
});

test('the hall board clears active and waiting celebrations when switched off (THM-8, D-326)', async ({ page, browser }) => {
  await login(page, 'admin');
  const { enabled } = (await api(page, 'GET', '/api/admin/speakers')).body as { enabled: boolean };
  const policy = (availability: 'enabled' | 'disabled') => api(page, 'PUT', '/api/admin/module-policies/superSpeakers', { availability });
  const ctx = await pictureContext(browser, { ...BOARD, serviceWorkers: 'block' });
  let boardId: string | undefined;
  try {
    expect((await policy('enabled')).status).toBe(200);
    const board = await api(page, 'POST', '/api/admin/speakers/displays', { label: 'Celebration queue test hall' });
    expect(board.status).toBe(200);
    boardId = board.body.id;
    const hall = await ctx.newPage();
    await hall.goto(board.body.url);
    await expect(hall.getByTestId('board')).toBeVisible();
    await expect(hall.getByRole('status').filter({ hasText: /live/iu })).toBeVisible();

    const result = await namesAfter(hall, async () => {
      expect((await policy('disabled')).status).toBe(200);
    }, '[data-testid="board-off"]');
    await expect(hall.getByTestId('board-off')).toBeVisible();
    expect(result.waited).toBeGreaterThan(0);
    expect(result.before).toContain('Ada Sönmezoğlu');
    expect(result.before.length).toBeLessThan(4);
    expect(result.after).toEqual([]);
    await expect(hall.getByTestId('celebration')).toHaveCount(0);
  } finally {
    await ctx.close();
    if (boardId) {
      // The link management API needs the module enabled.
      expect((await policy('enabled')).status).toBe(200);
      expect((await api(page, 'POST', `/api/admin/speakers/displays/${boardId}/revoke`)).status).toBe(200);
    }
    if (!enabled) expect((await policy('disabled')).status).toBe(200);
  }
});

test('a box that comes over a sprite: the sprite goes, in the moment and in a free place (THM-8)', async ({ page, browser }) => {
  test.setTimeout(180_000);
  await login(page, 'english');
  const roster = (await api(page, 'GET', `/api/classroom/contexts/${contextId}/roster`)).body.students as Array<{ id: string }>;
  const url = await studentLinkUrl(page, classId, roster[15]!.id);
  const phone = await pictureContext(browser, PHONE);
  try {
    const p = await phone.newPage();
    await p.goto(url);
    await expect(p.getByTestId('student-page')).toBeVisible();
    await reviewThemeOn(p, { [THEME]: FULL });
    await settle(p);
    const scrolled = await watchCelebration(p, async () => {
      await celebrateOn(p, 'A new achievement: Kind Friend!');
      await p.waitForTimeout(150);
      // The page is scrolled until the next box is exactly under a sprite.
      const moved = await p.evaluate((solid) => {
        const boxes = [...document.querySelectorAll(solid)].map((el) => el.getBoundingClientRect()).filter((r) => r.width > 40 && r.height > 20);
        for (const s of document.querySelectorAll('.cc-celebration__sprite')) {
          const r = s.getBoundingClientRect();
          const next = boxes.filter((b) => b.top > r.bottom && b.left < r.right && b.right > r.left).sort((a, b) => a.top - b.top)[0];
          if (!next) continue;
          const before = window.scrollY;
          window.scrollBy({ top: next.top - r.top, behavior: 'instant' });
          if (window.scrollY - before > next.top - r.bottom) return true;
        }
        return false;
      }, SOLID_SELECTOR);
      expect(moved, 'a box now lies under a sprite').toBe(true);
    });
    expect(scrolled.layouts).toEqual(['moment']);
    expect(scrolled.sprites).toBeGreaterThan(0);
    expect(scrolled.touched.length).toBeGreaterThan(0);
    expect(scrolled.stuck, scrolled.touched.join('; ')).toBeLessThan(SOON);
  } finally {
    await phone.close();
  }
  await startLesson(page);
  const ctx = await pictureContext(browser, BOARD);
  try {
    const d = await openBoard(ctx);
    await hideStudents(d);
    const opened = await watchCelebration(d, async () => {
      await celebrateOn(d, 'Well done!');
      await d.waitForTimeout(200);
      await d.getByTestId('timer').getByRole('button', { name: 'Set time' }).click();
    });
    expect(opened.layouts[0]).toBe('placed');
    expect(opened.touched.length).toBeGreaterThan(0);
    expect(opened.stuck, opened.touched.join('; ')).toBeLessThan(SOON);
  } finally {
    await ctx.close();
    await endActiveLessons(page);
  }
});

/** Where the words and the mascot are, at which size, and whether a word is broken in the middle. */
async function readWords(page: Page) {
  const at = await page.evaluate(() => {
    const words = document.querySelector<HTMLElement>('.cc-celebration__message')!;
    const range = document.createRange();
    range.selectNodeContents(words);
    const box = (r: DOMRect) => ({ x: r.left, y: r.top, w: r.width, h: r.height });
    const mascot = document.querySelector('.cc-celebration .cc-mascot');
    return { words: box(words.getBoundingClientRect()), text: box(range.getBoundingClientRect()), mascot: mascot && box(mascot.getBoundingClientRect()), font: parseFloat(getComputedStyle(words).fontSize) };
  });
  return { ...at, split: await splitWords(page, '.cc-celebration__message') };
}
function expectOnScreen(at: Awaited<ReturnType<typeof readWords>>, size: { width: number; height: number }, what: string) {
  for (const [name, b] of Object.entries({ words: at.words, text: at.text, mascot: at.mascot })) {
    if (!b) continue;
    expect(b.x, `${what}: ${name} left`).toBeGreaterThanOrEqual(0);
    expect(b.y, `${what}: ${name} top`).toBeGreaterThanOrEqual(0);
    expect(b.x + b.w, `${what}: ${name} right`).toBeLessThanOrEqual(size.width);
    expect(b.y + b.h, `${what}: ${name} bottom`).toBeLessThanOrEqual(size.height);
  }
  // The words are inside their own box.
  expect(at.text.y, what).toBeGreaterThanOrEqual(at.words.y - 1);
  expect(at.text.y + at.text.h, what).toBeLessThanOrEqual(at.words.y + at.words.h + 1);
  expect(at.text.w, what).toBeLessThanOrEqual(at.words.w + 1);
  expect(at.split, `${what}: words broken in the middle`).toEqual([]);
}
/** Fictional, as long as Turkish names get. */
const LONG_NAMES = Array.from({ length: 28 }, (_, i) => `${['Abdurrahman Çağrı', 'Zeynep Büşra', 'Muhammed Yiğit', 'Şerife Gülsüm'][i % 4]} ${['Büyükkaragözoğlu', 'Çalışkantürk', 'Öztürkmenoğlu', 'Karahasanoğlu', 'Yıldızeli'][i % 5]}`);

for (const [count, names] of [[19, 'ordinary'], [19, 'long'], [28, 'long']] as const)
  test(`the step card with ${count} ${names} names: the words are whole, the note stays above the scrim, the card is readable after it (THM-8)`, async ({ page, browser }) => {
    test.setTimeout(180_000);
    await login(page, 'english');
    // The note comes from the + of a student card, a setting of the class: this test needs it on.
    const boxesBefore = await setReminderBoxes(page, true);
    await startLesson(page);
    const ctx = await pictureContext(browser, BOARD);
    // The class with long names, and a give of another device that brought every child to a step.
    let students: Array<{ id: string; fullName: string }> = [];
    let reached = false;
    await ctx.route(`**/api/classroom/contexts/${contextId}/roster*`, async (route) => {
      const res = await route.fetch();
      const body = (await res.json()) as { students: typeof students };
      const from = body.students;
      students = Array.from({ length: count }, (_, i) => ({ ...from[i % from.length]!, id: i < from.length ? from[i]!.id : `made-up-${i}`, fullName: names === 'long' ? LONG_NAMES[i]! : from[i]!.fullName }));
      await route.fulfill({ response: res, json: { ...body, students } });
    });
    await ctx.route(`**/api/classroom/contexts/${contextId}/lesson`, async (route) => {
      const headers = route.request().headers();
      delete headers['if-none-match'];
      const res = await route.fetch({ headers });
      const body = (await res.json()) as { classPoints: Record<string, unknown> | null };
      const cues = students.map((s) => ({ key: `give:${s.id}:step`, batchId: 'give', studentId: s.id, stepId: 'step', kind: 'privilege', threshold: 100, label: { en: 'Choose a game', tr: 'Bir oyun seç' }, ageMs: 500 }));
      // Class Points are off in the demo class: the least a board needs of them.
      const points = { rules: [], totals: {}, recent: [], steps: [], reachedIds: {}, gives: [], ...body.classPoints, reached: reached ? cues : [] };
      await route.fulfill({ status: 200, headers: { ...res.headers(), etag: `"e2e-${reached}"` }, json: { ...body, classPoints: points } });
    });
    try {
      const d = await openBoard(ctx);
      await d.addStyleTag({ content: '.cc-toast { visibility: visible !important; }' });
      // A note with Undo: a tap on a student's button.
      await d.locator('.cc-student-card:not([data-absent])').first().getByRole('button', { name: /reminder|\+/iu }).first().click();
      const note = d.locator('.cc-toast[data-undo] .cc-toast__msg').first();
      await expect(note).toBeVisible();
      const card = d.getByTestId('step-celebration');
      let words: Awaited<ReturnType<typeof readWords>> | undefined;
      const w = await watchCelebration(d, async () => {
        reached = true;
        await expect(d.getByTestId('celebration')).toBeVisible({ timeout: 20_000 });
        // As soon as it is measured; its fade in needs no waiting for boxes.
        words = await readWords(d);
        const z = await d.evaluate(() => {
          const of = (sel: string) => Number(getComputedStyle(document.querySelector(sel)!).zIndex);
          return { note: of('.cc-toaster'), scrim: of('.cc-celebration'), card: of('.cc-modal-overlay') };
        });
        expect(z.note, 'the note is above the scrim').toBeGreaterThan(z.scrim);
        expect(z.scrim).toBeGreaterThan(z.card);
        await expect(note).toBeVisible();
      });
      await expectMoment(d, w, `step card, ${count} ${names} names`);
      expectOnScreen(words!, d.viewportSize()!, `${count} names`);
      console.log(`${count} ${names} names at 1536×703: words at ${words!.font.toFixed(1)} px, mascot ${words!.mascot ? Math.round(words!.mascot.w) : 'none'}`);
      test.info().annotations.push({ type: 'words', description: `${count} names at ${words!.font} px` });
      // Readable from across the room: never near the least size here.
      expect(words!.font).toBeGreaterThan(22);
      // The card stands there with every name, uncovered, for some seconds more. Ordinary names are all in view;
      // very long ones are reached by scrolling the card.
      await expect(card).toBeVisible();
      const text = card.getByTestId('step-celebration-text');
      for (const s of students) await expect(text).toContainText(s.fullName);
      const seen = await text.evaluate((el) => {
        const frame = el.closest('.cc-modal')!;
        const view = () => {
          const box = el.getBoundingClientRect();
          const f = frame.getBoundingClientRect();
          const at = (y: number) => el.contains(document.elementFromPoint(box.left + box.width / 2, y));
          return { first: box.top >= f.top && at(box.top + 8), last: box.bottom <= f.bottom && at(box.bottom - 8) };
        };
        const atOnce = view();
        // A framed dialog scrolls inside its outline (S56b), a plain one as a whole.
        const inner = el.closest('.cc-modal__scroll');
        const scroller = inner && getComputedStyle(inner).display !== 'contents' ? inner : frame;
        scroller.scrollTop = scroller.scrollHeight;
        const scrolled = view();
        return { first: atOnce.first, last: atOnce.last, lastScrolled: scrolled.last || atOnce.last, broken: el.scrollWidth > el.clientWidth + 1 };
      });
      expect(seen).toEqual({ first: true, last: names === 'ordinary', lastScrolled: true, broken: false });
      await d.waitForTimeout(3500);
      await expect(card).toBeVisible();
      await expect(d.getByTestId('celebration')).toHaveCount(0);
    } finally {
      await ctx.close();
      await endActiveLessons(page);
      await setReminderBoxes(page, boxesBefore);
    }
  });

test('200 % text on a 320 px phone: the words are whole and on the screen (THM-6, THM-8)', async ({ page, browser }) => {
  test.setTimeout(120_000);
  await login(page, 'english');
  const roster = (await api(page, 'GET', `/api/classroom/contexts/${contextId}/roster`)).body.students as Array<{ id: string }>;
  const url = await studentLinkUrl(page, classId, roster[14]!.id);
  const size = { width: 320, height: 568 };
  const ctx = await pictureContext(browser, { ...PHONE, viewport: size, reducedMotion: 'reduce' });
  try {
    const p = await ctx.newPage();
    await p.goto(url);
    await expect(p.getByTestId('student-page')).toBeVisible();
    await reviewThemeOn(p, { [THEME]: FULL });
    // At once, not from the next frame on: the engine measures with the root's size (reduced motion once held it back).
    expect(await p.evaluate(() => (document.documentElement.style.setProperty('--cc-text-scale', '2'), getComputedStyle(document.documentElement).fontSize))).toBe('36px');
    await setTextScale(p, 2);
    await settle(p);
    // With the least size of the letters that this screen has room for.
    for (const [message, least] of [['2 new achievements and 1 new reward!', 30], ['2 yeni başarı ve 1 yeni ödül!', 40], ['Yeni başarı: Çalışkan arkadaş!', 34], [`${LONG_NAMES.slice(0, 19).join(', ')} reached 100 points!`, 14], [`${LONG_NAMES.join(', ')} 100 puana ulaştı!`, 12]] as const) {
      await celebrateOn(p, message);
      const layer = p.getByTestId('celebration');
      await expect(layer).toContainText(message);
      const at = await readWords(p);
      expectOnScreen(at, size, message.slice(0, 40));
      expect(at.words.x, message.slice(0, 40)).toBeGreaterThanOrEqual(MOMENT_EDGE - 1);
      expect(at.font, message.slice(0, 40)).toBeGreaterThanOrEqual(least);
      console.log(`320×568 at 200 %: ${at.font.toFixed(1)} px, mascot ${at.mascot ? Math.round(at.mascot.w) : 'none'}: ${message.slice(0, 40)}`);
      await expect(layer).toHaveCount(0);
    }
  } finally {
    await ctx.close();
  }
});
test('ambient: clipped to the free space, paused while hidden; print and forced colours draw no decoration (THM-5, THM-8)', async ({ page, browser }) => {
  test.setTimeout(120_000);
  await login(page, 'english');
  await startLesson(page);
  const ctx = await pictureContext(browser, { ...BOARD, viewport: { width: 1920, height: 1080 } });
  try {
    const d = await openBoard(ctx);
    const ambient = d.getByTestId('theme-ambient');
    await expect(ambient).toHaveAttribute('data-running', 'true');
    // Each flight finishes once; the running layer must actually launch a new one when it lands.
    const flights = ambient.locator('.cc-ambient__sprite');
    await expect(flights.first()).toBeAttached();
    const oldId = await flights.first().getAttribute('data-flight');
    await flights.first().evaluate((s) => {
      const a = s.getAnimations().find((anim): anim is CSSAnimation => anim instanceof CSSAnimation && anim.animationName === 'cc-ambient-flight')!;
      if (a.effect!.getTiming().iterations !== 1) throw Error('A flight repeats instead of releasing its place');
      a.finish();
    });
    await expect(ambient.locator(`[data-flight="${oldId}"]`)).toHaveCount(0);
    await expect(flights.first()).toBeAttached();
    const clip = await ambient.evaluate((layer, { solid, clear }) => {
      const free = new Path2D(/path\("([^"]+)"\)/u.exec(getComputedStyle(layer).clipPath)![1]!);
      const c = document.createElement('canvas').getContext('2d')!;
      const rects = [...document.querySelectorAll(solid)].filter((el) => el.checkVisibility({ visibilityProperty: true })).map((el) => el.getBoundingClientRect()).filter((r) => r.width > 1 && r.height > 1);
      // Sample every 4 px: the clip excludes boxes and the focus ring margin (outward rounding aside).
      let inBox = 0;
      let lost = 0;
      let open = 0;
      for (let y = 2; y < window.innerHeight; y += 4)
        for (let x = 2; x < window.innerWidth; x += 4) {
          const free1 = c.isPointInPath(free, x, y);
          if (free1) open++;
          const inPaddedBox = (margin: number) => rects.some((r) =>
            x > r.left - margin && x < r.right + margin && y > r.top - margin && y < r.bottom + margin);
          if (free1 && inPaddedBox(clear)) inBox++;
          if (!free1 && !inPaddedBox(clear + 1)) lost++;
        }
      return { inBox, lost, some: open > 0 };
    }, { solid: SOLID_SELECTOR, clear: CLIP_CLEAR });
    expect(clip).toEqual({ inBox: 0, lost: 0, some: true });
    // Sample the CSS interpolator itself: the entire sprite including all of its art layers stays
    // at the planned clearance, even in between waypoints. Do not wait for the old show/hide poll.
    const touched = await ambient.evaluate((layer, solid) => {
      const boxes = [...document.querySelectorAll(solid)].filter((el) => el.checkVisibility({ visibilityProperty: true }))
        .map((el) => el.getBoundingClientRect()).filter((r) => r.width > 1 && r.height > 1);
      const running = layer.getAnimations({ subtree: true }).filter((a) => a instanceof CSSAnimation);
      const failures: string[] = [];
      for (let frame = 1; frame < 100; frame++) {
        for (const a of running) {
          const timing = a.effect!.getTiming();
          a.currentTime = Number(timing.duration) * frame / 100 + Number(timing.delay);
        }
        for (const el of layer.querySelectorAll('.cc-ambient__art')) {
          const r = el.getBoundingClientRect();
          if (boxes.some((b) => r.left < b.right + 27 && b.left - 27 < r.right && r.top < b.bottom + 27 && b.top - 27 < r.bottom)) failures.push(`${frame}:${el.parentElement?.parentElement?.getAttribute('data-move')}`);
        }
      }
      return failures;
    }, SOLID_SELECTOR);
    expect(touched, 'visible sprites, including their full wings, keep clearance on the whole route').toEqual([]);
    await d.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await expect(ambient).toHaveAttribute('data-running', 'false');
    // Polled: a fade that had begun may still end.
    await expect.poll(() => ambient.evaluate((l) => l.getAnimations({ subtree: true }).filter((a) => a.playState === 'running').length)).toBe(0);

    const drawn = () => d.evaluate(() => ['.cc-top-band', '.cc-ambient', '.cc-celebration__sprite', '.cc-celebration'].filter((sel) => [...document.querySelectorAll(sel)].some((el) => el.getClientRects().length > 0)));
    await hideStudents(d);
    await setQuote(d, 'Be kind.');
    await celebrateOn(d);
    expect(await drawn()).toEqual(['.cc-top-band', '.cc-ambient', '.cc-celebration__sprite', '.cc-celebration']);
    await d.emulateMedia({ forcedColors: 'active' });
    expect(await drawn()).toEqual(['.cc-celebration']);
    await d.emulateMedia({ forcedColors: null, media: 'print' });
    expect(await drawn()).toEqual([]);
  } finally {
    await ctx.close();
    await endActiveLessons(page);
  }
});

test('S61: a button press, inner scroll and lesson timer do not blink away unrelated flights (THM-5, THM-8)', async ({ page, browser }) => {
  await login(page, 'english');
  await startLesson(page);
  const ctx = await browser.newContext({ ...BOARD, viewport: { width: 1920, height: 1080 } });
  try {
    const d = await openBoard(ctx);
    await hideStudents(d);
    const timer = d.getByTestId('timer');
    const digits = timer.getByTestId('timer-digits');
    const before = await digits.textContent();
    // Put an actual transitioning button and an overflowing list inside an existing solid timer box.
    // Neither can extend that box's reach. Scrolling it does not move the display's background.
    await timer.evaluate((host) => {
      const port = document.createElement('div');
      port.id = 's61-scroll-test';
      port.style.cssText = 'position:absolute;inset:10px auto auto 10px;width:34px;height:30px;overflow:auto';
      const list = document.createElement('div');
      list.style.height = '300px';
      const button = document.createElement('button');
      button.type = 'button';
      button.setAttribute('aria-label', 'Scroll probe');
      button.style.cssText = 'width:20px;height:16px;transition:transform 150ms linear';
      button.addEventListener('click', () => { button.style.transform = 'translateX(2px)'; });
      list.append(button);
      port.append(list);
      host.style.position = 'relative';
      host.append(port);
    });
    const layer = d.getByTestId('theme-ambient');
    await expect.poll(() => layer.evaluate((el) => [...el.children].some((s) => {
      const a = s.getAnimations().find((a) => a instanceof CSSAnimation && a.animationName === 'cc-ambient-flight');
      const progress = a?.effect?.getComputedTiming().progress;
      return progress != null && progress > 0.07 && progress < 0.25 && Number(getComputedStyle(s).opacity) > 0.5;
    }))).toBe(true);
    const observation = layer.evaluate((el) => new Promise<{ id: string | null; lost: number; count: number }>((resolve) => {
      const chosen = [...el.children].find((s) => {
        const a = s.getAnimations().find((a) => a instanceof CSSAnimation && a.animationName === 'cc-ambient-flight');
        const progress = a?.effect?.getComputedTiming().progress;
        return progress != null && progress > 0.07 && progress < 0.27 && Number(getComputedStyle(s).opacity) > 0.5;
      })!;
      const id = chosen.getAttribute('data-flight');
      let lost = 0, count = 0;
      const end = performance.now() + 1400;
      const frame = () => {
        const art = chosen.firstElementChild!;
        if (!chosen.isConnected || chosen.hasAttribute('data-retiring') || getComputedStyle(chosen).visibility === 'hidden' ||
            Number(getComputedStyle(chosen).opacity) < 0.05 || Number(getComputedStyle(art).opacity) < 0.95) lost++;
        count++;
        if (performance.now() >= end) resolve({ id, lost, count });
        else requestAnimationFrame(frame);
      };
      document.querySelector<HTMLButtonElement>('#s61-scroll-test button')!.click();
      const port = document.getElementById('s61-scroll-test')!;
      port.scrollTop = 80;
      frame();
    }));
    await timer.getByRole('button', { name: 'Start', exact: true }).click();
    const { id, lost, count } = await observation;
    await expect(digits).not.toHaveText(before ?? '');
    expect(id).not.toBeNull();
    expect(count).toBeGreaterThan(10);
    expect(lost).toBe(0);
    await expect(layer.locator(`[data-flight="${id}"]`)).toHaveCount(1);
  } finally {
    await ctx.close();
  }
});

test('S61: built-in wings beat and glide, and a new opening does not reuse the old routes (THM-1, THM-8)', async ({ page, browser }) => {
  test.setTimeout(120_000);
  await login(page, 'english');
  await startLesson(page);
  const contexts: BrowserContext[] = [];
  try {
    for (const [key, parts] of [['explorer', ['body', 'wing']], ['football', ['left', 'right']]] as const) {
      await classTheme(browser, key);
      const open = async () => {
        // A fresh opening has its own device preferences; the first opening hid students.
        const ctx = await browser.newContext({ ...BOARD, viewport: { width: 1920, height: 1080 } });
        contexts.push(ctx);
        const d = await openBoard(ctx);
        await hideStudents(d);
        return d;
      };
      const first = await open();
      const moving = first.locator('.cc-ambient__sprite[data-move="flap"]').first();
      await expect(moving).toBeAttached();
      expect(await moving.locator('img').evaluateAll((images) => images.map((i) => i.getAttribute('data-part')))).toEqual([...parts]);
      const motion = await moving.evaluate((s, solid) => {
        const frame = (t: number) => {
          for (const a of s.getAnimations({ subtree: true })) {
            if (!(a instanceof CSSAnimation)) continue;
            a.currentTime = Number(a.effect!.getTiming().delay) + (a.animationName === 'cc-ambient-flight' ? 3300 : t);
          }
          return [...s.querySelectorAll('img')].map((el) => {
            const transform = getComputedStyle(el).transform;
            // The browser can serialize a resting transform as "none" or an identity matrix.
            const matrix = new DOMMatrixReadOnly(transform === 'none' ? undefined : transform);
            const { width, height } = el.getBoundingClientRect();
            return { transform: matrix.toString(), width, height };
          });
        };
        const spread = frame(0);
        const folded = frame(375);
        const glide = frame(2800);
        const art = [...s.querySelectorAll('img')].map((el) => el.getBoundingClientRect());
        const boxes = [...document.querySelectorAll(solid)].filter((el) => el.checkVisibility({ visibilityProperty: true }))
          .map((el) => el.getBoundingClientRect()).filter((r) => r.width > 1 && r.height > 1);
        const touches = art.some((r) => boxes.some((b) => r.left < b.right && b.left < r.right && r.top < b.bottom && b.top < r.bottom));
        const travel = s.getAnimations().find((a) => a instanceof CSSAnimation && a.animationName === 'cc-ambient-flight')!;
        const timing = travel.effect!.getTiming();
        const point = (p: number) => {
          travel.currentTime = Number(timing.delay) + p * Number(timing.duration);
          const rect = s.getBoundingClientRect();
          return { x: rect.x, y: rect.y };
        };
        const a = point(0.2), b = point(0.8);
        return { spread, folded, glide, touches, travelled: Math.hypot(a.x - b.x, a.y - b.y) };
      }, SOLID_SELECTOR);
      expect(motion.travelled).toBeGreaterThan(30);
      expect(motion.spread).toEqual(motion.glide);
      expect(motion.folded).not.toEqual(motion.spread);
      expect(motion.touches).toBe(false);
      const routes = (d: Page) => d.locator('.cc-ambient__sprite').evaluateAll((els) => els.map((el) => el.getAttribute('style')));
      const before = await routes(first);
      await first.context().close();
      const second = await open();
      await expect(second.locator('.cc-ambient__sprite').first()).toBeAttached();
      expect(await routes(second)).not.toEqual(before);
      await second.context().close();
    }
  } finally {
    for (const ctx of contexts) await ctx.close();
    await classTheme(browser, THEME);
  }
});

test('S61: the celebration changes pose, lands twice and stays clear for the full placed turn (THM-5, THM-8)', async ({ page, browser }) => {
  test.setTimeout(120_000);
  await login(page, 'english');
  await startLesson(page);
  const ctx = await browser.newContext({ ...BOARD, viewport: { width: 1920, height: 1080 } });
  try {
    const d = await openBoard(ctx);
    await hideStudents(d);
    await d.waitForTimeout(1500); // Staff idle decode; the test asserts the pair really appears.
    const sample = d.evaluate((solid) => new Promise<{ changes: string[]; heights: number[]; touches: number; both: number }>((resolve) => {
      const changes: string[] = [];
      const heights: number[] = [];
      let touches = 0, both = 0;
      const start = performance.now();
      const frame = () => {
        const m = document.querySelector('.cc-celebration[data-layout="placed"] .cc-mascot--beat');
        if (m) {
          const air = m.getBoundingClientRect();
          const boxes = [...document.querySelectorAll(solid)].filter((el) => el.checkVisibility({ visibilityProperty: true }))
            .map((el) => el.getBoundingClientRect()).filter((r) => r.width > 1 && r.height > 1);
          if (boxes.some((b) => air.left < b.right && b.left < air.right && air.top < b.bottom && b.top < air.bottom)) touches++;
          const poses = [...m.querySelectorAll('img')].filter((el) => getComputedStyle(el).visibility === 'visible');
          if (poses.length !== 1 || !(poses[0] as HTMLImageElement | undefined)?.naturalWidth) both++;
          const shown = poses[0]?.getAttribute('data-pose');
          if (shown && shown !== changes.at(-1)) changes.push(shown);
          heights.push(air.bottom);
        }
        if (performance.now() - start > 4000 || heights.length && !m) resolve({ changes, heights, touches, both });
        else requestAnimationFrame(frame);
      };
      frame();
    }), SOLID_SELECTOR);
    await celebrateOn(d);
    const { changes, heights, touches, both } = await sample;
    expect(changes).toEqual(['cheer', 'celebrate', 'cheer', 'celebrate', 'cheer']);
    expect(touches).toBe(0);
    expect(both).toBe(0);
    expect(Math.max(...heights) - Math.min(...heights)).toBeGreaterThan(5);
    expect(Math.abs(heights[0]! - heights.at(-1)!)).toBeLessThan(2);
  } finally {
    await ctx.close();
  }
});

for (const change of ['dialog', 'turned phone', '200% text'] as const) {
  test(`S61: flights keep the focus margin clear during ${change} (THM-5, THM-8)`, async ({ page, browser }) => {
    await login(page, 'english');
    await startLesson(page);
    const ctx = await browser.newContext({ ...(change === 'turned phone' ? PHONE : BOARD), viewport: { width: 1920, height: 1080 } });
    try {
      const d = await openBoard(ctx);
      // The dialog needs a student; the wide board also has enough room for a first flight.
      if (change !== 'dialog') await hideStudents(d);
      const layer = d.getByTestId('theme-ambient');
      await expect.poll(() => layer.locator('.cc-ambient__sprite').evaluateAll((sprites) =>
        sprites.some((s) => Number(getComputedStyle(s).opacity) >= 0.6))).toBe(true);
      const sample = d.evaluate(async ({ selector, clear }) => {
        const end = performance.now() + 2500;
        const touched = new Set<string>();
        let frames = 0, visible = 0;
        let beforeChange = true;
        const width = innerWidth;
        for (;;) {
          const changed = innerWidth !== width || document.documentElement.dataset.text === 'large' ||
            Boolean(document.querySelector('.cc-modal'));
          if (changed) beforeChange = false;
          const boxes = [...document.querySelectorAll(selector)].filter((el) => el.checkVisibility({ visibilityProperty: true }))
            .map((el) => el.getBoundingClientRect()).filter((r) => r.width > 1 && r.height > 1);
          for (const art of document.querySelectorAll('.cc-ambient__art')) {
            const sprite = art.closest('.cc-ambient__sprite')!;
            if (getComputedStyle(sprite).visibility !== 'visible' || Number(getComputedStyle(sprite).opacity) === 0) continue;
            if (beforeChange) visible++;
            const r = art.getBoundingClientRect();
            if (boxes.some((b) => r.left < b.right + clear && b.left - clear < r.right && r.top < b.bottom + clear && b.top - clear < r.bottom)) {
              touched.add(sprite.getAttribute('data-move') ?? 'unknown');
            }
          }
          if (changed) frames++;
          if (performance.now() >= end) return { frames, visible, touched: [...touched] };
          await new Promise(requestAnimationFrame);
        }
      }, { selector: SOLID_SELECTOR, clear: CLIP_CLEAR });
      if (change === 'dialog') {
        await d.locator('.cc-student-card').first().getByTestId('student-card-name').click();
        await expect(d.getByTestId('classroom-student-card')).toBeVisible();
      } else if (change === 'turned phone') {
        await d.setViewportSize({ width: 390, height: 844 });
        await d.setViewportSize({ width: 844, height: 390 });
      } else {
        await setTextScale(d, 2);
      }
      const result = await sample;
      expect(result.visible, 'art in flight before the change').toBeGreaterThan(0);
      expect(result.frames, 'frames after the change').toBeGreaterThan(0);
      expect(result.touched).toEqual([]);
      // A tight viewport or open modal can legitimately reserve all free space. After the
      // change clears, require actual art again, not just an attached, empty ambient layer.
      if (change === 'dialog') {
        await d.keyboard.press('Escape');
        await expect(d.getByTestId('classroom-student-card')).toHaveCount(0);
      } else if (change === 'turned phone') {
        await d.setViewportSize({ width: 1920, height: 1080 });
      } else {
        await setTextScale(d, 1);
      }
      await expect.poll(() => layer.locator('.cc-ambient__sprite').evaluateAll((sprites) => sprites.some((s) =>
        Number(getComputedStyle(s).opacity) >= 0.6 && Boolean(s.querySelector('img')?.naturalWidth))),
      { timeout: 12_000 }).toBe(true);
    } finally {
      await ctx.close();
      await endActiveLessons(page);
    }
  });
}

test('S61: the finished timer and overflowing sticky roster leave room for whole flights (THM-8)', async ({ page, browser }) => {
  await login(page, 'english');
  await ensurePin(page);
  const lessonId = await startLesson(page);
  const ctx = await browser.newContext(BOARD);
  try {
    await classTheme(browser, 'football');
    const d = await openBoard(ctx);
    const command = async (type: string, args: Record<string, unknown> = {}) => {
      const res = await api(page, 'POST', '/api/commands', { commands: [{ opId: randomUUID(), type, contextId, lessonId,
        payload: { contextId, lessonId, ...args } }] });
      expect(res.body.results[0].ok).toBe(true);
    };
    await command('lesson.timer.set', { durationMs: 1000 });
    await command('lesson.timer.start');
    await expect(d.locator('.cc-timer[data-finished]')).toBeVisible({ timeout: 20_000 });
    const scroller = d.locator('[data-box="core.students"] .cc-lesson-box__body');
    // Card fit can leave spare pixels. Introduce just one pixel of overflow in that case;
    // a whole synthetic extra page would let every row sweep through almost the entire port.
    await scroller.evaluate((el) => {
      if (el.scrollHeight > el.clientHeight) return;
      (el as HTMLElement).style.position = 'relative';
      const tail = document.createElement('div');
      tail.style.cssText = `position:absolute;pointer-events:none;left:0;top:${el.clientHeight}px;width:1px;height:1px`;
      el.append(tail);
    });
    await expect.poll(() => scroller.evaluate((el) => el.scrollHeight - el.clientHeight),
      { message: 'the finished timer case has a genuinely overflowing roster' }).toBeGreaterThan(0);
    expect(await scroller.locator('.cc-students-box__head').evaluate((el) => getComputedStyle(el).position)).toBe('sticky');
    await scroller.evaluate((el) => { el.scrollTop = 1; });
    await expect.poll(() => d.locator('.cc-ambient__sprite').evaluateAll((sprites) =>
      sprites.some((s) => Number(getComputedStyle(s).opacity) >= 0.6 && Boolean(s.querySelector('img')?.naturalWidth))),
    { timeout: 12_000 }).toBe(true);
  } finally {
    await ctx.close();
    await classTheme(browser, THEME);
    await endActiveLessons(page);
  }
});

test('S61: Simple look keeps both scrim fades without moving pictures (THM-7, THM-8)', async ({ page, browser }) => {
  await login(page, 'english');
  await ensurePin(page);
  await startLesson(page);
  const ctx = await browser.newContext(BOARD);
  const display = (simpleLook: boolean) => api(page, 'PUT', `/api/teacher/classes/${classId}/display`, { simpleLook });
  try {
    expect((await display(true)).status).toBe(200);
    const d = await ctx.newPage();
    await login(d, 'english');
    await d.goto('/classroom');
    await d.getByRole('button', { name: /^3-A · English/u }).first().click();
    await expect(d.getByTestId('lesson-dashboard')).toBeVisible();
    await expect(d.locator('html')).toHaveAttribute('data-deco', 'simple');
    await d.evaluate(() => {
      // Force the short moment, regardless of how tightly this platform can lay out the class.
      const solid = document.body.appendChild(document.createElement('div'));
      solid.setAttribute('data-cc-solid', '');
      solid.style.cssText = 'position:fixed;inset:0;pointer-events:none';
    });
    // Playwright's assertion polls can skip a 210 ms exit. Record both states at the DOM change.
    const fades = await d.evaluateHandle(() => {
      type Fade = { animation: string; duration: string; still: boolean; beating: boolean };
      const phases: { enter?: Fade; leave?: Fade } = {};
      new MutationObserver((_, observer) => {
        const layer = document.querySelector('[data-testid="celebration"][data-layout="moment"]');
        if (!layer) {
          if (phases.enter) observer.disconnect();
          return;
        }
        const phase = layer.hasAttribute('data-leaving') ? 'leave' : 'enter';
        if (phases[phase]) return;
        const css = getComputedStyle(layer);
        phases[phase] = { animation: css.animationName, duration: css.animationDuration,
          still: layer.hasAttribute('data-still'), beating: Boolean(layer.querySelector('.cc-mascot--beat')) };
      }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-layout', 'data-leaving'] });
      return phases;
    });
    await celebrateOn(d);
    await expect.poll(() => fades.jsonValue()).toEqual({
      enter: { animation: 'cc-celebration-in', duration: '0.17s', still: true, beating: false },
      leave: { animation: 'cc-celebration-out', duration: '0.21s', still: true, beating: false },
    });
    await expect(d.getByTestId('celebration')).toHaveCount(0);
  } finally {
    await ctx.close();
    await display(false);
    await endActiveLessons(page);
  }
});

test('S61: a side-layout dancer never meets its own banner (THM-8)', async ({ page, browser }) => {
  await login(page, 'english');
  await startLesson(page);
  const ctx = await browser.newContext({ ...BOARD, viewport: { width: 1920, height: 1080 } });
  try {
    await classTheme(browser, 'football');
    const d = await openBoard(ctx);
    await d.addStyleTag({ content: '[data-cc-solid]:not([data-s61-band]) { visibility: hidden !important; }' });
    await d.evaluate(() => {
      // Wide, low opening: fits a side group, not an upright group.
      for (const y of ['top:0;height:420px', 'top:630px;bottom:0']) {
        const band = document.body.appendChild(document.createElement('div'));
        band.setAttribute('data-cc-solid', '');
        band.setAttribute('data-s61-band', '');
        band.style.cssText = `position:fixed;left:0;right:0;pointer-events:none;${y}`;
      }
    });
    await d.waitForTimeout(1500); // Use the decoded pair, rather than testing the small unpaired hop.
    await celebrateOn(d, 'Well done!');
    const group = d.getByTestId('celebration').locator('.cc-celebration__group[data-side]');
    const mascot = group.locator('.cc-mascot[data-beat-pair]');
    await expect(mascot).toBeAttached();
    const samples = await mascot.evaluate((m) => {
      const banner = m.parentElement!.querySelector('.cc-celebration__message')!.getBoundingClientRect();
      const dance = m.getAnimations().find((a) => a instanceof CSSAnimation)!;
      dance.pause();
      const duration = Number(dance.effect!.getTiming().duration);
      dance.currentTime = 0;
      const gap = banner.left - m.getBoundingClientRect().right;
      let nearest = Infinity;
      for (let i = 0; i <= 100; i++) {
        dance.currentTime = i * duration / 100;
        nearest = Math.min(nearest, banner.left - m.getBoundingClientRect().right);
      }
      return { gap, nearest, size: (m as HTMLElement).offsetWidth };
    });
    // The untouched gap contains the documented side reserve, not just the group gap.
    expect(samples.gap).toBeGreaterThanOrEqual(11 + samples.size * 0.19);
    expect(samples.nearest).toBeGreaterThan(0);
  } finally {
    await ctx.close();
    await classTheme(browser, THEME);
    await endActiveLessons(page);
  }
});

/** The built-in themes; the slots each fills come from its acceptance data. */
const FINISHED = THEME_KEYS;
const SPRITES = new Set(['ambient.sprites', 'celebration.sprites']);
/** The theme as it is committed against itself with transparent pictures. The surface texture stays: it is the one picture meant to lie under text (its contrast is tested on its pixels). */
async function ownPatches(p: Page, key: string): Promise<{ on: Record<string, unknown>; off: Record<string, unknown> }> {
  const { acceptance } = (await import(pathToFileURL(join(THEME_DIR, key, 'acceptance.ts')).href)) as { acceptance: ThemeAcceptance };
  const texture = await p.evaluate(() => /url\("([^"]+)"\)/u.exec(getComputedStyle(document.documentElement).getPropertyValue('--cc-pic-texture'))?.[1] ?? null);
  const pictures: Record<string, string | string[]> = {};
  for (const slot of acceptance.slots) if (slot !== 'texture') pictures[slot] = SPRITES.has(slot) ? [blank(art('sprite'))] : blank(art('mascot'));
  if (texture) pictures.texture = texture;
  return { on: {}, off: { [key]: { pictures } } };
}

for (const own of [null, ...FINISHED])
test(`composite check${own ? `, ${own} as committed` : ''}: pictures change no pixel of a text, a control or a focus ring (THM-8)`, async ({ page, browser }) => {
  test.setTimeout(own ? 480_000 : 240_000);
  await login(page, 'english');
  await startLesson(page);
  const roster = (await api(page, 'GET', `/api/classroom/contexts/${contextId}/roster`)).body.students as Array<{ id: string }>;
  const url = await studentLinkUrl(page, classId, roster[17]!.id);

  /**
   * With and without pictures. On the student page some headings stand on the page itself, whose faint pattern
   * tile is its ground at every level (S56a; its contrast is checked with the tokens).
   */
  const compare = async (p: Page, screen: string, ground: 'scene' | 'pattern') => {
    const patches = own ? await ownPatches(p, own) : { on: { [THEME]: FULL }, off: { [THEME]: CLEAR } };
    const show = async (patch: typeof FULL | typeof CLEAR) => {
      await reviewThemeOn(p, patch === FULL ? patches.on : patches.off);
      await p.waitForTimeout(500);
      return pixels(p);
    };
    const boxes = (await textAndControlBoxes(p)).filter((b) => ground === 'scene' || !b.onPage);
    expect(boxes.length, `${screen}: texts and controls`).toBeGreaterThan(5);
    const on = await show(FULL);
    const off = await show(CLEAR);
    expect(differs(on, off), `${screen}: the pictures are really on`).toBe(true);
    expect.soft(changed(on, off, boxes, own ? 8 : 0), `${screen}: texts and controls`).toEqual([]);
    // Focus rings: the pixels that are fully the ring's colour without pictures are so with them.
    const targets = (await p.locator('button:visible, a[href]:visible').all()).filter((_, i) => i % 6 === 0).slice(0, 6);
    for (const target of targets) {
      await p.keyboard.press('Shift');
      await target.focus();
      const label = `${screen}: ring of "${await target.evaluate((el) => (el.textContent ?? '').trim().slice(0, 30))}"`;
      const ring = await target.evaluate((el) => {
        const cs = getComputedStyle(el);
        const r = el.getBoundingClientRect();
        const w = Math.ceil(parseFloat(cs.outlineWidth) + parseFloat(cs.outlineOffset)) + 1;
        const [red, green, blue] = cs.outlineColor.match(/\d+/gu)!.map(Number) as [number, number, number];
        return { rgb: red * 65536 + green * 256 + blue, on: cs.outlineStyle !== 'none', l: Math.max(0, Math.floor(r.left) - w), t: Math.max(0, Math.floor(r.top) - w), r: Math.min(window.innerWidth, Math.ceil(r.right) + w), b: Math.min(window.innerHeight, Math.ceil(r.bottom) + w) };
      });
      expect(ring.on, label).toBe(true);
      const without = await show(CLEAR);
      const withPictures = await show(FULL);
      let n = 0;
      let lost = 0;
      for (let y = ring.t; y < ring.b; y++)
        for (let x = ring.l; x < ring.r; x++) {
          if (pixel(without, x, y) !== ring.rgb) continue;
          n++;
          // A pixel at the ring's edge may hold a trace of what is behind it: more than 3 % of a channel is a leak.
          const at = (y * withPictures.width + x) * 3;
          if ([16, 8, 0].some((shift, c) => Math.abs(withPictures.data[at + c]! - ((ring.rgb >> shift) & 255)) > 8)) lost++;
        }
      expect.soft({ drawn: n > 0, lost }, label).toEqual({ drawn: true, lost: 0 });
    }
    await show(FULL);
  };
  /** The same screen before and during a celebration in a free place. */
  const compareCelebration = async (p: Page, screen: string) => {
    const boxes = await textAndControlBoxes(p);
    const quiet = await pixels(p);
    await celebrateOn(p);
    await p.waitForTimeout(500);
    const busy = await pixels(p);
    await expect(p.getByTestId('celebration')).toHaveAttribute('data-layout', 'placed');
    expect(differs(quiet, busy)).toBe(true);
    expect(changed(quiet, busy, boxes), screen).toEqual([]);
  };

  try {
    if (own) await classTheme(browser, own);
    // The board with its band and its ambient sprites, the clock standing still. A committed theme: at the brief's viewports.
    for (const viewport of own ? BRIEF_BOARDS : [{ width: 1920, height: 1080 }]) {
      const ctx = await pictureContext(browser, { ...BOARD, viewport });
      await ctx.clock.setFixedTime(new Date());
      try {
        const d = await openBoard(ctx);
        const board = `classroom board ${viewport.width}×${viewport.height}`;
        await expect(d.locator('html')).toHaveAttribute('data-theme', own ?? THEME);
        await setQuote(d, 'Be kind.');
        if (!own) await expect(d.getByTestId('top-band')).toBeVisible();
        await compare(d, board, 'scene');
        // During a celebration in a free place too.
        await hideStudents(d);
        await compareCelebration(d, `${board} in a celebration`);
      } finally {
        await ctx.close();
      }
    }
    const phone = await pictureContext(browser, PHONE);
    try {
      const p = await phone.newPage();
      await p.goto(url);
      await expect(p.getByTestId('student-page')).toBeVisible();
      await expect(p.locator('html')).toHaveAttribute('data-theme', own ?? THEME);
      await reviewThemeOn(p, own ? {} : { [THEME]: FULL });
      await settle(p);
      await expect(p.getByTestId('celebration')).toHaveCount(0);
      await compare(p, 'student page', 'pattern');
      await p.addStyleTag({ content: '[data-testid="student-page"] > :nth-child(n + 2) { display: none !important; }' });
      await p.waitForTimeout(500);
      await compareCelebration(p, 'short student page in a celebration');
    } finally {
      await phone.close();
    }
  } finally {
    if (own) await classTheme(browser, THEME);
    await endActiveLessons(page);
  }
});

test('a focus ring on the scene stands on the surface colour, whole on every side, and moves nothing (THM-8, D-324)', async ({ page, browser }) => {
  test.setTimeout(300_000);
  await login(page, 'english');
  // "Set a goal" stands free on the scene: the module is on for this test.
  const modules = async () => (await api(page, 'GET', `/api/teacher/contexts/${contextId}/modules`)).body.modules as Array<{ module: string; enabled: boolean; config: Record<string, unknown> | null }>;
  const goals = (await modules()).find((m) => m.module === 'lessonGoals')!;
  const setGoals = async (enabled: boolean) => expect((await api(page, 'PUT', `/api/teacher/contexts/${contextId}/modules/lessonGoals`, { enabled, config: goals.config })).status).toBe(200);
  await setGoals(true);
  const boxesBefore = await setReminderBoxes(page, true);
  await startLesson(page);
  const ctx = await browser.newContext({ ...BOARD, reducedMotion: 'reduce' });
  try {
    for (const key of THEME_KEYS) {
      await classTheme(browser, key);
      const d = await openBoard(ctx);
      await expect(d.locator('html')).toHaveAttribute('data-theme', key);
      const adds = d.locator('.cc-student-card__add');
      const targets = {
        'the + of the first card': adds.first(),
        'the + of the last card': adds.last(),
        'a class tab': d.getByRole('button', { name: /^2-D · English/u }).first(),
        'the current class tab': d.getByRole('button', { name: /^3-A · English/u }).first(),
        'Choose a topic': d.getByRole('button', { name: 'Choose a topic' }).first(),
        'Set a goal': d.getByRole('button', { name: 'Set a goal' }).first(),
      };
      const places = () => d.evaluate(() => [...document.querySelectorAll('.cc-student-card, .cc-lesson-box, button')].map((el) => { const r = el.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map(Math.round).join(','); }));
      for (const [name, target] of Object.entries(targets)) {
        const label = `${key}: ${name}`;
        await expect(target, label).toBeVisible();
        await d.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
        const before = await places();
        await d.keyboard.press('Shift');
        await target.focus();
        await d.waitForTimeout(150);
        expect(await places(), `${label}: nothing moves`).toEqual(before);
        const ring = await target.evaluate(async (el: HTMLElement) => {
          const r = el.getBoundingClientRect();
          const rgb = (c: string) => { const [a, b, g] = c.match(/\d+/gu)!.map(Number) as [number, number, number]; return a * 65536 + b * 256 + g; };
          const probe = document.body.appendChild(document.createElement('i'));
          probe.style.color = 'var(--cc-surface)';
          const surface = rgb(getComputedStyle(probe).color);
          probe.remove();
          // A control with a shadow of its own keeps it beside the halo.
          // (Read after a moment: a change takes 0.01 ms under reduced motion.)
          const later = () => new Promise((done) => setTimeout(done, 60));
          el.style.setProperty('--cc-own-shadow', '0 0 0 3px rgb(1, 2, 3)');
          await later();
          const both = getComputedStyle(el).boxShadow;
          el.style.removeProperty('--cc-own-shadow');
          await later();
          return { x: r.left, y: r.top, r: r.right, b: r.bottom, rgb: rgb(getComputedStyle(el).outlineColor), surface, both };
        });
        expect(ring.both, label).toContain('8px');
        expect(ring.both, label).toContain('rgb(1, 2, 3)');
        const shown = await pixels(d);
        /** The pixel `off` px outside the middle of each side. */
        const at = (off: number) => {
          const [mx, my] = [Math.round((ring.x + ring.r) / 2), Math.round((ring.y + ring.b) / 2)];
          return { left: [Math.round(ring.x) - off - 1, my], right: [Math.round(ring.r) + off, my], top: [mx, Math.round(ring.y) - off - 1], bottom: [mx, Math.round(ring.b) + off] } as Record<string, [number, number]>;
        };
        // (A control on a part of a pixel mixes the ring's edge by a level or two: more than 3 % of a channel is no ring.)
        const off = (a: number, b: number) => Math.max(...[16, 8, 0].map((shift) => Math.abs(((a >> shift) & 255) - ((b >> shift) & 255))));
        for (const [side, [x, y]] of Object.entries(at(4))) expect.soft(off(pixel(shown, x, y), ring.rgb), `${label}: the ring on the ${side}`).toBeLessThanOrEqual(8);
        if (!FINISHED.includes(key)) continue;
        // No picture under the ring or right beside it: the same pixels without the theme's pictures.
        const patches = await ownPatches(d, key);
        await reviewThemeOn(d, patches.off);
        await d.waitForTimeout(400);
        const plain = await pixels(d);
        await reviewThemeOn(d, patches.on);
        await d.waitForTimeout(400);
        expect(differs(shown, plain), `${label}: the pictures are really on`).toBe(true);
        for (const px of [1, 2, 3, 4, 5, 6]) for (const [side, [x, y]] of Object.entries(at(px))) expect.soft(pixel(shown, x, y), `${label}: ${px} px off the ${side}`).toBe(pixel(plain, x, y));
      }
      // Forced colours drop the halo and keep the ring.
      await d.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
      const forced = await adds.last().evaluate((el: HTMLElement) => { el.focus(); const cs = getComputedStyle(el); return { shadow: cs.boxShadow, style: cs.outlineStyle, width: parseFloat(cs.outlineWidth) }; });
      expect(forced, key).toMatchObject({ shadow: 'none', style: 'solid' });
      expect(forced.width, key).toBeGreaterThanOrEqual(3);
      await d.close();
    }
  } finally {
    await ctx.close();
    await classTheme(browser, THEME);
    await endActiveLessons(page);
    await setReminderBoxes(page, boxesBefore);
    await setGoals(goals.enabled);
  }
});

test('finding the free place is quick on the 1536 board (logged)', async ({ page, browser }) => {
  test.setTimeout(120_000);
  await login(page, 'english');
  await startLesson(page);
  const ctx = await pictureContext(browser, BOARD);
  try {
    const d = await openBoard(ctx);
    const solids: Box[] = await d.evaluate(
      (solid) => [...document.querySelectorAll(solid)].map((el) => el.getBoundingClientRect()).filter((r) => r.width > 1 && r.height > 1).map((r) => ({ x: r.left, y: r.top, w: r.width, h: r.height })),
      SOLID_SELECTOR,
    );
    const times = Array.from({ length: 50 }, () => {
      const t = performance.now();
      findFreeSpot({ region: { w: 1536, h: 703 }, solids, banner: { w: 230, h: 72 }, mascot: true });
      return performance.now() - t;
    }).sort((a, b) => a - b);
    const line = `findFreeSpot, ${solids.length} solid boxes at 1536×703: median ${times[25]!.toFixed(2)} ms, slowest ${times[49]!.toFixed(2)} ms`;
    console.log(line);
    test.info().annotations.push({ type: 'timing', description: line });
    expect(times[25]!).toBeLessThan(50);
  } finally {
    await ctx.close();
    await endActiveLessons(page);
  }
});
