/**
 * Assistant connections (S19a, D-179): the administrator adds an OpenAI-compatible connection to a
 * local fake provider on 127.0.0.1 (ticking "on this server or the school's network"), confirms KVKK,
 * tests the model (text and tools), sees no key anywhere, and deletes it again. The page passes axe.
 * S60 (THM-9): the same connection passes Test pictures, becomes the school's picture connection (the
 * note while pictures cannot be made gives way to "Ready"), and deleting it clears the choice.
 * D-358: the same test finds out which thinking levels the model takes; a level is chosen and stays after a reload.
 * No real provider and no network: the fake server and its key are fictional and live in this test.
 */
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { FAKE_KEYS, FakeProvider } from '../tests/ai-fake.ts';
import { api, login } from './helpers.ts';

async function seriousViolations(page: Page) {
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
  const r = await new AxeBuilder({ page }).analyze();
  return r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(' | ')}`);
}

test('Admin → AI tools → Assistant connections: add a local OpenAI-compatible connection, test it, delete it', async ({ page }) => {
  const fake = new FakeProvider();
  fake.effortRules = { 'fake-tools-model': { levels: ['low', 'medium', 'high'], list: true } };
  const base = `${await fake.start()}/v1`;
  const NAME = 'Fake school model server';
  await login(page, 'admin');
  try {
    await page.goto('/admin/ai-tools');
    const section = page.getByTestId('ai-connections');
    await expect(section.getByRole('heading', { name: 'Assistant connections' })).toBeVisible();
    expect(await seriousViolations(page)).toEqual([]);

    await section.getByTestId('ai-conn-add').click();
    const dialog = page.getByTestId('ai-conn-dialog');
    await dialog.getByLabel('Kind of connection').selectOption('openaiCompatible');
    await dialog.getByLabel(/^Name/u).fill(NAME);
    await dialog.getByLabel(/^Address/u).fill(base);
    await dialog.getByText('This address is on this server or the school’s network').click();
    await dialog.getByLabel(/API key/u).fill(FAKE_KEYS.compatible);
    await dialog.getByLabel(/Models, one per line/u).fill('fake-tools-model');
    await dialog.getByLabel(/Messages a day per teacher/u).fill('30');
    await dialog.getByTestId('ai-conn-kvkk').check();
    expect(await seriousViolations(page)).toEqual([]);
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText('Connection added')).toBeVisible();
    await expect(dialog).toBeHidden();
    await expect(section.getByRole('cell', { name: NAME, exact: true })).toBeVisible();

    await section.getByRole('button', { name: 'Test fake-tools-model' }).click();
    await expect(section.getByTestId('ai-conn-test-result')).toHaveText('fake-tools-model: text works and tools work.');
    // The fake saw our key in the header; the page and the API never show it. Three requests: text, tools and (S60) the coloured square; one more asks for the highest thinking level (D-358).
    const asked = fake.requests.filter((r) => r.path === '/v1/chat/completions');
    expect(asked.filter((r) => r.body.reasoning_effort === undefined)).toHaveLength(3);
    expect(asked).toHaveLength(4);
    expect(await page.evaluate(() => document.body.innerHTML)).not.toContain(FAKE_KEYS.compatible);
    const listed = await api(page, 'GET', '/api/admin/ai-connections');
    expect(JSON.stringify(listed.body)).not.toContain(FAKE_KEYS.compatible);
    const row = listed.body.connections.find((c: { name: string }) => c.name === NAME);
    expect(row.models[0]).toMatchObject({ name: 'fake-tools-model', text: true, tools: true, vision: true });
    expect(await seriousViolations(page)).toEqual([]);

    // D-358: the refused question named the accepted levels, so only those are offered; the default is chosen first.
    const level = section.getByLabel('Thinking level of fake-tools-model');
    await expect(level).toHaveValue('');
    await expect(level.locator('option')).toHaveText(['Provider’s default', 'Low', 'Medium', 'High']);
    await expect(section.getByText('Refused by this model: Minimal, Very high and Highest.')).toBeVisible();
    await level.focus();
    await level.selectOption('high');
    await expect(page.getByText('Thinking level saved')).toBeVisible();
    // Saving never takes the keyboard away from the select.
    await expect(level).toBeFocused();
    // On a phone the models have the card's full width, also with 200 % text (they had none beside their label).
    const desktop = page.viewportSize()!;
    await page.setViewportSize({ width: 375, height: 800 });
    for (const size of ['', '200%']) {
      await page.evaluate((x) => (document.documentElement.style.fontSize = x), size);
      expect((await level.boundingBox())!.width).toBeGreaterThan(200);
    }
    await page.evaluate(() => (document.documentElement.style.fontSize = ''));
    await page.setViewportSize(desktop);
    await page.reload();
    await expect(level).toHaveValue('high');
    expect(await seriousViolations(page)).toEqual([]);

    // S60: theme pictures. Nothing chosen yet: a calm note says what is missing.
    const pictures = section.getByTestId('ai-pictures');
    await expect(pictures.getByTestId('ai-pictures-off-hint')).toContainText('choose a picture connection and model below');
    await section.getByRole('button', { name: 'Test pictures fake-tools-model' }).click();
    await expect(section.getByTestId('ai-conn-test-result')).toHaveText('fake-tools-model: makes pictures, also from a reference picture.');
    expect(fake.requests.filter((r) => r.path === '/v1/images/generations')).toHaveLength(1);
    expect(fake.requests.filter((r) => r.path === '/v1/images/edits')).toHaveLength(1);
    await pictures.getByLabel('Picture connection and model').selectOption({ label: `${NAME}: fake-tools-model (makes pictures, also from a reference)` });
    await expect(pictures.getByTestId('ai-pictures-ready')).toHaveText(`Ready: administrators can make theme pictures with ${NAME} (fake-tools-model).`);
    await expect(pictures.getByTestId('ai-pictures-usage')).toHaveText('Pictures this month on the picture connection: 2 of 150.');
    await expect(pictures.getByRole('switch', { name: /Teachers may make theme pictures/u })).not.toBeChecked();
    expect(await page.evaluate(() => document.body.innerHTML)).not.toContain(FAKE_KEYS.compatible);
    expect(await seriousViolations(page)).toEqual([]);

    await section.getByRole('button', { name: 'Delete' }).click();
    await section.getByRole('group', { name: /^Delete Fake school model server\?/u }).getByRole('button', { name: 'Delete' }).click();
    await expect(page.getByText('Connection deleted')).toBeVisible();
    await expect(section.getByRole('cell', { name: NAME, exact: true })).toBeHidden();
    // Deleting the picture connection clears the choice.
    await expect(pictures.getByTestId('ai-pictures-off-hint')).toBeVisible();
    expect((await api(page, 'GET', '/api/admin/ai-connections')).body.settings).toMatchObject({ pictureConnectionId: null, pictureModel: null, teacherPicturesAllowed: false });
  } finally {
    // Leave nothing behind for later specs.
    const left = await api(page, 'GET', '/api/admin/ai-connections');
    for (const c of left.body?.connections ?? []) if (c.name === NAME) await api(page, 'DELETE', `/api/admin/ai-connections/${c.id}`);
    await fake.close();
  }
});
