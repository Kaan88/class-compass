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
import { readFileSync } from 'node:fs';
import sharp from 'sharp';
import { type Browser, type BrowserContext, devices, expect, type Locator, type Page, test } from '@playwright/test';
import { deriveThemePalette } from '../src/shared/themePackage/customPalette.ts';
import type { ThemePackage } from '../src/shared/themePackage/schema.ts';
import { contrast, parseHex, type Rgb } from '../src/shared/themePackage/wcag.ts';
import { api, ensurePin, login, putClassTheme, studentLinkUrl } from './helpers.ts';
import { setServerClockOffset } from './run-files.ts';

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
  // A picture theme may stand its mascot beside this picture (illustrationMascots): the size stays the board's.
  const widths = await board.getByTestId('board-placeholder').evaluate((box) => {
    const picture = box.querySelector(':scope > .cc-illustration')!;
    const alone = picture.getBoundingClientRect().width;
    const pair = Object.assign(document.createElement('span'), { className: 'cc-illustration-pair' });
    const mascot = Object.assign(new Image(73, 73), { className: 'cc-mascot' });
    picture.replaceWith(pair);
    pair.append(picture, mascot);
    const paired = [picture, mascot].map((el) => el.getBoundingClientRect().width / alone);
    pair.replaceWith(picture);
    return { alone, paired };
  });
  expect(widths.alone).toBeGreaterThan(300);
  expect(widths.paired[0]).toBeCloseTo(1, 1);
  expect(widths.paired[1]).toBeCloseTo(0.28, 1);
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
    messages: { placeholder: {} as Record<string, string>, waiting: {} as Record<string, string> },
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
/** The board with `counts` students on places 1 to 3 and `classes` classes, called `classNames` in turn when given. */
function boardWith(counts: readonly number[], classes: number, names: readonly string[] = LONG_NAMES, classNames?: readonly string[]): Data {
  const data = crowdedBoard();
  const any = data.places[0]!.students;
  data.places = counts.map((n, p) => ({ rank: p + 1, points: 128 - 24 * p, students: Array.from({ length: n }, (_, i) => ({ ...any[i % 40]!, id: `${p + 1}-${i}`, fullName: names[(i + p) % names.length]! })) }));
  data.classes = data.classes.slice(0, classes);
  if (classNames) {
    data.classes.forEach((c, i) => (c.name = classNames[i % classNames.length]!));
    data.places.forEach((p) => p.students.forEach((s, i) => (s.className = classNames[i % classNames.length]!)));
  }
  return data;
}

/** The cookie of each opened link. A screen opens its link once: the server takes at most 120 openings a minute. */
const sessions = new Map<string, Awaited<ReturnType<BrowserContext['storageState']>>>();
/**
 * A board screen that is answered with `data`; `clock` holds the time, so a test turns the pages itself. With `polls`
 * the event stream never opens, so the board asks by itself every 10 s and gets what `data` holds then.
 */
async function openBoard(browser: Browser, url: string, data: Data, size: { width: number; height: number }, options: { reducedMotion?: 'reduce' | 'no-preference'; clock?: boolean; polls?: boolean } = {}) {
  const session = sessions.get(url);
  const ctx = await browser.newContext({ viewport: size, reducedMotion: options.reducedMotion ?? 'no-preference', ...(session ? { storageState: session } : {}) });
  const board = await ctx.newPage();
  if (options.clock) await board.clock.install();
  await board.route('**/api/board', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(data) }));
  if (options.polls) await board.route('**/api/board/events', (route) => route.abort());
  await board.goto(session ? new URL('/board', url).href : url);
  await expect(board.getByTestId('board')).toBeVisible();
  if (!session) sessions.set(url, await ctx.storageState());
  await expect(board.locator('.cc-board__student')).toHaveCount(data.places.reduce((n, p) => n + p.students.length, 0));
  await board.evaluate(() => document.fonts.ready);
  return { ctx, board };
}

