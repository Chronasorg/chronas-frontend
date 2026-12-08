/**
 * Marker Features E2E Tests
 *
 * E2E tests for marker features in the Layers menu:
 * - Marker limit slider affects marker count
 * - Marker clustering switch
 *
 * The clustering tests cover the switch, its state, and that the map really
 * draws clusters while it is on (it once changed nothing: the `cluster` prop of
 * the markers <Source> was not applied to the existing MapLibre source).
 *
 * Requirements: 4.2, 5.2 (production-parity-fixes)
 *
 * Run with: npm run test:e2e (uses the local dev server; the tests read the
 * MapLibre instance the dev build exposes as window.__chronasMap).
 */

import { test, expect } from '@playwright/test';
import type { Locator, Page, Response } from '@playwright/test';

// Get URL from environment or use the local dev server
const BASE_URL = process.env['BASE_URL'] ?? 'http://localhost:5173';

/** Marker limits of the detail levels (low, medium, high); the device decides which applies. */
const DETAIL_LEVEL_MARKER_LIMITS = [2000, 5000, 10000];

/** The part of the MapLibre instance (window.__chronasMap, dev build only) these tests read. */
interface MapHandle {
  getSource: (id: string) => { serialize: () => { data?: unknown } } | undefined;
  queryRenderedFeatures: (options: { layers: string[] }) => unknown[];
  isMoving: () => boolean;
  areTilesLoaded: () => boolean;
}

type MapWindow = Window & { __chronasMap?: MapHandle };

/**
 * Opens the app at a year and waits until the shell is up and the map has its
 * data: the province polygons and the markers of that year.
 *
 * Waiting for the data matters under load: while the map ingests a few thousand
 * markers the main thread is busy and a click can take longer than the action
 * timeout.
 */
async function loadApp(page: Page, year = 1000): Promise<void> {
  await page.goto(`${BASE_URL}/#/?year=${String(year)}`, { waitUntil: 'load' });
  await expect(page.locator('[data-testid="app-shell"]')).toBeVisible();
  await expect(page.locator('.maplibregl-canvas')).toBeVisible({ timeout: 20_000 });
  await expect
    .poll(() => getSourceFeatureCount(page, 'provinces'), { timeout: 30_000 })
    .toBeGreaterThan(0);
  await expect
    .poll(() => getSourceFeatureCount(page, 'markers'), { timeout: 30_000 })
    .toBeGreaterThan(0);
  // Best effort: basemap tiles come from third parties and may still be loading
  await page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => undefined);
}

/** Number of GeoJSON features the app has put into one of its own map sources. */
async function getSourceFeatureCount(page: Page, sourceId: string): Promise<number> {
  return page.evaluate((id) => {
    const map = (window as MapWindow).__chronasMap;
    try {
      const data = map?.getSource(id)?.serialize().data;
      if (typeof data !== 'object' || data === null) return 0;
      const features = (data as { features?: unknown }).features;
      return Array.isArray(features) ? features.length : 0;
    } catch {
      // The style is being swapped
      return 0;
    }
  }, sourceId);
}

/**
 * Settles the page for a screenshot: the year notification (shown for 6 s after
 * load) is gone, and the map is not moving and has no tile outstanding.
 *
 * The tile wait is best effort. Basemap tiles come from third parties without an
 * SLA; when they are slow the screenshot comparison decides, not this helper.
 */
async function settleForScreenshot(page: Page): Promise<void> {
  await expect(page.locator('[data-testid="year-notification"]')).toHaveAttribute(
    'aria-hidden',
    'true',
    { timeout: 15_000 }
  );
  await page
    .waitForFunction(
      () => {
        const map = (window as MapWindow).__chronasMap;
        return map !== undefined && !map.isMoving() && map.areTilesLoaded();
      },
      undefined,
      { timeout: 15_000, polling: 250 }
    )
    .catch(() => undefined);
  // Let the last tiles fade in (MapLibre raster fade is 300 ms)
  await page.waitForTimeout(1000);
}

/**
 * Opens the Layers drawer (no-op when it is already open). The General and
 * Markers sections are expanded by default.
 */
