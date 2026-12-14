/**
 * Bundles the canary (canary/index.ts, with checkMapHealth from
 * tests/monitoring/mapHealth.ts and the CloudWatch client) into
 * build/canary/index.mjs, next to its synthetics.json. The CDK app calls this
 * before every synth; `npm run build:canary` runs it alone.
 *
 * The Synthetics runtime provides Playwright and @aws/synthetics-playwright,
 * so they stay external. The bundle is unminified, so it reads in the console.
 */

import { copyFileSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildSync } from 'esbuild';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
export const CANARY_OUT_DIR = join(ROOT, 'build', 'canary');

export function buildCanary(outDir: string = CANARY_OUT_DIR): string {
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });
  buildSync({
    entryPoints: [join(ROOT, 'canary', 'index.ts')],
    outfile: join(outDir, 'index.mjs'),
    bundle: true,
    platform: 'node',
    target: 'node22',
    format: 'esm',
    external: [
      '@aws/synthetics-playwright',
      '@amzn/synthetics-playwright',
      'playwright',
      'playwright-core',
      '@playwright/test',
    ],
    // The AWS SDK has CommonJS parts that call require().
    banner: {
      js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);",
    },
    legalComments: 'none',
    logLevel: 'warning',
  });
  copyFileSync(join(ROOT, 'canary', 'synthetics.json'), join(outDir, 'synthetics.json'));
  return outDir;
}

if (process.argv[1] !== undefined && fileURLToPath(import.meta.url) === process.argv[1]) {
  console.log(`canary bundled into ${buildCanary()}`);
}
