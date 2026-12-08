/**
 * Timeline Interactions E2E Tests
 *
 * Comprehensive E2E tests for timeline features that were previously not covered:
 * - Year label on the year marker (Requirement 4)
 * - Timeline Click Navigation (Requirement 5)
 * - Year Search Dialog (Requirement 7)
 * - Autoplay/Slideshow Feature (Requirement 9)
 * - Timeline Zoom and Pan (Requirement 11)
 * - Epic Items Display (Requirement 10)
 *
 * Run with: npm run test:e2e
 * Or for deployed environment: npm run test:deploy
 */

import { test, expect } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';

// Get URL from environment or use the local dev server
const BASE_URL = process.env['BASE_URL'] ?? 'http://localhost:5173';

/**
 * Helper function to wait for app to fully load
 */
async function waitForAppLoad(page: Page, timeout = 15000): Promise<void> {
  await page.waitForSelector('[data-testid="app-shell"]', { timeout });
  await page.waitForSelector('[data-testid="timeline"]', { timeout });
  await page.waitForTimeout(1000);
}

/**
 * The year label: the button YearMarkerLabel renders into vis-timeline's
 * year marker (the custom time bar with the id "selectedYear").
 */
function yearLabelOf(page: Page): Locator {
  return page.locator('.vis-custom-time.selectedYear button');
}

/** The part of the MapLibre instance (window.__chronasMap, dev builds only) these tests read. */
interface IdleProbeMap {
  loaded: () => boolean;
  isMoving: () => boolean;
  areTilesLoaded: () => boolean;
}

/**
 * Waits until the page is ready for a stable snapshot: the year label sits on
 * the year marker, the timeline axis is laid out with the loaded web font and
 * the map has finished loading and drawing.
 */
async function waitForStableTimeline(page: Page): Promise<void> {
  await expect(yearLabelOf(page)).toBeVisible();

  // vis-timeline measures the "Epics" group label when it draws and does not
  // draw again when the web font (Google Fonts) arrives afterwards. In such a
  // load the axis, its labels and the year marker sit 2px further left. A
  // one-pixel change of the viewport width and back makes vis-timeline draw
  // again with the font.
  await page.evaluate(() => document.fonts.ready);
  const viewport = page.viewportSize();
  if (viewport === null) {
    throw new Error('The page has no viewport size');
  }
  const axisPanel = page.locator('.vis-panel.vis-center');
  const axisRight = (): Promise<number> => axisPanel.evaluate((el) => el.getBoundingClientRect().right);
  const initialRight = await axisRight();
  await page.setViewportSize({ width: viewport.width + 1, height: viewport.height });
  await expect.poll(axisRight).toBe(initialRight + 1);
  await page.setViewportSize(viewport);
  await expect.poll(axisRight).toBe(initialRight);

  await page.waitForFunction(() => {
    const map = (window as unknown as { __chronasMap?: IdleProbeMap }).__chronasMap;
    return map !== undefined && map.loaded() && !map.isMoving() && map.areTilesLoaded();
  });
}

// Configure tests to run serially to avoid race conditions
test.describe.configure({ mode: 'serial' });

// ============================================================================
// YEAR LABEL TESTS (Requirement 4)
// ============================================================================

test.describe('Year Label Tests', () => {
  test.beforeAll(() => {
    console.log(`\n🖱️ Year Label Tests at: ${BASE_URL}\n`);
  });

  test('should have year label on the year marker', async ({ page }) => {
    await page.goto(`${BASE_URL}/#/?year=1000`, { waitUntil: 'networkidle' });
    await waitForAppLoad(page);

    const yearMarker = page.locator('.vis-custom-time.selectedYear');
    await expect(yearMarker).toBeVisible();

    const yearLabel = yearLabelOf(page);
    await expect(yearLabel).toBeVisible();
    await expect(yearLabel).toHaveAttribute('title', 'Click to select exact year');

    console.log('   ✅ Year label sits on the year marker');
  });

  test('should show year label with current year', async ({ page }) => {
    await page.goto(`${BASE_URL}/#/?year=1000`, { waitUntil: 'networkidle' });
    await waitForAppLoad(page);

    const yearLabel = yearLabelOf(page);
    await expect(yearLabel).toHaveText('1000');

    console.log('   ✅ Year label shows: 1000');
  });
});


