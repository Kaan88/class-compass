/**
 * The classroom board in forced colours (Windows contrast themes; UX-7), in the light and the dark palette: a filled
 * reminder square, on a child's card and in the class's bar, is filled and an empty one is not; and nothing (a text's
 * plate, a theme's frame) paints over the border of a card or a box. Read from the pixels of a screenshot: the plate the
 * browser paints behind text is in no computed style. Fictional demo data only; the counts and points shown are put into
 * the board's answer on its way, and the module switch is put back.
 */
import { randomUUID } from 'node:crypto';
import { expect, test, type Browser, type Page } from '@playwright/test';
import sharp from 'sharp';
import { api, ensurePin, login, PIN } from './helpers.ts';

type Ctx = { id: string; classId: string; className: string; subjectName: { en: string } };
type Lesson = {
  counters: { counters: Array<{ kind: string; barValue: number; students: Array<{ studentId: string; count: number; level: number }> }> };
  classPoints: { totals: Record<string, number> };
};
const PALETTES = ['light', 'dark'] as const;

async function contextOf(page: Page, className: string) {
  return ((await api(page, 'GET', '/api/teacher/contexts')).body.contexts as Ctx[]).find((c) => c.className === className && c.subjectName.en === 'English')!;
}

async function endActiveLessons(page: Page) {
  const active = await api(page, 'GET', '/api/classroom/lessons/active');
  for (const l of (active.body?.lessons ?? []) as Array<{ contextId: string; lessonId: string }>) {
    await api(page, 'POST', '/api/commands', { commands: [{ opId: randomUUID(), type: 'lesson.end', contextId: l.contextId, lessonId: l.lessonId, payload: { contextId: l.contextId, lessonId: l.lessonId, steps: {} } }] });
  }
}

/** The screen as grey values, one pixel per CSS pixel. */
async function greys(page: Page) {
  const { data, info } = await sharp(await page.screenshot({ scale: 'css' })).greyscale().raw().toBuffer({ resolveWithObject: true });
  return (x: number, y: number) => data[(Math.floor(y) * info.width + Math.floor(x)) * info.channels]!;
}

/**
 * The reminder squares, and the edges to look at: the top and bottom of every child's card (between its round corners
 * and left of the + button, which touches them) and the top of every big box, each on every pixel row of its border
 * (themes draw it 1px or 2px wide). Only what is whole on the screen: a row
 * of cards may be cut by its box at a low height.
 */
const measure = (page: Page) =>
  page.evaluate(() => {
    const box = (e: Element) => {
      const r = e.getBoundingClientRect();
      return { x: r.left, y: r.top, w: r.width, h: r.height };
    };
    const shows = (e: Element, x: number, y: number) => e.contains(document.elementFromPoint(x, y));
    const cards = [...document.querySelectorAll<HTMLElement>('.cc-student-card')].filter((c) => {
      const r = box(c);
      return shows(c, r.x + 20, r.y + 1) && shows(c, r.x + 20, r.y + r.h - 1);
    });
    // The middle of each pixel row of a border: the browser draws a border on whole pixels.
    const rows = (e: Element, side: 'top' | 'bottom') => {
      const r = box(e);
      const cs = getComputedStyle(e);
      const width = Math.round(parseFloat(side === 'top' ? cs.borderTopWidth : cs.borderBottomWidth));
      return Array.from({ length: width }, (_, i) => (side === 'top' ? r.y + i + 0.5 : r.y + r.h - i - 0.5));
    };
    const squares = [...cards.flatMap((c) => [...c.querySelectorAll<HTMLElement>('.cc-level-meter > i')]), ...document.querySelectorAll<HTMLElement>('.cc-counterbar__seg')].map((e) => ({
      ...box(e),
      filled: e.dataset.filled !== undefined || e.dataset.on !== undefined,
    }));
    const edges = cards.flatMap((c) => {
      const r = box(c);
      const from = r.x + parseFloat(getComputedStyle(c).borderTopLeftRadius) + 1;
      const to = box(c.querySelector('.cc-student-card__add')!).x - 2;
      // With a total in the corner the + button stands under it: the top edge is looked at along its whole length.
      const topTo = c.querySelector('.cc-student-card__tag') ? r.x + r.w - (from - r.x) : to;
      const name = c.getAttribute('aria-label')!;
      return [
        { what: `${name}, top`, from, to: topTo, ys: rows(c, 'top') },
        { what: `${name}, bottom`, from, to, ys: rows(c, 'bottom') },
      ];
    });
    for (const c of document.querySelectorAll<HTMLElement>('.cc-lesson-box__body > .cc-card, .cc-lesson-box__body > .cc-counter-panel > .cc-card')) {
      const r = box(c);
      const radius = parseFloat(getComputedStyle(c).borderTopLeftRadius) + 1;
      edges.push({ what: `box ${c.closest<HTMLElement>('.cc-lesson-box')!.dataset.box}, top`, from: r.x + radius, to: r.x + r.w - radius, ys: rows(c, 'top') });
    }
    return { squares, edges };
  });

/**
 * The running lesson's board in one palette, with children at every level (0 to 3 squares) and four of the class's ten
 * squares filled; `points` also gives every child a total in the corner of the card.
 */
