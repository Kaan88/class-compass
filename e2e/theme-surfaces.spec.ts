/**
 * Picture surfaces in the staff app and on the hall board (S56d, D-328; THM-7, UX-6), drawn with a generated
 * picture theme (`pictureFixture.ts`) on the demo school:
 * - the class counter: pieces of at least 28 px at Full, squares at Balanced, in forced colours and in print, all
 *   in a row of the same height; at the class displays no piece lies over the next, at 9 of 10 and at the limit;
 * - the texture is on the cards at Full only, and never in print or forced colours; axe clean on the board;
 * - print of the board and of a report: no scene, pattern or texture;
 * - the hall board and the scorer show the scene at their level, with every text on a surface; the hall board
 *   still fits without scrolling; no scene on a phone; both load their own theme's pattern only (S58a).
 * Fictional demo data only; the links made here are revoked and the module switch is put back.
 */
import { randomUUID } from 'node:crypto';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Browser, type BrowserContextOptions, type Page } from '@playwright/test';
import { api, ensurePin, login } from './helpers.ts';
import { drawPictureTheme, slotOfBuiltFile } from './pictureFixture.ts';

type Ctx = { id: string; classId: string; className: string; subjectName: { en: string } };
const DISPLAY = { viewport: { width: 1536, height: 703 }, deviceScaleFactor: 1.25, hasTouch: true, reducedMotion: 'reduce' } as const;

async function endActiveLessons(page: Page) {
  const active = await api(page, 'GET', '/api/classroom/lessons/active');
  for (const l of (active.body?.lessons ?? []) as Array<{ contextId: string; lessonId: string }>) {
    await api(page, 'POST', '/api/commands', { commands: [{ opId: randomUUID(), type: 'lesson.end', contextId: l.contextId, lessonId: l.lessonId, payload: { contextId: l.contextId, lessonId: l.lessonId, steps: {} } }] });
  }
}

