/**
 * Runs the canary's steps on this machine, with the Chromium of the repo's
 * Playwright, and prints the metrics instead of sending them. Nothing in AWS
 * is touched.
 *
 *   npm run canary:local
 *   CHRONAS_SITE_URL=http://localhost:5173 npm run canary:local       # the dev server (data-map-state)
 *   CHRONAS_CANARY_BLOCK=openfreemap npm run canary:local             # the test flag
 *
 * Needs `npm ci` and `npx playwright install chromium` at the repo root.
 */

import { chromium } from '@playwright/test';
import { readCanaryConfig, runCanary } from '../canary/checks';

const config = readCanaryConfig(process.env);
const browser = await chromium.launch();
try {
  // As in canary/index.ts: the map check reads the app's English messages
  const context = await browser.newContext({ locale: 'en-US' });
  const page = await context.newPage();
  const result = await runCanary({
    config,
    page,
    fetch: (url, init) => fetch(url, init),
    step: async (name, run) => {
      console.log(`--- step ${name}`);
      await run();
    },
    publish: (data) => {
      console.log(JSON.stringify(data, null, 2));
      return Promise.resolve();
    },
    log: (line) => {
      console.log(line);
    },
  });
  console.log(
    result.failedSteps.length === 0
      ? 'canary: all steps passed'
      : `canary: failed steps ${result.failedSteps.join(', ')}`
  );
  process.exitCode = result.failedSteps.length === 0 ? 0 : 1;
} finally {
  await browser.close();
}
