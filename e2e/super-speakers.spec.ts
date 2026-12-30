/**
 * Super Speakers end to end (S12, SSP-1..8): the administrator switches the module on and creates a
 * scorer link and a board link on Admin → Super Speakers; a scorer on a phone (Pixel 7 viewport)
 * opens the link, searches "isik" (finds "Işık"), gives +1 and undoes it; the board on a 1920×1080
 * screen updates live (Server-Sent Events) without a reload, fits without scrolling at 1920×1080 and
 * 1280×720, and shows the placeholder after the weekly reset (server test clock moved past Monday
 * 00:00, NODE_ENV=test only). The other tests feed the board synthetic schools (50 classes, places shared by up to 40
 * students, long names) and turn its pages: every name and class appears, large, whole and on nothing else, on
 * wide, upright and phone screens (D-365). Fictional demo data only.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { type Browser, devices, expect, type Locator, type Page, test } from '@playwright/test';
import { api, login } from './helpers.ts';

const clockFile = path.join(os.tmpdir(), `cc-e2e-clock-${process.env.E2E_PORT}`);
const setServerClockOffset = (ms: number) => fs.writeFileSync(clockFile, String(ms));

/** Milliseconds from now until a minute after the next Monday 00:00 in Istanbul (UTC+3, no DST). */
function untilNextWeek(): number {
  const now = Date.now();
  const local = new Date(now + 3 * 3600_000);
  const daysToMonday = ((8 - local.getUTCDay()) % 7) || 7;
  const mondayLocal = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + daysToMonday);
  return mondayLocal - 3 * 3600_000 + 60_000 - now;
}

/** Starts the week clean: every live point of this week is removed by the administrator (audited). */
async function clearThisWeek(page: Page) {
  const awards = (await api(page, 'GET', '/api/admin/speakers/awards?includeVoided=0')).body.awards as Array<{ id: string }>;
  for (const a of awards) expect((await api(page, 'POST', `/api/admin/speakers/awards/${a.id}/void`, { reason: 'e2e clean start' })).status).toBe(200);
}

async function fitsWithoutScrolling(page: Page) {
  return page.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight + 1 && document.documentElement.scrollWidth <= window.innerWidth + 1);
}

