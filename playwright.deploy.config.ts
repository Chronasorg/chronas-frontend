import { defineConfig, devices } from '@playwright/test';

/**
 * Playwright config for the post-deploy check (issue #95). No webServer: the
 * tests run against the deployed site, production (https://chronas.org)
 * unless BASE_URL names another deployed origin.
 *
 * Two projects, in order:
 * 1. `build-live` (`tests/e2e/deployment.setup.ts`): waits until the deployed
 *    index.html is `$DIST_DIR/index.html`. No retries: it already waits up to
 *    10 minutes.
 * 2. `deployment` (`tests/e2e/deployment.spec.ts`): runs only when step 1
 *    passed (or was skipped without DIST_DIR). Asset contract and cache rules,
 *    then the map smoke check, then a legacy link, then the rest.
 */
export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'html',
  timeout: 60000,
  use: {
    baseURL: process.env['BASE_URL'] ?? 'https://chronas.org',
    // The app starts in the browser's language; the spec expects English texts.
    locale: 'en-US',
    // A failed run in deploy-prod.yml uploads both (playwright-report/, test-results/).
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'build-live',
      testMatch: /deployment\.setup\.ts$/,
      retries: 0,
    },
    {
      name: 'deployment',
      testMatch: /deployment\.spec\.ts$/,
      dependencies: ['build-live'],
      use: { ...devices['Desktop Chrome'] },
    },
  ],
});
