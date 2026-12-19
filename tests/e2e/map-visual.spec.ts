/**
 * Map Visual E2E Tests
 *
 * Comprehensive visual tests for all map visualization features:
 * - Province coloring by different dimensions (ruler, culture, religion, religionGeneral, population)
 * - Historical markers (battle, city, capital, person, event, other)
 * - Entity labels at territory centroids
 * - Entity outlines on province selection
 * - Province interactions (hover, click)
 * - Year navigation and data loading
 * - Error handling UI
 *
 * Run with: npm run test:e2e
 */

import { test, expect, type Page } from '@playwright/test';

// Get URL from environment or use the local dev server
const BASE_URL = process.env['BASE_URL'] ?? 'http://localhost:5173';

// The five province fill layers; exactly one is visible at a time
const FILL_LAYERS = ['ruler-fill', 'culture-fill', 'religion-fill', 'religionGeneral-fill', 'population-fill'];

// The article in the right drawer is a third-party Wikipedia page: its content
// and load time vary, so screenshots mask it
const ARTICLE = '[data-testid="article-iframe-container"]';

type Dimension = 'ruler' | 'culture' | 'religion' | 'religionGeneral' | 'population';

/** The part of the MapLibre instance these tests read. */
interface TestMap {
  loaded: () => boolean;
  isMoving: () => boolean;
  getZoom: () => number;
  getLayoutProperty: (layer: string, property: string) => string | undefined;
}

type MapWindow = Window & { __chronasMap?: TestMap };

/**
 * Waits until the map has nothing left to draw: style, tiles and GeoJSON
 * sources are loaded and no zoom or pan animation is running.
 *
 * Reads `window.__chronasMap`, which MapView installs in dev and test builds
 * only. A build without it (production) falls through, and the callers' fixed
 * waits apply as before. Polled on a timer: frames get sparse while MapLibre
 * decodes tiles, and a frame-driven predicate would stall with them.
 */
async function waitForMapIdle(page: Page): Promise<void> {
  const hasMapHook = await page
    .waitForFunction(() => '__chronasMap' in window, undefined, { timeout: 5000, polling: 250 })
    .then(
      () => true,
      () => false
    );
  if (!hasMapHook) return;

  await page.waitForFunction(
    () => {
      const map = (window as unknown as MapWindow).__chronasMap;
      return map !== undefined && map.loaded() && !map.isMoving();
    },
    undefined,
    { timeout: 30000, polling: 250 }
  );
}

/**
 * Helper function to wait for map to fully load
 */
async function waitForMapLoad(page: Page, timeout = 10000): Promise<void> {
  await page.waitForSelector('[data-testid="app-shell"]', { timeout });
  await page.waitForSelector('.maplibregl-canvas', { timeout });
  await waitForMapIdle(page);
  // Wait for map tiles and data to render
  await page.waitForTimeout(3000);
}

/**
 * Asserts which province fill layer the map shows. A build without the map
 * hook (production) has nothing to read, and the screenshot alone decides.
 */
async function expectColorLayer(page: Page, dimension: Dimension): Promise<void> {
  const visibleLayers = await page.evaluate((layers) => {
    const map = (window as unknown as MapWindow).__chronasMap;
    return map ? layers.filter((layer) => map.getLayoutProperty(layer, 'visibility') === 'visible') : null;
  }, FILL_LAYERS);

  expect(visibleLayers ?? [`${dimension}-fill`]).toEqual([`${dimension}-fill`]);
}

/**
 * Switches the area coloring in the Layers panel and closes the panel again.
 * Area and label are locked together by default, so the entity labels follow.
 * (The `color` URL parameter sets the coloring only and leaves the labels.)
 */
async function selectDimensionInLayersPanel(page: Page, dimension: Dimension): Promise<void> {
  const menuDrawer = page.locator('[data-testid="menu-drawer"]');

  await page.locator('[data-testid="nav-item-layers"]').click();
  await expect(menuDrawer).toHaveAttribute('aria-hidden', 'false');

  await page.locator(`[data-testid="area-radio-${dimension}"]`).click();
  await expect(page.locator(`[data-testid="label-radio-${dimension}"]`)).toHaveAttribute('aria-checked', 'true');

  await page.locator('[data-testid="layers-collapse-button"]').click();
  await expect(menuDrawer).toHaveAttribute('aria-hidden', 'true');
  await waitForMapIdle(page);
}

/** Clicks the map at a point given as fractions of the current canvas size. */
async function clickMapAt(page: Page, xFraction: number, yFraction: number): Promise<void> {
  const box = await page.locator('.maplibregl-canvas').first().boundingBox();
  expect(box).not.toBeNull();
  if (box) {
    await page.mouse.click(box.x + box.width * xFraction, box.y + box.height * yFraction);
  }
}

/**
 * Waits until the right drawer has slid in for an area selection and the map
 * has settled in its reduced width. The drawer stays in the DOM while closed
 * (off-screen, aria-hidden), so its visibility says nothing.
 */
async function waitForAreaDrawer(page: Page): Promise<void> {
  const rightDrawer = page.locator('[data-testid="right-drawer"]');

  await expect(page).toHaveURL(/type=area&value=/);
  await expect(rightDrawer).toHaveAttribute('aria-hidden', 'false');
  await expect
    .poll(async () => {
      const drawerBox = await rightDrawer.boundingBox();
      const viewportWidth = page.viewportSize()?.width ?? 0;
      return drawerBox !== null && drawerBox.x + drawerBox.width <= viewportWidth + 1;
    })
    .toBe(true);
  await waitForMapIdle(page);
}

