/**
 * checkMapHealth in a real browser (issue #95 item 8): the map smoke check of
 * the post-deploy check and the canary must warn, not fail, when OpenFreeMap is
 * blocked, and fail when the province layer is broken. Proven here on the dev
 * server with `page.route`, not by breaking production.
 *
 * `tests/monitoring/mapHealth.test.ts` covers the same rules against a
 * scripted page; this spec shows the app sets `data-map-state` so that the
 * check sees them.
 *
 * Run with: npx playwright test tests/e2e/map-health.spec.ts
 */

import { test, expect } from '@playwright/test';
import { checkMapHealth } from '../monitoring/mapHealth';

test.describe('checkMapHealth on the dev server', () => {
  test.setTimeout(120_000);

  test('passes with a warning when OpenFreeMap is blocked', async ({ page, baseURL }) => {
    await page.route('**/tiles.openfreemap.org/**', (route) => route.abort());
    const report = await checkMapHealth(page, { baseUrl: baseURL ?? '' });

    expect(report.hardFailures).toEqual([]);
    expect(report.outcome).toBe('ready');
    expect(report.mode).toBe('data-map-state');
    expect(report.providerWarnings.join('\n')).toMatch(/tiles\.openfreemap\.org/);
  });

  test('fails when the province layer has nothing to draw', async ({ page, baseURL }) => {
    // The metadata carries the province shapes; without them no province renders.
    await page.route('**/v1/metadata*', async (route) => {
      const response = await route.fetch();
      const data = (await response.json()) as Record<string, unknown>;
      await route.fulfill({
        response,
        json: { ...data, provinces: { type: 'FeatureCollection', features: [] } },
      });
    });
    const report = await checkMapHealth(page, { baseUrl: baseURL ?? '', readyTimeoutMs: 20_000 });

    expect(report.ok).toBe(false);
    expect(report.outcome).not.toBe('ready');
    expect(report.hardFailures.join('\n')).toMatch(/not ready after 20000 ms/);
  });
});