/**
 * What the board shows now: names and classes, and everything wrong with it. Every name and class is inside its
 * card, nothing is on top of a name, no place covers another's words, nothing leaves the screen, and every text is as
 * large as its box allows. `u` is one canvas pixel on this screen (`board.css`), the measure for the smallest sizes.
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
    // At full size, or the next step up of the fitting loop would not fit.
    for (const el of all(document, '.cc-board__names, .cc-board__tiles, .cc-board__placeholder, .cc-board__head > .cc-board__title')) {
      const fits = () => el.scrollHeight <= el.clientHeight + 1 && el.scrollWidth <= el.clientWidth + 1 && all(el, '[data-fit]').every((line) => line.scrollWidth <= line.clientWidth + 1);
      const scale = el.style.getPropertyValue('--cc-fit');
      if (!fits()) problems.push(`${el.className} does not fit`);
      if (Number(scale) < 1) {
        el.style.setProperty('--cc-fit', Math.min(1, Number(scale) / 0.97).toFixed(3));
        if (fits()) problems.push(`${el.className} has room for larger text than ${scale}`);
        el.style.setProperty('--cc-fit', scale);
      }
    }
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
      if (name.scrollWidth > name.clientWidth + 1 || getComputedStyle(name).overflow !== 'visible') problems.push(`class name cut: "${name.textContent}"`);
      if (over(ink(name), tile.querySelector('.cc-board__tile-value')!.getBoundingClientRect(), 0)) problems.push(`points on the class name "${name.textContent}"`);
      words.push({ what: `tile ${tile.textContent}`, box: tile.getBoundingClientRect(), place: `tile ${tile.textContent}` });
    }
    for (const el of all(document, '.cc-board__title, .cc-board__stamp, .cc-board__subtitle')) words.push({ what: el.className, box: el.getBoundingClientRect(), place: el.className });
    words.forEach((a, i) => {
      if (!inside(a.box, screen)) problems.push(`"${a.what}" leaves the screen`);
      for (const b of words.slice(i + 1)) if (a.place !== b.place && over(a.box, b.box)) problems.push(`"${a.what}" and "${b.what}" overlap`);
    });
    const tileNames = tiles.map((t) => t.querySelector('.cc-board__tile-name')!);
    return {
      problems,
      names,
      classes: tileNames.map((n) => n.textContent!),
      classPx: Math.min(...tileNames.map((n) => parseFloat(getComputedStyle(n).fontSize))),
      studentClassPx: Math.min(...all(document, '[data-shown="yes"] .cc-board__class').map((n) => parseFloat(getComputedStyle(n).fontSize))),
      u: document.querySelector('.cc-board__canvas')!.getBoundingClientRect().width / { wide: 1920, portrait: 1080, phone: 390 }[document.querySelector<HTMLElement>('.cc-board')!.dataset.shape as 'wide' | 'portrait' | 'phone'],
    };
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
/** Resolve the actual CSS (including color-mix) to opaque sRGB, not to a package token. */
async function drawnPair(locator: Locator, icon = false) {
  await expect(locator).toBeVisible();
  return locator.evaluate((el, icon) => {
    const canvas = document.createElement('canvas').getContext('2d')!;
    const pixel = (value: string) => {
      canvas.clearRect(0, 0, 1, 1);
      canvas.fillStyle = value;
      canvas.fillRect(0, 0, 1, 1);
      return Array.from(canvas.getImageData(0, 0, 1, 1).data);
    };
    return { ink: pixel(getComputedStyle(icon ? el.querySelector('svg')! : el).color), fill: pixel(getComputedStyle(el).backgroundColor) };
  }, icon);
}

async function expectReadable(locator: Locator, what: string, fill: string, icon = false) {
  const { ink, fill: drawn } = await drawnPair(locator, icon);
  expect(ink.at(3), what).toBe(255);
  expect(drawn, what).toEqual([...parseHex(fill), 255]);
  expect.soft(contrast(ink.slice(0, 3) as Rgb, drawn.slice(0, 3) as Rgb), what).toBeGreaterThanOrEqual(4.5);
}