async function openBoard(browser: Browser, teacher: Page, contextId: string, colorScheme: (typeof PALETTES)[number], points = false) {
  const ctx = await browser.newContext({ storageState: await teacher.context().storageState(), viewport: { width: 1536, height: 864 }, hasTouch: true, forcedColors: 'active', colorScheme, reducedMotion: 'reduce', serviceWorkers: 'block' });
  const board = await ctx.newPage();
  await board.route(`**/api/classroom/contexts/${contextId}/lesson`, async (route) => {
    const res = await route.fetch();
    if (res.status() !== 200) return route.fulfill({ response: res });
    const body = (await res.json()) as Lesson;
    const counter = body.counters.counters.find((x) => x.kind === 'english_reminders')!;
    counter.barValue = 4;
    counter.students.forEach((s, i) => Object.assign(s, { count: i % 4 ? (i % 4) * 2 : 0, level: i % 4 }));
    if (points) body.classPoints.totals = Object.fromEntries(counter.students.map((s, i) => [s.studentId, 8 + i]));
    return route.fulfill({ response: res, json: body });
  });
  await board.goto('/classroom');
  await board.getByRole('button', { name: /^3-A · English/u }).first().click();
  await expect(board.locator('.cc-level-meter[data-level="3"]').first()).toBeVisible();
  if (points) await expect(board.locator('.cc-student-card__tag').first()).toBeVisible();
  await board.evaluate(() => document.fonts.ready);
  return { ctx, board };
}

/** The board at one size: its squares of the wrong look, its edges with a gap, and how many of each it looked at. */
async function boardFaults(board: Page, size: { width: number; height: number }, ink: number) {
  await board.setViewportSize(size);
  await board.waitForTimeout(500);
  // The cards are fitted again as the board's data arrives: a picture and the places measured belong together
  // only when nothing moved meanwhile.
  let look = await measure(board);
  let at = await greys(board);
  await expect(async () => {
    const was = look;
    at = await greys(board);
    look = await measure(board);
    expect(look).toEqual(was);
  }).toPass();
  return {
    filled: look.squares.filter((s) => s.filled).length,
    empty: look.squares.filter((s) => !s.filled).length,
    edges: look.edges.length,
    wrong: look.squares.filter((s) => at(s.x + s.w / 2, s.y + s.h / 2) !== (s.filled ? ink : 255 - ink)),
    gaps: look.edges
      .filter((e) => {
        for (const y of e.ys) for (let x = e.from; x < e.to; x++) if (Math.abs(at(x, y) - ink) > 128) return true;
        return e.ys.length === 0; // no border at all is a gap too
      })
      .map((e) => e.what),
  };
}

async function withLesson(page: Page, contextId: string, run: () => Promise<void>) {
  await endActiveLessons(page);
  try {
    const started = await api(page, 'POST', '/api/commands', { commands: [{ opId: randomUUID(), type: 'lesson.start', contextId, payload: { contextId, othersPresent: true, attendance: [] } }] });
    expect(started.body.results[0].ok).toBe(true);
    await run();
  } finally {
    await endActiveLessons(page);
    await api(page, 'POST', '/api/auth/pin/unlock', { pin: PIN });
    await api(page, 'POST', '/api/classroom/leave');
  }
}

test('the classroom board: filled squares are filled, and nothing covers a border', async ({ page, browser }) => {
  test.setTimeout(120_000);
  await login(page, 'english');
  await ensurePin(page);
  const c = await contextOf(page, '3-A');
  await withLesson(page, c.id, async () => {
    for (const colorScheme of PALETTES) {
      const { ctx, board } = await openBoard(browser, page, c.id, colorScheme);
      try {
        // At 1280×720 the cards are at their lowest: the names and counts reach the borders.
        for (const size of [
          { width: 1536, height: 864 },
          { width: 1280, height: 720 },
        ]) {
          const r = await boardFaults(board, size, colorScheme === 'light' ? 0 : 255);
          const where = `${colorScheme}, ${size.width}×${size.height}`;
          expect(Math.min(r.filled, r.empty), where).toBeGreaterThan(10);
          expect(r.edges, where).toBeGreaterThan(20);
          expect(r.wrong, `${where}: squares that look like the other kind`).toEqual([]);
          expect(r.gaps, `${where}: card and box edges with a gap`).toEqual([]);
        }
      } finally {
        await ctx.close();
      }
    }
  });
});

test('the classroom board with Class Points: the total in the corner covers no border', async ({ page, browser }) => {
  test.setTimeout(120_000);
  await login(page, 'english');
  await ensurePin(page);
  const c = await contextOf(page, '3-A');
  const modules = `/api/teacher/contexts/${c.id}/modules`;
  const before = ((await api(page, 'GET', modules)).body.modules as Array<{ module: string; enabled: boolean; config: unknown }>).find((m) => m.module === 'classPoints');
  try {
    expect((await api(page, 'PUT', `${modules}/classPoints`, { enabled: true, config: before?.config ?? null })).status).toBe(200);
    await withLesson(page, c.id, async () => {
      for (const colorScheme of PALETTES) {
        const { ctx, board } = await openBoard(browser, page, c.id, colorScheme, true);
        try {
          const r = await boardFaults(board, { width: 1920, height: 1080 }, colorScheme === 'light' ? 0 : 255);
          expect(r.edges).toBeGreaterThan(20);
          expect(r.gaps, `${colorScheme}: card and box edges with a gap`).toEqual([]);
        } finally {
          await ctx.close();
        }
      }
    });
  } finally {
    await api(page, 'PUT', `${modules}/classPoints`, { enabled: before?.enabled ?? false, config: before?.config ?? null });
  }
});