async function openLayersMenu(page: Page): Promise<void> {
  const layersContent = page.locator('[data-testid="layers-content"]');
  if (!(await layersContent.isVisible())) {
    // Opening the drawer moves the map aside, a WebGL resize and repaint. With
    // software rendering on a busy machine that can hold the main thread for
    // longer than the default 10 s action timeout, so this click gets more time.
    await page.locator('[data-testid="nav-item-layers"]').click({ timeout: 30_000 });
  }
  await expect(layersContent).toBeVisible();
  await expect(page.locator('[data-testid="markers-section-content"]')).toBeVisible();
}

/** Closes the Layers drawer for a screenshot of the map alone. */
async function closeLayersMenu(page: Page): Promise<void> {
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-testid="layers-content"]')).toBeHidden();
}

/** The marker limit slider. */
function markerLimitSlider(page: Page): Locator {
  return page.locator('[data-testid="marker-limit-slider"]');
}

/** The cluster markers switch (role="switch" inside the labelled row). */
function clusterSwitch(page: Page): Locator {
  return page.locator('[data-testid="cluster-markers-toggle"] [role="switch"]');
}

/** True for the request that loads the markers of a year with a given limit. */
function isMarkersRequest(url: string, year: number, limit: number): boolean {
  return url.includes(`/markers?year=${String(year)}&limit=${String(limit)}`);
}

/**
 * Moves the marker limit slider and returns the response of the markers request
 * the app sends for the new limit.
 */
async function setMarkerLimit(page: Page, limit: number, year = 1000): Promise<Response> {
  const responsePromise = page.waitForResponse(
    (response) => isMarkersRequest(response.url(), year, limit) && response.status() === 200,
    { timeout: 30_000 }
  );
  await markerLimitSlider(page).fill(String(limit));
  await expect(markerLimitSlider(page)).toHaveValue(String(limit));
  return responsePromise;
}

/** Number of markers in a markers response. */
async function countMarkers(response: Response): Promise<number> {
  const body: unknown = await response.json();
  expect(Array.isArray(body)).toBe(true);
  return (body as unknown[]).length;
}

// Configure tests to run serially to avoid race conditions
test.describe.configure({ mode: 'serial' });

// ============================================================================
// MARKER LIMIT SLIDER TESTS (Requirement 4.2)
// ============================================================================

test.describe('Marker Limit Slider Tests', () => {
  test.beforeAll(() => {
    console.log(`\n📊 Marker Limit Slider Tests at: ${BASE_URL}\n`);
  });

  test('should have marker limit slider in Markers section', async ({ page }) => {
    await loadApp(page);
    await openLayersMenu(page);

    const slider = markerLimitSlider(page);
    await expect(slider).toBeVisible();
    await expect(slider).toHaveAttribute('type', 'range');
    await expect(slider).toHaveAttribute('min', '0');
    await expect(slider).toHaveAttribute('max', '10000');
    await expect(slider).toHaveAttribute('step', '100');
  });

  test('should display current marker limit value', async ({ page }) => {
    await loadApp(page);
    await openLayersMenu(page);

    // The initial limit is the preset of the detected detail level
    const value = Number(await markerLimitSlider(page).inputValue());
    expect(DETAIL_LEVEL_MARKER_LIMITS).toContain(value);

    // The label shows the same number, formatted for the browser's locale
    const formatted = await page.evaluate((n) => n.toLocaleString(), value);
    await expect(page.locator('label[for="marker-limit"]')).toHaveText(
      `Marker Limit: ${formatted}`
    );
  });

  test('should change marker limit when slider is adjusted', async ({ page }) => {
    await loadApp(page);
    await openLayersMenu(page);

    const initialValue = Number(await markerLimitSlider(page).inputValue());
    const newValue = initialValue > 5000 ? 1000 : 8000;

    // Moving the slider sends a markers request with the new limit
    const response = await setMarkerLimit(page, newValue);
    expect(response.ok()).toBe(true);

    const formatted = await page.evaluate((n) => n.toLocaleString(), newValue);
    await expect(page.locator('label[for="marker-limit"]')).toHaveText(
      `Marker Limit: ${formatted}`
    );
  });

  test('should include limit parameter in marker API requests', async ({ page }) => {
    const markerRequests: string[] = [];
    page.on('request', (request) => {
      if (/\/markers\?year=\d+&limit=\d+/.test(request.url())) {
        markerRequests.push(request.url());
      }
    });

    await loadApp(page);
    await openLayersMenu(page);

    // The initial request carries the limit the slider shows
    const limit = Number(await markerLimitSlider(page).inputValue());
    expect(markerRequests.length).toBeGreaterThan(0);
    for (const url of markerRequests) {
      expect(isMarkersRequest(url, 1000, limit), url).toBe(true);
    }
  });

  test('should affect marker count when limit is reduced', async ({ page }) => {
    await loadApp(page);
    const initialMarkerCount = await getSourceFeatureCount(page, 'markers');
    expect(initialMarkerCount).toBeGreaterThan(100);

    await openLayersMenu(page);
    const response = await setMarkerLimit(page, 100);

    // The API returns at most 100 markers, and the map shows no more than those
    const returned = await countMarkers(response);
    expect(returned).toBeGreaterThan(0);
    expect(returned).toBeLessThanOrEqual(100);
    await expect
      .poll(() => getSourceFeatureCount(page, 'markers'), { timeout: 15_000 })
      .toBeLessThanOrEqual(returned);
    expect(await getSourceFeatureCount(page, 'markers')).toBeGreaterThan(0);
  });
});