test('admin creates links; a phone scorer finds "isik", gives +1 and undoes; the board updates live and resets weekly', async ({ page, browser }) => {
  test.setTimeout(180_000);
  const stamp = Date.now().toString(36);
  await login(page, 'admin');
  expect((await api(page, 'PUT', '/api/admin/module-policies/superSpeakers', { availability: 'enabled' })).status).toBe(200);
  await clearThisWeek(page);

  // Admin page: create a scorer link and a board link.
  await page.goto('/admin/super-speakers');
  await expect(page.getByTestId('speakers-admin')).toBeVisible();
  await page.getByRole('tab', { name: 'Links' }).click();
  await page.getByTestId('create-scorer').getByLabel('Name shown in the log').fill(`Ms Deniz ${stamp}`);
  await page.getByTestId('create-scorer').getByRole('button', { name: 'Create scorer link' }).click();
  await expect(page.getByTestId('scorer-link-row').filter({ hasText: `Ms Deniz ${stamp}` })).toBeVisible();
  await page.getByTestId('create-board').getByLabel('Where is this screen?').fill(`Hall ${stamp}`);
  await page.getByTestId('create-board').getByRole('button', { name: 'Create board link' }).click();
  await expect(page.getByTestId('board-link-row').filter({ hasText: `Hall ${stamp}` })).toBeVisible();
  const overview = (await api(page, 'GET', '/api/admin/speakers')).body;
  const scorerUrl = overview.scorerLinks.find((l: { label: string }) => l.label === `Ms Deniz ${stamp}`).url as string;
  const boardUrl = overview.displayLinks.find((l: { label: string }) => l.label === `Hall ${stamp}`).url as string;
  expect(scorerUrl).toMatch(/\/p#[A-Za-z0-9_-]{43}$/u);
  expect(boardUrl).toMatch(/\/board#[A-Za-z0-9_-]{43}$/u);
  // A fictional pupil called Işık in 4-C (deactivated again at the end, so other tests' rosters stay as seeded).
  const c4c = overview.classes.find((c: { name: string }) => c.name === '4-C').id as string;
  const isik = await api(page, 'POST', '/api/admin/students', { classId: c4c, fullName: `Işık Konuşkan ${stamp}` });
  expect(isik.status).toBe(200);

  // The board on a 1920×1080 screen (its own browser context, like a separate device).
  const screenCtx = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
  const board = await screenCtx.newPage();
  await board.goto(boardUrl);
  await expect(board).toHaveURL(/\/board$/u);
  await expect(board.getByTestId('board-placeholder')).toHaveText(/We are waiting for our super speakers/u);
  await expect(board.getByTestId('board-classes')).toContainText('3-A');
  expect(await fitsWithoutScrolling(board)).toBe(true);

  // The scorer on a phone.
  const phoneCtx = await browser.newContext({ ...devices['Pixel 7'] });
  const phone = await phoneCtx.newPage();
  await phone.goto(scorerUrl);
  await expect(phone).toHaveURL(/\/p$/u);
  await expect(phone.getByTestId('scorer-welcome')).toBeVisible();
  await expect(phone.getByTestId('scorer-install')).toBeVisible();
  // The install sections show a chevron, so a closed one reads as something to open (usability audit).
  for (const summary of await phone.getByTestId('scorer-install').locator('summary').all()) {
    expect(await summary.evaluate((el) => getComputedStyle(el, '::before').content)).not.toBe('none');
  }
  await phone.getByTestId('scorer-start').click();
  // A few class buttons wrap instead of running off the right edge.
  const chips = phone.locator('.cc-scorer__chips');
  await expect(chips).toHaveAttribute('data-wrap', 'yes');
  expect(await chips.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  await phone.getByTestId('scorer-search').fill('isik');
  const first = phone.getByTestId('scorer-results').getByTestId('scorer-student').first();
  await expect(first).toContainText(/Işık/u);
  const name = (await first.locator('.cc-scorer__name').innerText()).trim();
  await first.getByRole('button', { name: `Give ${name} one point` }).click();
  await expect(phone.getByTestId('scorer-undo-bar')).toContainText(`+1 for ${name}`);
  // "Undo" stays on one line next to the message.
  expect(await textLines(phone.getByTestId('scorer-undo'))).toBe(1);

  // Live on the board within a few seconds, without a reload.
  await expect(board.getByTestId('board-place-1')).toContainText(name, { timeout: 5_000 });
  await expect(board.getByTestId('board-place-1')).toContainText('1 point');
  expect(await fitsWithoutScrolling(board)).toBe(true);

  // Undo on the phone: the board goes back to the placeholder.
  await phone.getByTestId('scorer-undo').click();
  await expect(board.getByTestId('board-placeholder')).toBeVisible({ timeout: 5_000 });
  await expect(phone.getByTestId('scorer-today')).toContainText('Undone');

  // A real point again (after the double-tap guard), then the board at 1280×720 still fits.
  await phone.waitForTimeout(800);
  await first.getByRole('button', { name: `Give ${name} one point` }).click();
  await expect(board.getByTestId('board-place-1')).toContainText(name, { timeout: 5_000 });
  await expect(phone.getByTestId('scorer-app').locator('.cc-save')).toContainText('Saved', { timeout: 5_000 });
  await board.setViewportSize({ width: 1280, height: 720 });
  expect(await fitsWithoutScrolling(board)).toBe(true);
  await board.setViewportSize({ width: 1920, height: 1080 });

  // Weekly reset: the server clock moves past next Monday 00:00 (Istanbul); the board notices on its own.
  try {
    setServerClockOffset(untilNextWeek());
    await expect(board.getByTestId('board-placeholder')).toBeVisible({ timeout: 10_000 });
    await expect(board.getByTestId('board-classes')).toContainText('3-A');
  } finally {
    setServerClockOffset(0);
  }
  // Back in this week the point is still there (the reset is only a time window).
  await expect(board.getByTestId('board-place-1')).toContainText(name, { timeout: 10_000 });

  await clearThisWeek(page);
  expect((await api(page, 'POST', `/api/admin/students/${isik.body.id}/deactivate`)).status).toBe(200);
  await phoneCtx.close();
  await screenCtx.close();
});

/** How many lines the text of an element takes. */
/** Lines of text inside an element: only its text nodes count, so an icon beside the text (a box of
 * its own height, whose bottom can round apart from the text's with another font) is not a line. */
async function textLines(locator: Locator) {
  return locator.evaluate((el) => {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const bottoms = new Set<number>();
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const r of range.getClientRects()) if (r.width > 0) bottoms.add(Math.round(r.bottom));
    }
    return bottoms.size;
  });
}

/** A synthetic board of a 1,500-student school (S12 review): 50 classes and a crowded first place. */
function crowdedBoard() {
  const given = ['Ayşe', 'Çınar', 'Işıl', 'İpek', 'Ömer', 'Şule', 'Ufuk', 'Gül', 'Deniz', 'Ece', 'Arda', 'Zeynep', 'Kerem', 'Nehir', 'Yağmur', 'Barış'];
  const family = ['Yıldız', 'Kurgu', 'Örnek', 'Çiçekdağı', 'Şimşekoğlu', 'Akdeniz', 'Gökyüzü', 'Işıkpınar'];
  const pupil = (i: number, cls: string) => ({ id: `0190f0f0-0000-7000-8000-${String(i).padStart(12, '0')}`, fullName: `${given[i % given.length]} ${given[(i * 7 + 3) % given.length]} ${family[i % family.length]}`, initials: 'AB', avatarHue: (i * 37) % 360, avatar: null, className: cls });
  const classes = Array.from({ length: 50 }, (_, i) => ({ classId: `c${i}`, name: `${(i % 4) + 1}-${String.fromCharCode(65 + Math.floor(i / 4))}`, points: 50 - i }));
  return {
    enabled: true,
    title: { en: 'Super Speakers' },
    messages: { placeholder: {}, waiting: {} },
    language: 'en',
    theme: 'explorer',
    sound: false,
    week: { start: '2026-11-09', end: '2026-11-15' },
    timezone: 'Europe/Istanbul',
    places: [
      { rank: 1, points: 3, students: Array.from({ length: 40 }, (_, i) => pupil(i, classes[i]!.name)) },
      { rank: 2, points: 2, students: Array.from({ length: 5 }, (_, i) => pupil(100 + i, '2-B')) },
      { rank: 3, points: 1, students: [pupil(200, '4-C')] },
    ],
    classes,
    updatedAt: Date.UTC(2026, 10, 9, 9, 0, 0),
    version: 'synthetic-crowded',
  };
}

type Data = ReturnType<typeof crowdedBoard>;
const LONG_NAMES = ['Abdurrahman Çiçekdağıoğlu', 'Muhammed Taha Şimşekoğlu', 'Zeynep Nehir Karamustafaoğlu', 'Ayşegül Işıkpınaroğulları', 'Fatma Yağmur Gökyüzüoğlu', 'Mustafa Kerem Büyükörnekli'];
/** The board with `counts` students on places 1 to 3 and `classes` classes. */
function boardWith(counts: readonly number[], classes: number, names: readonly string[] = LONG_NAMES): Data {
  const data = crowdedBoard();
  const any = data.places[0]!.students;
  data.places = counts.map((n, p) => ({ rank: p + 1, points: 128 - 24 * p, students: Array.from({ length: n }, (_, i) => ({ ...any[i % 40]!, id: `${p + 1}-${i}`, fullName: names[(i + p) % names.length]! })) }));
  data.classes = data.classes.slice(0, classes);
  return data;
}

/** A board screen that is answered with `data`; `clock` holds the time, so a test turns the pages itself. */
async function openBoard(browser: Browser, url: string, data: Data, size: { width: number; height: number }, options: { reducedMotion?: 'reduce' | 'no-preference'; clock?: boolean } = {}) {
  const ctx = await browser.newContext({ viewport: size, reducedMotion: options.reducedMotion ?? 'no-preference' });
  const board = await ctx.newPage();
  if (options.clock) await board.clock.install();
  await board.route('**/api/board', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(data) }));
  await board.goto(url);
  await expect(board.getByTestId('board')).toBeVisible();
  await expect(board.locator('.cc-board__student')).toHaveCount(data.places.reduce((n, p) => n + p.students.length, 0));
  await board.evaluate(() => document.fonts.ready);
  return { ctx, board };
}

