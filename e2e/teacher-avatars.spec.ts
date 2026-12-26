/**
 * A teacher changes a student's avatar (D-355, STU-9): the student page's editor in a dialog on the
 * teacher's Avatars page, at the classroom display size and on a phone, while avatar changes are paused
 * for the class; the row, the classroom directory and the student page show the new avatar. Locked parts,
 * the keyboard, a touch beside the dialog, axe, whole words and Turkish. Fictional demo data only; the
 * class switch, the teacher's language and the avatar are put back.
 */
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { api, ensurePin, login, setTextScale, studentLinkUrl, wordBreaks, settled } from './helpers.ts';

const serious = async (page: Page) =>
  (await new AxeBuilder({ page }).include('[data-testid="change-avatar"]').analyze()).violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id);
const still = (page: Page) => settled(page);

test("a teacher changes a student's avatar with the student's editor @mobile (D-355, STU-9)", async ({ page, browser }) => {
  test.setTimeout(120_000);
  const phoneSize = test.info().project.name === 'mobile';
  // The board's reference size of a classroom display; the mobile project keeps its phone.
  if (!phoneSize) await page.setViewportSize({ width: 1536, height: 703 });
  await login(page, 'english');
  await ensurePin(page);
  const contexts = (await api(page, 'GET', '/api/teacher/contexts')).body.contexts as Array<{ id: string; classId: string; className: string; subjectName: { en: string } }>;
  const ctx = contexts.find((c) => c.className === '3-A' && c.subjectName.en === 'English')!;
  const roster = (await api(page, 'GET', `/api/classroom/contexts/${ctx.id}/roster`)).body.students as Array<{ id: string; fullName: string }>;
  const student = roster[phoneSize ? 12 : 11]!;
  const avatarUrl = `/api/teacher/students/${student.id}/avatar`;
  const settingsUrl = `/api/teacher/classes/${ctx.classId}/avatar-settings`;
  const before = (await api(page, 'GET', avatarUrl)).body.spec as unknown;
  const wasLocked = (await api(page, 'GET', settingsUrl)).body.locked as boolean;
  const link = await studentLinkUrl(page, ctx.classId, student.id);
  try {
    expect((await api(page, 'PUT', settingsUrl, { locked: true })).status).toBe(200);
    await page.goto(`/teacher/avatars?classId=${ctx.classId}`);
    const row = page.getByTestId('avatars-page').locator('li', { hasText: student.fullName });
    const button = row.getByRole('button', { name: `Change avatar: ${student.fullName}` });

    // Keyboard: Enter opens, Escape closes, the focus is back on the button.
    await button.focus();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', { name: `Change ${student.fullName}’s avatar` });
    const creator = dialog.getByTestId('avatar-creator');
    await expect(creator).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(button).toBeFocused();

    await button.click();
    await expect(creator).toBeVisible();
    await still(page);
    // A stray touch beside the dialog does not throw the work away.
    await page.mouse.click(3, 3);
    await expect(creator).toBeVisible();
    expect(await serious(page)).toEqual([]);
    // Save is in reach without scrolling, and big enough to touch.
    const save = creator.getByRole('button', { name: 'Save avatar' });
    await expect(save).toBeInViewport({ ratio: 1 });
    expect((await save.boundingBox())!.height).toBeGreaterThanOrEqual(44);

    await creator.getByRole('button', { name: 'Make part by part' }).click();
    await creator.getByTestId('avatar-type-person').click();
    await creator.getByTestId('avatar-randomise').click();
    // A locked part says what unlocks it, in words about the student.
    await expect(creator.getByTestId('avatar-part-hat')).toContainText('unlocks when the student earns');
    // Arrow keys choose inside a part, and the choice is not under the parts that stay in place.
    const tops = creator.getByTestId('avatar-part-top');
    await tops.getByRole('radio', { checked: true }).focus();
    await page.keyboard.press('ArrowRight');
    const chosen = tops.locator('label', { has: page.locator('input:checked') });
    await expect(chosen).toBeInViewport();
    expect(
      await chosen.evaluate((el) => {
        const r = el.getBoundingClientRect();
        return el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
      }),
    ).toBe(true);
    await still(page);
    expect(await serious(page)).toEqual([]);
    expect(await wordBreaks(page, '[data-testid="change-avatar"]')).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    expect(await page.getByTestId('change-avatar').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);

    const saved = page.waitForResponse((r) => r.url().endsWith(avatarUrl) && r.request().method() === 'PUT');
    const directory = page.waitForResponse((r) => r.url().endsWith('/api/classroom/avatars'));
    await save.click();
    expect((await saved).status()).toBe(200);
    expect((await directory).status()).toBe(200);
    await expect(dialog).toHaveCount(0);
    await expect(button).toBeFocused();
    await expect(page.getByText(`${student.fullName}’s avatar is saved.`)).toBeVisible();
    await expect(row.locator('.cc-avatar--art[data-avatar="person"]')).toBeVisible();

    // The student sees it, and still cannot change it while changes are paused.
    const spec = (await api(page, 'GET', avatarUrl)).body.spec as unknown;
    const phone = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true, locale: 'en-GB' });
    try {
      const p = await phone.newPage();
      await p.goto(link);
      await p.getByRole('link', { name: 'My avatar' }).click();
      await expect(p.getByText('Your teacher has paused avatar changes for now.')).toBeVisible();
      await expect(p.getByTestId('avatar-change')).toHaveCount(0);
      expect((await api(p, 'GET', '/api/student/page')).body.avatar.spec).toEqual(spec);
      // Changes on again: the student can change it as usual.
      expect((await api(page, 'PUT', settingsUrl, { locked: false })).status).toBe(200);
      await p.reload();
      await p.getByTestId('avatar-change').click();
      await p.getByTestId('avatar-ready').first().click();
      await p.getByTestId('avatar-save').click();
      await expect(p.getByTestId('student-saved')).toHaveText('Your avatar is saved.');
    } finally {
      await phone.close();
    }

    // Turkish: the same editor in the teacher's words.
    expect((await api(page, 'PATCH', '/api/auth/preferences', { locale: 'tr' })).status).toBe(200);
    await page.goto(`/teacher/avatars?classId=${ctx.classId}`);
    await row.getByRole('button', { name: `Avatarı değiştir: ${student.fullName}` }).click();
    await creatorOf(page).getByRole('button', { name: 'Parça parça yap' }).click();
    await expect(creatorOf(page).getByRole('button', { name: 'Avatarı kaydet' })).toBeInViewport({ ratio: 1 });
    await still(page);
    expect(await wordBreaks(page, '[data-testid="change-avatar"]')).toEqual([]);
    expect(await page.getByTestId('change-avatar').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    // 200 % text: nothing scrolls sideways, and Save is reached by scrolling instead of covering the parts.
    await setTextScale(page, 2);
    expect(await page.getByTestId('change-avatar').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await creatorOf(page).getByTestId('avatar-save').scrollIntoViewIfNeeded();
    await expect(creatorOf(page).getByTestId('avatar-save')).toBeInViewport({ ratio: 1 });
    expect(await creatorOf(page).locator('.cc-avatar-creator__foot').evaluate((el) => getComputedStyle(el).position)).toBe('static');
  } finally {
    await api(page, 'PATCH', '/api/auth/preferences', { locale: 'en' });
    await api(page, 'PUT', settingsUrl, { locked: wasLocked });
    if (before) await api(page, 'PUT', avatarUrl, { spec: before });
    else await api(page, 'DELETE', avatarUrl);
  }
});

const creatorOf = (page: Page) => page.getByTestId('change-avatar').getByTestId('avatar-creator');

test('Change avatar is on the Students page too @mobile (D-355)', async ({ page }) => {
  await login(page, 'english');
  await ensurePin(page);
  await page.goto('/teacher/students');
  const button = page.getByTestId('students-change-avatar').first();
  const name = (await button.getAttribute('aria-label'))!.replace('Change avatar: ', '');
  await button.click();
  const dialog = page.getByRole('dialog', { name: `Change ${name}’s avatar` });
  await expect(dialog.getByTestId('avatar-creator')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(button).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  expect(await wordBreaks(page, 'main')).toEqual([]);
});