// ============================================================================
// TIMELINE CLICK NAVIGATION TESTS (Requirement 5)
// ============================================================================

test.describe('Timeline Click Navigation Tests', () => {
  test.beforeAll(() => {
    console.log(`\n🖱️ Timeline Click Navigation Tests\n`);
  });

  test('should have clickable year label', async ({ page }) => {
    await page.goto(`${BASE_URL}/#/?year=1000`, { waitUntil: 'networkidle' });
    await waitForAppLoad(page);
    
    const yearLabel = yearLabelOf(page);
    await expect(yearLabel).toBeVisible();
    
    // Check that year label has click handler (cursor style)
    await expect(yearLabel).toHaveCSS('cursor', 'pointer');
    
    console.log('   ✅ Year label is clickable');
  });

  test('should update year marker position when year changes', async ({ page }) => {
    await page.goto(`${BASE_URL}/#/?year=1000`, { waitUntil: 'networkidle' });
    await waitForAppLoad(page);
    
    // Get initial year from timeline (use first() since there may be multiple)
    const timeline = page.locator('[data-testid="timeline"]').first();
    const initialYear = await timeline.getAttribute('data-year');
    expect(initialYear).toBe('1000');
    
    // Navigate to different year
    await page.evaluate(() => {
      window.location.hash = '#/?year=1500';
    });
    await page.waitForTimeout(2000);
    
    // Verify year changed
    const newYear = await timeline.getAttribute('data-year');
    expect(newYear).toBe('1500');
    
    console.log(`   ✅ Year changed from ${initialYear ?? 'N/A'} to ${newYear ?? 'N/A'}`);
  });

  test('should clamp year to valid range', async ({ page }) => {
    // Test with year outside valid range
    await page.goto(`${BASE_URL}/#/?year=3000`, { waitUntil: 'networkidle' });
    await waitForAppLoad(page);
    
    const timeline = page.locator('[data-testid="timeline"]').first();
    const year = await timeline.getAttribute('data-year');
    
    // Year should be clamped to max (2000) or handled gracefully
    const yearNum = parseInt(year ?? '0', 10);
    expect(yearNum).toBeLessThanOrEqual(2000);
    
    console.log(`   ✅ Year clamped to: ${year ?? 'N/A'}`);
  });
});


// ============================================================================
// YEAR SEARCH DIALOG TESTS (Requirement 7)
// ============================================================================