test('THM-15: a bright orange theme keeps pressed labels, hall scores and student icons readable', async ({ page, browser }) => {
  const link = await displayLink(page, 'Orange contrast');
  const key = 'orange-on-cream';
  const theme = '/api/admin/themes/' + key;
  const pkg = JSON.parse(readFileSync(new URL('../docs/examples/harbour.theme.json', import.meta.url), 'utf8')) as ThemePackage;
  const main = { bg: '#fff4dc', accent: '#f28a1e' };
  const overrides = { 'accent-strong': '#73410b', 'accent-text': '#3a3a3a', 'on-strong': '#ffffff' };
  const palette = deriveThemePalette(pkg, main, overrides, 'light');
  expect(palette.colors).toMatchObject({ ...main, ...overrides });
  const source = JSON.stringify({ ...pkg, key, name: { en: 'Orange on cream', tr: 'Krem üstüne turuncu' }, colors: palette.colors });
  const studentContext = await browser.newContext({ viewport: { width: 375, height: 812 }, reducedMotion: 'reduce' });
  try {
    await ensurePin(page);
    expect((await api(page, 'POST', '/api/admin/themes', { source })).status).toBe(200);
    expect((await api(page, 'POST', theme + '/enable')).status).toBe(200);
    const data = { ...boardWith([1, 1, 1], 4), theme: key };
    const { ctx, board } = await openBoard(browser, link.url, data, SCREENS[0]!, { reducedMotion: 'reduce' });
    try {
      await expect(board.locator('html')).toHaveAttribute('data-theme', key);
      for (const label of ['title', 'subtitle'])
        await expectReadable(board.locator('.cc-board__' + label), label, overrides['accent-strong']);

      for (const place of [1, 2, 3]) {
        const placeBox = board.getByTestId('board-place-' + place);
        const score = placeBox.locator('.cc-board__points > b');
        await expect(score).toBeVisible();
        const { ink } = await drawnPair(score);
        expect(ink.at(3)).toBe(255);
        const box = (await score.boundingBox())!;
        // Hide just the words while sampling the pixels behind the score. The plinth's tint
        // and both gradients are still painted by Chromium in their actual positions.
        const picture = await board.screenshot({
          clip: { x: Math.ceil(box.x), y: Math.ceil(box.y), width: Math.floor(box.width) - 1, height: Math.floor(box.height) - 1 },
          style: '.cc-board__points { visibility: hidden }',
          scale: 'css',
        });
        const pixels = await sharp(picture).removeAlpha().raw().toBuffer();
        let ratio = Infinity;
        for (let i = 0; i < pixels.length; i += 3)
          ratio = Math.min(ratio, contrast(ink.slice(0, 3) as Rgb, [pixels[i]!, pixels[i + 1]!, pixels[i + 2]!]));
        expect.soft(ratio, `place ${place} score on its plinth`).toBeGreaterThanOrEqual(4.5);
      }
    } finally {
      await ctx.close();
    }

    const teacher = await studentContext.newPage();
    await login(teacher, 'english');
    await ensurePin(teacher);
    const contexts = (await api(teacher, 'GET', '/api/teacher/contexts')).body.contexts as
      Array<{ id: string; classId: string; className: string; subjectId: string; subjectName: { en: string }; theme: string }>;
    for (const [className, layout] of [['3-A', 'standard'], ['2-D', 'simple']] as const) {
      const target = contexts.find((c) => c.className === className && c.subjectName.en === 'English')!;
      const roster = (await api(teacher, 'GET', `/api/classroom/contexts/${target.id}/roster`)).body.students as Array<{ id: string }>;
      const url = await studentLinkUrl(teacher, target.classId, roster[0]!.id);
      await putClassTheme(page, target.classId, key);
      try {
        const phone = await studentContext.newPage();
        await phone.goto(url);
        await expect(phone.locator('html')).toHaveAttribute('data-theme', key);
        const tiles = phone.getByRole('navigation', { name: 'What do you want to do?' }).locator('.cc-student-tile__icon[data-tile]');
        await expect(tiles.first()).toBeVisible();
        const fills: Record<string, string> = {
          newGoal: palette.colors['counter-leaf'], howIsItGoing: palette.colors['counter-plum'],
          showMyWork: palette.colors['counter-rust'], achievements: palette.colors['counter-teal'],
          avatar: palette.colors['counter-berry'],
        };
        let accentIcons = 0;
        for (const tile of await tiles.all()) {
          const name = (await tile.getAttribute('data-tile'))!;
          const fill = fills[name] ?? main.accent;
          if (fill === main.accent) accentIcons++;
          await expectReadable(tile, `${layout} student icon: ${name}`, fill, true);
        }
        if (layout === 'standard') expect(accentIcons, 'a student icon must exercise the bright accent').toBeGreaterThan(0);
        if (layout === 'simple') {
          await expect(phone.getByTestId('student-page')).toHaveAttribute('data-layout', 'simple');
          // Use the student journey's normal address, even if an earlier spec gave this learner a goal.
          const newGoal = new URL('/s', phone.url());
          newGoal.searchParams.set('screen', 'newGoal');
          newGoal.searchParams.set('subject', target.subjectId);
          await phone.goto(newGoal.href);
          await phone.getByRole('button', { name: 'Reading', exact: true }).click();
          const primary = phone.getByRole('button', { name: 'This is my goal', exact: true });
          await primary.focus();
          await phone.keyboard.down('Space');
          try {
            await expect(primary).toHaveAttribute('data-pressed', 'true');
            // Reduced motion gives every property a tiny transition; wait for the pressed fill.
            await expect(primary).toHaveCSS('background-color', `rgb(${parseHex(overrides['accent-strong']).join(', ')})`);
            await expectReadable(primary, 'pressed primary button', overrides['accent-strong']);
          } finally {
            await phone.keyboard.up('Space');
          }
        }
        await phone.close();
      } finally {
        await putClassTheme(page, target.classId, target.theme);
      }
    }
  } finally {
    await studentContext.close();
    if ((await api(page, 'GET', theme)).status === 200)
      expect((await api(page, 'DELETE', theme, { confirm: key })).status).toBe(200);
    await link.revoke();
  }
});

