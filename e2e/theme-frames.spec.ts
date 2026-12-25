/**
 * Engine-drawn frames in the real classroom (S56b, D-324, D-325; THM-7), on a picture theme made of the
 * review fixtures (`e2e/review/fixtures.ts`, honoured only by a test server) with a generated corner
 * picture; no art folder is needed. Fictional demo data only; modules and the class theme are put back.
 * 1. The board: the shaped top edge shows over every module card that can stand in a row (pixels), no
 *    content sits in the wave, no box moves or changes size against the plain board (Calm), the dock
 *    floats from Balanced and has the full width at Calm.
 * 2. Tab through framed boxes: every focus ring is whole (pixels) and the trim steps back; a fixed child of
 *    a framed box stays fixed to the screen.
 * 3. A dialog is clipped to the outline and stays so while it scrolls; it opens centred on the screen.
 * 4. Forced colours and print: no frame, no accent, the plain card with its border.
 * 5. axe on the board and a dialog. A v1 theme has none of it.
 * 6. The review's faults (2026-12-25): a dialog's border is never covered by what scrolls; an accent never
 *    makes a scroll bar (with classic scroll bars) and never lies on a control of a narrow window; the avatar
 *    editor keeps the focused choice clear in a framed dialog; a finished timer's fill and border; a panel
 *    that scrolls in its box; what lies beside the floating dock can be touched.
 */
import { randomUUID } from 'node:crypto';
import AxeBuilder from '@axe-core/playwright';
import sharp from 'sharp';
import { chromium, expect, test, type Browser, type Locator, type Page } from '@playwright/test';
import { BOX_CATALOGUE, BOX_KEYS, layoutIssues, type BoxKey, type ClassroomLayout } from '../src/shared/classroomLayout.ts';
import { DEFAULT_THEME } from '../src/shared/themes.ts';
import { api, ensurePin, login } from './helpers.ts';
import { FIXTURES, type ReviewPatchJson } from './review/fixtures.ts';

type Ctx = { id: string; classId: string; className: string; subjectName: { en: string } };
type ModuleSetting = { module: string; enabled: boolean; config: Record<string, unknown> | null };
type Level = 'calm' | 'balanced' | 'full';

/** Every module with a board box is switched on for the test. */
const MODULES = ['routines', 'counters', 'assistant', 'secretStudents', 'grouping', 'homework', 'achievements', 'lessonGoals', 'classPoints'] as const;
/** Every box that can stand in a row; Achievements is part of the give screen while Class Points is on (D-226). */
const boardWith = (points: boolean): ClassroomLayout => ({
  version: 1,
  rows: [
    { h: 2, boxes: [{ key: 'routine', w: 5 }, { key: 'core.timer', w: 4 }, { key: 'counters', w: 3 }] },
    { h: 1, boxes: points ? [{ key: 'focus', w: 4 }, { key: 'lessonGoal', w: 4 }, { key: 'classPointsBoard', w: 4 }] : [{ key: 'focus', w: 6 }, { key: 'lessonGoal', w: 6 }] },
    { h: 3, boxes: [{ key: 'assistant', w: 4 }, { key: 'secret', w: 4 }, { key: 'groups', w: 4 }] },
    { h: 2, boxes: [{ key: 'homework', w: 6 }, { key: points ? 'classPoints' : 'achievements', w: 6 }] },
    { h: 3, boxes: [{ key: 'core.students', w: 12 }] },
    { h: 1, boxes: [{ key: 'core.dock', w: 12 }] },
  ],
  dock: ['attendance'],
});
const framedKeys = (l: ClassroomLayout) => l.rows.flatMap((r) => r.boxes.map((b) => b.key)).filter((k) => k !== 'core.students' && k !== 'core.dock');

/** The Deep Sea frame without shadow, scene or pattern, so a pixel is the page, the card or a stroke. */
const PLAIN: ReviewPatchJson = {
  ...FIXTURES.deepsea,
  outline: { ...FIXTURES.deepsea!.outline, shadow: 'none', shadowDialog: 'none' },
  pictures: { 'frame.cornerAccent': '/__review-art/test/corner.png' },
};
/** A dark page behind the cards (pixel checks only: the theme's page and card colours are close). */
const DARK_PAGE = 'html[data-theme] { --cc-bg: #003844 !important; } .cc-toaster { display: none !important; }';

async function endActiveLessons(page: Page) {
  const active = await api(page, 'GET', '/api/classroom/lessons/active');
  for (const l of (active.body?.lessons ?? []) as Array<{ contextId: string; lessonId: string }>) {
    await api(page, 'POST', '/api/commands', { commands: [{ opId: randomUUID(), type: 'lesson.end', contextId: l.contextId, lessonId: l.lessonId, payload: { contextId: l.contextId, lessonId: l.lessonId, steps: {} } }] });
  }
}

/** The classroom of 3-A on a display whose theme is patched into `patch` at `level` (null: the class's own theme, unpatched). */
async function openBoard(browser: Browser, o: { patch: ReviewPatchJson | null; level?: Level; layout?: ClassroomLayout; viewport?: { width: number; height: number }; baseURL?: string }) {
  const corner = await sharp({ create: { width: 96, height: 96, channels: 4, background: '#ff6a00' } }).png().toBuffer();
  const ctx = await browser.newContext({ ...(o.baseURL ? { baseURL: o.baseURL } : {}), viewport: o.viewport ?? { width: 1536, height: 864 }, hasTouch: true, reducedMotion: 'reduce', serviceWorkers: 'block' });
  const { patch, layout } = o;
  if (patch)
    await ctx.route('**/api/auth/me', async (route) => {
      const res = await route.fetch();
      const body = (await res.json().catch(() => null)) as Record<string, unknown> | null;
      return route.fulfill(body ? { response: res, json: { ...body, review: { level: o.level ?? 'balanced', patches: { explorer: patch } } } } : { response: res });
    });
  await ctx.route('**/__review-art/**', (route) => route.fulfill({ body: corner, contentType: 'image/png' }));
  if (layout) await ctx.route('**/api/classroom/layout?**', (route) => route.fulfill({ json: { layout, source: 'class' } }));
  const p = await ctx.newPage();
  await login(p, 'english');
  await p.goto('/classroom');
  await p.getByRole('button', { name: /^3-A · (English|İngilizce)/u }).first().click();
  await expect(p.getByTestId('lesson-dashboard')).toBeVisible();
  await expect(p.locator('.cc-student-card').first()).toBeVisible();
  await p.evaluate(() => document.fonts.ready);
  return { ctx, p };
}