/**
 * What the board shows now: names and classes, and everything wrong with it. Every name and class is inside its
 * card, nothing is on top of a name, no place covers another's words, and nothing leaves the screen.
 */
async function readBoard(page: Page) {
  return page.evaluate(() => {
    const problems: string[] = [];
    const all = (root: ParentNode, sel: string) => [...root.querySelectorAll<HTMLElement>(sel)];
    /** The drawn letters: a text's own box is as high as the font's tallest sign, with empty room above and below. */
    const pen = document.createElement('canvas').getContext('2d')!;
    const ink = (el: Element) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      const box = range.getBoundingClientRect();
      if (el.childElementCount) return box;
      const style = getComputedStyle(el);
      pen.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      const m = pen.measureText(el.textContent!);
      const top = box.top + m.fontBoundingBoxAscent - m.actualBoundingBoxAscent;
      return new DOMRect(box.left, top, box.width, box.bottom - m.fontBoundingBoxDescent + m.actualBoundingBoxDescent - top);
    };
    const over = (a: DOMRect, b: DOMRect, slack = 2) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > slack && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > slack;
    const inside = (a: DOMRect, b: DOMRect, slack = 1.5) => a.left >= b.left - slack && a.right <= b.right + slack && a.top >= b.top - slack && a.bottom <= b.bottom + slack;
    const screen = new DOMRect(0, 0, innerWidth, innerHeight);
    const words: Array<{ what: string; box: DOMRect; place: string }> = [];
    const names: Array<{ name: string; px: number }> = [];
    for (const place of all(document, '.cc-board__place')) {
      const slot = place.dataset.testid!;
      for (const ul of all(place, '.cc-board__names')) if (ul.scrollHeight > ul.clientHeight + 1 || ul.scrollWidth > ul.clientWidth + 1) problems.push(`${slot}: names overflow`);
      for (const student of all(place, '[data-shown="yes"] .cc-board__student')) {
        const card = place.dataset.panel ? student : place.querySelector('.cc-board__plate')!;
        const name = student.querySelector<HTMLElement>('.cc-board__name')!;
        const cls = student.querySelector('.cc-board__class')!;
        names.push({ name: name.textContent!, px: parseFloat(getComputedStyle(name).fontSize) });
        for (const el of [name, cls]) {
          if (!inside(ink(el), card.getBoundingClientRect())) problems.push(`${slot}: "${el.textContent}" leaves its card`);
          words.push({ what: el.textContent!, box: ink(el), place: slot });
          for (const mark of [place.querySelector('.cc-board__rank')!, student.querySelector('.cc-avatar')!]) if (over(ink(el), mark.getBoundingClientRect())) problems.push(`${slot}: "${el.textContent}" under the rank or the avatar`);
        }
        if (over(ink(name), ink(cls), 0)) problems.push(`${slot}: class on the name "${name.textContent}"`);
      }
      const own = words.filter((w) => w.place === slot);
      const mark = place.querySelector('.cc-board__page');
      const points = place.querySelector('.cc-board__points');
      if (mark && points)
        for (const w of [...own, { what: 'the points', box: ink(points) }]) if (over(mark.getBoundingClientRect(), w.box, 0)) problems.push(`${slot}: the page mark covers "${w.what}"`);
      for (const el of all(place, '.cc-board__points, .cc-board__rank, .cc-board__page')) words.push({ what: el.className, box: ink(el), place: slot });
    }
    const tiles = all(document, '.cc-board__tiles-page[data-shown="yes"] .cc-board__tile');
    for (const tile of tiles) {
      for (const el of [...tile.children]) if (!inside(el.getBoundingClientRect(), tile.getBoundingClientRect())) problems.push(`tile "${tile.textContent}" overflows`);
      const name = tile.querySelector('.cc-board__tile-name')!;
      if (name.scrollWidth > name.clientWidth + 1) problems.push(`class name cut: "${name.textContent}"`);
      words.push({ what: `tile ${tile.textContent}`, box: tile.getBoundingClientRect(), place: `tile ${tile.textContent}` });
    }
    for (const el of all(document, '.cc-board__title, .cc-board__stamp, .cc-board__subtitle')) words.push({ what: el.className, box: el.getBoundingClientRect(), place: el.className });
    words.forEach((a, i) => {
      if (!inside(a.box, screen)) problems.push(`"${a.what}" leaves the screen`);
      for (const b of words.slice(i + 1)) if (a.place !== b.place && over(a.box, b.box)) problems.push(`"${a.what}" and "${b.what}" overlap`);
    });
    return { problems, names, classes: tiles.map((t) => t.querySelector('.cc-board__tile-name')!.textContent!) };
  });
}

