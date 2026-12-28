/**
 * S13b (D-105, D-110, D-111): a teacher changes her class's theme in Class settings and the classroom
 * applies it; the quote of the day shows on the top bar and can be switched off; the weather widget
 * stays hidden when the weather service cannot be reached (e2e has no network, D-106); the admin home
 * offers "Add classroom". Settings are put back afterwards. Fictional demo data only.
 */
import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { api, ensurePin, login, studentLinkUrl } from './helpers.ts';

test('teacher class display: theme, quote of the day, weather hidden offline', async ({ browser }) => {
  const ctx = await browser.newContext();
  const teacher = await ctx.newPage();
  // A second session of the same teacher outside classroom mode (the classroom session is PIN-locked for teacher-area calls).
  const officeCtx = await browser.newContext();
  const office = await officeCtx.newPage();
  let classId: string | null = null;
  let before: { theme: string; quoteEnabled: boolean } | null = null;
  try {
    await login(office, 'english');
    await login(teacher, 'english');
    await ensurePin(teacher);
    const mine = await api(teacher, 'GET', '/api/teacher/contexts');
    const c3a = (mine.body.contexts as Array<{ classId: string; className: string; theme: string; quoteEnabled: boolean }>).find((c) => c.className === '3-A')!;
    classId = c3a.classId;
    before = { theme: c3a.theme, quoteEnabled: c3a.quoteEnabled };

    await teacher.goto('/teacher/classes');
    await teacher.getByLabel('Class', { exact: true }).selectOption({ label: '3-A · English' });
    const section = teacher.getByTestId('class-display');
    await section.getByTestId('theme-option-football').click();
    await expect(section.getByTestId('theme-option-football')).toHaveAttribute('aria-checked', 'true');

    await teacher.goto('/classroom');
    await teacher.getByRole('button', { name: /3-A · English/ }).click();
    await expect(teacher.locator('html')).toHaveAttribute('data-theme', 'football');
    const quote = teacher.getByTestId('quote-of-the-day').locator('blockquote');
    await expect(quote).toBeVisible();
    const text = await quote.innerText();
    expect(text.length).toBeGreaterThan(10);
    await teacher.reload();
    await expect(teacher.getByTestId('quote-of-the-day').locator('blockquote')).toHaveText(text); // same quote all day
    await expect(teacher.getByTestId('weather')).toHaveCount(0);

    // Switch the quote off for the class.
    expect((await api(office, 'PUT', `/api/teacher/classes/${classId}/display`, { quoteEnabled: false })).status).toBe(200);
    await teacher.reload();
    await expect(teacher.locator('html')).toHaveAttribute('data-theme', 'football');
    await expect(teacher.getByTestId('quote-of-the-day')).toHaveCount(0);
  } finally {
    if (classId && before) await api(office, 'PUT', `/api/teacher/classes/${classId}/display`, before);
    await ctx.close();
    await officeCtx.close();
  }
});

/**
 * Simple look (S56f, D-330, THM-7): the class switch reaches the classroom board and the class's
 * student pages as `data-deco="simple"` on <html> (the value of S56a's D-323), and leaving the classroom
 * puts the teacher area back to `theme`. Class settings offers its switch for every theme (S58a: all of them are
 * picture themes) and it stays on when the class changes its theme. Both settings are put back in `finally`
 * (shared server).
 */
