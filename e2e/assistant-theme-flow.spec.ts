/** THM-10: the waiting bar, mascot results and paid batch in a real browser with a loopback fake only. */
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import sharp from 'sharp';
import { FAKE_KEYS, FakeProvider } from '../tests/ai-fake.ts';
import { script } from '../tests/assistant-fake.ts';
import * as words from '../src/shared/i18n/areas/assistantChat.ts';
import { api, login } from './helpers.ts';

const source = JSON.parse(readFileSync(new URL('../docs/examples/harbour.theme.json', import.meta.url), 'utf8')) as Record<string, unknown>;
const settingsPath = '/api/admin/ai-connection-settings';
const connectionPath = '/api/admin/ai-connections';
const assistantPath = '/api/teacher/assistant-chat/chats';
const model = 'fake-owl-model';
const themeName = { en: 'Owl Tower', tr: 'Baykuş Kulesi' };

async function capture(page: Page, target: Locator, stage: string, locale: string) {
  for (const width of [1366, 375]) {
    await page.setViewportSize({ width, height: width === 375 ? 812 : 768 });
    await target.scrollIntoViewIfNeeded();
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    const path = process.env.PART4A_SCREENSHOTS;
    if (path) {
      mkdirSync(path, { recursive: true });
      await page.screenshot({ path: join(path, `assistant-${stage}-${locale}-${width}.png`), animations: 'disabled' });
    }
  }
}