type Rect = { x: number; y: number; width: number; height: number };
/** The pixels of a rectangle of the screen, one per CSS pixel. */
async function pixels(page: Page, r: Rect) {
  const clip = { x: Math.floor(r.x), y: Math.floor(r.y), width: Math.ceil(r.width) + 1, height: Math.ceil(r.height) + 1 };
  const { data, info } = await sharp(await page.screenshot({ clip, animations: 'disabled' })).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  /** The colour at a point given in page coordinates. */
  return (x: number, y: number): [number, number, number] => {
    const i = (Math.min(info.height - 1, Math.max(0, Math.floor(y) - clip.y)) * info.width + Math.min(info.width - 1, Math.max(0, Math.floor(x) - clip.x))) * info.channels;
    return [data[i]!, data[i + 1]!, data[i + 2]!];
  };
}
const far = (a: readonly number[], b: readonly number[]) => Math.max(...a.map((v, i) => Math.abs(v - b[i]!)));
/** A colour token of the page as sRGB numbers. */
const tokenRgb = (page: Page, name: string) =>
  page.evaluate((n) => {
    const c = document.createElement('canvas').getContext('2d')!;
    c.fillStyle = getComputedStyle(document.documentElement).getPropertyValue(n).trim();
    c.fillRect(0, 0, 1, 1);
    return [...c.getImageData(0, 0, 1, 1).data].slice(0, 3);
  }, name);

const still = (page: Page) => page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
/** The Deep Sea outline without shadows, with these fields changed. */
const plainWith = (outline: Record<string, unknown>): ReviewPatchJson => ({ ...PLAIN, outline: { ...PLAIN.outline, ...outline } });
const accent = (box: BoxKey, side: 'left' | 'right', size = 44, dx = 0, dy = 0) => ({ boxes: [box], dialogs: [], side, size, dx, dy });
/** The share of the columns between the round corners in which one of the rows `ys` shows `colour`. */
function columnsWith(at: (x: number, y: number) => readonly number[], r: Rect, ys: readonly number[], colour: readonly number[]): number {
  let seen = 0;
  let all = 0;
  for (let x = r.x + 30; x < r.x + r.width - 30; x++) {
    all++;
    if (ys.some((y) => far(at(x, y), colour) < 60)) seen++;
  }
  return seen / all;
}
const rows = (from: number, to: number) => Array.from({ length: Math.floor((to - from) * 2) }, (_, i) => from + i / 2);