test('Simple look: the classroom and the student page draw at Calm, the teacher area does not; the switch stays when the theme changes', async ({ browser }) => {
  const ctx = await browser.newContext();
  const teacher = await ctx.newPage();
  const officeCtx = await browser.newContext();
  const office = await officeCtx.newPage();
  const phoneCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const phone = await phoneCtx.newPage();
  let classId: string | null = null;
  let theme: string | undefined;
  try {
    await login(office, 'english');
    await login(teacher, 'english');
    await ensurePin(teacher);
    const mine = await api(office, 'GET', '/api/teacher/contexts');
    const c3a = (mine.body.contexts as Array<{ id: string; classId: string; className: string; theme: string; simpleLook: boolean }>).find((c) => c.className === '3-A')!;
    expect(c3a.simpleLook).toBe(false);
    classId = c3a.classId;
    theme = c3a.theme;
    const roster = (await api(office, 'GET', `/api/classroom/contexts/${c3a.id}/roster`)).body.students as Array<{ id: string }>;
    const link = await studentLinkUrl(office, classId, roster[3]!.id);

    // Off: the theme draws at its own level.
    await teacher.goto('/classroom');
    await teacher.getByRole('button', { name: /3-A · English/ }).click();
    await expect(teacher.locator('html')).toHaveAttribute('data-deco', 'theme');

    const on = await api(office, 'PUT', `/api/teacher/classes/${classId}/display`, { simpleLook: true });
    expect(on.status).toBe(200);
    expect(on.body.simpleLook).toBe(true);
    await teacher.reload();
    await expect(teacher.locator('html')).toHaveAttribute('data-deco', 'simple');
    await expect(teacher.locator('html')).toHaveAttribute('data-theme', /.+/);

    // Leaving the classroom (in the app, no reload) puts the teacher area back to the theme's own level.
    await teacher.getByRole('button', { name: 'Teacher area' }).click();
    await expect(teacher).toHaveURL(/\/teacher/);
    await expect(teacher.locator('html')).toHaveAttribute('data-deco', 'theme');

    // The child's page follows the quietest class.
    await phone.goto(link);
    await expect(phone.locator('html')).toHaveAttribute('data-deco', 'simple');

    // Class settings: the switch is there and on, also after 3-A changes to another theme (D-330, S58a).
    const section = office.getByTestId('class-display');
    const openSettings = async () => {
      await office.goto('/teacher/classes');
      await office.getByLabel('Class', { exact: true }).selectOption({ label: '3-A · English' });
      await expect(section.getByRole('switch', { name: 'Animations' })).toBeVisible();
    };
    await openSettings();
    await expect(section.getByRole('switch', { name: 'Simple look' })).toBeChecked();
    expect((await api(office, 'PUT', `/api/teacher/classes/${classId}/display`, { theme: 'football' })).status).toBe(200);
    await openSettings();
    await expect(section.getByTestId('theme-option-football')).toHaveAttribute('aria-checked', 'true');
    await expect(section.getByRole('switch', { name: 'Simple look' })).toBeChecked();

    expect((await api(office, 'PUT', `/api/teacher/classes/${classId}/display`, { simpleLook: false })).status).toBe(200);
    await phone.reload();
    await expect(phone.locator('html')).toHaveAttribute('data-deco', 'theme');
  } finally {
    if (classId) await api(office, 'PUT', `/api/teacher/classes/${classId}/display`, { simpleLook: false, ...(theme ? { theme } : {}) });
    await ctx.close();
    await officeCtx.close();
    await phoneCtx.close();
  }
});

/**
 * Simple look on a Full picture theme (S56f, waiting for S57b; D-330, THM-7): Deep Sea draws its scene, frames,
 * corner shell, shell pieces and floating dock; with the switch of Class settings on it draws as Calm (its colours
 * and its pattern only), on the board and on the student page, and off again brings all of it back.
 */