test('Assistant: one explicit Yes, refused and ready mascot, server-counted paid button', async ({ page }) => {
  test.setTimeout(90000);
  const fake = new FakeProvider();
  const base = await fake.start();
  const chats: string[] = [];
  let connectionId: string | undefined;
  let builds: string[] = [];
  await login(page, 'admin');
  const { body: { locale, textScale } } = await api(page, 'GET', '/api/auth/me');
  const { body: { settings } } = await api(page, 'GET', connectionPath);
  const svg = (inside: string, width = 600) => sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="600">${inside}</svg>`)).png().toBuffer();
  const owl = await svg('<ellipse cx="300" cy="300" rx="145" ry="196" fill="#713655"/><circle cx="248" cy="250" r="41" fill="#f2dca9"/><circle cx="352" cy="250" r="41" fill="#f2dca9"/><path d="M282 315 L318 315 L300 346 Z" fill="#e7aa36"/>');
  const cut = await svg('<rect x="195" y="0" width="210" height="600" fill="#b95135"/>');
  const landscape = await svg('<rect width="1200" height="600" fill="#f6e9d1"/><ellipse cx="1040" cy="300" rx="90" ry="24" fill="#713655"/>', 1200);
  const ring = await svg('<circle cx="300" cy="300" r="155" fill="none" stroke="#713655" stroke-width="48"/>');
  const tile = await svg('<rect width="600" height="600" fill="#fbf7ee"/><circle cx="175" cy="175" r="18" fill="#ebdfc8"/>');
  let refused = false;
  try {
    const connection = await api(page, 'POST', connectionPath, {
      name: 'Fake Owl model', type: 'openaiCompatible', models: [model], baseUrl: `${base}/v1`,
      apiKey: FAKE_KEYS.compatible, localNetwork: true, kvkkConfirmed: true,
    });
    expect(connection.status).toBe(200);
    connectionId = connection.body.id;
    expect((await api(page, 'PUT', settingsPath, {
      defaultConnectionId: connectionId, defaultModel: model, pictureConnectionId: connectionId, pictureModel: model, pictureDailyLimit: 60,
    })).status).toBe(200);
    expect((await api(page, 'POST', `${connectionPath}/${connectionId}/test-pictures`, { model })).body).toMatchObject({ ok: true });
    expect((await api(page, 'PUT', '/api/admin/ai-tools', { mcpEnabled: true })).status).toBe(200);
    expect((await api(page, 'PUT', '/api/admin/assistant-chat', { enabled: true })).status).toBe(200);
    for (const lang of ['en', 'tr'] as const) {
      const key = `e2e-owl-tower-${lang}`;
      const packageFor = { ...source, key, name: themeName,
        description: { en: 'A quiet valley watched over by an owl.', tr: 'Bir baykuşun gözcülük ettiği sakin bir vadi.' } };
      const texts = { mascot: 'a round owl with a scarf', scene: 'a quiet valley', style: 'simple ink drawing' };
      const seen = script(fake, [
        () => ({ calls: [{ name: 'theme_build_start', args: { package: packageFor, texts: { ...texts, mascot: 'x'.repeat(301) } } }] }),
        () => ({ calls: [{ name: 'theme_build_start', args: { package: packageFor, texts } }] }),
      ]);
      const chat = fake.override;
      refused = false;
      fake.override = (request, response) => {
        if (!request.path.includes('/images/')) return chat?.(request, response) ?? false;
        const prompt = typeof request.body?.prompt === 'string' ? request.body.prompt : request.raw.toString('latin1');
        fake.picture = !refused ? cut
          : /Wide landscape backdrop|Wide quiet top bar band/u.test(prompt) ? landscape
          : /empty outline/u.test(prompt) ? ring
          : /Square seamless repeat/u.test(prompt) ? tile : owl;
        refused = true;
        fake.answer(request, response);
        return true;
      };
      expect((await api(page, 'PATCH', '/api/auth/preferences', { locale: lang, textScale: 100 })).status).toBe(200);
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.goto('/admin/ai-assistant');
      await page.getByTestId('assistant-new-chat').click();
      await page.waitForURL(/[?&]chat=/u);
      chats.push(new URL(page.url()).searchParams.get('chat')!);
      const composer = page.getByRole('textbox', { name: lang === 'en' ? 'Your message' : 'Mesajınız' });
      await composer.fill(lang === 'en' ? 'Design Owl Tower.' : 'Baykuş Kulesi temasını tasarla.');
      await composer.press('Control+Enter');
      const waiting = page.getByTestId('assistant-waiting');
      const yes = waiting.getByTestId('assistant-card-yes');
      await expect(yes).toBeEnabled();
      await expect(composer).toBeFocused();
      await page.keyboard.press('Shift+Tab');
      await expect(waiting.getByTestId('assistant-card-no')).toBeFocused();
      await page.keyboard.press('Shift+Tab');
      await expect(yes).toBeFocused();
      await expect(page.getByTestId('assistant-activity')).toBeHidden();
      const card = page.getByTestId('assistant-change-card');
      await expect(card).toContainText(themeName[lang]);
      const preview = page.getByTestId('assistant-theme-preview');
      await expect(preview.locator('img')).toHaveCount(0);
      await capture(page, card, 'start', lang);
      await preview.getByTestId('assistant-theme-preview-open').click();
      await expect(preview.getByRole('heading', { name: new RegExp(themeName[lang], 'u') })).toBeVisible();
      await expect(preview.locator('img')).toHaveCount(0);
      await preview.getByRole('button', { name: lang === 'en' ? 'Close the preview' : /Önizlemeyi kapat/u }).click();
      await capture(page, waiting, 'waiting', lang);
      await composer.fill('Keep the pending card.');
      const cancellation = page.waitForEvent('dialog').then(async (dialog) => {
        try {
          expect(dialog.message()).toMatch(lang === 'en' ? /will cancel/u : /iptal edilecek/u);
        } finally {
          await dialog.dismiss();
        }
      });
      await Promise.all([cancellation, composer.press('Control+Enter')]);
      await expect(composer).toHaveValue('Keep the pending card.');
      await expect(yes).toBeEnabled();
      await yes.click();
      const flow = page.getByTestId('assistant-theme-flow');
      const retry = flow.getByRole('button', { name: /Try again|Yeniden dene/u });
      const other = flow.getByRole('button', { name: /Make the other|Kalan .* resmi oluştur/u });
      await expect(retry).toBeVisible();
      await expect(flow.getByRole('status').first()).toContainText(/attempt failed|denemesi başarısız/u);
      await expect(flow.getByText(lang === 'en' ? /1 of these attempts counted as a paid try/u : /1’i ücretli deneme olarak sayıldı/u)).toBeVisible();
      await expect(flow.getByText(lang === 'en' ? /won’t retry these pictures on its own/u : /kendiliğinden yeniden denemez/u)).toBeVisible();
      await expect(other).toHaveCount(0);
      await capture(page, flow, 'mascot-refused', lang);
      await retry.focus();
      await retry.press('Enter');
      const step = flow.getByRole('heading', { level: 3 });
      await expect(step).toBeFocused();
      await expect(flow.getByRole('img')).toBeVisible();
      await expect(step).toBeFocused();
      await expect(other).toBeVisible();
      await expect(other).toContainText('23');
      const saveHint = flow.getByText(words[lang]['assistantChat.flow.autoSave'], { exact: true });
      await expect(saveHint).toBeVisible();
      await capture(page, saveHint, 'keep-chat-open', lang);
      await capture(page, flow, 'mascot-ready', lang);
      await capture(page, other, 'paid', lang);
      expect(seen).toHaveLength(2);
      const list = await api(page, 'GET', '/api/admin/theme-builds');
      builds = [...builds, ...list.body.builds.filter((b: { key: string }) => b.key === key).map((b: { id: string }) => b.id)];
      expect((await api(page, 'PATCH', '/api/auth/preferences', { textScale: 200 })).status).toBe(200);
      await page.reload();
      await expect(page.locator('html')).toHaveCSS('--cc-text-scale', '2');
      await expect(other).toBeVisible();
      for (const width of [375, 1366]) {
        await page.setViewportSize({ width, height: 768 });
        await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      }
      if (lang === 'en') {
        await other.click();
        const themes = flow.getByRole('link', { name: /Themes/u });
        await expect(themes).toHaveAttribute('href', '/admin/themes', { timeout: 45000 });
        const draft = () => api(page, 'GET', `/api/admin/themes/${key}`);
        expect((await draft()).body.summary).toMatchObject({ revision: 1, status: 'draft', publishedRevision: null });
        await page.reload();
        await expect(themes).toBeVisible();
        expect((await draft()).body.summary).toMatchObject({ revision: 1, status: 'draft', publishedRevision: null });
        expect(seen).toHaveLength(2);
      }
    }
  } finally {
    for (const id of builds) await api(page, 'DELETE', `/api/admin/theme-builds/${id}`);
    await api(page, 'DELETE', '/api/admin/themes/e2e-owl-tower-en', { confirm: 'e2e-owl-tower-en' });
    for (const id of chats) await api(page, 'DELETE', `${assistantPath}/${id}`);
    await api(page, 'PUT', '/api/admin/assistant-chat', { enabled: false });
    await api(page, 'PUT', '/api/admin/ai-tools', { mcpEnabled: false });
    const { defaultConnectionId, defaultModel, pictureConnectionId, pictureModel, pictureDailyLimit } = settings;
    await api(page, 'PUT', settingsPath, { defaultConnectionId, defaultModel, pictureConnectionId, pictureModel, pictureDailyLimit });
    if (connectionId) await api(page, 'DELETE', `${connectionPath}/${connectionId}`);
    await api(page, 'PATCH', '/api/auth/preferences', { locale, textScale });
    await fake.close();
  }
});
