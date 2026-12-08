/**
 * Map Comparison Tests
 *
 * Compares the map of the running app against committed baselines and checks
 * the map state for a set of test years: province coloring, markers, layer
 * visibility, the default viewport and the error overlay.
 *
 * These tests used to capture the previous frontend on chronas.org
 * ("production") as a reference. That frontend was removed on 2026-12-07 and
 * chronas.org now serves this app, so the baselines are this app's own.
 *
 * The map state is read from `window.__chronasMap`, which MapView installs in
 * dev and test builds only.
 *
 * Requirements: 10.1, 10.2, 10.3, 10.4, 10.5, 10.6
 */

import { test, expect, type Page } from '@playwright/test';

const LOCAL_URL = '/';

// Test years for comparison
const TEST_YEARS = [1000, 1500, 1800, 1900];

// Per-pixel color tolerance for the canvas baselines
const PIXEL_THRESHOLD = 0.10;

// Share of pixels that may differ from the baseline. The map itself renders
// identically from run to run; the text the app lays over the canvas (banner,
// timeline axis) differs by a few hundred antialiased pixels (0.04%) between
// runs. A wrong year or missing provinces change far more than 1%.
const MAX_DIFF_PIXEL_RATIO = 0.01;

// Timeout for map loading
const MAP_LOAD_TIMEOUT = 30000;

// The five province fill layers; exactly one is visible at a time
const DIMENSION_LAYERS = [
  'ruler-fill',
  'culture-fill',
  'religion-fill',
  'religionGeneral-fill',
  'population-fill',
];

/** The part of the MapLibre instance these tests read. */
interface TestMap {
  loaded: () => boolean;
  getLayer: (id: string) => unknown;
  getLayoutProperty: (layer: string, prop: string) => string | undefined;
  queryRenderedFeatures: (options: { layers: string[] }) => unknown[];
  getCenter: () => { lat: number; lng: number };
  getZoom: () => number;
}

type MapWindow = Window & { __chronasMap?: TestMap };

/**
 * Waits until the map has drawn everything it has: style, tiles and the
 * GeoJSON sources. Polled on a timer, because frames get sparse while MapLibre
 * decodes tiles and a frame-driven predicate would stall with them.
 */
async function waitForMapIdle(page: Page): Promise<void> {
  await page.waitForSelector('.maplibregl-canvas', { timeout: MAP_LOAD_TIMEOUT });
  await page.waitForFunction(
    () => (window as unknown as MapWindow).__chronasMap?.loaded() === true,
    undefined,
    { timeout: MAP_LOAD_TIMEOUT, polling: 250 }
  );
}

/** Number of features the map currently draws in a layer. */
async function renderedFeatureCount(page: Page, layerId: string): Promise<number> {
  return page.evaluate((id) => {
    const map = (window as unknown as MapWindow).__chronasMap;
    return map?.getLayer(id) ? map.queryRenderedFeatures({ layers: [id] }).length : 0;
  }, layerId);
}

/** Waits for the year's provinces, entity labels and markers to be on the map. */
async function waitForYearData(page: Page): Promise<void> {
  await waitForMapIdle(page);
  for (const layerId of ['ruler-fill', 'area-labels-points', 'markers-layer']) {
    await expect
      .poll(() => renderedFeatureCount(page, layerId), { timeout: MAP_LOAD_TIMEOUT })
      .toBeGreaterThan(0);
  }
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await waitForMapIdle(page);
}