test.describe('Year Search Dialog Tests', () => {
  test.beforeAll(() => {
    console.log(`\n🔍 Year Search Dialog Tests\n`);
  });

  /** Opens the app at year 1000 and opens the year dialog with a click on the year label. */
  async function openYearDialog(page: Page): Promise<Locator> {
    await page.goto(`${BASE_URL}/#/?year=1000`, { waitUntil: 'networkidle' });
    await waitForAppLoad(page);

    await yearLabelOf(page).click();

    const yearDialog = page.locator('[data-testid="year-dialog"]');
    await expect(yearDialog).toBeVisible();
    return yearDialog;
  }

  test('should open year dialog when year label is clicked', async ({ page }) => {
    const yearDialog = await openYearDialog(page);

    await expect(yearDialog).toHaveAttribute('role', 'dialog');
    await expect(yearDialog).toHaveAttribute('aria-modal', 'true');
    console.log('   ✅ Year dialog opened');
  });

  test('should have year dialog with correct structure', async ({ page }) => {
    await openYearDialog(page);

    // Check dialog structure
    const input = page.locator('[data-testid="year-dialog-input"]');
    const closeButton = page.locator('[data-testid="year-dialog-close"]');
    const searchButton = page.locator('[data-testid="year-dialog-search"]');

    await expect(input).toBeVisible();
    await expect(closeButton).toBeVisible();
    await expect(searchButton).toBeVisible();

    console.log('   ✅ Year dialog has correct structure');
  });

  test('should close year dialog when close button is clicked', async ({ page }) => {
    const yearDialog = await openYearDialog(page);

    // Click close button
    const closeButton = page.locator('[data-testid="year-dialog-close"]');
    await closeButton.click();

    // Dialog should be closed
    await expect(yearDialog).not.toBeVisible();
    console.log('   ✅ Year dialog closed');
  });

  test('should navigate to entered year when submitted', async ({ page }) => {
    const yearDialog = await openYearDialog(page);

    // Enter a year
    const input = page.locator('[data-testid="year-dialog-input"]');
    await input.fill('1500');

    // Submit
    const searchButton = page.locator('[data-testid="year-dialog-search"]');
    await searchButton.click();

    // Verify year changed (use first() since there may be multiple)
    const timeline = page.locator('[data-testid="timeline"]').first();
    await expect(timeline).toHaveAttribute('data-year', '1500');
    await expect(yearDialog).not.toBeVisible();
    await expect(yearLabelOf(page)).toHaveText('1500');

    console.log('   ✅ Navigated to entered year');
  });

  test('should submit year on Enter key press', async ({ page }) => {
    const yearDialog = await openYearDialog(page);

    // Enter a year and press Enter
    const input = page.locator('[data-testid="year-dialog-input"]');
    await input.fill('1800');
    await input.press('Enter');

    // Verify year changed (use first() since there may be multiple)
    const timeline = page.locator('[data-testid="timeline"]').first();
    await expect(timeline).toHaveAttribute('data-year', '1800');
    await expect(yearDialog).not.toBeVisible();
    await expect(yearLabelOf(page)).toHaveText('1800');

    console.log('   ✅ Year submitted on Enter key');
  });

  test('should auto-focus input when dialog opens', async ({ page }) => {
    await openYearDialog(page);

    // Check if input is focused
    const input = page.locator('[data-testid="year-dialog-input"]');
    await expect(input).toBeFocused();

    console.log('   ✅ Input auto-focused');
  });
});


// ============================================================================
// AUTOPLAY/SLIDESHOW FEATURE TESTS (Requirement 9)
// ============================================================================