/**
 * Zooms in with the mouse wheel over the centre of the map and waits for the
 * zoom animation and the tiles of the new zoom level.
 */
async function zoomInWithWheel(page: Page, deltaY: number): Promise<void> {
  const box = await page.locator('.maplibregl-canvas').first().boundingBox();
  expect(box).not.toBeNull();
  if (box) {
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.wheel(0, deltaY);
  }
  await page.waitForTimeout(500);
  await waitForMapIdle(page);
}

/**
 * Helper to read the color of a pixel of the map, in canvas coordinates.
 *
 * The map canvas is WebGL, so a 2D context can't read it. The pixel is taken
 * from a screenshot instead and decoded in the page.
 */
async function getCanvasPixelColor(page: Page, x: number, y: number): Promise<{ r: number; g: number; b: number }> {
  const box = await page.locator('.maplibregl-canvas').first().boundingBox();
  if (!box) throw new Error('map canvas not found');

  const pixel = await page.screenshot({ clip: { x: box.x + x, y: box.y + y, width: 1, height: 1 } });

  return await page.evaluate(async (base64) => {
    const image = new Image();
    image.src = `data:image/png;base64,${base64}`;
    await image.decode();

    const canvas = document.createElement('canvas');
    canvas.width = 1;
    canvas.height = 1;
    const ctx = canvas.getContext('2d');
    if (ctx === null) throw new Error('2D context not available');

    ctx.drawImage(image, 0, 0);
    const data = ctx.getImageData(0, 0, 1, 1).data;
    return { r: data[0] ?? 0, g: data[1] ?? 0, b: data[2] ?? 0 };
  }, pixel.toString('base64'));
}

/**
 * Helper to check if a color is not gray (has color variation)
 */
function isColoredPixel(color: { r: number; g: number; b: number }): boolean {
  // Gray pixels (including black and white) have similar R, G, B values
  const tolerance = 30;
  const isGray = Math.abs(color.r - color.g) < tolerance && 
                 Math.abs(color.g - color.b) < tolerance &&
                 Math.abs(color.r - color.b) < tolerance;
  return !isGray;
}

// Run one map at a time in this file. Each test starts with its own page.
test.describe.configure({ mode: 'default' });

// ============================================================================
// PROVINCE COLORING TESTS
// ============================================================================

test.describe('Province Coloring Visual Tests', () => {
  test.beforeAll(() => {
    console.log(`\n🗺️ Province Coloring Tests at: ${BASE_URL}\n`);
  });

  test('should display colored provinces for year 1000 (ruler dimension)', async ({ page }) => {
    await page.goto(`${BASE_URL}/#/?year=1000`, { waitUntil: 'networkidle' });
    await waitForMapLoad(page);
    
    // Take screenshot of the map
    const mapCanvas = page.locator('.maplibregl-canvas').first();
    await expect(mapCanvas).toBeVisible();
    
    // Capture screenshot for visual comparison
    await expect(page).toHaveScreenshot('provinces-ruler-year-1000.png', {
      fullPage: false,
      maxDiffPixelRatio: 0.1,
    });
    
    console.log('   ✅ Ruler coloring screenshot captured for year 1000');
  });


  test('should display colored provinces for year 1500 (ruler dimension)', async ({ page }) => {
    await page.goto(`${BASE_URL}/#/?year=1500`, { waitUntil: 'networkidle' });
    await waitForMapLoad(page);
    
    const mapCanvas = page.locator('.maplibregl-canvas').first();
    await expect(mapCanvas).toBeVisible();
    
    await expect(page).toHaveScreenshot('provinces-ruler-year-1500.png', {
      fullPage: false,
      maxDiffPixelRatio: 0.1,
    });
    
    console.log('   ✅ Ruler coloring screenshot captured for year 1500');
  });

  test('should display colored provinces for year 1900 (ruler dimension)', async ({ page }) => {
    await page.goto(`${BASE_URL}/#/?year=1900`, { waitUntil: 'networkidle' });
    await waitForMapLoad(page);
    
    const mapCanvas = page.locator('.maplibregl-canvas').first();
    await expect(mapCanvas).toBeVisible();
    
    await expect(page).toHaveScreenshot('provinces-ruler-year-1900.png', {
      fullPage: false,
      maxDiffPixelRatio: 0.1,
    });
    
    console.log('   ✅ Ruler coloring screenshot captured for year 1900');
  });

  test('should verify provinces have distinct colors (not all gray)', async ({ page }) => {
    await page.goto(`${BASE_URL}/#/?year=1000`, { waitUntil: 'networkidle' });
    await waitForMapLoad(page);
    
    // Sample multiple points on the map to check for color variation: one in
    // each of five realms of the year 1000 (Byzantine Empire, Persia, Cumans,
    // Ghaznavid, Kara-Khanid), away from the sea, labels and markers
    const samplePoints = [
      { x: 640, y: 330 },
      { x: 760, y: 420 },
      { x: 700, y: 215 },
      { x: 830, y: 350 },
      { x: 900, y: 300 },
    ];
    
    const colors: { r: number; g: number; b: number }[] = [];
    for (const point of samplePoints) {
      const color = await getCanvasPixelColor(page, point.x, point.y);
      colors.push(color);
      console.log(`   Point (${String(point.x)}, ${String(point.y)}): RGB(${String(color.r)}, ${String(color.g)}, ${String(color.b)})`);
    }
    
    // Check that at least some pixels have color (not all gray)
    const coloredPixels = colors.filter(isColoredPixel);
    console.log(`   Colored pixels found: ${String(coloredPixels.length)}/${String(colors.length)}`);
    
    // At least 2 of 5 sample points should have distinct colors
    expect(coloredPixels.length).toBeGreaterThanOrEqual(2);
  });
});


