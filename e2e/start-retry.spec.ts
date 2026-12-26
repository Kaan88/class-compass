/**
 * The page recovers when the browser loses one of the app's scripts while it opens (D-361): one reload, never a loop.
 * The service worker is blocked, so that the requests reach the test's own answers.
 */
import { expect, test } from '@playwright/test';

test.use({ serviceWorkers: 'block' });

for (const [what, file] of [['the main script', /\/assets\/main-[^/]+\.js$/u], ['a script the main one needs', /\/assets\/vendor-react-[^/]+\.js$/u]] as const) {
  test(`${what} is lost once: the page reloads itself and starts`, async ({ page }) => {
    let asked = 0;
    await page.route(file, (route) => (asked++ === 0 ? route.abort('aborted') : route.continue()));
    await page.goto('/login');
    await expect(page.locator('#root > *').first()).toBeVisible();
    expect(asked).toBeGreaterThan(1);
    // The app started, so a later loss may reload again.
    expect(await page.evaluate(() => sessionStorage.getItem('cc-start-retry'))).toBeNull();
  });
}

test('a script that never arrives: one reload, then no more', async ({ page }) => {
  let loads = 0;
  page.on('request', (r) => {
    if (r.isNavigationRequest()) loads++;
  });
  await page.route(/\/assets\/main-[^/]+\.js$/u, (route) => route.abort('failed'));
  await page.goto('/login').catch(() => undefined);
  await expect.poll(() => loads).toBe(2);
  await page.waitForTimeout(1500);
  expect(loads).toBe(2);
});
