/**
 * S55 review screenshots from the real renderer and student creator. Set S55_SCREENSHOTS to put them
 * outside the Playwright results folder. Fictional demo data only.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import type { State } from '../src/client/avatars/compose.ts';
import { CREATURE_FAMILIES, CREATURE_FAMILY_KEYS, OPTION_NAMES } from '../src/shared/avatars.ts';
import { api, ensurePin, login, studentLinkUrl } from './helpers.ts';

const fixtures = JSON.parse(readFileSync(join(import.meta.dirname, 'fixtures', 'avatars', 'specs.json'), 'utf8')) as Array<{ name: string; state: State }>;
const creatures = new Map(fixtures.filter((f) => f.name.startsWith('c')).map(({ state }) => [state.species!, state]));
const output = process.env.S55_SCREENSHOTS;
const familyRows = CREATURE_FAMILY_KEYS.map((family) => ({
  label: OPTION_NAMES[`family.${family}`]?.en ?? family,
  species: CREATURE_FAMILIES[family].map((key) => ({ label: OPTION_NAMES[`species.${key}`]?.en ?? key, state: creatures.get(key)! })),
}));

test('all 30 species in three backpack fittings at 240 and 48 px (D-317)', async ({ page }, testInfo) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 2520, height: 1100 });
  await login(page, 'english');
  await page.goto('/dev/avatar-fixtures');
  await page.waitForSelector('body[data-avatar-fixtures="ready"]', { state: 'attached' });
  const sheet = page.getByTestId('avatar-fixtures');
  for (const px of [240, 48]) {
    await page.evaluate(async ({ rows, size }) => {
      const sheet = document.querySelector<HTMLElement>('[data-testid="avatar-fixtures"]')!;
      const small = size === 48;
      const gap = small ? 3 : 8;
      const trio = size * 3 + gap * 2;
      const margin = small ? 14 : 36;
      const familyWidth = small ? 76 : 160;
      const gutter = small ? 12 : 36;
      sheet.replaceChildren();
      Object.assign(sheet.style, {
        display: 'block', margin: '0', boxSizing: 'content-box', padding: `${margin}px`,
        width: `${familyWidth + 3 * trio + 2 * gutter}px`, background: '#FBFAF7', color: '#213A41', fontFamily: 'system-ui',
      });
      const title = document.createElement('h1');
      title.textContent = `Backpack fittings at ${size} px`;
      title.style.cssText = `margin: 0; font-size: ${small ? 22 : 46}px`;
      const legend = document.createElement('p');
      legend.textContent = 'Backpack alone, with a cap, and with headphones.';
      legend.style.cssText = `margin: 4px 0 ${margin}px; font-size: ${small ? 12 : 23}px`;
      sheet.append(title, legend);

      for (const family of rows) {
        const row = document.createElement('section');
        row.style.cssText = `display: grid; grid-template-columns: ${familyWidth}px repeat(3, ${trio}px); border-top: 1px solid #CCD7D3; padding: ${small ? 4 : 12}px 0 ${small ? 12 : 24}px; align-items: center;`;
        const group = document.createElement('span');
        group.textContent = family.label;
        group.style.fontSize = `${small ? 12 : 23}px`;
        row.append(group);

        for (const [index, { label, state }] of family.species.entries()) {
          const portrait = document.createElement('div');
          portrait.style.marginLeft = `${index * gutter}px`;
          const name = document.createElement('div');
          name.textContent = label;
          name.style.cssText = `font-size: ${small ? 14 : 28}px; margin-bottom: 3px; white-space: nowrap;`;
          const fittings = document.createElement('div');
          fittings.style.cssText = `display: flex; gap: ${gap}px; width: max-content;`;
          const variants = [
            { hat: 'none', accessory: 'backpack', label: 'Backpack' },
            { hat: 'cap', accessory: 'backpack', label: 'Backpack and cap' },
            { hat: 'none', accessory: ['backpack', 'headphones'], label: 'Backpack and headphones' },
          ];
          for (const { hat, accessory, label: variant } of variants) {
            const url = await window.__ccAvatarFixture!({ ...state, hat, accessory }, size);
            if (!url) throw new Error(`Could not render ${label}: ${variant}`);
            const img = new Image(size, size);
            img.alt = `${label}: ${variant}`;
            img.src = url;
            await img.decode();
            fittings.append(img);
          }
          portrait.append(name, fittings);
          row.append(portrait);
        }
        sheet.append(row);
      }
    }, { rows: familyRows, size: px });
    await expect(sheet.getByRole('img')).toHaveCount(90);
    const name = `backpacks-${px}px.png`;
    await sheet.screenshot({ path: output ? join(output, name) : testInfo.outputPath(name), scale: 'css' });
  }
});

test('the fish can pick a backpack on a 390 px phone (UX-7, D-317)', async ({ page, browser }, testInfo) => {
  await login(page, 'english');
  await ensurePin(page);
  const contexts = (await api(page, 'GET', '/api/teacher/contexts')).body.contexts as Array<{ id: string; classId: string; className: string; subjectName: { en: string } }>;
  const context = contexts.find((c) => c.className === '3-A' && c.subjectName.en === 'English')!;
  const roster = (await api(page, 'GET', `/api/classroom/contexts/${context.id}/roster`)).body.students as Array<{ id: string }>;
  const link = await studentLinkUrl(page, context.classId, roster[11]!.id);
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, locale: 'en-GB', reducedMotion: 'reduce' });
  try {
    const pupil = await phone.newPage();
    await pupil.goto(link);
    await pupil.getByRole('link', { name: 'My avatar' }).click();
    await pupil.getByTestId('avatar-change').click();
    await pupil.getByTestId('avatar-tab-make').click();
    const creature = pupil.getByTestId('avatar-type-creature');
    if (await creature.getAttribute('aria-pressed') !== 'true') await creature.click();
    await pupil.getByTestId('avatar-make-family-sea').click();
    const fish = pupil.getByTestId('avatar-part-species').getByRole('radio', { name: 'fish', exact: true });
    await fish.locator('..').click();
    await expect(fish).toBeChecked();
    const row = pupil.getByTestId('avatar-part-accessory');
    const pack = row.getByRole('radio', { name: /backpack/i });
    await expect(pack).toBeEnabled();
    const option = pack.locator('..');
    await option.click();
    await expect(pack).toBeChecked();
    await row.scrollIntoViewIfNeeded();
    await expect.poll(() => option.locator('canvas').evaluate((canvas: HTMLCanvasElement) =>
      canvas.getContext('2d')!.getImageData(canvas.width >> 1, canvas.height >> 1, 1, 1).data[3],
    )).toBe(255);
    const name = 'fish-creator-390x844-at2x.png';
    await pupil.screenshot({ path: output ? join(output, name) : testInfo.outputPath(name), animations: 'disabled' });
  } finally {
    await phone.close();
  }
});