/** The smallest name on any screen, in canvas pixels: 2.6 % of a wide screen's height; a phone is in the hand. */
const smallest = (size: { width: number; height: number }) => (size.width === 390 ? 15 : 28);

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
      let u = 1;
      expect(await fitsWithoutScrolling(board)).toBe(true);
      for (let turn = 0; turn < 40; turn++) {
        const now = await readBoard(board);
        expect(now.problems, `${at}, page ${turn + 1}`).toEqual([]);
        u = now.u;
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
      if (size.width > size.height) expect(Math.min(...sizes.get('1')!) / u, at).toBeGreaterThanOrEqual(1080 * 0.04);
      expect(Math.min(...[...sizes.values()].flatMap((s) => [...s])) / u, at).toBeGreaterThanOrEqual(smallest(size));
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
        const least = Math.min(...now.names.map((n) => n.px)) / now.u;
        expect(least, at).toBeGreaterThanOrEqual(smallest(size));
        // On a wide screen a single winner's name has at least 5 % of its height (it was 4.3 % at most, shrunk for a long name).
        if (counts.length === 3 && counts.every((n) => n === 1) && size.width > size.height) expect(least, at).toBeGreaterThanOrEqual(1080 * 0.05);
      } finally {
        await ctx.close();
      }
    }
  await link.revoke();
});

test('two students on a place have names of at least 3 % of a wide screen', async ({ page, browser }) => {
  const link = await displayLink(page, 'Two-way tie');
  const names = crowdedBoard().places[0]!.students.map((s) => s.fullName);
  for (const counts of [[2, 1, 1], [1, 2, 1], [1, 1, 2]])
    for (const size of SCREENS.filter((s) => s.width > s.height)) {
      const { ctx, board } = await openBoard(browser, link.url, boardWith(counts, 6, names), size);
      const now = await readBoard(board);
      const at = `${counts.join('+')} students, ${size.width}×${size.height}`;
      expect(now.problems, at).toEqual([]);
      expect(Math.min(...now.names.map((n) => n.px)) / now.u, at).toBeGreaterThanOrEqual(1080 * 0.03);
      await ctx.close();
    }
  await link.revoke();
});

