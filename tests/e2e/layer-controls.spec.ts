/**
 * Layer Controls E2E Tests
 *
 * E2E tests for the layer controls in the Advanced section of the Layers menu:
 * - Basemap selection (topographic, satellite, light, none)
 * - Province borders switch
 *
 * The "Opacity by population" toggle was removed from the menu (the feature was
 * never implemented), so it has no tests here any more.
 *
 * Requirements: 1.2, 2.2 (production-parity-fixes)
 *
 * Run with: npm run test:e2e (uses the local dev server; the tests read the
 * MapLibre instance the dev build exposes as window.__chronasMap).
 */

import { test, expect } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';

// Get URL from environment or use the local dev server
const BASE_URL = process.env['BASE_URL'] ?? 'http://localhost:5173';

/** The part of the MapLibre instance (window.__chronasMap, dev build only) these tests read. */
interface MapHandle {
  getStyle: () => { sources?: Record<string, unknown>; layers?: unknown[] } | undefined;
  getSource: (id: string) => { serialize: () => { data?: unknown } } | undefined;
  getLayoutProperty: (layerId: string, name: string) => unknown;
  isMoving: () => boolean;
  areTilesLoaded: () => boolean;
}

type MapWindow = Window & { __chronasMap?: MapHandle };

/** Source ids of the basemap stylesheets (public/styles/*.json). */
const TOPOGRAPHIC_SOURCE = 'openmaptiles';
const SATELLITE_SOURCE = 'eox-s2cloudless';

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

/** Source ids of the current map style (basemap sources plus the app's own). */
async function getStyleSourceIds(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const map = (window as MapWindow).__chronasMap;
    let style: ReturnType<MapHandle['getStyle']>;
    try {
      style = map?.getStyle();
    } catch {
      // getStyle() throws while a new stylesheet is still being fetched
      return [];
    }
    return Object.keys(style?.sources ?? {});
  });
}

/** layout.visibility of the province border layer ('visible' or 'none'). */
async function getProvinceBorderVisibility(page: Page): Promise<unknown> {
  return page.evaluate(() => {
    const map = (window as MapWindow).__chronasMap;
    try {
      return map?.getLayoutProperty('province-borders', 'visibility') ?? null;
    } catch {
      return null;
    }
  });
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
 * Opens the Layers drawer (no-op when it is already open).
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
}

/**
 * Expands the Advanced section of the Layers drawer.
 *
 * The section is the last one in the drawer. The drawer's scroll area ends
 * above the timeline, so it is operated with the mouse (it once ended up
 * underneath the timeline, which took the pointer events there).
 */
async function expandAdvancedSection(page: Page): Promise<void> {
  const advancedToggle = page.locator('[data-testid="advanced-section-toggle"]');
  if ((await advancedToggle.getAttribute('aria-expanded')) !== 'true') {
    await advancedToggle.scrollIntoViewIfNeeded();
    await advancedToggle.click();
  }
  await expect(advancedToggle).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('[data-testid="advanced-section-content"]')).toBeVisible();
}

/** Opens the Layers drawer with the Advanced section expanded. */
async function openAdvancedSection(page: Page): Promise<void> {
  await openLayersMenu(page);
  await expandAdvancedSection(page);
}

/** Closes the Layers drawer for a screenshot of the map alone. */
async function closeLayersMenu(page: Page): Promise<void> {
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-testid="layers-content"]')).toBeHidden();
}

/** The province borders switch (role="switch" inside the labelled row). */
function provinceBordersSwitch(page: Page): Locator {
  return page.locator('[data-testid="show-provinces-toggle"] [role="switch"]');
}

// Configure tests to run serially to avoid race conditions
test.describe.configure({ mode: 'serial' });

// ============================================================================
// BASEMAP SELECTION TESTS (Requirement 1.2)
// ============================================================================

