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

    await page.getByTestId('theme-file').setInputFiles({ name: `${key}.cctheme`, mimeType: 'application/zip', buffer: zip });
    await page.getByLabel(/Save this bundle as|Paket nereye kaydedilsin/u).selectOption(key);
    await page.getByRole('button', { name: /^(Import as draft|Taslak olarak içe aktar)$/u }).click();
    const row = page.getByRole('row', { name: new RegExp(key, 'u') });
    await expect(preview.getByText(/Unpublished revision 2|Henüz yayımlanmamış 2\. sürüm/u)).toBeVisible();
    await row.getByRole('button', { name: /Preview published revision 1|Yayımlanan 1\. sürümü önizle/u }).click();
    await expect(preview.getByText(/Published revision 1|Yayımlanan 1\. sürüm/u)).toBeVisible();
    await expect(pictureLocator).toHaveAttribute('src', src);
    await expect(preview.getByRole('checkbox')).toHaveCount(0);
    const liveDownload = page.waitForEvent('download');
    await row.getByRole('button', { name: /Export published revision 1|Yayımlanan 1\. sürümü dışa aktar/u }).click();
    expect((await liveDownload).suggestedFilename()).toBe(`${key}-r1.cctheme`);
    await row.getByRole('button', { name: /Preview pending revision 2|Yayımlanmayı bekleyen 2\. sürümü önizle/u }).click();
    await expect(pictureLocator).toHaveAttribute('src', /\/revisions\/2\/pictures\//u);
    await expect(preview.getByRole('button', { name: /Publish revision 2|2\. sürümü yayımla/u })).toBeDisabled();
    const draftDownload = page.waitForEvent('download');
    await row.getByRole('button', { name: /Export pending revision 2|Yayımlanmayı bekleyen 2\. sürümü dışa aktar/u }).click();
    expect((await draftDownload).suggestedFilename()).toBe(`${key}-r2.cctheme`);
  } finally {
    await api(page, 'DELETE', `/api/admin/themes/${key}`, { confirm: key });
    if (locale === 'tr') await api(page, 'PATCH', '/api/auth/preferences', { locale: 'en' });
  }
});

test('S59: the import panel names a refused picture and its slot in Turkish', async ({ page }) => {
  await login(page, 'admin');
  await api(page, 'PATCH', '/api/auth/preferences', { locale: 'tr' });
  try {
    await page.goto('/admin/themes');
    const file = 'assets/scene.strip.webp';
    const zip = writeBundleZip(new Map([
      ['theme.json', Buffer.from(JSON.stringify({ ...example, version: 2, key: 'invalid-test-theme', pictures: { 'scene.strip': { file } } }))],
      [file, Buffer.from('fictional invalid bytes')],
    ]));
    await page.getByTestId('theme-file').setInputFiles({ name: 'invalid.cctheme', mimeType: 'application/zip', buffer: zip });
    await page.getByRole('button', { name: 'Taslak olarak içe aktar' }).click();
    const issues = page.getByTestId('theme-report-errors');
    await expect(issues).toContainText('Bu resim hareketsiz bir WebP olarak açılamadı.');
    await expect(issues).toContainText('pictures.scene.strip');
    await expect(issues).not.toContainText('fictional invalid bytes');
    await expect(page.getByTestId('theme-package-preview')).toHaveCount(0);
  } finally {
    await api(page, 'PATCH', '/api/auth/preferences', { locale: 'en' });
  }
});