test('long class names are whole and leave the students\' names large, on every screen', async ({ page, browser }) => {
  test.setTimeout(300_000);
  const link = await displayLink(page, 'Long classes');
  // Up to the 40 characters a class name may have.
  const sets = [['1-A Kelebekler', '2-B Uğur Böcekleri'], ['Year 3 Butterflies', 'Hazırlık Papatyalar'], ['Anasınıfı Papatyalar Öğleden Sonra Grubu', 'HAZIRLIK PAPATYALAR ÖĞLEDEN SONRA GRUP 2']];
  for (const classNames of sets)
    for (const [counts, classes] of [[[1, 1, 1], 4], [[1, 2, 5], 9], [[5, 2, 3], 3]] as const)
      for (const size of SCREENS) {
        const { ctx, board } = await openBoard(browser, link.url, boardWith(counts, classes, LONG_NAMES, classNames), size);
        try {
          const at = `"${classNames[0]}", ${counts.join('+')} students, ${classes} classes, ${size.width}×${size.height}`;
          const now = await readBoard(board);
          expect(now.problems, at).toEqual([]);
          expect(Math.min(...now.names.map((n) => n.px)) / now.u, `${at}: names`).toBeGreaterThanOrEqual(smallest(size) * 0.95);
          expect(now.classPx / now.u, `${at}: tiles`).toBeGreaterThanOrEqual(size.width === 390 ? 11 : 24);
          expect(now.studentClassPx / now.u, `${at}: class under a name`).toBeGreaterThanOrEqual(size.width === 390 ? 8 : 13);
        } finally {
          await ctx.close();
        }
      }
  await link.revoke();
});

test('a long hall title clears a wide September week and wraps to two lines on a phone (SSP-3)', async ({ page, browser }) => {
  const link = await displayLink(page, 'Long heading');
  const data = boardWith([1, 1, 1], 4);
  const title = 'WWWWWWW '.repeat(16).trimEnd() + 'W';
  expect(title).toHaveLength(128);
  data.title = { en: title };
  data.week = { start: '2026-09-07', end: '2026-09-13' };
  try {
    for (const size of [SCREENS[0]!, SCREENS[4]!, SCREENS[5]!]) {
      const { ctx, board } = await openBoard(browser, link.url, data, size);
      try {
        await board.addStyleTag({ content: '.cc-board__head { --cc-font-display: monospace; font-family: monospace; } .cc-board[data-shape="wide"] .cc-board__week { letter-spacing: 5px; }' });
        await board.evaluate(() => dispatchEvent(new Event('resize')));
        const heading = board.getByRole('heading', { name: title });
        const week = board.locator('.cc-board__week');
        await expect(week).toContainText('September');
        const drawn = await heading.evaluate((el) => {
          const range = document.createRange();
          range.selectNodeContents(el);
          const box = el.getBoundingClientRect();
          const lines = [...range.getClientRects()];
          const stamp = el.nextElementSibling!.getBoundingClientRect();
          return {
            lines: lines.length,
            fits: lines.every((line) => line.left >= box.left - 1 && line.right <= box.right + 1 && line.top >= box.top - 1 && line.bottom <= box.bottom + 1),
            separated: box.right < stamp.left || box.bottom < stamp.top,
          };
        });
        expect(drawn.fits).toBe(true);
        expect(drawn.separated).toBe(true);
        if (size.width === 390) expect(drawn.lines).toBe(2);
      } finally {
        await ctx.close();
      }
    }
  } finally {
    await link.revoke();
  }
});