test.describe('Basemap Selection Tests', () => {
  test.beforeAll(() => {
    console.log(`\n🗺️ Basemap Selection Tests at: ${BASE_URL}\n`);
  });

  test('should have basemap selection dropdown in Advanced section', async ({ page }) => {
    await loadApp(page);
    await openAdvancedSection(page);

    const basemapSelect = page.locator('[data-testid="basemap-select"]');
    await expect(basemapSelect).toBeVisible();
    await expect(basemapSelect).toHaveValue('topographic');
  });

  test('should have four basemap options: topographic, satellite, light, none', async ({ page }) => {
    await loadApp(page);
    await openAdvancedSection(page);

    const options = page.locator('[data-testid="basemap-select"] option');
    await expect(options).toHaveText(['Topographic', 'Satellite', 'Light', 'None']);
    const values = await options.evaluateAll((els) =>
      els.map((el) => (el as HTMLOptionElement).value)
    );
    expect(values).toEqual(['topographic', 'satellite', 'light', 'none']);
  });

  test('should change map style when basemap selection changes', async ({ page }) => {
    await loadApp(page);
    expect(await getStyleSourceIds(page)).toContain(TOPOGRAPHIC_SOURCE);

    await openAdvancedSection(page);
    const basemapSelect = page.locator('[data-testid="basemap-select"]');
    await basemapSelect.selectOption('satellite');
    await expect(basemapSelect).toHaveValue('satellite');

    // The map swaps to the satellite stylesheet
    await expect
      .poll(() => getStyleSourceIds(page), { timeout: 20_000 })
      .toContain(SATELLITE_SOURCE);
    expect(await getStyleSourceIds(page)).not.toContain(TOPOGRAPHIC_SOURCE);
  });

  test('should display map without background when basemap is "none"', async ({ page }) => {
    await loadApp(page);
    await openAdvancedSection(page);

    const basemapSelect = page.locator('[data-testid="basemap-select"]');
    await basemapSelect.selectOption('none');
    await expect(basemapSelect).toHaveValue('none');

    // The empty stylesheet has no basemap source; the app's own sources stay
    await expect
      .poll(() => getStyleSourceIds(page), { timeout: 20_000 })
      .toContain('provinces');
    const sources = await getStyleSourceIds(page);
    expect(sources).not.toContain(TOPOGRAPHIC_SOURCE);
    expect(sources).not.toContain(SATELLITE_SOURCE);

    await settleForScreenshot(page);
    await expect(page).toHaveScreenshot('basemap-none.png', {
      fullPage: false,
      maxDiffPixelRatio: 0.05,
    });
  });
});

// ============================================================================
// PROVINCE BORDERS TOGGLE TESTS (Requirement 2.2)
// ============================================================================

test.describe('Province Borders Toggle Tests', () => {
  test.beforeAll(() => {
    console.log(`\n🔲 Province Borders Toggle Tests\n`);
  });

  test('should have province borders toggle in Advanced section', async ({ page }) => {
    await loadApp(page);
    await openAdvancedSection(page);

    await expect(page.locator('[data-testid="show-provinces-toggle"]')).toBeVisible();
    // Borders are shown by default
    await expect(provinceBordersSwitch(page)).toHaveAttribute('aria-checked', 'true');
    expect(await getProvinceBorderVisibility(page)).toBe('visible');
  });

  test('should toggle province borders visibility when the switch is used', async ({ page }) => {
    await loadApp(page);
    await openAdvancedSection(page);

    const bordersSwitch = provinceBordersSwitch(page);
    await expect(bordersSwitch).toHaveAttribute('aria-checked', 'true');

    await bordersSwitch.click();
    await expect(bordersSwitch).toHaveAttribute('aria-checked', 'false');
    await expect.poll(() => getProvinceBorderVisibility(page)).toBe('none');

    await bordersSwitch.click();
    await expect(bordersSwitch).toHaveAttribute('aria-checked', 'true');
    await expect.poll(() => getProvinceBorderVisibility(page)).toBe('visible');
  });

  test('should hide province borders when toggle is unchecked', async ({ page }) => {
    await loadApp(page);
    await openAdvancedSection(page);

    const bordersSwitch = provinceBordersSwitch(page);
    await expect(bordersSwitch).toHaveAttribute('aria-checked', 'true');
    await settleForScreenshot(page);

    // Screenshot with borders visible
    await expect(page).toHaveScreenshot('province-borders-visible.png', {
      fullPage: false,
      maxDiffPixelRatio: 0.05,
    });

    // Switch off to hide borders
    await bordersSwitch.click();
    await expect(bordersSwitch).toHaveAttribute('aria-checked', 'false');
    await expect.poll(() => getProvinceBorderVisibility(page)).toBe('none');
    await settleForScreenshot(page);

    // Screenshot with borders hidden
    await expect(page).toHaveScreenshot('province-borders-hidden.png', {
      fullPage: false,
      maxDiffPixelRatio: 0.05,
    });
  });
});

