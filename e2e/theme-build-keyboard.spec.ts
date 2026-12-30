/** S61, THM-10: the Turkish theme build editor at 375 px and 200% text, without a provider. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Locator } from '@playwright/test';
import { themeBuildPath } from '../src/shared/contracts/themeBuilds.ts';
import { en, tr } from '../tests/messages.ts';
import { api, login } from './helpers.ts';

const example = JSON.parse(readFileSync(new URL('../docs/examples/harbour.theme.json', import.meta.url), 'utf8'));

test('S61: build page in Turkish at 375 px and 200% text by keyboard @mobile', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await login(page, 'admin');
  const { body: { locale, textScale } } = await api(page, 'GET', '/api/auth/me');
  let id: string | undefined;
  try {
    expect((await api(page, 'PATCH', '/api/auth/preferences', { locale: 'tr', textScale: 200 })).status).toBe(200);
    const name = { en: 'Quiet Meadow', tr: 'Sessiz Çayır' };
    const { body, status } = await api(page, 'POST', '/api/admin/theme-builds', {
      source: JSON.stringify({ ...example, name, key: 'keyboard-theme-build' }),
      texts: { mascot: 'Kırmızı bir sincap', scene: 'Sessiz bir çayır', style: 'Yumuşak sulu boya' },
    });
    expect(status).toBe(200);
    id = body.id as string;
    const picture = 'illustration.celebration';
    await page.route(`**/api/admin/theme-builds/${id}/pictures/${picture}`, (route) =>
      route.request().method() === 'PATCH' ? route.fulfill({
        status: 400,
        json: { error: { code: 'VALIDATION', details: { reason: 'NAME_IN_PROMPT' } } },
      }) : route.continue());

    await page.goto(themeBuildPath(id));
    await expect(page.locator('html')).toHaveAttribute('lang', 'tr');
    await expect(page.locator('html')).toHaveCSS('--cc-text-scale', '2');
    await expect(page.getByRole('heading', { name: name.tr, exact: true })).toBeFocused();

    const tabTo = async (target: Locator, key = 'Tab') => {
      for (let i = 0; i < 12 && !(await target.evaluate((el) => el === document.activeElement)); i++) {
        await page.keyboard.press(key);
      }
      await expect(target).toBeFocused();
    };
    const noSidewaysScroll = async () => {
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
    };

    await noSidewaysScroll();
    if (process.env.CC_THEME_BUILD_SHOTS) {
      await page.getByRole('heading', { name: name.tr, exact: true }).evaluate((el) => el.scrollIntoView({ block: 'start' }));
      await page.screenshot({ path: join(process.env.CC_THEME_BUILD_SHOTS, 'build-375-tr.png'), scale: 'css' });
    }
    await tabTo(page.getByRole('link', { name: tr['themes.build.preview'] }));
    await page.keyboard.press('Enter');
    await expect(page.locator('#theme-build-preview')).toBeFocused();

    const pictureName = tr['themes.build.picture.illustration.celebration'];
    const card = page.getByRole('article', { name: pictureName });
    const extra = `${tr['themes.build.note']}: ${pictureName}`;
    await tabTo(card.locator('summary').filter({ hasText: extra }), 'Shift+Tab');
    await page.keyboard.press('Enter');
    const note = card.getByRole('textbox', { name: extra });
    await page.keyboard.press('Tab');
    await expect(note).toBeFocused();
    await page.keyboard.insertText('Çevresi boş küçük bir figür');
    const warning = page.getByText(tr['themes.build.unsaved'], { exact: true });
    await expect(warning).toBeVisible();
    await expect(page.getByRole('button', { name: tr['themes.import.saveDraft'] })).toBeDisabled();

    const save = card.getByRole('button', { name: `${tr['themes.build.saveNote']}: ${pictureName}` });
    await page.keyboard.press('Tab');
    await expect(save).toBeFocused();
    const answered = page.waitForResponse((response) => response.url().endsWith(`/pictures/${picture}`) && response.request().method() === 'PATCH');
    await page.keyboard.press('Enter');
    expect((await answered).status()).toBe(400);
    const error = card.getByRole('status').filter({ hasText: tr['themes.build.error.NAME_IN_PROMPT'] });
    await expect(error).toBeVisible();
    await expect(save).toBeFocused();
    await expect(note).toHaveValue('Çevresi boş küçük bir figür');
    await noSidewaysScroll();
  } finally {
    try {
      if (id) expect((await api(page, 'DELETE', `/api/admin/theme-builds/${id}`)).status).toBe(200);
    } finally {
      expect((await api(page, 'PATCH', '/api/auth/preferences', { locale, textScale })).status).toBe(200);
    }
  }
});

test('THM-10: imported themes fit in English at 375 px with 200% text @mobile', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await login(page, 'admin');
  const { body: { locale, textScale } } = await api(page, 'GET', '/api/auth/me');
  try {
    expect((await api(page, 'PATCH', '/api/auth/preferences', { locale: 'en', textScale: 200 })).status).toBe(200);
    await page.route('**/api/admin/themes', (route) => route.request().method() === 'GET' ? route.fulfill({ json: {
      limit: 30,
      themes: [{ key: 'long-unbreakable-catalogue-key', name: { en: 'Watercolour woodland display', tr: 'Sulu boya ormanı' },
        status: 'enabled', base: 'explorer', classCount: 1, board: true, warnings: 0, bytes: 18000, revision: 2, publishedRevision: 1,
        bundle: true, createdAt: 0, updatedAt: 0, proposedBy: null }],
    } }) : route.continue());
    await page.goto('/admin/themes');
    await expect(page.locator('html')).toHaveCSS('--cc-text-scale', '2');
    const catalogue = page.getByRole('region', { name: en['themes.imported.heading'] });
    await expect(catalogue.getByText('long-unbreakable-catalogue-key')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
  } finally {
    expect((await api(page, 'PATCH', '/api/auth/preferences', { locale, textScale })).status).toBe(200);
  }
});
