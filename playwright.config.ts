import { defineConfig, devices } from '@playwright/test';

/**
 * Playwright E2E Test Configuration
 * Requirements: 7.2, 7.4
 */
export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 2,
  workers: 1,
  reporter: 'html',
  timeout: 60_000,
  use: {
    baseURL: 'http://localhost:5173',
    // The app starts in the browser's language; the specs expect English texts.
    // A spec that tests another language sets its own `test.use({ locale })`.
    locale: 'en-US',
    trace: 'on-first-retry',
    actionTimeout: 10_000,
  },
  expect: {
    timeout: 10_000,
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: {
    command: 'npm run dev',
    url: 'http://localhost:5173',
    reuseExistingServer: !process.env.CI,
  },
});