async function axe(page: Page, selector: string) {
  const r = await new AxeBuilder({ page }).include(selector).analyze();
  expect(r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`), selector).toEqual([]);
}

test.describe('engine-drawn frames (S56b, D-324, D-325)', () => {
  let teacher: Page;
  let admin: Page;
  let c3A: Ctx;
  let modules: ModuleSetting[] = [];
  let theme = '';
  let lessonId = '';

  const setModule = (module: string, enabled: boolean, config: unknown) => api(teacher, 'PUT', `/api/teacher/contexts/${c3A.id}/modules/${module}`, { enabled, config: config ?? null });
  const command = async (type: string, payload: Record<string, unknown>) => {
    const r = await api(teacher, 'POST', '/api/commands', { commands: [{ opId: randomUUID(), type, contextId: c3A.id, ...(lessonId ? { lessonId } : {}), payload: { contextId: c3A.id, ...(lessonId ? { lessonId } : {}), ...payload } }] });
    expect(r.body.results[0].ok, `${type}: ${JSON.stringify(r.body.results[0])}`).toBe(true);
    return r.body.results[0].result as Record<string, unknown>;
  };

  test.beforeAll(async ({ browser }) => {
    admin = await (await browser.newContext()).newPage();
    await login(admin, 'admin');
    teacher = await (await browser.newContext()).newPage();
    await login(teacher, 'english');
    await ensurePin(teacher);
    c3A = ((await api(teacher, 'GET', '/api/teacher/contexts')).body.contexts as Ctx[]).find((c) => c.className === '3-A' && c.subjectName.en === 'English')!;
    theme = ((await api(admin, 'GET', '/api/admin/classes')).body.classes as Array<{ id: string; theme: string }>).find((c) => c.id === c3A.classId)!.theme;
    expect((await api(admin, 'PATCH', `/api/admin/classes/${c3A.classId}`, { theme: 'explorer' })).status).toBe(200);
    modules = (await api(teacher, 'GET', `/api/teacher/contexts/${c3A.id}/modules`)).body.modules as ModuleSetting[];
    for (const m of MODULES) expect((await setModule(m, true, modules.find((x) => x.module === m)?.config)).status, m).toBe(200);
    await endActiveLessons(teacher);
    lessonId = (await command('lesson.start', { othersPresent: true, attendance: [] })).lessonId as string;
    const topics = (await api(teacher, 'GET', `/api/classroom/contexts/${c3A.id}/topics`)).body.topics as Array<{ id: string }>;
    await command('lesson.setTopics', { topicIds: topics.slice(0, 1).map((t) => t.id) });
    await command('lessonGoals.set', { text: 'We can talk about the weather.' });
  });

  test.afterAll(async () => {
    await endActiveLessons(teacher);
    for (const m of MODULES) {
      const was = modules.find((x) => x.module === m);
      if (was) await setModule(m, was.enabled, was.config);
    }
    if (theme) await api(admin, 'PATCH', `/api/admin/classes/${c3A.classId}`, { theme });
  });

  test('the shaped edge shows over every module card, and nothing sits in it', async ({ browser }) => {
    test.setTimeout(180_000);
    const seen = new Set<BoxKey>();
    for (const points of [true, false]) {
      const layout = boardWith(points);
      expect(layoutIssues(layout)).toEqual([]);
      expect((await setModule('classPoints', points, modules.find((x) => x.module === 'classPoints')?.config)).status).toBe(200);
      const { ctx, p } = await openBoard(browser, { patch: PLAIN, layout, viewport: { width: 1536, height: 1080 } });
      try {
        await p.addStyleTag({ content: DARK_PAGE });
        const page = await tokenRgb(p, '--cc-bg');
        const surface = await tokenRgb(p, '--cc-surface');
        for (const key of framedKeys(layout)) {
          const box = p.locator(`.cc-lesson-box[data-box="${key}"]`);
          await expect(box, key).toHaveAttribute('data-cc-framed', '');
          await box.scrollIntoViewIfNeeded();
          await expect(box.locator(':scope > .cc-outline'), `${key} has a frame`).toBeVisible();
          const r = (await box.boundingBox())!;
          const at = await pixels(p, { ...r, height: 12 });
          // The second pixel row: inside the card on a crest, the page in a trough. An opaque module card
          // over the frame would be the card's colour from corner to corner.
          let crest = 0;
          let trough = 0;
          for (let x = r.x + 20; x < r.x + r.width - 20; x++) {
            const c = at(x, r.y + 1.5);
            if (far(c, page) < far(c, surface)) trough++;
            else crest++;
          }
          expect(trough / (trough + crest), `${key}: troughs of the edge show the page`).toBeGreaterThan(0.1);
          expect(crest / (trough + crest), `${key}: crests of the edge show the card`).toBeGreaterThan(0.1);
          // Content starts below the deepest trough.
          const top = await box.evaluate((el) => {
            const edge = el.getBoundingClientRect().top;
            const root = el.querySelector('.cc-lesson-box__body > .cc-counter-panel > *, .cc-lesson-box__body > *:not(.cc-counter-panel)')!;
            const own = [...root.children].filter((c) => c.getBoundingClientRect().height > 1 && getComputedStyle(c).position !== 'absolute');
            return Math.min(...own.map((c) => c.getBoundingClientRect().top)) - edge;
          });
          expect(top, `${key}: content starts below the edge`).toBeGreaterThanOrEqual(5);
          seen.add(key);
        }
      } finally {
        await ctx.close();
      }
    }
    expect([...seen].sort(), 'every box that can stand in a row').toEqual(BOX_KEYS.filter((k) => BOX_CATALOGUE[k].row && k !== 'core.students' && k !== 'core.dock').sort());
  });

  test('a frame moves nothing on the board; the dock floats from Balanced and is full width at Calm', async ({ browser }) => {
    test.setTimeout(120_000);
    await setModule('classPoints', true, modules.find((x) => x.module === 'classPoints')?.config);
    const facts = async (level: Level) => {
      const { ctx, p } = await openBoard(browser, { patch: PLAIN, level, viewport: { width: 1536, height: 703 } });
      try {
        return await p.evaluate(() => {
          const rect = (el: Element) => {
            const r = el.getBoundingClientRect();
            return [r.x, r.y, r.width, r.height].map((n) => Math.round(n * 2) / 2);
          };
          const dock = document.querySelector('.cc-dock')!.getBoundingClientRect();
          const row = document.querySelector('[data-dock-row]')!.getBoundingClientRect();
          return {
            boxes: Object.fromEntries([...document.querySelectorAll<HTMLElement>('[data-box]:not([data-box="core.dock"])')].filter((b) => b.getClientRects().length).map((b) => [b.dataset.box!, rect(b)])),
            cards: document.querySelectorAll('.cc-student-card').length,
            framed: document.querySelectorAll('.cc-outline').length,
            dock: { width: dock.width, row: row.width, left: dock.left - row.left, right: row.right - dock.right, height: dock.height },
          };
        });
      } finally {
        await ctx.close();
      }
    };
    const calm = await facts('calm');
    expect(calm.framed).toBe(0);
    expect(Math.abs(calm.dock.width - calm.dock.row)).toBeLessThanOrEqual(1);
    for (const level of ['balanced', 'full'] as const) {
      const f = await facts(level);
      expect(f.framed).toBeGreaterThan(2);
      expect(f.boxes, `${level}: the boxes are where they are without frames`).toEqual(calm.boxes);
      expect(f.cards).toBe(calm.cards);
      expect(f.dock.width, `${level}: the dock is as wide as its buttons`).toBeLessThan(f.dock.row - 100);
      expect(Math.abs(f.dock.left - f.dock.right), `${level}: centred`).toBeLessThanOrEqual(1);
      expect(Math.abs(f.dock.height - calm.dock.height)).toBeLessThanOrEqual(1);
    }
  });

  test('Tab through framed boxes: every focus ring is whole and the trim steps back; a fixed child stays fixed', async ({ browser }) => {
    test.setTimeout(120_000);
    const { ctx, p } = await openBoard(browser, { patch: PLAIN });
    try {
      const focus = await tokenRgb(p, '--cc-focus');
      const trim = p.locator('[data-box="core.timer"] .cc-outline__trim');
      await expect(trim).toHaveCSS('opacity', '0.55');
      const visited: Record<string, number> = {};
      for (let i = 0; i < 60; i++) {
        await p.keyboard.press('Tab');
        // The ring grows in with a (very short) transition: measure it at its full size.
        await p.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
        const el = await p.evaluate(() => {
          const a = document.activeElement as HTMLElement | null;
          const box = a?.closest<HTMLElement>('[data-cc-framed]');
          if (!a || !box) return null;
          const cs = getComputedStyle(a);
          const r = a.getBoundingClientRect();
          return { box: box.dataset.box!, name: (a.getAttribute('aria-label') ?? a.textContent ?? '').trim(), mid: parseFloat(cs.outlineOffset) + parseFloat(cs.outlineWidth) / 2, style: cs.outlineStyle, r: { x: r.x, y: r.y, width: r.width, height: r.height } };
        });
        if (!el) {
          if (Object.keys(visited).length > 2) break;
          continue;
        }
        visited[el.box] = (visited[el.box] ?? 0) + 1;
        const what = `${el.box}: "${el.name}"`;
        expect(el.style, what).not.toBe('none');
        const { x, y, width, height } = el.r;
        const m = el.mid;
        const at = await pixels(p, { x: x - 10, y: y - 10, width: width + 20, height: height + 20 });
        // The ring's thickness (its middle and 1 px to both sides), near the middle of each side: the stage
        // chips are round, so further out the line curves away. At 1 px from the middle a pixel can be shared
        // with the card (fractional places): there it must be more ring than card (a missing ring is about 230).
        for (const t of [0.46, 0.5, 0.54])
          for (const [d, max] of [[m - 1, 115], [m, 40], [m + 1, 115]] as const) {
            expect(far(at(x + width * t, y - d), focus), `${what}: top of the ring`).toBeLessThan(max);
            expect(far(at(x + width * t, y + height + d), focus), `${what}: bottom of the ring`).toBeLessThan(max);
            expect(far(at(x - d, y + height * t), focus), `${what}: left of the ring`).toBeLessThan(max);
            expect(far(at(x + width + d, y + height * t), focus), `${what}: right of the ring`).toBeLessThan(max);
          }
        if (el.box === 'core.timer') await expect(trim).toHaveCSS('opacity', '0');
      }
      expect(visited.routine ?? 0, 'the routine box was tabbed through').toBeGreaterThan(2);
      expect(visited['core.timer'] ?? 0, 'the timer box was tabbed through').toBeGreaterThan(3);
      // The box is not the containing block of a fixed child: a menu opens where it asks to.
      const fixed = await p.locator('[data-box="core.timer"] .cc-timer').evaluate((el) => {
        const probe = document.createElement('div');
        probe.style.cssText = 'position: fixed; left: 7px; top: 9px; width: 10px; height: 10px;';
        el.append(probe);
        const r = probe.getBoundingClientRect();
        probe.remove();
        return [r.left, r.top];
      });
      expect(fixed).toEqual([7, 9]);
    } finally {
      await ctx.close();
    }
  });

  test('a dialog is clipped to the outline, also while it scrolls, and opens centred', async ({ browser }) => {
    test.setTimeout(120_000);
    const { ctx, p } = await openBoard(browser, { patch: { ...PLAIN, outline: { ...PLAIN.outline, cornerAccent: { boxes: [], dialogs: ['normal'], side: 'left', size: 40, dx: 0, dy: 0 } } }, viewport: { width: 1536, height: 420 } });
    try {
      // The content is painted up to its edges (as the scroll cue of a wide dialog is): only the clip keeps it
      // out of the wave and the round corners.
      await p.addStyleTag({ content: `${DARK_PAGE} html[data-theme] { --cc-overlay: #003844 !important; } .cc-modal__scroll { background: var(--cc-surface) !important; }` });
      await p.getByTestId('timer').getByRole('button', { name: 'Set time' }).click();
      const dialog = p.getByTestId('timer-keypad');
      await expect(dialog).toHaveAttribute('data-cc-framed', '');
      await p.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
      const surface = await tokenRgb(p, '--cc-surface');
      const r = (await dialog.boundingBox())!;
      expect(Math.abs(r.x + r.width / 2 - 768)).toBeLessThanOrEqual(1);
      expect(Math.abs(r.y + r.height / 2 - 210)).toBeLessThanOrEqual(1);
      const scroller = dialog.locator(':scope > .cc-modal__scroll');
      const room = await scroller.evaluate((el) => el.scrollHeight - el.clientHeight);
      expect(room, 'the dialog scrolls on this short screen').toBeGreaterThan(20);
      await expect(dialog.locator('.cc-outline__accent')).toBeVisible();
      for (const scrollTop of [0, room]) {
        await scroller.evaluate((el, y) => el.scrollTo(0, y), scrollTop);
        const at = await pixels(p, r);
        const tag = `scrolled to ${scrollTop}`;
        // Outside the four round corners there is no card; at the middle of the sides there is.
        for (const [x, y] of [[r.x + r.width - 2, r.y + 1], [r.x + 2, r.y + r.height - 2], [r.x + r.width - 2, r.y + r.height - 2]] as const) expect(far(at(x, y), surface), `${tag}: corner ${x},${y} is cut`).toBeGreaterThan(60);
        expect(far(at(r.x + 6, r.y + r.height / 2), surface), `${tag}: the card`).toBeLessThan(40);
        let trough = 0;
        for (let x = r.x + 30; x < r.x + r.width - 30; x++) if (far(at(x, r.y + 1.5), surface) > 120) trough++;
        expect(trough, `${tag}: the wave is cut out of the top edge`).toBeGreaterThan(20);
        // The frame stands still around what scrolls.
        expect(await dialog.locator(':scope > .cc-outline').boundingBox()).toEqual(r);
      }
      await axe(p, '[data-testid="timer-keypad"]');
    } finally {
      await ctx.close();
    }
  });

  test('forced colours and print draw the plain card: no clip, no accent, a system border', async ({ browser }) => {
    test.setTimeout(120_000);
    const { ctx, p } = await openBoard(browser, { patch: PLAIN });
    try {
      const timer = p.locator('[data-box="core.timer"]');
      const card = timer.locator('.cc-timer');
      await expect(timer.locator('.cc-outline__accent')).toBeVisible();
      await expect(card).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
      await p.emulateMedia({ forcedColors: 'active' });
      await expect(p.locator('.cc-outline:visible')).toHaveCount(0);
      const border = await card.evaluate((el) => {
        const cs = getComputedStyle(el);
        return { width: parseFloat(cs.borderTopWidth), style: cs.borderTopStyle, seen: cs.borderTopColor !== 'rgba(0, 0, 0, 0)' && cs.borderTopColor !== cs.backgroundColor, clip: cs.clipPath, radius: parseFloat(cs.borderTopLeftRadius) };
      });
      expect(border).toMatchObject({ style: 'solid', seen: true, clip: 'none' });
      expect(border.width).toBeGreaterThanOrEqual(1);
      expect(border.radius).toBeGreaterThan(0);
      await timer.getByRole('button', { name: 'Set time' }).click();
      const dialog = p.getByTestId('timer-keypad');
      await expect(dialog).toBeVisible();
      await expect(dialog.locator('.cc-outline')).toBeHidden();
      expect(await dialog.evaluate((el) => parseFloat(getComputedStyle(el).borderTopWidth))).toBeGreaterThanOrEqual(1);
      await p.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
      await p.emulateMedia({ forcedColors: 'none', media: 'print' });
      await expect(p.locator('.cc-outline:visible')).toHaveCount(0);
      await expect(card).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
      await p.emulateMedia({ media: 'screen' });
      await expect(timer.locator('.cc-outline')).toBeVisible();
    } finally {
      await ctx.close();
    }
  });

  test('axe on the framed board; a v1 theme has no frame, no mark and no floating dock of this engine', async ({ browser }) => {
    test.setTimeout(120_000);
    const framed = await openBoard(browser, { patch: PLAIN, level: 'full', layout: boardWith(true), viewport: { width: 1536, height: 1080 } });
    try {
      await axe(framed.p, '[data-testid="lesson-dashboard"]');
    } finally {
      await framed.ctx.close();
    }
    // An old theme until S58a (Explorer is a picture theme since S57a).
    expect((await api(admin, 'PATCH', `/api/admin/classes/${c3A.classId}`, { theme: 'animals' })).status).toBe(200);
    const plain = await openBoard(browser, { patch: null });
    try {
      await expect(plain.p.locator('html')).toHaveAttribute('data-theme', 'animals');
      await expect(plain.p.locator('.cc-outline, [data-cc-framed], [data-dock-float]')).toHaveCount(0);
      await plain.p.getByTestId('timer').getByRole('button', { name: 'Set time' }).click();
      await expect(plain.p.getByTestId('timer-keypad')).toBeVisible();
      await expect(plain.p.locator('.cc-outline, [data-cc-framed]')).toHaveCount(0);
      expect(await plain.p.locator('.cc-modal__scroll').evaluate((el) => getComputedStyle(el).display)).toBe('contents');
    } finally {
      await api(admin, 'PATCH', `/api/admin/classes/${c3A.classId}`, { theme: 'explorer' });
      await plain.ctx.close();
    }
  });

  test('the border of a dialog is whole while its content scrolls under it, and what the keyboard reaches stays off it', async ({ browser }) => {
    test.setTimeout(120_000);
    const { ctx, p } = await openBoard(browser, { patch: plainWith({ border: { weight: 1, token: 'border', strongWeight: 3, strongToken: 'border-strong' } }), layout: boardWith(true), viewport: { width: 1536, height: 420 } });
    try {
      const border = await tokenRgb(p, '--cc-border-strong');
      const check = async (dialog: Locator, name: string, scrolls: boolean) => {
        await expect(dialog).toHaveAttribute('data-cc-framed', '');
        await still(p);
        const scroller = dialog.locator(':scope > .cc-modal__scroll');
        const room = await scroller.evaluate((el) => el.scrollHeight - el.clientHeight);
        if (scrolls) expect(room, `${name} scrolls on this short screen`).toBeGreaterThan(20);
        for (const y of [...new Set([0, Math.round(room / 2), room])]) {
          await scroller.evaluate((el, top) => el.scrollTo(0, top), y);
          const r = (await dialog.boundingBox())!;
          const at = await pixels(p, r);
          // The top border follows the wave (5 px deep); the bottom one is straight.
          expect(columnsWith(at, r, rows(r.y, r.y + 8), border), `${name} scrolled to ${y}: top border`).toBeGreaterThan(0.97);
          expect(columnsWith(at, r, rows(r.y + r.height - 3, r.y + r.height), border), `${name} scrolled to ${y}: bottom border`).toBeGreaterThan(0.97);
        }
      };
      await p.getByRole('button', { name: "Change today's focus" }).click();
      const wide = p.locator('.cc-modal--wide');
      await expect(wide.getByRole('button', { name: 'Cancel' })).toBeVisible();
      await expect(wide.getByText('Loading')).toHaveCount(0);
      await check(wide, 'the wide dialog', false);
      await p.keyboard.press('Escape');
      await expect(wide).toHaveCount(0);
      await p.getByTestId('timer').getByRole('button', { name: 'Set time' }).click();
      const keypad = p.getByTestId('timer-keypad');
      await check(keypad, 'the normal dialog', true);
      // From the end of the content back to a key above: its ring (6 px) is below the wave (5 px).
      const key = keypad.getByRole('button', { name: '1', exact: true });
      await keypad.getByRole('button', { name: '2', exact: true }).evaluate((el) => (el as HTMLElement).focus({ preventScroll: true }));
      await p.keyboard.press('Shift+Tab');
      await expect(key).toBeFocused();
      expect((await key.boundingBox())!.y - (await keypad.boundingBox())!.y).toBeGreaterThanOrEqual(11);
    } finally {
      await ctx.close();
    }
  });

  test('an accent never makes the board scroll sideways, with scroll bars that take room (Windows)', async ({ baseURL }) => {
    test.setTimeout(180_000);
    // Playwright hides scroll bars; a classroom PC shows them. An own browser without that switch.
    const own = await chromium.launch({ channel: 'chromium', ignoreDefaultArgs: ['--hide-scrollbars'] });
    const deepSea = accent('core.timer', 'right');
    // The timer last in its row, at the board's right edge. Every box that is on has its place: the board
    // adds a missing one, and then the counters move beside the timer.
    const layout: ClassroomLayout = {
      version: 1,
      rows: [
        { h: 3, boxes: [{ key: 'routine', w: 8 }, { key: 'core.timer', w: 4 }] },
        { h: 1, boxes: [{ key: 'focus', w: 3 }, { key: 'lessonGoal', w: 3 }, { key: 'counters', w: 3 }, { key: 'classPointsBoard', w: 3 }] },
        { h: 7, boxes: [{ key: 'core.students', w: 12 }] },
        { h: 1, boxes: [{ key: 'core.dock', w: 12 }] },
      ],
      dock: ['attendance'],
    };
    expect(layoutIssues(layout)).toEqual([]);
    const largest = { edge: 'straight', radius: 0, cornerAccent: accent('core.timer', 'right', 56, -12, -12) };
    try {
      for (const [name, outline, viewport] of [
        ['Deep Sea', { cornerAccent: deepSea }, { width: 1536, height: 703 }],
        ['Deep Sea, rows that scroll', { cornerAccent: deepSea }, { width: 1536, height: 420 }],
        ['the largest accent', largest, { width: 1920, height: 1080 }],
        ['the largest accent', largest, { width: 1280, height: 720 }],
        ['the largest accent on the left', { ...largest, cornerAccent: accent('routine', 'left', 56, -12, -12) }, { width: 1536, height: 703 }],
      ] as const) {
        const { ctx, p } = await openBoard(own, { patch: plainWith(outline), layout, viewport, baseURL });
        try {
          const what = `${name} at ${viewport.width}×${viewport.height}`;
          await expect(p.locator('.cc-lesson-board__rows .cc-outline__accent'), what).toBeVisible();
          const m = await p.evaluate(() => {
            const probe = document.createElement('div');
            probe.style.cssText = 'position: fixed; width: 100px; height: 100px; overflow: scroll;';
            document.body.append(probe);
            const bar = probe.offsetHeight - probe.clientHeight;
            probe.remove();
            const el = document.querySelector<HTMLElement>('.cc-lesson-board__rows')!;
            const doc = document.documentElement;
            const [a, r] = [document.querySelector('.cc-lesson-board__rows .cc-outline__accent')!.getBoundingClientRect(), el.getBoundingClientRect()];
            return { past: Math.max(a.right - (r.left + el.clientWidth), r.left - a.left), bar, scrollW: el.scrollWidth, clientW: el.clientWidth, offsetH: el.offsetHeight, clientH: el.clientHeight, docScrollW: doc.scrollWidth, docW: doc.clientWidth };
          });
          expect(m.bar, 'this browser has scroll bars that take room').toBeGreaterThan(5);
          expect(m.past, `${what}: the accent reaches past the edge`).toBeGreaterThan(name.startsWith('the largest') ? 10 : 0);
          expect(m.scrollW, `${what}: nothing to scroll sideways`).toBeLessThanOrEqual(m.clientW);
          expect(m.offsetH, `${what}: no bar takes height`).toBe(m.clientH);
          expect(m.docScrollW, `${what}: nor does the page`).toBeLessThanOrEqual(m.docW);
        } finally {
          await ctx.close();
        }
      }
    } finally {
      await own.close();
    }
  });

  test('in a narrow window no accent lies on a control', async ({ browser }) => {
    test.setTimeout(120_000);
    for (const width of [700, 820, 1024]) {
      const { ctx, p } = await openBoard(browser, { patch: { ...FIXTURES.explorer, pictures: { 'frame.cornerAccent': '/__review-art/test/corner.png' } }, viewport: { width, height: 1180 } });
      try {
        await expect(p.locator('[data-box="routine"] > .cc-outline')).toBeVisible();
        const hits = await p.evaluate(() => {
          const seen = (el: Element) => el.getClientRects().length > 0;
          const accents = [...document.querySelectorAll('.cc-outline__accent')].filter(seen).map((el) => el.getBoundingClientRect());
          return [...document.querySelectorAll('.cc-classroom :is(button, a, input)')]
            .filter(seen)
            .filter((el) => {
              const r = el.getBoundingClientRect();
              return accents.some((a) => a.left < r.right && r.left < a.right && a.top < r.bottom && r.top < a.bottom);
            })
            .map((el) => el.textContent?.trim());
        });
        expect(hits, `${width} px`).toEqual([]);
      } finally {
        await ctx.close();
      }
    }
  });

  test('the avatar editor keeps the focused choice clear of its preview and Save bar, in a framed dialog and a plain one', async ({ browser }) => {
    test.setTimeout(180_000);
    const roster = (await api(teacher, 'GET', `/api/classroom/contexts/${c3A.id}/roster`)).body.students as Array<{ fullName: string }>;
    // On the low screen, a phone and a tablet only the Save bar stays in place; on a narrow one it is two or three rows high.
    for (const [framed, width, height] of [[true, 1536, 864], [false, 1536, 864], [true, 1536, 600], [false, 1536, 600], [false, 768, 1024], [true, 390, 844], [false, 390, 844], [false, 320, 700]] as const) {
      const ctx = await browser.newContext({ viewport: { width, height }, reducedMotion: 'reduce', serviceWorkers: 'block' });
      try {
        // The teacher area shows the default theme.
        if (framed)
          await ctx.route('**/api/auth/me', async (route) => {
            const res = await route.fetch();
            return route.fulfill({ response: res, json: { ...((await res.json()) as object), review: { level: 'balanced', patches: { [DEFAULT_THEME]: PLAIN } } } });
          });
        await ctx.route('**/__review-art/**', (route) => route.fulfill({ status: 404, body: '' }));
        const p = await ctx.newPage();
        await login(p, 'english');
        await ensurePin(p);
        await p.goto(`/teacher/avatars?classId=${c3A.classId}`);
        await p.getByRole('button', { name: `Change avatar: ${roster[3]!.fullName}` }).click();
        const dialog = p.getByTestId('change-avatar');
        const creator = dialog.getByTestId('avatar-creator');
        await creator.getByRole('button', { name: 'Make part by part' }).click();
        await creator.getByTestId('avatar-type-person').click();
        await still(p);
        await expect(p.locator('.cc-modal[data-cc-framed]')).toHaveCount(framed ? 1 : 0);
        if (height === 864) await expect(creator.locator('.cc-avatar-preview')).toHaveCSS('position', 'sticky');
        await creator.getByTestId('avatar-type-person').focus();
        let checked = 0;
        let scrolled = 0;
        for (const key of ['Tab', 'Shift+Tab'])
          for (let i = 0; i < 25; i++) {
            await p.keyboard.press(key);
            const f = await creator.evaluate((root) => {
              const a = document.activeElement as HTMLElement | null;
              if (!a || !root.contains(a) || a.closest('.cc-avatar-preview, .cc-avatar-creator__foot')) return null;
              const el = a.closest('label') ?? a;
              const r = el.getBoundingClientRect();
              const box = (el.closest('.cc-modal__scroll') as HTMLElement).getClientRects().length ? el.closest('.cc-modal__scroll')! : el.closest('.cc-modal')!;
              return { name: (a.getAttribute('aria-label') ?? el.textContent ?? '').trim(), top: r.top, bottom: r.bottom, preview: root.querySelector('.cc-avatar-preview')!.getBoundingClientRect().bottom, foot: root.querySelector('.cc-avatar-creator__foot')!.getBoundingClientRect().top, dialog: box.getBoundingClientRect().top, scroll: box.scrollTop };
            });
            if (!f) continue;
            checked++;
            scrolled = Math.max(scrolled, f.scroll);
            const what = `${framed ? 'framed' : 'plain'} at ${width} x ${height}, ${key} ${i}: "${f.name}"`;
            expect(f.top, `${what} is below the preview`).toBeGreaterThanOrEqual((height === 864 ? f.preview : f.dialog) - 0.5);
            expect(f.bottom, `${what} is above the Save bar`).toBeLessThanOrEqual(f.foot + 0.5);
          }
        expect(checked, 'choices reached with the keyboard').toBeGreaterThan(10);
        expect(scrolled, 'the dialog scrolled on the way').toBeGreaterThan(100);
        if (width !== 1536) continue;
        // A click on a choice that is wholly in view leaves the list where it is (the lowest one, just above the Save bar).
        const low = await creator.evaluate((root) => {
          const some = root.querySelector('.cc-avatar-opt')!;
          const inner = some.closest('.cc-modal__scroll') as HTMLElement;
          const box = inner.getClientRects().length ? inner : (some.closest('.cc-modal') as HTMLElement);
          box.scrollTo(0, 260);
          const foot = root.querySelector('.cc-avatar-creator__foot')!.getBoundingClientRect().top;
          const seen = [...root.querySelectorAll<HTMLElement>('.cc-avatar-opt:has(input:enabled:not(:checked))')].map((el) => ({ el, r: el.getBoundingClientRect() })).filter((o) => o.r.bottom <= foot - 1);
          const last = seen.reduce((a, b) => (b.r.bottom > a.r.bottom ? b : a));
          return { x: last.r.left + last.r.width / 2, y: last.r.top + last.r.height / 2, above: foot - last.r.bottom, scroll: box.scrollTop };
        });
        expect(low.above, 'the choice stands close to the Save bar').toBeLessThan(90);
        await p.mouse.click(low.x, low.y);
        const after = await creator.evaluate((root) => {
          const inner = root.closest('.cc-modal__scroll') as HTMLElement;
          return (inner.getClientRects().length ? inner : (root.closest('.cc-modal') as HTMLElement)).scrollTop;
        });
        expect(Math.abs(after - low.scroll), `${framed ? 'framed' : 'plain'} at ${height}: a click moves the list`).toBeLessThanOrEqual(24);
      } finally {
        await ctx.close();
      }
    }
  });

  test('a finished timer: the frame has its fill and its 4 px border, all of it on the card', async ({ browser }) => {
    test.setTimeout(120_000);
    const { ctx, p } = await openBoard(browser, { patch: PLAIN });
    try {
      await p.addStyleTag({ content: DARK_PAGE });
      const box = p.locator('[data-box="core.timer"]');
      const [page, warning, soft] = [await tokenRgb(p, '--cc-bg'), await tokenRgb(p, '--cc-warning'), await tokenRgb(p, '--cc-warning-soft')];
      const left = async () => {
        const r = (await box.boundingBox())!;
        const at = await pixels(p, { ...r, x: r.x - 6, width: 40 });
        return (dx: number) => at(r.x + dx, r.y + r.height / 2);
      };
      expect(far((await left())(2.5), warning), 'not before').toBeGreaterThan(60);
      await command('lesson.timer.set', { durationMs: 1000 });
      await command('lesson.timer.start', {});
      await expect(box.locator('.cc-timer[data-finished]')).toBeVisible({ timeout: 20_000 });
      await still(p);
      const at = await left();
      expect(far(at(-1), page), 'nothing of the border lies outside the card').toBeLessThan(40);
      for (const dx of [1, 2, 3]) expect(far(at(dx), warning), `the border, ${dx} px in`).toBeLessThan(40);
      for (const dx of [8.5, 9.5]) expect(far(at(dx), soft), `the fill, ${dx} px in`).toBeLessThan(12);
      // Measured now: the finished card says "Time is up" on a line of its own.
      const r = (await box.boundingBox())!;
      const bottom = await pixels(p, { ...r, y: r.y + r.height - 12, height: 18 });
      expect(columnsWith(bottom, r, [r.y + r.height - 2], warning), 'the border below').toBeGreaterThan(0.97);
      expect(columnsWith(bottom, r, [r.y + r.height + 1.5], page), 'the page under it').toBeGreaterThan(0.97);
    } finally {
      await command('lesson.timer.reset', {});
      await ctx.close();
    }
  });

  test('a panel that scrolls in its box stays off the border and the trim; beside the floating dock the board takes touches', async ({ browser }) => {
    test.setTimeout(120_000);
    const { ctx, p } = await openBoard(browser, { patch: plainWith({ trimOn: ['groups'], border: { weight: 3, token: 'border-strong' } }), layout: boardWith(true), viewport: { width: 1536, height: 1080 } });
    try {
      const border = await tokenRgb(p, '--cc-border-strong');
      const box = p.locator('[data-box="groups"]');
      const body = box.locator(':scope > .cc-lesson-box__body');
      const card = body.locator(':scope > .cc-card');
      const before = (await card.boundingBox())!;
      const r = (await box.boundingBox())!;
      expect(Math.abs(before.y - r.y), 'the panel starts where its box starts').toBeLessThanOrEqual(0.5);
      // The room above and below costs no panel its place: what fits without a frame does not scroll with one.
      const over = (page: Page) => page.evaluate(() => Object.fromEntries([...document.querySelectorAll<HTMLElement>('.cc-lesson-box[data-fill]')].map((b) => [b.dataset.box!, b.firstElementChild!.scrollHeight - b.firstElementChild!.clientHeight])));
      const calm = await openBoard(browser, { patch: PLAIN, level: 'calm', layout: boardWith(true), viewport: { width: 1536, height: 1080 } });
      const without = await over(calm.p).finally(() => calm.ctx.close());
      const framed = await over(p);
      expect(Object.values(without), 'some of these panels fit').toContain(0);
      for (const [key, px] of Object.entries(framed)) expect(Math.abs(px - without[key]!), `${key}: scrolls ${px} px, ${without[key]} px without a frame`).toBeLessThanOrEqual(1);
      // A long panel, black to its edges.
      await card.evaluate((el) => {
        const long = document.createElement('div');
        long.style.cssText = 'flex: none; height: 900px; background: #000;';
        el.append(long);
      });
      const room = await body.evaluate((el) => el.scrollHeight - el.clientHeight);
      expect(room).toBeGreaterThan(300);
      await body.evaluate((el) => el.scrollTo(0, 300));
      const at = await pixels(p, r);
      expect(columnsWith(at, r, [r.y + r.height - 1.5], border), 'the bottom border').toBeGreaterThan(0.97);
      expect(columnsWith(at, r, rows(r.y + r.height - 7.5, r.y + r.height), [0, 0, 0]), 'no content on border or trim').toBe(0);
      await body.evaluate((el, y) => el.scrollTo(0, y), room);
      const last = await card.evaluate((el) => el.lastElementChild!.getBoundingClientRect().bottom);
      expect(r.y + r.height - last, 'scrolled to its end, the last line stands clear of the trim').toBeGreaterThanOrEqual(8);
      // A control at the very end keeps its whole focus ring (the trim has stepped back).
      await card.evaluate((el) => {
        const b = document.createElement('button');
        b.className = 'cc-button';
        b.textContent = 'Check';
        b.style.flex = 'none';
        el.append(b);
      });
      await p.setViewportSize({ width: 1536, height: 864 });
      await p.keyboard.press('Shift');
      await body.evaluate((el) => el.querySelector<HTMLElement>(':scope > .cc-card > button:last-child')!.focus());
      // The ring and the room take their final size a moment after the focus.
      await p.waitForTimeout(300);
      const ring = await body.evaluate((el) => {
        const b = el.querySelector<HTMLElement>(':scope > .cc-card > button:last-child')!;
        el.scrollTo(0, el.scrollHeight);
        const s = getComputedStyle(b);
        return { visible: b.matches(':focus-visible'), needs: parseFloat(s.outlineWidth) + parseFloat(s.outlineOffset), room: el.getBoundingClientRect().bottom - parseFloat(getComputedStyle(el).borderBottomWidth) - b.getBoundingClientRect().bottom };
      });
      expect(ring.visible).toBe(true);
      expect(ring.needs, 'a drawn focus ring').toBeGreaterThanOrEqual(4);
      expect(ring.room, 'room for the focus ring of the last control at 1536 x 864').toBeGreaterThanOrEqual(ring.needs);

      const beside = await p.evaluate(() => {
        const dock = document.querySelector('.cc-dock')!.getBoundingClientRect();
        const row = document.querySelector('[data-dock-row]')!.getBoundingClientRect();
        const hit = (x: number, y: number) => document.elementFromPoint(x, y);
        const y = dock.top + dock.height / 2;
        const end = document.querySelector('.cc-dock__end')!.getBoundingClientRect();
        return { gap: dock.left - row.left, left: Boolean(hit(dock.left - 20, y)?.closest('[data-dock-row]')), right: Boolean(hit(dock.right + 20, y)?.closest('[data-dock-row]')), dock: Boolean(hit(end.left + end.width / 2, end.top + end.height / 2)?.closest('.cc-dock__end')) };
      });
      expect(beside.gap).toBeGreaterThan(40);
      expect({ left: beside.left, right: beside.right, dock: beside.dock }).toEqual({ left: false, right: false, dock: true });
    } finally {
      await ctx.close();
    }
  });
});