test('Simple look: a Full theme draws as Calm on the board and the student page, and comes back', async ({ browser }) => {
  test.setTimeout(120_000);
  const officeCtx = await browser.newContext();
  const office = await officeCtx.newPage();
  const adminCtx = await browser.newContext();
  const admin = await adminCtx.newPage();
  const boardCtx = await browser.newContext({ viewport: { width: 1536, height: 703 }, reducedMotion: 'reduce' });
  const board = await boardCtx.newPage();
  const phoneCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
  const phone = await phoneCtx.newPage();
  let classId: string | null = null;
  let original: string | null = null;
  let mineToEnd: { contextId: string; lessonId: string } | null = null;
  try {
    await login(admin, 'admin');
    await login(office, 'english');
    await ensurePin(office);
    await login(board, 'english');
    const c3a = ((await api(office, 'GET', '/api/teacher/contexts')).body.contexts as Array<{ id: string; classId: string; className: string; subjectName: { en: string }; theme: string }>).find((c) => c.className === '3-A' && c.subjectName.en === 'English')!;
    classId = c3a.classId;
    original = c3a.theme;
    expect((await api(admin, 'PATCH', `/api/admin/classes/${classId}`, { theme: 'deepsea' })).status).toBe(200);
    const active = (await api(office, 'GET', '/api/classroom/lessons/active')).body.lessons as Array<{ contextId: string }>;
    if (!active.some((l) => l.contextId === c3a.id)) {
      const started = await api(office, 'POST', '/api/commands', { commands: [{ opId: randomUUID(), type: 'lesson.start', contextId: c3a.id, payload: { contextId: c3a.id, othersPresent: true, attendance: [] } }] });
      expect(started.body.results[0].ok).toBe(true);
      mineToEnd = { contextId: c3a.id, lessonId: started.body.results[0].result.lessonId as string };
    }
    const roster = (await api(office, 'GET', `/api/classroom/contexts/${c3a.id}/roster`)).body.students as Array<{ id: string }>;
    await phone.goto(await studentLinkUrl(office, classId, roster[3]!.id));

    await office.goto('/teacher/classes');
    await office.getByLabel('Class', { exact: true }).selectOption({ label: '3-A · English' });
    const simple = office.getByTestId('class-display').getByRole('switch', { name: 'Simple look' });
    await expect(simple).not.toBeChecked();

    /** What only Balanced and Full draw, on the board and on the student page. */
    const drawn = async (on: boolean) => {
      await board.goto('/classroom');
      await board.getByRole('button', { name: /^3-A · English/u }).first().click();
      await expect(board.getByTestId('lesson-dashboard')).toBeVisible();
      await expect(board.locator('html')).toHaveAttribute('data-theme', 'deepsea');
      await expect(board.locator('html')).toHaveAttribute('data-deco', on ? 'theme' : 'simple');
      await expect(board.getByTestId('theme-pattern')).toHaveCount(1);
      await expect(board.getByTestId('theme-scene')).toHaveCount(on ? 1 : 0);
      if (on) await expect(board.locator('.cc-lesson-box[data-box="core.timer"]')).toHaveAttribute('data-cc-framed', '');
      else await expect(board.locator('.cc-lesson-box[data-cc-framed]')).toHaveCount(0);
      await expect(board.locator('.cc-lesson-row[data-dock-float]')).toHaveCount(on ? 1 : 0);
      if (on) await expect(board.locator('.cc-counterbar__piece').first()).toBeVisible();
      else await expect(board.locator('.cc-counterbar__piece')).toHaveCount(0);
      await phone.reload();
      await expect(phone.getByTestId('student-page')).toBeVisible();
      await expect(phone.locator('html')).toHaveAttribute('data-theme', 'deepsea');
      await expect(phone.getByTestId('student-strip')).toHaveCount(on ? 1 : 0);
      // The colours are the theme's own either way.
      expect(await board.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--cc-accent').trim())).toBe('#14647b');
    };
    await drawn(true);
    await simple.click({ force: true });
    await expect(simple).toBeChecked();
    await expect.poll(async () => ((await api(office, 'GET', '/api/teacher/contexts')).body.contexts as Array<{ classId: string; simpleLook: boolean }>).find((c) => c.classId === classId)!.simpleLook).toBe(true);
    await drawn(false);
    expect((await api(office, 'PUT', `/api/teacher/classes/${classId}/display`, { simpleLook: false })).status).toBe(200);
    await drawn(true);
  } finally {
    if (mineToEnd) await api(office, 'POST', '/api/commands', { commands: [{ opId: randomUUID(), type: 'lesson.end', ...mineToEnd, payload: { ...mineToEnd, steps: {} } }] });
    if (classId) {
      await api(office, 'PUT', `/api/teacher/classes/${classId}/display`, { simpleLook: false });
      if (original) await api(admin, 'PATCH', `/api/admin/classes/${classId}`, { theme: original });
    }
    for (const c of [boardCtx, phoneCtx, officeCtx, adminCtx]) await c.close();
  }
});

test('admin home: "Add classroom" opens the new class form', async ({ page }) => {
  await login(page, 'admin');
  await page.goto('/admin');
  await page.getByTestId('admin-quick-actions').getByRole('link', { name: 'Add classroom' }).click();
  await expect(page).toHaveURL(/\/admin\/classes/);
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
});
