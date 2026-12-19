import { defineConfig, devices } from '@playwright/test';

/**
 * One smoke test in a real browser against the real API and database (seeded). Playwright starts HubCore and Vite
 * on their own ports and stops them afterwards; run where PostgreSQL runs (the dev box): `pnpm test:e2e`.
 * The browser can run in the Compose `e2e` profile (`docker compose --profile e2e up -d playwright`); then set
 * `PW_TEST_CONNECT_WS_ENDPOINT=ws://127.0.0.1:3996/` and Playwright drives that browser instead of a local one.
 */
const API_PORT = 3997;
const WEB_PORT = 5174;

export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  retries: 0,
  reporter: [['list']],
  use: { baseURL: `http://localhost:${WEB_PORT}`, trace: 'retain-on-failure' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    {
      cwd: '../HubCore',
      command:
        'node --enable-source-maps --env-file-if-exists=.env --import @swc-node/register/esm-register apps/scheduler-api/src/main.ts',
      env: { PORT: String(API_PORT), WEB_ORIGIN: `http://localhost:${WEB_PORT}`, LOG_LEVEL: 'warn' },
      url: `http://localhost:${API_PORT}/ready`,
      reuseExistingServer: false,
      timeout: 90_000,
    },
    {
      command: `pnpm exec vite --port ${WEB_PORT} --strictPort`,
      env: { HUB_API_URL: `http://localhost:${API_PORT}` },
      url: `http://localhost:${WEB_PORT}`,
      reuseExistingServer: false,
      timeout: 60_000,
    },
  ],
});