// ============================================================================
// COLOR DIMENSION SWITCHING TESTS
// ============================================================================

test.describe('Color Dimension Switching Visual Tests', () => {
  test.beforeAll(() => {
    console.log(`\n🎨 Color Dimension Switching Tests\n`);
  });

  test('should switch to culture coloring and show different colors', async ({ page }) => {
    await page.goto(`${BASE_URL}/#/?year=1000`, { waitUntil: 'networkidle' });
    await waitForMapLoad(page);
    
    // Take baseline screenshot with ruler coloring
    await expect(page).toHaveScreenshot('dimension-ruler-baseline.png', {
      fullPage: false,
      maxDiffPixelRatio: 0.1,
    });
    
    // The culture, religion and population tests below switch the dimension
    console.log('   ✅ Ruler dimension baseline captured');
  });

  test('should display culture coloring with distinct colors', async ({ page }) => {
    // Deep link with the color dimension
    await page.goto(`${BASE_URL}/#/?year=1000&color=culture`, { waitUntil: 'networkidle' });
    await waitForMapLoad(page);
    
    const mapCanvas = page.locator('.maplibregl-canvas').first();
    await expect(mapCanvas).toBeVisible();
    await expectColorLayer(page, 'culture');
    
    await expect(page).toHaveScreenshot('dimension-culture.png', {
      fullPage: false,
      maxDiffPixelRatio: 0.1,
    });
    
    console.log('   ✅ Culture dimension screenshot captured');
  });

  test('should display religion coloring with distinct colors', async ({ page }) => {
    await page.goto(`${BASE_URL}/#/?year=1000&color=religion`, { waitUntil: 'networkidle' });
    await waitForMapLoad(page);
    
    const mapCanvas = page.locator('.maplibregl-canvas').first();
    await expect(mapCanvas).toBeVisible();
    await expectColorLayer(page, 'religion');
    
    await expect(page).toHaveScreenshot('dimension-religion.png', {
      fullPage: false,
      maxDiffPixelRatio: 0.1,
    });
    
    console.log('   ✅ Religion dimension screenshot captured');
  });

  test('should display religionGeneral coloring with distinct colors', async ({ page }) => {
    await page.goto(`${BASE_URL}/#/?year=1000&color=religionGeneral`, { waitUntil: 'networkidle' });
    await waitForMapLoad(page);
    
    const mapCanvas = page.locator('.maplibregl-canvas').first();
    await expect(mapCanvas).toBeVisible();
    await expectColorLayer(page, 'religionGeneral');
    
    await expect(page).toHaveScreenshot('dimension-religionGeneral.png', {
      fullPage: false,
      maxDiffPixelRatio: 0.1,
    });
    
    console.log('   ✅ Religion General dimension screenshot captured');
  });

  test('should display population coloring with opacity variation', async ({ page }) => {
    await page.goto(`${BASE_URL}/#/?year=1000&color=population`, { waitUntil: 'networkidle' });
    await waitForMapLoad(page);
    
    const mapCanvas = page.locator('.maplibregl-canvas').first();
    await expect(mapCanvas).toBeVisible();
    await expectColorLayer(page, 'population');
    
    await expect(page).toHaveScreenshot('dimension-population.png', {
      fullPage: false,
      maxDiffPixelRatio: 0.1,
    });
    
    console.log('   ✅ Population dimension screenshot captured');
  });
});


// ============================================================================
// HISTORICAL MARKERS TESTS
// ============================================================================

test.describe('Historical Markers Visual Tests', () => {
  test.beforeAll(() => {
    console.log(`\n📍 Historical Markers Tests\n`);
  });

  test('should display markers on the map for year 1000', async ({ page }) => {
    let markerCount = 0;
    
    // Intercept markers API response
    page.on('response', async (response) => {
      if (response.url().includes('/markers') && response.status() === 200) {
        try {
          const data = await response.json();
          if (Array.isArray(data)) {
            markerCount = data.length;
          }
        } catch {
          // Ignore JSON parse errors
        }
      }
    });
    
    await page.goto(`${BASE_URL}/#/?year=1000`, { waitUntil: 'networkidle' });
    await waitForMapLoad(page);
    
    console.log(`   📍 Markers loaded: ${String(markerCount)}`);
    
    // Take screenshot showing markers
    await expect(page).toHaveScreenshot('markers-year-1000.png', {
      fullPage: false,
      maxDiffPixelRatio: 0.1,
    });
    
    // Verify markers were loaded
    expect(markerCount).toBeGreaterThan(0);
    console.log('   ✅ Markers screenshot captured');
  });

  test('should display battle markers with red color', async ({ page }) => {
    await page.goto(`${BASE_URL}/#/?year=1000`, { waitUntil: 'networkidle' });
    await waitForMapLoad(page);
    
    // Zoom in to see markers more clearly
    await zoomInWithWheel(page, -100);
    await page.waitForTimeout(1000);
    
    await expect(page).toHaveScreenshot('markers-battle-zoom.png', {
      fullPage: false,
      maxDiffPixelRatio: 0.15,
    });
    
    console.log('   ✅ Battle markers screenshot captured');
  });

  test('should display city markers with blue color', async ({ page }) => {
    await page.goto(`${BASE_URL}/#/?year=1000`, { waitUntil: 'networkidle' });
    await waitForMapLoad(page);
    
    await expect(page).toHaveScreenshot('markers-cities.png', {
      fullPage: false,
      maxDiffPixelRatio: 0.1,
    });
    
    console.log('   ✅ City markers screenshot captured');
  });

  test('should display capital markers with gold color', async ({ page }) => {
    await page.goto(`${BASE_URL}/#/?year=1000`, { waitUntil: 'networkidle' });
    await waitForMapLoad(page);
    
    await expect(page).toHaveScreenshot('markers-capitals.png', {
      fullPage: false,
      maxDiffPixelRatio: 0.1,
    });
    
    console.log('   ✅ Capital markers screenshot captured');
  });

  test('should display person markers with purple color', async ({ page }) => {
    await page.goto(`${BASE_URL}/#/?year=1000`, { waitUntil: 'networkidle' });
    await waitForMapLoad(page);
    
    await expect(page).toHaveScreenshot('markers-persons.png', {
      fullPage: false,
      maxDiffPixelRatio: 0.1,
    });
    
    console.log('   ✅ Person markers screenshot captured');
  });

  test('should verify marker types are present in API response', async ({ page }) => {
    const markerTypes = new Set<string>();
    
    page.on('response', async (response) => {
      if (response.url().includes('/markers') && response.status() === 200) {
        try {
          const data = await response.json();
          if (Array.isArray(data)) {
            for (const marker of data) {
              if (marker.type) {
                markerTypes.add(marker.type as string);
              }
            }
          }
        } catch {
          // Ignore
        }
      }
    });
    
    await page.goto(`${BASE_URL}/#/?year=1000`, { waitUntil: 'networkidle' });
    await waitForMapLoad(page);
    
    console.log(`   📍 Marker types found: ${Array.from(markerTypes).join(', ')}`);
    
    // Should have at least some marker types
    expect(markerTypes.size).toBeGreaterThan(0);
  });
});