// ============================================================================
// COMBINED LAYER CONTROLS TESTS
// ============================================================================

test.describe('Combined Layer Controls Tests', () => {
  test.beforeAll(() => {
    console.log(`\n🎛️ Combined Layer Controls Tests\n`);
  });

  test('should have all layer controls in Advanced section', async ({ page }) => {
    await loadApp(page);
    await openAdvancedSection(page);

    await expect(page.locator('[data-testid="basemap-select"]')).toBeVisible();
    await expect(page.locator('[data-testid="show-provinces-toggle"]')).toBeVisible();
    // Removed on purpose: the feature behind it was never implemented
    await expect(page.locator('[data-testid="pop-opacity-toggle"]')).toHaveCount(0);
  });

  test('should persist layer control settings during navigation', async ({ page }) => {
    await loadApp(page);
    await openAdvancedSection(page);

    // Change both controls away from their defaults
    const basemapSelect = page.locator('[data-testid="basemap-select"]');
    await basemapSelect.selectOption('none');
    const bordersSwitch = provinceBordersSwitch(page);
    await bordersSwitch.click();
    await expect(bordersSwitch).toHaveAttribute('aria-checked', 'false');

    // Navigate to a different year
    await page.evaluate(() => {
      window.location.hash = '#/?year=1500';
    });
    await expect(page).toHaveURL(/year=1500/);
    await expect(page.getByTitle('Click to select exact year')).toHaveText('1500');

    // The settings are unchanged, in the menu and on the map
    await openAdvancedSection(page);
    await expect(basemapSelect).toHaveValue('none');
    await expect(bordersSwitch).toHaveAttribute('aria-checked', 'false');
    expect(await getProvinceBorderVisibility(page)).toBe('none');
    expect(await getStyleSourceIds(page)).not.toContain(TOPOGRAPHIC_SOURCE);
  });

  test('should capture full application with layer controls visible', async ({ page }) => {
    await loadApp(page);
    await openAdvancedSection(page);
    await settleForScreenshot(page);

    await expect(page).toHaveScreenshot('layer-controls-visible.png', {
      fullPage: false,
      maxDiffPixelRatio: 0.05,
    });
  });
});

// ============================================================================
// VISUAL REGRESSION TESTS FOR LAYER CONTROLS
// ============================================================================

test.describe('Layer Controls Visual Regression Tests', () => {
  test.beforeAll(() => {
    console.log(`\n📸 Layer Controls Visual Regression Tests\n`);
  });

  test('should capture map with topographic basemap', async ({ page }) => {
    await loadApp(page);
    await openAdvancedSection(page);

    await expect(page.locator('[data-testid="basemap-select"]')).toHaveValue('topographic');
    expect(await getStyleSourceIds(page)).toContain(TOPOGRAPHIC_SOURCE);

    // Close menu for clean screenshot
    await closeLayersMenu(page);
    await settleForScreenshot(page);

    await expect(page).toHaveScreenshot('basemap-topographic.png', {
      fullPage: false,
      maxDiffPixelRatio: 0.05,
    });
  });

  test('should capture map with satellite basemap', async ({ page }) => {
    await loadApp(page);
    await openAdvancedSection(page);

    await page.locator('[data-testid="basemap-select"]').selectOption('satellite');
    await expect
      .poll(() => getStyleSourceIds(page), { timeout: 20_000 })
      .toContain(SATELLITE_SOURCE);

    // Close menu for clean screenshot
    await closeLayersMenu(page);
    await settleForScreenshot(page);

    await expect(page).toHaveScreenshot('basemap-satellite.png', {
      fullPage: false,
      maxDiffPixelRatio: 0.05,
    });
  });
});