async function displayLink(page: Page, label: string) {
  await login(page, 'admin');
  const link = await api(page, 'POST', '/api/admin/speakers/displays', { label: `${label} ${Date.now().toString(36)}` });
  expect(link.status).toBe(200);
  return { url: link.body.url as string, revoke: async () => expect((await api(page, 'POST', `/api/admin/speakers/displays/${link.body.id}/revoke`)).status).toBe(200) };
}

const SCREENS = [
  { width: 1920, height: 1080 },
  { width: 1280, height: 720 },
  { width: 1024, height: 768 },
  { width: 2560, height: 1080 },
  { width: 1080, height: 1920 },
  { width: 390, height: 844 },
];

test('the board shows every tied student and all 50 classes in turn, in large letters, on every screen (D-365)', async ({ page, browser }) => {
  test.setTimeout(240_000);
  const link = await displayLink(page, 'Crowded hall');
  const data = boardWith([25, 7, 40], 50);
  for (const size of SCREENS) {
    const at = `${size.width}×${size.height}`;
    const { ctx, board } = await openBoard(browser, link.url, data, size, { clock: true });
    try {
      const seen = new Set<string>();
      const classes = new Set<string>();
      const sizes = new Map<string, Set<number>>();
      expect(await fitsWithoutScrolling(board)).toBe(true);
      for (let turn = 0; turn < 40; turn++) {
        const now = await readBoard(board);
        expect(now.problems, `${at}, page ${turn + 1}`).toEqual([]);
        for (const c of now.classes) classes.add(c);
        for (const slot of [1, 2, 3]) {
          const place = board.getByTestId(`board-place-${slot}`);
          const shown = await place.locator('[data-shown="yes"] .cc-board__student').evaluateAll((els) => els.map((el) => el.parentElement!.parentElement!.querySelectorAll('.cc-board__names-page').length + ':' + [...el.parentElement!.parentElement!.querySelectorAll('.cc-board__student')].indexOf(el)));
          for (const s of shown) seen.add(`${slot}/${s}`);
          const px = await place.locator('[data-shown="yes"] .cc-board__name').first().evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
          sizes.set(String(slot), (sizes.get(String(slot)) ?? new Set()).add(px));
        }
        if (seen.size === 72 && classes.size === 50) break;
        await board.clock.runFor(12_000);
      }
      expect(seen.size, `${at}: students seen`).toBe(72);
      expect(classes.size, `${at}: classes seen`).toBe(50);
      for (const [slot, px] of sizes) expect(px.size, `${at}: place ${slot} keeps one size of names`).toBe(1);
      // From the back of a hall: a shared first place at least 4 % of a wide screen's height, no name under 2.6 %.
      if (at === '1920×1080') {
        expect(Math.min(...sizes.get('1')!)).toBeGreaterThanOrEqual(1080 * 0.04);
        expect(Math.min(...sizes.get('2')!, ...sizes.get('3')!)).toBeGreaterThanOrEqual(1080 * 0.026);
      }
    } finally {
      await ctx.close();
    }
  }
  await link.revoke();
});