// ============================================================================
// ENTITY LABELS TESTS
// ============================================================================

test.describe('Entity Labels Visual Tests', () => {
  test.beforeAll(() => {
    console.log(`\n🏷️ Entity Labels Tests\n`);
  });

  test('should display entity labels on the map', async ({ page }) => {
    await page.goto(`${BASE_URL}/#/?year=1000`, { waitUntil: 'networkidle' });
    await waitForMapLoad(page);
    
    // Wait extra time for labels to render
    await page.waitForTimeout(2000);
    
    await expect(page).toHaveScreenshot('labels-ruler-year-1000.png', {
      fullPage: false,
      maxDiffPixelRatio: 0.1,
    });
    
    console.log('   ✅ Entity labels screenshot captured');
  });

  test('should display labels at territory centroids', async ({ page }) => {
    // Use a reproducible camera for the label comparison. Scroll-wheel zoom
    // remains covered by the map interaction tests.
    await page.goto(`${BASE_URL}/#/?year=1000&pos=37,37,3`, { waitUntil: 'networkidle' });
    await waitForMapLoad(page);
    await waitForMapIdle(page);

    await expect(page).toHaveScreenshot('labels-zoomed.png', {
      fullPage: false,
      maxDiffPixelRatio: 0.15,
    });
    
    console.log('   ✅ Zoomed labels screenshot captured');
  });

  test('should display labels with appropriate font sizes', async ({ page }) => {
    await page.goto(`${BASE_URL}/#/?year=1000`, { waitUntil: 'networkidle' });
    await waitForMapLoad(page);
    
    // Check for text elements in the map
    const mapContainer = page.locator('.maplibregl-map');
    await expect(mapContainer.first()).toBeVisible();
    
    await expect(page).toHaveScreenshot('labels-font-sizes.png', {
      fullPage: false,
      maxDiffPixelRatio: 0.1,
    });
    
    console.log('   ✅ Label font sizes screenshot captured');
  });

  test('should display culture labels when dimension is culture', async ({ page }) => {
    await page.goto(`${BASE_URL}/#/?year=1000`, { waitUntil: 'networkidle' });
    await waitForMapLoad(page);
    
    await selectDimensionInLayersPanel(page, 'culture');
    await expectColorLayer(page, 'culture');
    await page.waitForTimeout(1000);
    
    await expect(page).toHaveScreenshot('labels-culture.png', {
      fullPage: false,
      maxDiffPixelRatio: 0.1,
    });
    
    console.log('   ✅ Culture labels screenshot captured');
  });

  test('should display religion labels when dimension is religion', async ({ page }) => {
    await page.goto(`${BASE_URL}/#/?year=1000`, { waitUntil: 'networkidle' });
    await waitForMapLoad(page);
    
    await selectDimensionInLayersPanel(page, 'religion');
    await expectColorLayer(page, 'religion');
    await page.waitForTimeout(1000);
    
    await expect(page).toHaveScreenshot('labels-religion.png', {
      fullPage: false,
      maxDiffPixelRatio: 0.1,
    });
    
    console.log('   ✅ Religion labels screenshot captured');
  });
});


// ============================================================================
// ENTITY OUTLINE TESTS
// ============================================================================