test('messages of 200 characters fit, and a text that changes on the screen is fitted again', async ({ page, browser }) => {
  test.setTimeout(120_000);
  const link = await displayLink(page, 'Long messages');
  const long = 'Bu hafta süper konuşmacılarımızı bekliyoruz: derste söz alan, arkadaşını dinleyen, yeni kelimeler deneyen ve hata yapmaktan korkmayan herkes puan kazanabilir. Haydi, sıradaki süper konuşmacı sen ol!!!';
  expect(long).toHaveLength(200);
  for (const size of SCREENS) {
    for (const [counts, message] of [[[], 'placeholder'], [[1], 'waiting']] as const) {
      const data = boardWith(counts, 4);
      const { ctx, board } = await openBoard(browser, link.url, data, size, { clock: true, polls: true });
      try {
        const at = `${message}, ${size.width}×${size.height}`;
        expect((await readBoard(board)).problems, `${at}: short`).toEqual([]);
        // Only words change: no other student, no other place, no other size of the screen.
        data.messages[message] = { en: long };
        data.title = { en: 'Super Speakers of the whole school, young and old' };
        for (const p of data.places) p.students[0]!.fullName = 'Abdurrahman Çiçekdağıoğlu Karamustafaoğlu';
        data.version = 'synthetic-words';
        await board.clock.runFor(10_000);
        await expect(board.getByTestId('board')).toHaveAttribute('data-version', 'synthetic-words');
        await expect(board.getByText(long).first()).toBeVisible();
        expect((await readBoard(board)).problems, `${at}: long`).toEqual([]);
        const inside = await board.evaluate(() => [...document.querySelectorAll('.cc-board__placeholder > p, .cc-board__waiting')].every((p) => {
          const [a, b] = [p.getBoundingClientRect(), p.parentElement!.getBoundingClientRect()];
          return a.top >= b.top - 1 && a.bottom <= b.bottom + 1 && a.left >= b.left - 1 && a.right <= b.right + 1;
        }));
        expect(inside, `${at}: inside its box`).toBe(true);
      } finally {
        await ctx.close();
      }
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

test('new points do not send the board back to its first page, also when there is a page more', async ({ page, browser }) => {
  const link = await displayLink(page, 'Busy break');
  const names = Array.from({ length: 17 }, (_, i) => `Deniz Örnek ${String.fromCharCode(65 + i)}`);
  const data = boardWith([16, 1, 1], 6, names);
  const { ctx, board } = await openBoard(browser, link.url, data, SCREENS[0]!, { clock: true, polls: true });
  const place = board.getByTestId('board-place-1');
  const mark = place.getByTestId('board-page');
  const shown = () => place.locator('[data-shown="yes"] .cc-board__name').allTextContents();
  await expect(mark).toHaveText('1 / 4');
  // A screen reader reaches every name at once, not only the page on the screen (roles leave out what is hidden from it).
  await expect(place.getByRole('listitem')).toHaveCount(16);
  // 36 s: the last page. New points come in at 40 s, when the board asks again.
  await board.clock.runFor(36_000);
  await expect(mark).toHaveText('4 / 4');
  expect(await shown()).toEqual(names.slice(12, 16));
  data.classes[0]!.points += 1;
  data.places[1]!.points += 1;
  data.version = 'synthetic-points';
  await board.clock.runFor(5_000);
  await expect(board.getByTestId('board')).toHaveAttribute('data-version', 'synthetic-points');
  await expect(mark).toHaveText('4 / 4');
  // 48 s: the round starts again; 84 s: the last page. One more shares the place, so there are five pages.
  await board.clock.runFor(43_500);
  await expect(mark).toHaveText('4 / 4');
  data.places[0]!.students.push({ ...data.places[0]!.students[0]!, id: '1-16', fullName: names[16]! });
  data.version = 'synthetic-joined';
  await board.clock.runFor(6_000);
  await expect(board.getByTestId('board')).toHaveAttribute('data-version', 'synthetic-joined');
  await expect(mark).toHaveText('4 / 5');
  expect(await shown()).toEqual(names.slice(11, 14));
  await board.clock.runFor(6_000);
  await expect(mark).toHaveText('5 / 5');
  expect(await shown()).toEqual(names.slice(14, 17));
  await ctx.close();
  await link.revoke();
});
