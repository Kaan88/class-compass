/** THM-2, THM-7 (S59): a picture draft is private until the administrator reviews its exact revision. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import sharp from 'sharp';
import AxeBuilder from '@axe-core/playwright';
import { writeBundleZip } from '../src/server/modules/themes/bundleZip.ts';
import { api, login } from './helpers.ts';

const example = JSON.parse(readFileSync(join(import.meta.dirname, '../docs/examples/harbour.theme.json'), 'utf8')) as Record<string, unknown>;

test('S59: import, preview levels, publish with attestation and export', async ({ page }) => {
  const key = 'guide-picture-theme';
  await login(page, 'admin');
  if ((await api(page, 'GET', `/api/admin/themes/${key}`)).status === 200) await api(page, 'DELETE', `/api/admin/themes/${key}`, { confirm: key });
  const locale = process.env.CC_S59_GUIDE_LOCALE;
  if (locale === 'tr') {
    // The guide screenshot uses the same fictional account in Turkish, without changing the demo seed.
    await api(page, 'PATCH', '/api/auth/preferences', { locale: 'tr' });
  }
  try {
    await page.goto('/admin/themes');
    const picture = 'assets/scene.strip.webp';
    const png = await sharp({ create: { width: 960, height: 440, channels: 3, background: '#caa790' } }).webp().toBuffer();
    const zip = writeBundleZip(new Map([
      ['theme.json', Buffer.from(JSON.stringify({ ...example, version: 2, key, pictures: { 'scene.strip': { file: picture } } }))],
      [picture, png],
    ]));
    await page.getByTestId('theme-file').setInputFiles({ name: `${key}.cctheme`, mimeType: 'application/zip', buffer: zip });
    await page.getByRole('button', { name: /^(Import as draft|Taslak olarak içe aktar)$/u }).click();
    const preview = page.getByTestId('theme-package-preview');
    const publish = preview.getByRole('button', { name: /Publish revision 1|1\. sürümü yayımla/u });
    await expect(publish).toBeDisabled();
    await preview.getByRole('button', { name: /^(Calm|Sakin)$/u }).click();
    await expect(preview.getByTestId('student-strip')).toHaveCount(0);
    await preview.getByRole('button', { name: /^(Balanced|Dengeli)$/u }).click();
    const pictureLocator = preview.getByTestId('student-strip').locator('img');
    await expect(pictureLocator).toHaveAttribute('src', /\/api\/admin\/themes\/guide-picture-theme\/revisions\/1\/pictures\/[a-f0-9]{64}\.webp/u);
    await expect.poll(() => pictureLocator.evaluate((img) => (img as HTMLImageElement).naturalWidth)).toBe(960);
    const src = (await pictureLocator.getAttribute('src'))!;
    const publicSrc = `/theme-assets/${key}/${src.split('/').at(-1)}`;
    expect((await page.request.get(publicSrc)).status()).toBe(404);
    await preview.getByRole('button', { name: /^(Full|Tam)$/u }).click();
    await expect(preview.getByTestId('theme-sample-classroom')).toBeVisible();
    await expect(preview.getByTestId('theme-sample-board')).toBeVisible();
    const axe = await new AxeBuilder({ page }).include('[data-testid="theme-package-preview"]').analyze();
    expect(axe.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')).toEqual([]);
    await preview.getByRole('checkbox').check();
    if (locale === 'en' || locale === 'tr') {
      await preview.locator('.cc-theme-preview-head').screenshot({ path: join(import.meta.dirname, `../docs/guides/img/${locale}/admin-theme-bundle.png`), animations: 'disabled' });
    }
    await publish.click();
    await expect.poll(async () => (await page.request.get(publicSrc)).status()).toBe(200);
    const download = page.waitForEvent('download');
    await page.getByRole('row', { name: new RegExp(key, 'u') }).getByRole('button', { name: /^(Export|Dışa aktar)$/u }).click();
    expect((await download).suggestedFilename()).toBe(`${key}.cctheme`);
  } finally {
    await api(page, 'DELETE', `/api/admin/themes/${key}`, { confirm: key });
    if (locale === 'tr') await api(page, 'PATCH', '/api/auth/preferences', { locale: 'en' });
  }
});
