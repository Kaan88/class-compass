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
 */
import { randomUUID } from 'node:crypto';
import AxeBuilder from '@axe-core/playwright';
import sharp from 'sharp';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { BOX_CATALOGUE, BOX_KEYS, layoutIssues, type BoxKey, type ClassroomLayout } from '../src/shared/classroomLayout.ts';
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

/** The classroom of 3-A on a display whose theme is patched into `patch` at `level` (null: the class's own v1 theme). */
async function openBoard(browser: Browser, o: { patch: ReviewPatchJson | null; level?: Level; layout?: ClassroomLayout; viewport?: { width: number; height: number } }) {
  const corner = await sharp({ create: { width: 96, height: 96, channels: 4, background: '#ff6a00' } }).png().toBuffer();
  const ctx = await browser.newContext({ viewport: o.viewport ?? { width: 1536, height: 864 }, hasTouch: true, reducedMotion: 'reduce', serviceWorkers: 'block' });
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
    const plain = await openBoard(browser, { patch: null });
    try {
      await expect(plain.p.locator('.cc-outline, [data-cc-framed], [data-dock-float]')).toHaveCount(0);
      await plain.p.getByTestId('timer').getByRole('button', { name: 'Set time' }).click();
      await expect(plain.p.getByTestId('timer-keypad')).toBeVisible();
      await expect(plain.p.locator('.cc-outline, [data-cc-framed]')).toHaveCount(0);
      expect(await plain.p.locator('.cc-modal__scroll').evaluate((el) => getComputedStyle(el).display)).toBe('contents');
    } finally {
      await plain.ctx.close();
    }
  });
});