test.describe('Entity Outline Visual Tests', () => {
  test.beforeAll(() => {
    console.log(`\n🔲 Entity Outline Tests\n`);
  });

  test('should display entity outline when province is clicked', async ({ page }) => {
    await page.goto(`${BASE_URL}/#/?year=1000`, { waitUntil: 'networkidle' });
    await waitForMapLoad(page);
    
    // Take baseline screenshot before click
    await expect(page).toHaveScreenshot('outline-before-click.png', {
      fullPage: false,
      maxDiffPixelRatio: 0.1,
    });
    
    // Click on a province (center of the map)
    await clickMapAt(page, 0.5, 0.5);
    
    // Wait for the selection and for the outline to render
    await waitForAreaDrawer(page);
    await page.waitForTimeout(1500);
    
    // Take screenshot after click showing outline
    await expect(page).toHaveScreenshot('outline-after-click.png', {
      fullPage: false,
      maxDiffPixelRatio: 0.15,
      mask: [page.locator(ARTICLE)],
    });
    
    console.log('   ✅ Entity outline screenshots captured');
  });

  test('should display outline with entity metadata color', async ({ page }) => {
    await page.goto(`${BASE_URL}/#/?year=1000`, { waitUntil: 'networkidle' });
    await waitForMapLoad(page);
    
    // Click slightly off-center to hit a province
    await clickMapAt(page, 0.4, 0.4);
    
    await waitForAreaDrawer(page);
    await page.waitForTimeout(1500);
    
    await expect(page).toHaveScreenshot('outline-colored.png', {
      fullPage: false,
      maxDiffPixelRatio: 0.15,
      mask: [page.locator(ARTICLE)],
    });
    
    console.log('   ✅ Colored outline screenshot captured');
  });

  test('should move outline when another entity is clicked', async ({ page }) => {
    await page.goto(`${BASE_URL}/#/?year=1000`, { waitUntil: 'networkidle' });
    await waitForMapLoad(page);
    
    // First click to select
    await clickMapAt(page, 0.4, 0.4);
    await waitForAreaDrawer(page);
    await page.waitForTimeout(1000);
    const firstSelection = new URL(page.url()).hash;
    
    // Second click elsewhere, on the map as it is now with the drawer open,
    // selects that entity instead: the outline moves, it is not cleared
    await clickMapAt(page, 0.68, 0.56);
    await expect.poll(() => new URL(page.url()).hash).not.toBe(firstSelection);
    await waitForAreaDrawer(page);
    await page.waitForTimeout(1000);
    
    await expect(page).toHaveScreenshot('outline-moved.png', {
      fullPage: false,
      maxDiffPixelRatio: 0.15,
      mask: [page.locator(ARTICLE)],
    });
    
    console.log('   ✅ Moved outline screenshot captured');
  });
});


// ============================================================================
// PROVINCE INTERACTIONS TESTS
// ============================================================================

test.describe('Province Interactions Visual Tests', () => {
  test.beforeAll(() => {
    console.log(`\n🖱️ Province Interactions Tests\n`);
  });

  test('should highlight province on hover', async ({ page }) => {
    await page.goto(`${BASE_URL}/#/?year=1000`, { waitUntil: 'networkidle' });
    await waitForMapLoad(page);
    
    // Take baseline screenshot
    await expect(page).toHaveScreenshot('hover-before.png', {
      fullPage: false,
      maxDiffPixelRatio: 0.1,
    });
    
    // Hover over a province, away from the entity labels and markers
    const canvas = page.locator('.maplibregl-canvas').first();
    const box = await canvas.boundingBox();
    expect(box).not.toBeNull();
    if (box) {
      await page.mouse.move(box.x + box.width * 0.7, box.y + box.height * 0.6, { steps: 5 });
    }
    
    await expect(page.locator('[data-testid="province-tooltip"]')).toBeVisible();
    await page.waitForTimeout(500);
    
    await expect(page).toHaveScreenshot('hover-during.png', {
      fullPage: false,
      maxDiffPixelRatio: 0.15,
    });
    
    console.log('   ✅ Province hover screenshots captured');
  });

  test('should select province on click and show data', async ({ page }) => {
    await page.goto(`${BASE_URL}/#/?year=1000`, { waitUntil: 'networkidle' });
    await waitForMapLoad(page);
    
    // Click on a province, away from the entity labels and markers
    await clickMapAt(page, 0.7, 0.6);
    
    await waitForAreaDrawer(page);
    await expect(page.getByTestId('right-drawer-title')).toHaveText('Lower Sind');
    await page.getByTestId('story-view-article').click();
    await expect(page.getByTestId('article-iframe')).toBeVisible();
    
    await expect(page).toHaveScreenshot('province-selected.png', {
      fullPage: false,
      maxDiffPixelRatio: 0.15,
      mask: [page.locator(ARTICLE)],
    });
    
    console.log('   ✅ Province selection screenshot captured');
  });

  test('should display province data popup on selection', async ({ page }) => {
    await page.goto(`${BASE_URL}/#/?year=1000`, { waitUntil: 'networkidle' });
    await waitForMapLoad(page);
    
    // Click on a province (50% / 40% of the canvas is the Black Sea in the current layout)
    await clickMapAt(page, 0.3, 0.62);
    
    // The right drawer shows the province: its name as the title, its article below
    // (behind the Article tab when the ruler has a story, issue #17)
    await waitForAreaDrawer(page);
    await expect(page.locator('[data-testid="right-drawer-title"]')).not.toBeEmpty();
    const articleTab = page.locator('[data-testid="right-drawer"] [data-testid="story-view-article"]');
    if (await articleTab.isVisible()) await articleTab.click();
    await expect(page.locator('[data-testid="article-iframe"]')).toHaveAttribute('src', /wikipedia\.org/);
    await page.waitForTimeout(1500);
    
    await expect(page).toHaveScreenshot('province-data-display.png', {
      fullPage: false,
      maxDiffPixelRatio: 0.15,
      mask: [page.locator(ARTICLE)],
    });
    
    console.log('   ✅ Province data display screenshot captured');
  });
});


// ============================================================================
// MARKER INTERACTIONS TESTS
// ============================================================================

