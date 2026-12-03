/**
 * S13b (D-105, D-110, D-111): a teacher changes her class's theme in Class settings and the classroom
 * applies it; the quote of the day shows on the top bar and can be switched off; the weather widget
 * stays hidden when the weather service cannot be reached (e2e has no network, D-106); the admin home
 * offers "Add classroom". Settings are put back afterwards. Fictional demo data only.
 */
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
    await section.getByTestId('theme-option-animals').click();
    await expect(section.getByTestId('theme-option-animals')).toHaveAttribute('aria-checked', 'true');

    await teacher.goto('/classroom');
    await teacher.getByRole('button', { name: /3-A · English/ }).click();
    await expect(teacher.locator('html')).toHaveAttribute('data-theme', 'animals');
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
    await expect(teacher.locator('html')).toHaveAttribute('data-theme', 'animals');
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
 * puts the teacher area back to `theme`. Until S58a it changes only picture themes, so its
 * switch is hidden on Class settings while the class has an old theme (every theme on main before the
 * S57 stages); the value is set through the API here. Turned off again in `finally` (shared server).
 */
test('Simple look: the classroom and the student page draw at Calm, the teacher area does not; the switch hides for an old theme', async ({ browser }) => {
  const ctx = await browser.newContext();
  const teacher = await ctx.newPage();
  const officeCtx = await browser.newContext();
  const office = await officeCtx.newPage();
  const phoneCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const phone = await phoneCtx.newPage();
  let classId: string | null = null;
  try {
    await login(office, 'english');
    await login(teacher, 'english');
    await ensurePin(teacher);
    const mine = await api(office, 'GET', '/api/teacher/contexts');
    const c3a = (mine.body.contexts as Array<{ id: string; classId: string; className: string; simpleLook: boolean }>).find((c) => c.className === '3-A')!;
    expect(c3a.simpleLook).toBe(false);
    classId = c3a.classId;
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

    // Class settings: the switch is not offered while 3-A has an old theme (D-330, until S58a).
    await office.goto('/teacher/classes');
    await office.getByLabel('Class', { exact: true }).selectOption({ label: '3-A · English' });
    const section = office.getByTestId('class-display');
    await expect(section.getByRole('switch', { name: 'Animations' })).toBeVisible();
    await expect(section.getByRole('switch', { name: 'Simple look' })).toHaveCount(0);

    expect((await api(office, 'PUT', `/api/teacher/classes/${classId}/display`, { simpleLook: false })).status).toBe(200);
    await phone.reload();
    await expect(phone.locator('html')).toHaveAttribute('data-deco', 'theme');
  } finally {
    if (classId) await api(office, 'PUT', `/api/teacher/classes/${classId}/display`, { simpleLook: false });
    await ctx.close();
    await officeCtx.close();
    await phoneCtx.close();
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
