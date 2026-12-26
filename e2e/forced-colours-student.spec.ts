/**
 * The student page in forced colours (Windows contrast themes; UX-7), Full and Simple, in the light and the dark palette:
 * the picture of every home tile is drawn in a colour other than what is behind it. Fictional demo data only.
 */
import { expect, test, type Locator, type Page } from '@playwright/test';
import sharp from 'sharp';
import { api, ensurePin, login, studentLinkUrl } from './helpers.ts';

type Ctx = { id: string; classId: string; className: string; subjectName: { en: string } };
const PALETTES = ['light', 'dark'] as const;

async function contextOf(page: Page, className: string) {
  return ((await api(page, 'GET', '/api/teacher/contexts')).body.contexts as Ctx[]).find((c) => c.className === className && c.subjectName.en === 'English')!;
}

/** The lightest and the darkest pixel of an element differ this much (0 to 255): something is drawn there. */
async function contrastIn(el: Locator) {
  const { channels } = await sharp(await el.screenshot()).greyscale().stats();
  return channels[0]!.max - channels[0]!.min;
}

test('the student page draws the picture of every home tile, Full and Simple', async ({ page, browser }) => {
  test.setTimeout(120_000);
  await login(page, 'english');
  await ensurePin(page);
  for (const className of ['3-A', '2-D']) {
    const c = await contextOf(page, className);
    const roster = (await api(page, 'GET', `/api/classroom/contexts/${c.id}/roster`)).body.students as Array<{ id: string }>;
    const url = await studentLinkUrl(page, c.classId, roster[0]!.id);
    for (const colorScheme of PALETTES) {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, forcedColors: 'active', colorScheme, reducedMotion: 'reduce' });
      try {
        const child = await ctx.newPage();
        await child.goto(url);
        const icons = child.locator('.cc-student-tile__icon');
        await expect(icons.first()).toBeVisible();
        const count = await icons.count();
        expect(count).toBeGreaterThan(2);
        // A child's first visit may open with a celebration, whose veil makes the page paler for a few seconds: look until it is
        // gone. A picture that is not drawn never gets there.
        for (let i = 0; i < count; i++) await expect.poll(() => contrastIn(icons.nth(i).locator('svg')), { message: `${className}, ${colorScheme}: picture ${i + 1} of ${count}`, timeout: 15_000 }).toBeGreaterThan(200);
      } finally {
        await ctx.close();
      }
    }
  }
});