async function serious(page: Page) {
  const r = await new AxeBuilder({ page }).analyze();
  return r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(' | ')}`);
}

/** The class counter as it is drawn: how many pieces show, the smallest, the row's height, and whether the squares show. */
const counterLook = (page: Page) =>
  page.evaluate(() => {
    const row = document.querySelector('.cc-counter__row .cc-counterbar__segments')!;
    const shown = [...row.querySelectorAll('.cc-counterbar__piece')].map((p) => p.getBoundingClientRect()).filter((r) => r.width > 0);
    const seg = getComputedStyle(row.querySelector('.cc-counterbar__seg')!);
    return { pieces: shown.length, smallest: Math.min(...shown.map((r) => Math.min(r.width, r.height))), height: Math.round(row.getBoundingClientRect().height), squares: seg.borderTopColor !== 'rgba(0, 0, 0, 0)' };
  });
const cardImage = (page: Page, card = '.cc-student-card:not([data-absent])') => page.evaluate((c) => getComputedStyle(document.querySelector(c)!).backgroundImage, card);

async function openBoard(browser: Browser, level: 'balanced' | 'full', display: Pick<BrowserContextOptions, 'viewport' | 'deviceScaleFactor'> = {}) {
  const ctx = await browser.newContext({ ...DISPLAY, ...display });
  await drawPictureTheme(ctx, { level });
  const page = await ctx.newPage();
  await login(page, 'english');
  await page.goto('/classroom');
  await page.getByRole('button', { name: /^3-A · English/u }).first().click();
  await expect(page.getByTestId('lesson-dashboard')).toBeVisible();
  await expect(page.locator('.cc-student-card').first()).toBeVisible();
  await expect(page.getByTestId('theme-scene')).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  return { ctx, page };
}

test('the board: counter pieces and texture at Full; squares and plain cards at Balanced, in forced colours and in print', async ({ page: teacher, browser }) => {
  test.setTimeout(120_000);
  await login(teacher, 'english');
  await ensurePin(teacher);
  const c3A = ((await api(teacher, 'GET', '/api/teacher/contexts')).body.contexts as Ctx[]).find((c) => c.className === '3-A' && c.subjectName.en === 'English')!;
  await endActiveLessons(teacher);
  const started = await api(teacher, 'POST', '/api/commands', { commands: [{ opId: randomUUID(), type: 'lesson.start', contextId: c3A.id, payload: { contextId: c3A.id, othersPresent: true, attendance: [] } }] });
  expect(started.body.results[0].ok).toBe(true);
  // One child is absent: that card stays plain. The first one, as an earlier test of a full run may have left it.
  const roster = (await api(teacher, 'GET', `/api/classroom/contexts/${c3A.id}/roster`)).body.students as Array<{ id: string }>;
  const lessonId = started.body.results[0].result.lessonId as string;
  const daily = async (status: 'absent' | 'present') => {
    const r = await api(teacher, 'POST', '/api/commands', { commands: [{ opId: randomUUID(), type: 'attendance.setDaily', contextId: c3A.id, lessonId, payload: { contextId: c3A.id, lessonId, studentId: roster[0]!.id, status } }] });
    expect(r.body.results[0].ok, JSON.stringify(r.body.results[0])).toBe(true);
  };
  await daily('absent');
  try {
    const balanced = await openBoard(browser, 'balanced');
    const plain = await counterLook(balanced.page);
    expect(plain).toMatchObject({ pieces: 0, squares: true });
    expect(await cardImage(balanced.page)).toBe('none');
    await balanced.ctx.close();

    const { ctx, page } = await openBoard(browser, 'full');
    try {
      const full = await counterLook(page);
      expect(full).toMatchObject({ pieces: 10, squares: false, height: plain.height });
      expect(full.smallest).toBeGreaterThanOrEqual(27.9);
      expect(await cardImage(page)).toContain('texture');
      expect(await cardImage(page, '.cc-student-card[data-absent]'), 'an absent child').toBe('none');
      expect(await serious(page)).toEqual([]);

      await page.emulateMedia({ forcedColors: 'active' });
      expect(await counterLook(page)).toMatchObject({ pieces: 0, squares: true });
      expect(await cardImage(page)).toBe('none');
      await expect(page.getByTestId('theme-scene')).toBeHidden();

      await page.emulateMedia({ forcedColors: 'none', media: 'print' });
      expect(await counterLook(page)).toMatchObject({ pieces: 0, squares: true });
      expect(await cardImage(page)).toBe('none');
      await expect(page.getByTestId('theme-scene')).toBeHidden();
      await expect(page.getByTestId('theme-pattern')).toBeHidden();
    } finally {
      await ctx.close();
    }
  } finally {
    await daily('present');
    await endActiveLessons(teacher);
  }
});

/** The counter's row and its pieces, and where a piece lies over the next one or past the row. */
const pieceRow = (page: Page) =>
  page.evaluate(() => {
    const row = document.querySelector('.cc-counter__row .cc-counterbar__segments')!;
    const box = row.getBoundingClientRect();
    const shown = [...row.querySelectorAll('.cc-counterbar__piece')].map((p) => p.getBoundingClientRect()).filter((r) => r.width > 0);
    return {
      width: box.width,
      pieces: shown.length,
      smallest: Math.min(...shown.map((r) => r.width)),
      over: shown.flatMap((r, i) => ((shown[i + 1] && r.right > shown[i + 1]!.left + 0.1) || r.left < box.left - 0.1 || r.right > box.right + 0.1 ? [i] : [])),
    };
  });

test('ten pieces at the class displays, also beside Class Points: none over another or past the row, and the tap that reaches the limit changes nothing else', async ({ page: teacher, browser }) => {
  test.setTimeout(240_000);
  await login(teacher, 'english');
  await ensurePin(teacher);
  const c3A = ((await api(teacher, 'GET', '/api/teacher/contexts')).body.contexts as Ctx[]).find((c) => c.className === '3-A' && c.subjectName.en === 'English')!;
  const modules = `/api/teacher/contexts/${c3A.id}/modules`;
  const points = ((await api(teacher, 'GET', modules)).body.modules as Array<{ module: string; enabled: boolean; config: unknown }>).find((m) => m.module === 'classPoints');
  const classPoints = async (enabled: boolean) => expect((await api(teacher, 'PUT', `${modules}/classPoints`, { enabled, config: points?.config ?? null })).status).toBe(200);
  const command = (type: string, lessonId: string | null, payload: object) => ({ opId: randomUUID(), type, contextId: c3A.id, ...(lessonId ? { lessonId } : {}), payload: { contextId: c3A.id, ...(lessonId ? { lessonId } : {}), ...payload } });
  const english = ((await api(teacher, 'GET', `/api/teacher/contexts/${c3A.id}/counters`)).body.counters as Array<{ id: string; kind: string }>).find((c) => c.kind === 'english_reminders')!;
  /** A new lesson with the class counter at 9 of 10. */
  const atNine = async () => {
    await endActiveLessons(teacher);
    const started = await api(teacher, 'POST', '/api/commands', { commands: [command('lesson.start', null, { othersPresent: true, attendance: [] })] });
    const lessonId = started.body.results[0].result.lessonId as string;
    const taps = await api(teacher, 'POST', '/api/commands', { commands: Array.from({ length: 9 }, () => command('counter.tap', lessonId, { counterId: english.id })) });
    expect(taps.body.results.every((r: { ok: boolean }) => r.ok)).toBe(true);
  };
  try {
    for (const beside of [false, true]) {
      await classPoints(beside);
      for (const [width, height, deviceScaleFactor] of [[1536, 703, 1.25], [1536, 864, 1.25], [1920, 1080, 1]] as const) {
        const name = `${width}x${height}${beside ? ' beside Class Points' : ''}`;
        await atNine();
        const { ctx, page } = await openBoard(browser, 'full', { viewport: { width, height }, deviceScaleFactor });
        try {
          const count = page.getByTestId('counter-supporting');
          await expect(count).toHaveText('9 / 10 Turkish reminders');
          await expect(page.locator('[data-pieces]')).toHaveCount(1);
          const nine = await pieceRow(page);
          expect(nine, name).toMatchObject({ pieces: 10, over: [] });
          expect(nine.smallest, name).toBeGreaterThanOrEqual(27.9);
          await page.getByRole('button', { name: 'Class: add one to Our English Time' }).click();
          await expect(count).toHaveText('10 / 10 Turkish reminders');
          const ten = await pieceRow(page);
          expect(ten, `${name}, at the limit`).toMatchObject({ pieces: 10, over: [], width: expect.closeTo(nine.width, 0), smallest: expect.closeTo(nine.smallest, 0) });
        } finally {
          await ctx.close();
        }
      }
    }
  } finally {
    await endActiveLessons(teacher);
    await classPoints(points?.enabled ?? false);
  }
});

test('a report prints without theme pictures', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await drawPictureTheme(ctx, { level: 'full' });
  const page = await ctx.newPage();
  try {
    await login(page, 'english');
    await ensurePin(page);
    await page.goto('/teacher/reports');
    await page.getByLabel('Class and subject', { exact: true }).selectOption({ label: '3-B · English · 2026–2027' });
    await expect(page.getByTestId('report')).toContainText('3-B · English');
    await expect(page.getByTestId('theme-pattern')).toBeVisible();
    // The texture belongs to the classroom screen: cards of the teacher area are plain on the screen too.
    expect(await page.evaluate(() => document.documentElement.hasAttribute('data-texture'))).toBe(false);
    await page.emulateMedia({ media: 'print' });
    await expect(page.getByTestId('theme-pattern')).toBeHidden();
    const pictures = await page.evaluate(() =>
      [...document.querySelectorAll('*')].filter((el) => el.checkVisibility() && ((el as HTMLImageElement).currentSrc?.includes('__review-art') || getComputedStyle(el).backgroundImage.includes('__review-art'))).map((el) => `${el.tagName}.${el.getAttribute('class') ?? ''}`),
    );
    expect(pictures).toEqual([]);
  } finally {
    await ctx.close();
  }
});

/** Text on the hall board or the scorer with no opaque background between it and the scene. */
const bareText = (page: Page) =>
  page.evaluate(() => {
    const out: string[] = [];
    const walk = document.createTreeWalker(document.querySelector('#root')!, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      const el = n.parentElement!;
      const r = el.getBoundingClientRect();
      if (!n.textContent!.trim() || r.width < 2 || r.height < 2 || !el.checkVisibility()) continue;
      let covered = false;
      for (let p: Element | null = el; p && p !== document.body; p = p.parentElement) if (/^(?:rgb\(|color\(srgb [^/]+\)$)/u.test(getComputedStyle(p).backgroundColor)) covered = true; // an opaque color-mix() reads `color(srgb r g b)`
      if (!covered) out.push(n.textContent!.trim().slice(0, 40));
    }
    return out;
  });

test('the hall board and the scorer show the scene, every text on a surface', async ({ page: admin, browser }) => {
  test.setTimeout(120_000);
  await login(admin, 'admin');
  const policy = '/api/admin/module-policies/superSpeakers';
  const wasOn = (await api(admin, 'GET', '/api/admin/speakers')).body.enabled as boolean;
  expect((await api(admin, 'PUT', policy, { availability: 'enabled' })).status).toBe(200);
  const label = `Surfaces ${randomUUID().slice(0, 8)}`;
  const boardLink = (await api(admin, 'POST', '/api/admin/speakers/displays', { label })).body as { id: string; url: string };
  const scorerLink = (await api(admin, 'POST', '/api/admin/speakers/scorers', { label })).body as { id: string; url: string };
  const theme = (await api(admin, 'GET', '/api/admin/speakers')).body.settings.theme as string;
  const open = async (url: string, viewport: { width: number; height: number }, level: 'calm' | 'full') => {
    const ctx = await browser.newContext({ viewport, reducedMotion: 'reduce' });
    await drawPictureTheme(ctx, { level, keys: [theme] });
    const page = await ctx.newPage();
    await page.goto(url);
    await expect(page.getByTestId('theme-pattern')).toBeVisible();
    return { ctx, page };
  };
  const onColumn = (page: Page) => page.evaluate(() => getComputedStyle(document.querySelector('.cc-lang')!.parentElement!).backgroundColor === getComputedStyle(document.querySelector('.cc-scorer')!).backgroundColor);
  try {
    for (const viewport of [{ width: 1920, height: 1080 }, { width: 1280, height: 720 }]) {
      const { ctx, page } = await open(boardLink.url, viewport, 'full');
      await expect(page.getByTestId('board')).toBeVisible();
      await expect(page.getByTestId('theme-scene')).toBeVisible();
      await expect.poll(() => bareText(page)).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight + 1 && document.documentElement.scrollWidth <= innerWidth + 1), 'fits without scrolling').toBe(true);
      expect(await serious(page)).toEqual([]);
      await page.emulateMedia({ media: 'print' });
      await expect(page.getByTestId('theme-scene')).toBeHidden();
      await ctx.close();
    }
    const calm = await open(boardLink.url, { width: 1280, height: 720 }, 'calm');
    await expect(calm.page.getByTestId('board')).toBeVisible();
    await expect(calm.page.getByTestId('theme-scene')).toHaveCount(0);
    await calm.ctx.close();

    const desk = await open(scorerLink.url, { width: 1280, height: 800 }, 'full');
    await expect(desk.page.getByTestId('scorer-welcome')).toBeVisible();
    await expect(desk.page.getByTestId('theme-scene')).toBeVisible();
    await expect.poll(() => bareText(desk.page)).toEqual([]);
    // Waited for, like the texts above: the theme's colours have just arrived.
    await expect.poll(() => onColumn(desk.page), 'the language bar stands on the column').toBe(true);
    await desk.page.getByTestId('scorer-start').click();
    await expect(desk.page.getByTestId('scorer-search')).toBeVisible();
    await expect.poll(() => bareText(desk.page)).toEqual([]);
    expect(await serious(desk.page)).toEqual([]);
    await desk.ctx.close();
    const phone = await open(scorerLink.url, { width: 390, height: 844 }, 'full');
    await expect(phone.page.getByTestId('scorer-welcome')).toBeVisible();
    await expect(phone.page.getByTestId('theme-scene')).toHaveCount(0);
    await phone.ctx.close();
  } finally {
    await api(admin, 'POST', `/api/admin/speakers/displays/${boardLink.id}/revoke`);
    await api(admin, 'POST', `/api/admin/speakers/scorers/${scorerLink.id}/revoke`);
    if (!wasOn) await api(admin, 'PUT', policy, { availability: 'disabled' });
  }
});

test('the hall board and the scorer load the pattern of their own theme only, never the default theme’s (S58a)', async ({ page: admin, browser }) => {
  await login(admin, 'admin');
  const policy = '/api/admin/module-policies/superSpeakers';
  const speakers = (await api(admin, 'GET', '/api/admin/speakers')).body as { enabled: boolean; settings: { theme: string } };
  expect((await api(admin, 'PUT', policy, { availability: 'enabled' })).status).toBe(200);
  const label = `Pattern ${randomUUID().slice(0, 8)}`;
  const boardLink = (await api(admin, 'POST', '/api/admin/speakers/displays', { label })).body as { id: string; url: string };
  const scorerLink = (await api(admin, 'POST', '/api/admin/speakers/scorers', { label })).body as { id: string; url: string };
  try {
    expect((await api(admin, 'PUT', '/api/admin/speakers/settings', { theme: 'football' })).status).toBe(200);
    for (const [url, shown] of [[boardLink.url, 'board'], [scorerLink.url, 'scorer-welcome']] as const) {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, reducedMotion: 'reduce' });
      const page = await ctx.newPage();
      const patterns: string[] = [];
      page.on('request', (r) => {
        if (slotOfBuiltFile(r.url()) === 'pattern') patterns.push(new URL(r.url()).pathname);
      });
      await page.goto(url);
      await expect(page.getByTestId(shown)).toBeVisible();
      await expect(page.getByTestId('theme-pattern')).toBeVisible();
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'football');
      await expect.poll(() => patterns.length, shown).toBeGreaterThan(0);
      const own = await page.evaluate(() => /url\("([^"]+)"\)/u.exec(getComputedStyle(document.documentElement).getPropertyValue('--cc-pic-pattern'))![1]!);
      expect([...new Set(patterns)], shown).toEqual([own]);
      await ctx.close();
    }
  } finally {
    await api(admin, 'PUT', '/api/admin/speakers/settings', { theme: speakers.settings.theme });
    await api(admin, 'POST', `/api/admin/speakers/displays/${boardLink.id}/revoke`);
    await api(admin, 'POST', `/api/admin/speakers/scorers/${scorerLink.id}/revoke`);
    if (!speakers.enabled) await api(admin, 'PUT', policy, { availability: 'disabled' });
  }
});
