/**
 * Profile → "Where you are signed in" (S39, D-227): a teacher with two other browsers signed in sees
 * them described by browser and system, signs one out with its own button and the rest with "Sign out
 * everywhere else"; this device stays signed in and marked. The page passes axe. Fictional demo account.
 */
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { api, ensurePin, login } from './helpers.ts';

const FIREFOX_LINUX = 'Mozilla/5.0 (X11; Linux x86_64; rv:132.0) Gecko/20100101 Firefox/132.0';

async function otherBrowser(browser: Browser, userAgent?: string): Promise<Page> {
  const context = await browser.newContext({ ...(userAgent ? { userAgent } : {}) });
  const page = await context.newPage();
  await login(page, 'english');
  return page;
}

test('Profile lists the own sessions, signs one device out and all the others', async ({ page, browser }) => {
  await login(page, 'english');
  await ensurePin(page);
  const firefox = await otherBrowser(browser, FIREFOX_LINUX);
  const second = await otherBrowser(browser);
  try {
    await page.goto('/teacher/profile');
    const section = page.getByTestId('sessions');
    await expect(section.getByRole('heading', { name: 'Where you are signed in' })).toBeVisible();
    // This device is marked and has no button of its own.
    const here = section.getByTestId('session-row').filter({ hasText: 'This device' });
    await expect(here).toHaveCount(1);
    await expect(here.getByRole('button')).toHaveCount(0);
    await expect(section.getByText('Signed in with a password').first()).toBeVisible();
    await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
    const axe = await new AxeBuilder({ page }).include('[data-testid="sessions"]').analyze();
    expect(axe.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id)).toEqual([]);

    // One device: the Firefox on Linux one.
    expect((await api(firefox, 'GET', '/api/auth/me')).status).toBe(200);
    await section.getByRole('button', { name: /^Sign out Firefox on Linux, signed in / }).click();
    await expect(page.getByText('That device is signed out.')).toBeVisible();
    await expect(section.getByRole('button', { name: /^Sign out Firefox on Linux, signed in / })).toHaveCount(0);
    expect((await api(firefox, 'GET', '/api/auth/me')).status).toBe(401);
    expect((await api(second, 'GET', '/api/auth/me')).status).toBe(200);

    // Everywhere else: asks first, then every other browser is signed out and this one is not.
    await section.getByRole('button', { name: 'Sign out everywhere else' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('Personal tokens for AI tools are not affected');
    await dialog.getByRole('button', { name: 'Sign out everywhere else' }).click();
    await expect(page.getByText('Every other device is signed out.')).toBeVisible();
    await expect(section.getByText('You are signed in only on this device.')).toBeVisible();
    expect((await api(second, 'GET', '/api/auth/me')).status).toBe(401);
    expect((await api(page, 'GET', '/api/auth/me')).status).toBe(200);
  } finally {
    await firefox.context().close();
    await second.context().close();
  }
});