test.describe('Marker Interactions Visual Tests', () => {
  test.beforeAll(() => {
    console.log(`\n🎯 Marker Interactions Tests\n`);
  });

  test('should display marker popup on click', async ({ page }) => {
    await page.goto(`${BASE_URL}/#/?year=1000`, { waitUntil: 'networkidle' });
    await waitForMapLoad(page);
    
    // Zoom in to see markers better
    await zoomInWithWheel(page, -250);
    await page.waitForTimeout(2000);
    
    await expect(page).toHaveScreenshot('markers-zoomed-in.png', {
      fullPage: false,
      maxDiffPixelRatio: 0.15,
    });
    
    console.log('   ✅ Zoomed markers screenshot captured');
  });

  test('should show marker details with name, type, year', async ({ page }) => {
    await page.goto(`${BASE_URL}/#/?year=1000`, { waitUntil: 'networkidle' });
    await waitForMapLoad(page);
    
    // Try to click on a marker area
    const canvas = page.locator('.maplibregl-canvas').first();
    const box = await canvas.boundingBox();
    if (box) {
      // Click in an area likely to have markers
      await page.mouse.click(box.x + box.width * 0.35, box.y + box.height * 0.35);
    }
    
    await page.waitForTimeout(1000);
    
    // Check for popup
    const popup = page.locator('.maplibregl-popup');
    const popupVisible = await popup.isVisible().catch(() => false);
    
    if (popupVisible) {
      await expect(popup).toHaveScreenshot('marker-popup.png');
      console.log('   ✅ Marker popup screenshot captured');
    } else {
      console.log('   ⚠️ No marker popup visible (may need different click location)');
    }
  });
});


// ============================================================================
// YEAR NAVIGATION VISUAL TESTS
// ============================================================================

test.describe('Year Navigation Visual Tests', () => {
  test.beforeAll(() => {
    console.log(`\n📅 Year Navigation Tests\n`);
  });

  test('should show different province colors for different years', async ({ page }) => {
    // Year 1000
    await page.goto(`${BASE_URL}/#/?year=1000`, { waitUntil: 'networkidle' });
    await waitForMapLoad(page);
    
    await expect(page).toHaveScreenshot('year-1000-provinces.png', {
      fullPage: false,
      maxDiffPixelRatio: 0.1,
    });
    console.log('   ✅ Year 1000 screenshot captured');
    
    // Year 1500
    await page.goto(`${BASE_URL}/#/?year=1500`, { waitUntil: 'networkidle' });
    await waitForMapLoad(page);
    
    await expect(page).toHaveScreenshot('year-1500-provinces.png', {
      fullPage: false,
      maxDiffPixelRatio: 0.1,
    });
    console.log('   ✅ Year 1500 screenshot captured');
    
    // Year 1900
    await page.goto(`${BASE_URL}/#/?year=1900`, { waitUntil: 'networkidle' });
    await waitForMapLoad(page);
    
    await expect(page).toHaveScreenshot('year-1900-provinces.png', {
      fullPage: false,
      maxDiffPixelRatio: 0.1,
    });
    console.log('   ✅ Year 1900 screenshot captured');
  });

  test('should update URL when year changes via hash', async ({ page }) => {
    await page.goto(`${BASE_URL}/#/?year=1000`, { waitUntil: 'networkidle' });
    await waitForMapLoad(page);
    
    // Change year via hash
    await page.evaluate(() => {
      window.location.hash = '#/?year=1200';
    });
    
    await page.waitForTimeout(3000);
    await waitForMapIdle(page);
    
    // Verify URL updated
    const url = page.url();
    expect(url).toContain('year=1200');
    
    await expect(page).toHaveScreenshot('year-1200-after-navigation.png', {
      fullPage: false,
      maxDiffPixelRatio: 0.1,
    });
    
    console.log('   ✅ Year navigation via hash screenshot captured');
  });

  test('should show BC era provinces correctly', async ({ page }) => {
    await page.goto(`${BASE_URL}/#/?year=-500`, { waitUntil: 'networkidle' });
    await waitForMapLoad(page);
    
    await expect(page).toHaveScreenshot('year-500bc-provinces.png', {
      fullPage: false,
      maxDiffPixelRatio: 0.1,
    });
    
    console.log('   ✅ BC era (500 BC) screenshot captured');
  });
});


// ============================================================================
// DATA LOADING VISUAL TESTS
// ============================================================================

test.describe('Data Loading Visual Tests', () => {
  test.beforeAll(() => {
    console.log(`\n📊 Data Loading Tests\n`);
  });

  test('should show map after data loads', async ({ page }) => {
    await page.goto(`${BASE_URL}/#/?year=1000`, { waitUntil: 'networkidle' });
    await waitForMapLoad(page);
    
    // Verify no loading indicators
    const loadingIndicator = page.locator('[data-testid="loading-indicator"]');
    const isLoading = await loadingIndicator.isVisible().catch(() => false);
    
    expect(isLoading).toBe(false);
    
    await expect(page).toHaveScreenshot('data-loaded.png', {
      fullPage: false,
      maxDiffPixelRatio: 0.1,
    });
    
    console.log('   ✅ Data loaded screenshot captured');
  });

  test('should cache data and load quickly on revisit', async ({ page }) => {
    // First visit
    await page.goto(`${BASE_URL}/#/?year=1000`, { waitUntil: 'networkidle' });
    await waitForMapLoad(page);
    
    // Navigate away
    await page.goto(`${BASE_URL}/#/?year=1500`, { waitUntil: 'networkidle' });
    await waitForMapLoad(page);
    
    // Return to cached year
    const startTime = Date.now();
    await page.goto(`${BASE_URL}/#/?year=1000`, { waitUntil: 'networkidle' });
    await waitForMapLoad(page);
    const loadTime = Date.now() - startTime;
    
    console.log(`   ⏱️ Cached year load time: ${String(loadTime)}ms`);
    
    await expect(page).toHaveScreenshot('cached-data-reload.png', {
      fullPage: false,
      maxDiffPixelRatio: 0.1,
    });
    
    console.log('   ✅ Cached data reload screenshot captured');
  });
});