// ============================================================================
// MARKER CLUSTERING TOGGLE TESTS (Requirement 5.2)
// ============================================================================

test.describe('Marker Clustering Toggle Tests', () => {
  test.beforeAll(() => {
    console.log(`\n🔵 Marker Clustering Toggle Tests\n`);
  });

  test('should have cluster markers toggle in Markers section', async ({ page }) => {
    await loadApp(page);
    await openLayersMenu(page);

    const clusterToggle = page.locator('[data-testid="cluster-markers-toggle"]');
    await expect(clusterToggle).toBeVisible();
    await expect(clusterToggle).toContainText('Cluster Markers');
    // Clustering is off by default at every detail level
    await expect(clusterSwitch(page)).toHaveAttribute('aria-checked', 'false');
  });

  test('should toggle marker clustering when the switch is clicked', async ({ page }) => {
    await loadApp(page);
    await openLayersMenu(page);

    const toggle = clusterSwitch(page);
    await expect(toggle).toHaveAttribute('aria-checked', 'false');

    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-checked', 'true');

    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-checked', 'false');

    // The switch also works from the keyboard
    await toggle.press('Space');
    await expect(toggle).toHaveAttribute('aria-checked', 'true');
  });

  test('should draw clusters on the map while clustering is on', async ({ page }) => {
    await loadApp(page);
    await openLayersMenu(page);

    const rendered = (layer: string): Promise<number> =>
      page.evaluate(
        (id) => (window as MapWindow).__chronasMap?.queryRenderedFeatures({ layers: [id] }).length ?? -1,
        layer
      );

    // Off: single markers, no cluster circles
    const toggle = clusterSwitch(page);
    await expect(toggle).toHaveAttribute('aria-checked', 'false');
    await expect.poll(() => rendered('markers-layer')).toBeGreaterThan(0);
    expect(await rendered('clusters')).toBe(0);
    const singleMarkers = await rendered('markers-layer');

    // On: cluster circles appear and take most single markers with them
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-checked', 'true');
    await expect.poll(() => rendered('clusters')).toBeGreaterThan(0);
    await expect.poll(() => rendered('markers-layer')).toBeLessThan(singleMarkers);

    // Off again: back to single markers
    await toggle.click();
    await expect.poll(() => rendered('clusters')).toBe(0);
    await expect.poll(() => rendered('markers-layer')).toBeGreaterThan(0);
  });

  test('should persist clustering state during navigation', async ({ page }) => {
    await loadApp(page);
    await openLayersMenu(page);

    const toggle = clusterSwitch(page);
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-checked', 'true');

    // Navigate to a different year with the timeline's century buttons
    await page.getByRole('button', { name: 'Jump to year 1500' }).click();
    await expect(page.getByTitle('Click to select exact year')).toHaveText('1500');
    await expect(page).toHaveURL(/year=1500/);

    // State should persist
    await expect(toggle).toHaveAttribute('aria-checked', 'true');
  });
});

