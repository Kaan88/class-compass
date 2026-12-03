import { defineConfig, devices } from '@playwright/test';
import base from './playwright.config.ts';

const port = Number(process.env.E2E_PORT);

export default defineConfig({
  ...base,
  testIgnore: [],
  testMatch: /spike-shots[234]?\.spec\.ts/,
  timeout: 600_000,
  reporter: 'list',
  use: { ...base.use, trace: 'off', screenshot: 'off', actionTimeout: 15_000 },
  projects: [{ name: 'spike', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 900 }, hasTouch: true } }],
  webServer: {
    command: 'node --run build && node e2e/server.ts',
    url: `http://127.0.0.1:${port}/healthz`,
    timeout: 400_000,
    reuseExistingServer: false,
    env: { PORT: String(port), E2E_PASSWORD: process.env.E2E_PASSWORD ?? '', E2E_DEMO_HISTORY: '1' },
    stdout: 'ignore',
    stderr: 'pipe',
  },
});
