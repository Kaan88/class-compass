/**
 * Theme review tool (S56a, D-323): `npm run theme:review`. NOT part of the e2e suite
 * (playwright.config.ts ignores `e2e/review/`, so CI never collects it). It builds the client, starts a
 * throw-away test server with the fictional demo school (e2e/server.ts, NODE_ENV=test, so the review
 * hooks work) and writes, for each screen of `e2e/review/screens.ts`, the actual screenshot and a sheet
 * "mockup | actual" at the same size into `CC_REVIEW_DIR`, which must be OUTSIDE the repository (the
 * spec refuses a path inside it; sheets are never committed). Mockups come from `CC_MOCKUP_DIR`
 * (default: Documents/class-compass-art/theme-spike under the home folder).
 *
 * The content follows the mockups' (S56a review): the spike shot them on the demo school WITH its demo
 * history (routines, dock and box labels), so this server seeds it too (E2E_DEMO_HISTORY=1), at the
 * round 4 mockups' clock (E2E_FIXED_NOW, also the browser's clock) with fixed demo ids (CC_TEST_ID_SEED);
 * all three are honoured only under NODE_ENV=test. Stars on the cards and the quote cannot be reproduced
 * (the spike's database and seed were not kept), and mockups from other rounds read another clock; each
 * sheet's caption names what differs (`knownDifferences` in e2e/review/screens.ts).
 *
 *   CC_REVIEW_DIR=<folder> npm run theme:review                    (every screen that can be shot)
 *   CC_REVIEW_DIR=<folder> npm run theme:review -- -g deepsea-board-calm
 *   PowerShell: $env:CC_REVIEW_DIR='<folder>'; npm run theme:review
 */
import { defineConfig, devices } from '@playwright/test';
import base from './playwright.config.ts';

// The round 4 mockups' clock (shots4 reads 03:49 in Istanbul on 2026-12-03; other rounds read other times).
process.env.E2E_FIXED_NOW ??= '2026-12-03T00:49:00.000Z';
const port = Number(process.env.E2E_PORT);

export default defineConfig({
  ...base,
  testIgnore: [],
  testMatch: /review[\\/].*\.spec\.ts/,
  timeout: 10 * 60_000,
  retries: 0,
  reporter: 'list',
  use: { ...base.use, trace: 'off', screenshot: 'off', actionTimeout: 15_000, serviceWorkers: 'block' },
  projects: [{ name: 'review', use: { ...devices['Desktop Chrome'], serviceWorkers: 'block' } }],
  webServer: {
    command: 'node --run build && node e2e/server.ts',
    url: `http://127.0.0.1:${port}/healthz`,
    timeout: 300_000,
    reuseExistingServer: false,
    env: { PORT: String(port), E2E_PASSWORD: process.env.E2E_PASSWORD ?? '', E2E_DEMO_HISTORY: '1', E2E_FIXED_NOW: process.env.E2E_FIXED_NOW, CC_TEST_ID_SEED: '20261203' },
    stdout: 'ignore',
    stderr: 'pipe',
  },
});