test.describe('Map Comparison', () => {
  test.describe('Province Color Comparison', () => {
    /**
     * Requirement 10.1: Create E2E test infrastructure
     * Requirement 10.2: Compare province colors for test years
     */
    for (const year of TEST_YEARS) {
      test(`should capture local map for year ${String(year)}`, async ({ page }) => {
        // Navigate to local site with specific year
        await page.goto(`${LOCAL_URL}?year=${String(year)}`);

        // Wait for map and data to load
        await waitForYearData(page);

        // Compare the map against its baseline
        const mapCanvas = page.locator('.maplibregl-canvas');
        await expect(mapCanvas).toHaveScreenshot(`local-map-${String(year)}.png`, {
          threshold: PIXEL_THRESHOLD,
          maxDiffPixelRatio: MAX_DIFF_PIXEL_RATIO,
        });
      });
    }
  });

  test.describe('Marker Comparison', () => {
    /**
     * Requirement 10.3: Compare marker positions and counts
     * Requirement 10.6: Verify same markers displayed for each year
     */
    for (const year of TEST_YEARS) {
      test(`should verify markers are displayed for year ${String(year)}`, async ({ page }) => {
        await page.goto(`${LOCAL_URL}?year=${String(year)}`);

        // Wait for map to load
        await waitForMapIdle(page);

        // The markers layer exists and draws markers for the year
        await expect
          .poll(() => renderedFeatureCount(page, 'markers-layer'), { timeout: MAP_LOAD_TIMEOUT })
          .toBeGreaterThan(0);
      });
    }
  });

  test.describe('Province Layer Visibility', () => {
    /**
     * Requirement 10.4: Verify province colors match for test years
     * Requirement 10.5: Capture screenshots for visual diff
     */
    test('should verify ruler layer is visible by default', async ({ page }) => {
      await page.goto(LOCAL_URL);

      // Wait for map to load
      await waitForMapIdle(page);

      // Check if ruler layer is visible
      const rulerVisibility = await page.evaluate(() =>
        (window as unknown as MapWindow).__chronasMap?.getLayoutProperty('ruler-fill', 'visibility')
      );

      expect(rulerVisibility).toBe('visible');
    });

    test('should verify only one dimension layer is visible at a time', async ({ page }) => {
      await page.goto(LOCAL_URL);

      // Wait for map to load
      await waitForMapIdle(page);

      // Check layer visibility
      const visibleLayers = await page.evaluate((layers) => {
        const map = (window as unknown as MapWindow).__chronasMap;
        return layers.filter((layer) => map?.getLayoutProperty(layer, 'visibility') === 'visible');
      }, DIMENSION_LAYERS);

      // Ruler is the default dimension; the other four fill layers are hidden
      expect(visibleLayers).toEqual(['ruler-fill']);
    });
  });

  test.describe('Map Viewport', () => {
    test('should verify initial viewport matches the defaults', async ({ page }) => {
      await page.goto(LOCAL_URL);

      // Wait for map to load
      await waitForMapIdle(page);

      // Get viewport state
      const viewport = await page.evaluate(() => {
        const map = (window as unknown as MapWindow).__chronasMap;
        if (!map) return null;
        const center = map.getCenter();
        return {
          latitude: center.lat,
          longitude: center.lng,
          zoom: map.getZoom(),
        };
      });

      // Default viewport is lat: 37, lng: 37, zoom: 2.5
      expect(viewport).not.toBeNull();
      expect(viewport?.latitude).toBeCloseTo(37, 1);
      expect(viewport?.longitude).toBeCloseTo(37, 1);
      expect(viewport?.zoom).toBeCloseTo(2.5, 1);
    });
  });

  test.describe('Error Handling', () => {
    test('should display error message when API fails', async ({ page }) => {
      // Intercept the area data requests and make them fail
      await page.route('**/v1/areas/**', (route) => route.abort('failed'));

      await page.goto(LOCAL_URL);

      // Wait for map to load
      await page.waitForSelector('.maplibregl-canvas', { timeout: MAP_LOAD_TIMEOUT });

      // The error overlay appears once the request and its retries have failed
      const errorOverlay = page.locator('[class*="errorOverlay"]');
      await expect(errorOverlay).toBeVisible({ timeout: MAP_LOAD_TIMEOUT });
      await expect(errorOverlay).toContainText('Error Loading Data');
      await expect(errorOverlay.getByRole('button', { name: 'Retry' })).toBeVisible();
    });
  });
});