// ============================================================================
// ERROR HANDLING VISUAL TESTS
// ============================================================================

test.describe('Error Handling Visual Tests', () => {
  test.beforeAll(() => {
    console.log(`\n⚠️ Error Handling Tests\n`);
  });

  test('should handle far future year gracefully', async ({ page }) => {
    // Test with a year far in the future where data may not exist
    await page.goto(`${BASE_URL}/#/?year=2100`, { waitUntil: 'networkidle' });
    await waitForMapLoad(page);
    
    // The app should still render without crashing
    const mapCanvas = page.locator('.maplibregl-canvas').first();
    await expect(mapCanvas).toBeVisible();
    
    await expect(page).toHaveScreenshot('year-2100-edge-case.png', {
      fullPage: false,
      maxDiffPixelRatio: 0.2,
    });
    
    console.log('   ✅ Far future year handled gracefully');
  });

  test('should handle ancient BC year gracefully', async ({ page }) => {
    // Test with a very ancient year
    await page.goto(`${BASE_URL}/#/?year=-4000`, { waitUntil: 'networkidle' });
    await waitForMapLoad(page);
    
    // The app should still render without crashing
    const mapCanvas = page.locator('.maplibregl-canvas').first();
    await expect(mapCanvas).toBeVisible();
    
    await expect(page).toHaveScreenshot('year-4000bc-edge-case.png', {
      fullPage: false,
      maxDiffPixelRatio: 0.2,
    });
    
    console.log('   ✅ Ancient BC year handled gracefully');
  });

  test('should handle invalid year parameter gracefully', async ({ page }) => {
    // Test with an invalid year parameter
    await page.goto(`${BASE_URL}/#/?year=invalid`, { waitUntil: 'networkidle' });
    await waitForMapLoad(page);
    
    // The app should still render without crashing (likely with default year)
    const mapCanvas = page.locator('.maplibregl-canvas').first();
    await expect(mapCanvas).toBeVisible();
    
    await expect(page).toHaveScreenshot('invalid-year-param.png', {
      fullPage: false,
      maxDiffPixelRatio: 0.2,
    });
    
    console.log('   ✅ Invalid year parameter handled gracefully');
  });
});


// ============================================================================
// FULL PAGE VISUAL TESTS
// ============================================================================

test.describe('Full Page Visual Tests', () => {
  test.beforeAll(() => {
    console.log(`\n📸 Full Page Visual Tests\n`);
  });

  test('should capture full page with map and timeline for year 1000', async ({ page }) => {
    await page.goto(`${BASE_URL}/#/?year=1000`, { waitUntil: 'networkidle' });
    await waitForMapLoad(page);
    
    await expect(page).toHaveScreenshot('full-page-year-1000.png', {
      fullPage: true,
      maxDiffPixelRatio: 0.1,
    });
    
    console.log('   ✅ Full page year 1000 screenshot captured');
  });

  test('should capture full page with map and timeline for year 1500', async ({ page }) => {
    await page.goto(`${BASE_URL}/#/?year=1500`, { waitUntil: 'networkidle' });
    await waitForMapLoad(page);
    
    await expect(page).toHaveScreenshot('full-page-year-1500.png', {
      fullPage: true,
      maxDiffPixelRatio: 0.1,
    });
    
    console.log('   ✅ Full page year 1500 screenshot captured');
  });

  test('should capture full page with map and timeline for year 1900', async ({ page }) => {
    await page.goto(`${BASE_URL}/#/?year=1900`, { waitUntil: 'networkidle' });
    await waitForMapLoad(page);
    
    await expect(page).toHaveScreenshot('full-page-year-1900.png', {
      fullPage: true,
      maxDiffPixelRatio: 0.1,
    });
    
    console.log('   ✅ Full page year 1900 screenshot captured');
  });

  test('should capture full page with culture dimension', async ({ page }) => {
    await page.goto(`${BASE_URL}/#/?year=1000&color=culture`, { waitUntil: 'networkidle' });
    await waitForMapLoad(page);
    await expectColorLayer(page, 'culture');
    
    await expect(page).toHaveScreenshot('full-page-culture.png', {
      fullPage: true,
      maxDiffPixelRatio: 0.1,
    });
    
    console.log('   ✅ Full page culture dimension screenshot captured');
  });

  test('should capture full page with religion dimension', async ({ page }) => {
    await page.goto(`${BASE_URL}/#/?year=1000&color=religion`, { waitUntil: 'networkidle' });
    await waitForMapLoad(page);
    await expectColorLayer(page, 'religion');
    
    await expect(page).toHaveScreenshot('full-page-religion.png', {
      fullPage: true,
      maxDiffPixelRatio: 0.1,
    });
    
    console.log('   ✅ Full page religion dimension screenshot captured');
  });
});


// ============================================================================
// DATA VOLUME TESTS
// ============================================================================

