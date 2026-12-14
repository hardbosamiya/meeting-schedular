import { defineConfig, devices } from '@playwright/test';

/**
 * End-to-end tests against a throw-away stack:
 *  - API on :4100 with an in-memory MongoDB replica set and demo staff accounts (backend dev:memory);
 *  - the Vite website on :5174, proxying /api to it.
 * SMTP variables are forced empty, so no real email can ever be sent from these tests.
 */
const API_PORT = 4100;
const WEB_PORT = 5174;

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1, // one shared in-memory database
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }]],
  use: {
    baseURL: `http://localhost:${WEB_PORT}`,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    timezoneId: 'Asia/Kolkata',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1366, height: 900 } } },
    { name: 'mobile', use: { ...devices['Pixel 7'] }, testMatch: /candidate\.spec\.ts/ },
  ],
  webServer: [
    {
      command: 'npm run dev:memory -w @dv/backend',
      url: `http://localhost:${API_PORT}/api/health`,
      timeout: 180_000,
      reuseExistingServer: false,
      env: {
        PORT: String(API_PORT),
        FRONTEND_URL: `http://localhost:${WEB_PORT}`,
        MONGODB_DB_NAME: 'dv_e2e',
        SMTP_USER: '',
        SMTP_APP_PASSWORD: '',
        EMAIL_FROM_ADDRESS: '',
        DEV_DEMO_PASSWORD: 'Demo-Password-2026',
      },
    },
    {
      command: `npm run dev -w @dv/frontend -- --port ${WEB_PORT} --strictPort --bypass-lock`,
      url: `http://localhost:${WEB_PORT}`,
      timeout: 120_000,
      reuseExistingServer: false,
      env: { VITE_DEV_API_TARGET: `http://localhost:${API_PORT}` },
    },
  ],
});