// ============================================================================
// COMBINED MARKER CONTROLS TESTS
// ============================================================================

test.describe('Combined Marker Controls Tests', () => {
  test.beforeAll(() => {
    console.log(`\n🎛️ Combined Marker Controls Tests\n`);
  });

  test('should have all marker controls in Markers section', async ({ page }) => {
    await loadApp(page);
    await openLayersMenu(page);

    await expect(page.locator('[data-testid="marker-filters"]')).toBeVisible();
    await expect(page.locator('[data-testid="toggle-all-markers"]')).toBeVisible();
    await expect(markerLimitSlider(page)).toBeVisible();
    await expect(page.locator('[data-testid="cluster-markers-toggle"]')).toBeVisible();
  });

  test('should capture full application with marker controls visible', async ({ page }) => {
    await loadApp(page);
    await openLayersMenu(page);
    await markerLimitSlider(page).scrollIntoViewIfNeeded();
    await settleForScreenshot(page);

    await expect(page).toHaveScreenshot('marker-controls-visible.png', {
      fullPage: false,
      maxDiffPixelRatio: 0.05,
    });
  });

  test('should work together: limit and clustering', async ({ page }) => {
    await loadApp(page);
    await openLayersMenu(page);

    // Set a moderate limit
    const response = await setMarkerLimit(page, 2000);
    expect(await countMarkers(response)).toBeLessThanOrEqual(2000);

    // Switch clustering on
    const toggle = clusterSwitch(page);
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-checked', 'true');

    // Neither control resets the other
    await expect(markerLimitSlider(page)).toHaveValue('2000');
    await expect
      .poll(() => getSourceFeatureCount(page, 'markers'), { timeout: 15_000 })
      .toBeLessThanOrEqual(2000);
    expect(await getSourceFeatureCount(page, 'markers')).toBeGreaterThan(0);
  });
});

// ============================================================================
// VISUAL REGRESSION TESTS FOR MARKER FEATURES
// ============================================================================

test.describe('Marker Features Visual Regression Tests', () => {
  test.beforeAll(() => {
    console.log(`\n📸 Marker Features Visual Regression Tests\n`);
  });

  test('should capture map with default marker settings', async ({ page }) => {
    await loadApp(page);
    await settleForScreenshot(page);

    await expect(page).toHaveScreenshot('markers-default.png', {
      fullPage: false,
      maxDiffPixelRatio: 0.05,
    });
  });

  test('should capture map with low marker limit', async ({ page }) => {
    await loadApp(page);
    await openLayersMenu(page);

    const response = await setMarkerLimit(page, 500);
    const returned = await countMarkers(response);
    expect(returned).toBeLessThanOrEqual(500);
    await expect
      .poll(() => getSourceFeatureCount(page, 'markers'), { timeout: 15_000 })
      .toBeLessThanOrEqual(returned);

    // Close menu for clean screenshot
    await closeLayersMenu(page);
    await settleForScreenshot(page);

    await expect(page).toHaveScreenshot('markers-low-limit.png', {
      fullPage: false,
      maxDiffPixelRatio: 0.05,
    });
  });

  test('should capture map with high marker limit', async ({ page }) => {
    await loadApp(page);
    await openLayersMenu(page);

    // Start from a low limit so that raising it to the maximum always refetches
    const lowResponse = await setMarkerLimit(page, 100);
    const lowCount = await countMarkers(lowResponse);
    const highResponse = await setMarkerLimit(page, 10000);
    const highCount = await countMarkers(highResponse);
    expect(highCount).toBeGreaterThan(lowCount);
    expect(highCount).toBeLessThanOrEqual(10000);

    // Close menu for clean screenshot
    await closeLayersMenu(page);
    await settleForScreenshot(page);

    await expect(page).toHaveScreenshot('markers-high-limit.png', {
      fullPage: false,
      maxDiffPixelRatio: 0.05,
    });
  });
});
