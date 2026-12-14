/**
 * Post-deploy check, step 1 (issue #95 item 1): the new build is live.
 *
 * `scripts/deploy.ts` starts a CloudFront invalidation and returns without
 * waiting for it, so a check that ran straight away could test the previous
 * build and pass. This step waits (up to 10 min) until the deployed `/` and
 * `/index.html` are byte-identical to `$DIST_DIR/index.html`, and fails if
 * they never are. `playwright.deploy.config.ts` runs `deployment.spec.ts` only
 * after it passed.
 *
 * Without `DIST_DIR` (a local `npm run test:deploy` against a build made
 * elsewhere) there is nothing to compare with: the step is skipped and the
 * later checks test whatever build is deployed.
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test as setup, expect } from '@playwright/test';
import { waitForBuild } from '../monitoring/deployContract';

const BASE_URL = (process.env['BASE_URL'] ?? 'https://chronas.org').replace(/\/+$/, '');
const DIST_DIR = process.env['DIST_DIR'];
const TIMEOUT_MS = 10 * 60_000;

setup('the deployed index.html is the one of this build', async () => {
  setup.skip(
    DIST_DIR === undefined,
    'DIST_DIR is not set: no build to compare the deployed site with'
  );
  setup.setTimeout(TIMEOUT_MS + 60_000);

  const expectedHtml = readFileSync(join(DIST_DIR ?? 'dist', 'index.html'), 'utf8');
  const result = await waitForBuild({
    baseUrl: BASE_URL,
    expectedHtml,
    timeoutMs: TIMEOUT_MS,
    log: (line) => {
      console.log(`   ${line}`);
    },
  });
  setup.info().annotations.push({
    type: 'build-live',
    description: `${result.live ? 'live' : 'not live'} after ${String(Math.round(result.elapsedMs / 1000))} s, ${String(result.attempts)} tries`,
  });
  expect(
    result.problems,
    `${BASE_URL} does not serve this build after ${String(TIMEOUT_MS / 60_000)} min (stale edge cache, or the deploy did not upload index.html):\n  - ${result.problems.join('\n  - ')}`
  ).toEqual([]);
});