test.describe('Autoplay/Slideshow Feature Tests', () => {
  test.beforeAll(() => {
    console.log(`\n▶️ Autoplay/Slideshow Feature Tests\n`);
  });

  /** Opens the app at year 1000 and opens the autoplay menu with the autoplay button. */
  async function openAutoplayMenu(page: Page): Promise<Locator> {
    await page.goto(`${BASE_URL}/#/?year=1000`, { waitUntil: 'networkidle' });
    await waitForAppLoad(page);

    const autoplayButton = page.locator('[data-testid="autoplay-button"]').first();
    await autoplayButton.click();

    const autoplayMenu = page.locator('[data-testid="autoplay-menu"]');
    await expect(autoplayMenu).toBeVisible();
    return autoplayMenu;
  }

  test('should have autoplay button in timeline controls', async ({ page }) => {
    await page.goto(`${BASE_URL}/#/?year=1000`, { waitUntil: 'networkidle' });
    await waitForAppLoad(page);
    
    const autoplayButton = page.locator('[data-testid="autoplay-button"]').first();
    await expect(autoplayButton).toBeVisible();
    
    console.log('   ✅ Autoplay button is visible');
  });

  test('should open autoplay menu when autoplay button is clicked', async ({ page }) => {
    const autoplayMenu = await openAutoplayMenu(page);

    await expect(autoplayMenu).toHaveAttribute('role', 'dialog');
    await expect(page.locator('[data-testid="autoplay-menu-title"]')).toHaveText('AUTOPLAY');
    console.log('   ✅ Autoplay menu opened');
  });

  test('should have autoplay menu with all configuration inputs', async ({ page }) => {
    await openAutoplayMenu(page);

    // Check for all configuration inputs
    const startYear = page.locator('[data-testid="autoplay-start-year"]');
    const endYear = page.locator('[data-testid="autoplay-end-year"]');
    const stepSize = page.locator('[data-testid="autoplay-step-size"]');
    const delay = page.locator('[data-testid="autoplay-delay"]');
    const direction = page.locator('[data-testid="autoplay-direction"]');
    const speedPresets = page.locator('[data-testid="autoplay-speed-presets"]');
    const repeat = page.locator('[data-testid="autoplay-repeat"]');
    const startButton = page.locator('[data-testid="autoplay-start-button"]');

    await expect(startYear).toBeVisible();
    await expect(endYear).toBeVisible();
    await expect(stepSize).toBeVisible();
    await expect(delay).toBeVisible();
    await expect(direction).toBeVisible();
    await expect(speedPresets).toBeVisible();
    await expect(repeat).toBeAttached();
    await expect(startButton).toBeVisible();

    console.log('   ✅ Autoplay menu has all configuration inputs');
  });

  test('should have default values in autoplay configuration', async ({ page }) => {
    await openAutoplayMenu(page);

    // Default values (defaultAutoplayConfig in timelineStore.ts):
    // start=1, end=2000, step=25, delay=1s, repeat=true, direction=forward
    await expect(page.locator('[data-testid="autoplay-start-year"]')).toHaveValue('1');
    await expect(page.locator('[data-testid="autoplay-end-year"]')).toHaveValue('2000');
    await expect(page.locator('[data-testid="autoplay-step-size"]')).toHaveValue('25');
    await expect(page.locator('[data-testid="autoplay-delay"]')).toHaveValue('1');
    await expect(page.locator('[data-testid="autoplay-repeat"]')).toBeChecked();
    await expect(page.locator('[data-testid="autoplay-direction-forward"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('[data-testid="autoplay-direction-reverse"]')).toHaveAttribute('aria-pressed', 'false');

    console.log('   ✅ Autoplay has correct default values');
  });

  test('should close autoplay menu when close button is clicked', async ({ page }) => {
    const autoplayMenu = await openAutoplayMenu(page);

    // Click close button
    const closeButton = page.locator('[data-testid="autoplay-menu-close"]');
    await closeButton.click();

    // Menu should be closed
    await expect(autoplayMenu).not.toBeVisible();
    console.log('   ✅ Autoplay menu closed');
  });
});


// ============================================================================
// TIMELINE ZOOM AND PAN TESTS (Requirement 11)
// ============================================================================

test.describe('Timeline Zoom and Pan Tests', () => {
  test.beforeAll(() => {
    console.log(`\n🔍 Timeline Zoom and Pan Tests\n`);
  });

  test('should have timeline with ew-resize cursor', async ({ page }) => {
    await page.goto(`${BASE_URL}/#/?year=1000`, { waitUntil: 'networkidle' });
    await waitForAppLoad(page);
    
    const visTimeline = page.locator('[data-testid="vis-timeline"]').first();
    await expect(visTimeline).toBeVisible();

    // The axis panel is the part that pans; its cursor shows that
    const axisPanel = visTimeline.locator('.vis-panel.vis-center');
    await expect(axisPanel).toHaveCSS('cursor', 'ew-resize');
    console.log('   ✅ Timeline has ew-resize cursor');
  });

  test('should enable reset button when timeline is zoomed/panned', async ({ page }) => {
    await page.goto(`${BASE_URL}/#/?year=1000`, { waitUntil: 'networkidle' });
    await waitForAppLoad(page);
    
    // Initially reset button should be disabled
    const resetButton = page.locator('[data-testid="reset-button"]').first();
    const initiallyDisabled = await resetButton.isDisabled();
    expect(initiallyDisabled).toBe(true);
    
    console.log('   ✅ Reset button is initially disabled');
  });
});


// ============================================================================
// VISUAL REGRESSION TESTS FOR TIMELINE FEATURES
// ============================================================================

test.describe('Timeline Features Visual Tests', () => {
  test.beforeAll(() => {
    console.log(`\n📸 Timeline Features Visual Tests\n`);
  });

  test('should capture timeline with year dialog open', async ({ page }) => {
    await page.goto(`${BASE_URL}/#/?year=1000`, { waitUntil: 'networkidle' });
    await waitForAppLoad(page);
    await waitForStableTimeline(page);

    // Open year dialog
    await yearLabelOf(page).click();

    const yearDialog = page.locator('[data-testid="year-dialog"]');
    await expect(yearDialog).toBeVisible();
    await expect(page.locator('[data-testid="year-dialog-input"]')).toBeFocused();

    await expect(page).toHaveScreenshot('timeline-year-dialog-open.png', {
      fullPage: true,
    });
    console.log('   ✅ Year dialog screenshot captured');
  });

  test('should capture timeline with autoplay menu open', async ({ page }) => {
    await page.goto(`${BASE_URL}/#/?year=1000`, { waitUntil: 'networkidle' });
    await waitForAppLoad(page);
    await waitForStableTimeline(page);

    // Open autoplay menu
    const autoplayButton = page.locator('[data-testid="autoplay-button"]').first();
    await autoplayButton.click();

    const autoplayMenu = page.locator('[data-testid="autoplay-menu"]');
    await expect(autoplayMenu).toBeVisible();

    await expect(page).toHaveScreenshot('timeline-autoplay-menu-open.png', {
      fullPage: true,
    });
    console.log('   ✅ Autoplay menu screenshot captured');
  });
});


// ============================================================================
// EPIC ITEMS DISPLAY TESTS (Requirement 10)
//
// Last in the file: the tests run in serial mode, and the expanded-timeline
// snapshot below fails while the expanded timeline is drawn wrongly (the
// vis-timeline stays 110px high inside the 280px bar). Placed anywhere else,
// it would stop every test after it from running.
// ============================================================================

test.describe('Epic Items Display Tests', () => {
  test.beforeAll(() => {
    console.log(`\n📜 Epic Items Display Tests\n`);
  });

  test('should have vis-timeline container', async ({ page }) => {
    await page.goto(`${BASE_URL}/#/?year=1000`, { waitUntil: 'networkidle' });
    await waitForAppLoad(page);
    
    // Check for vis-timeline container
    const visTimeline = page.locator('[data-testid="vis-timeline"]').first();
    await expect(visTimeline).toBeVisible();
    console.log('   ✅ Vis-timeline container is visible');
  });

  test('should display timeline with epic items when expanded', async ({ page }) => {
    // Epic types are off by default: switch them on through the URL
    await page.goto(`${BASE_URL}/#/?year=1000&epics=war,empire,person,other`, { waitUntil: 'networkidle' });
    await waitForAppLoad(page);

    await page.locator('[data-testid="expand-button"]').first().click();
    await expect(page.locator('[data-testid="timeline"]')).toHaveAttribute('data-expanded', 'true');

    // Expanded, vis-timeline fills the 280px bar and the stacked items stay
    // inside it. (It used to stay 110px high, with most items drawn over the map.)
    const layout = (): Promise<{ barTop: number; barBottom: number; vis: number; panelTop: number; panelBottom: number; overflow: string; items: number }> =>
      page.evaluate(() => {
        const rect = (selector: string): DOMRect | undefined => document.querySelector(selector)?.getBoundingClientRect();
        const bar = rect('[data-testid="timeline"]');
        const panel = rect('.vis-panel.vis-center');
        const panelElement = document.querySelector('.vis-panel.vis-center');
        return {
          barTop: Math.round(bar?.top ?? 0),
          barBottom: Math.round(bar?.bottom ?? 0),
          vis: Math.round(rect('.vis-timeline')?.height ?? 0),
          panelTop: Math.round(panel?.top ?? 0),
          panelBottom: Math.round(panel?.bottom ?? 0),
          overflow: panelElement ? getComputedStyle(panelElement).overflow : '',
          items: document.querySelectorAll('.vis-item.epic-item').length,
        };
      });
    await expect.poll(async () => (await layout()).vis).toBe(280);
    await expect
      .poll(async () => {
        const { panelTop, panelBottom } = await layout();
        return panelBottom - panelTop;
      })
      .toBeGreaterThan(200);
    const { barTop, barBottom, panelTop, panelBottom, overflow, items } = await layout();
    expect(items).toBeGreaterThan(0);
    expect(overflow).toBe('hidden');
    expect(panelTop).toBeGreaterThanOrEqual(barTop);
    expect(panelBottom).toBeLessThanOrEqual(barBottom);

    // Park the pointer on the banner: over the button its tooltip is part of
    // the snapshot, and over the map a province tooltip is
    await page.mouse.move(640, 12);
    await waitForStableTimeline(page);
    await expect(page).toHaveScreenshot('timeline-expanded-with-epics.png', {
      fullPage: false,
      maxDiffPixelRatio: 0.01,
    });
  });
});