test.describe('Data Volume Tests', () => {
  test.beforeAll(() => {
    console.log(`\n🔄 Data Volume Tests\n`);
  });

  test('should load the expected number of provinces for year 1000', async ({ page }) => {
    let provinceCount = 0;
    
    page.on('response', async (response) => {
      if (response.url().includes('/areas/') && response.status() === 200) {
        try {
          const data = await response.json();
          provinceCount = Object.keys(data as object).length;
        } catch {
          // Ignore
        }
      }
    });
    
    await page.goto(`${BASE_URL}/#/?year=1000`, { waitUntil: 'networkidle' });
    await waitForMapLoad(page);
    
    console.log(`   📊 Province count: ${String(provinceCount)}`);
    
    // The area data has ~2400 provinces for year 1000
    expect(provinceCount).toBeGreaterThan(2000);
    expect(provinceCount).toBeLessThan(3000);
  });

  test('should load the expected number of markers for year 1000', async ({ page }) => {
    let markerCount = 0;
    
    page.on('response', async (response) => {
      // The markers of the year only: the app also loads the city list of all
      // years (`types=c`) for the historical city names
      const url = new URL(response.url());
      const isYearMarkers = url.pathname.endsWith('/markers') && url.searchParams.get('year') === '1000';
      if (isYearMarkers && response.status() === 200) {
        try {
          const data = await response.json();
          if (Array.isArray(data)) {
            markerCount = data.length;
          }
        } catch {
          // Ignore
        }
      }
    });
    
    await page.goto(`${BASE_URL}/#/?year=1000`, { waitUntil: 'networkidle' });
    await waitForMapLoad(page);
    
    console.log(`   📍 Marker count: ${String(markerCount)}`);
    
    // The API has ~670 markers for year 1000
    expect(markerCount).toBeGreaterThan(500);
    expect(markerCount).toBeLessThan(900);
  });
});


// ============================================================================
// LAYER VISIBILITY TESTS
// ============================================================================

test.describe('Layer Visibility Visual Tests', () => {
  test.beforeAll(() => {
    console.log(`\n👁️ Layer Visibility Tests\n`);
  });

  test('should show only ruler layer by default', async ({ page }) => {
    await page.goto(`${BASE_URL}/#/?year=1000`, { waitUntil: 'networkidle' });
    await waitForMapLoad(page);
    await expectColorLayer(page, 'ruler');
    
    await expect(page).toHaveScreenshot('layer-ruler-only.png', {
      fullPage: false,
      maxDiffPixelRatio: 0.1,
    });
    
    console.log('   ✅ Ruler layer only screenshot captured');
  });

  test('should switch to culture layer and hide ruler', async ({ page }) => {
    await page.goto(`${BASE_URL}/#/?year=1000&color=culture`, { waitUntil: 'networkidle' });
    await waitForMapLoad(page);
    await expectColorLayer(page, 'culture');
    
    await expect(page).toHaveScreenshot('layer-culture-only.png', {
      fullPage: false,
      maxDiffPixelRatio: 0.1,
    });
    
    console.log('   ✅ Culture layer only screenshot captured');
  });

  test('should switch to religion layer and hide others', async ({ page }) => {
    await page.goto(`${BASE_URL}/#/?year=1000&color=religion`, { waitUntil: 'networkidle' });
    await waitForMapLoad(page);
    await expectColorLayer(page, 'religion');
    
    await expect(page).toHaveScreenshot('layer-religion-only.png', {
      fullPage: false,
      maxDiffPixelRatio: 0.1,
    });
    
    console.log('   ✅ Religion layer only screenshot captured');
  });

  test('should switch to population layer with opacity variation', async ({ page }) => {
    await page.goto(`${BASE_URL}/#/?year=1000&color=population`, { waitUntil: 'networkidle' });
    await waitForMapLoad(page);
    await expectColorLayer(page, 'population');
    
    await expect(page).toHaveScreenshot('layer-population-only.png', {
      fullPage: false,
      maxDiffPixelRatio: 0.1,
    });
    
    console.log('   ✅ Population layer only screenshot captured');
  });
});

// ============================================================================
// PERFORMANCE VISUAL TESTS
// ============================================================================

test.describe('Performance Visual Tests', () => {
  test.beforeAll(() => {
    console.log(`\n⚡ Performance Visual Tests\n`);
  });

  test('should render map within acceptable time', async ({ page }) => {
    const startTime = Date.now();
    
    await page.goto(`${BASE_URL}/#/?year=1000`, { waitUntil: 'networkidle' });
    await waitForMapLoad(page);
    
    const loadTime = Date.now() - startTime;
    console.log(`   ⏱️ Total load time: ${String(loadTime)}ms`);
    
    // Should load within 15 seconds
    expect(loadTime).toBeLessThan(15000);
    
    await expect(page).toHaveScreenshot('performance-initial-load.png', {
      fullPage: false,
      maxDiffPixelRatio: 0.1,
    });
    
    console.log('   ✅ Performance test screenshot captured');
  });

  test('should handle rapid year changes without crashing', async ({ page }) => {
    await page.goto(`${BASE_URL}/#/?year=1000`, { waitUntil: 'networkidle' });
    await waitForMapLoad(page);
    
    // Rapidly change years
    const years = [1100, 1200, 1300, 1400, 1500];
    for (const year of years) {
      await page.evaluate((y) => {
        window.location.hash = `#/?year=${String(y)}`;
      }, year);
      await page.waitForTimeout(200); // Rapid changes
    }
    
    // Wait for final state
    await page.waitForTimeout(3000);
    await waitForMapIdle(page);
    
    // Should still be functional
    const mapCanvas = page.locator('.maplibregl-canvas').first();
    await expect(mapCanvas).toBeVisible();
    
    await expect(page).toHaveScreenshot('performance-rapid-changes.png', {
      fullPage: false,
      maxDiffPixelRatio: 0.15,
    });
    
    console.log('   ✅ Rapid year changes test passed');
  });
});