test('single winners and every kind of tie fit with long names, on every screen', async ({ page, browser }) => {
  test.setTimeout(300_000);
  const link = await displayLink(page, 'Tie screen');
  for (const [counts, classes] of [[[1, 1, 1], 6], [[1, 2, 5], 8], [[2, 1, 1], 12], [[3], 1], [[1, 1], 16], [[8, 2, 25], 6]] as const)
    for (const size of SCREENS) {
      const { ctx, board } = await openBoard(browser, link.url, boardWith(counts, classes), size);
      try {
        const at = `${counts.join('+')} students, ${classes} classes, ${size.width}×${size.height}`;
        const now = await readBoard(board);
        expect(now.problems, at).toEqual([]);
        expect(now.classes.length, at).toBeGreaterThan(0);
        await expect(board.getByTestId('board')).toHaveAttribute('data-layout', counts[0] > 1 ? 'tie' : 'podium');
        // No name on a hall screen under 2.6 % of its height, whatever is shared.
        if (size.width === 1920) expect(Math.min(...now.names.map((n) => n.px)), at).toBeGreaterThanOrEqual(1080 * 0.026);
        // A single winner's name on a hall screen: at least 5 % of its height (it was 4.3 % at most, shrunk for a long name).
        if (counts.length === 3 && counts.every((n) => n === 1) && size.height === 1080 && size.width === 1920) expect(Math.min(...now.names.map((n) => n.px)), at).toBeGreaterThanOrEqual(1080 * 0.05);
      } finally {
        await ctx.close();
      }
    }
  await link.revoke();
});

