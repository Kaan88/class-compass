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

// Cloudflare adds its analytics script to the page and the CSP blocks it: this once reloaded the test site without end.
for (const [what, src, expected] of [['a blocked script of another site never reloads the page', 'https://static.example.org/beacon.min.js', 1], ['a missing file of the app beside a working app: one reload, never a loop', '/assets/missing-00000000.js', 2]] as const) {
  test(what, async ({ page }) => {
    let loads = 0;
    await page.route('**/login', async (route) => {
      loads++;
      const response = await route.fetch();
      await route.fulfill({ response, body: (await response.text()).replace('</body>', `<script type="module" src="${src}"></script></body>`) });
    });
    const lost = page.waitForEvent('requestfailed', { predicate: (r) => r.url().includes('beacon.min.js'), timeout: 10_000 }).catch(() => null);
    await page.goto('/login').catch(() => undefined);
    if (expected === 1) expect(await lost, 'the script was blocked').not.toBeNull();
    await expect.poll(() => loads).toBe(expected);
    await page.waitForTimeout(3000);
    expect(loads).toBe(expected);
    await expect(page.locator('#root > *').first()).toBeVisible();
  });
}