test('the names have the same size with reduced motion, after the screen changes its size too, and pages turn without animation', async ({ page, browser }) => {
  test.setTimeout(180_000);
  const link = await displayLink(page, 'Reduced motion hall');
  const sizes = [SCREENS[0]!, SCREENS[1]!, { width: 800, height: 450 }, SCREENS[4]!, SCREENS[0]!];
  const namesOf = async (counts: readonly number[], reducedMotion: 'reduce' | 'no-preference') => {
    const { ctx, board } = await openBoard(browser, link.url, boardWith(counts, 6), sizes[0]!, { reducedMotion, clock: true });
    try {
      const seen: Array<Array<{ name: string; px: number }>> = [];
      for (const size of sizes) {
        const now = board.viewportSize()!;
        if (now.width !== size.width || now.height !== size.height) {
          // The page lays itself out on its resize event, which comes a moment after the new size.
          await board.evaluate(() => addEventListener('resize', () => (document.documentElement.dataset.resized = 'yes'), { once: true }));
          await board.setViewportSize(size);
          await expect(board.locator('html[data-resized]')).toHaveCount(1);
          await board.evaluate(() => delete document.documentElement.dataset.resized);
        }
        expect((await readBoard(board)).problems, `${counts.join('+')} students, ${size.width}×${size.height}`).toEqual([]);
        seen.push((await readBoard(board)).names);
      }
      expect(seen.at(-1)).toEqual(seen[0]);
      const before = await board.getByTestId('board-place-1').locator('[data-shown="yes"]').innerText();
      await board.clock.runFor(12_000);
      if (counts[0]! > 4) await expect(board.getByTestId('board-place-1').locator('[data-shown="yes"]')).not.toHaveText(before);
      expect(await board.evaluate(() => document.getAnimations().filter((a) => (a.effect as KeyframeEffect | null)?.target?.closest('.cc-board')).length)).toBe(0);
      return seen;
    } finally {
      await ctx.close();
    }
  };
  for (const counts of [[1, 1, 1], [12, 2, 24]]) expect(await namesOf(counts, 'reduce'), `${counts.join('+')}: the same size with and without reduced motion`).toEqual(await namesOf(counts, 'no-preference'));
  await link.revoke();
});

test('new points do not send the board back to its first page', async ({ page, browser }) => {
  const link = await displayLink(page, 'Busy break');
  const data = boardWith([12, 1, 1], 6);
  const { ctx, board } = await openBoard(browser, link.url, data, SCREENS[0]!, { clock: true });
  const mark = board.getByTestId('board-place-1').getByTestId('board-page');
  await expect(mark).toHaveText('1 / 3');
  await board.clock.runFor(12_000);
  await expect(mark).toHaveText('2 / 3');
  data.classes[0]!.points += 1;
  data.places[1]!.points += 1;
  data.version = 'synthetic-next';
  // The stream says there is a new version, or the board asks by itself within 10 s; either way it then shows it.
  await board.unroute('**/api/board');
  await board.route('**/api/board', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(data) }));
  await board.route('**/api/board/events', (route) => route.abort());
  await board.clock.runFor(1_000);
  await expect(mark).toHaveText('2 / 3');
  await board.clock.runFor(11_000);
  await expect(mark).toHaveText('3 / 3');
  await ctx.close();
  await link.revoke();
});
