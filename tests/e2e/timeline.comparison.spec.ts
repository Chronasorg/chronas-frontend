/**
 * Timeline Layout Tests
 *
 * Pins the timeline's measurements and colours: heights, the year marker,
 * the year label and the positions of the control buttons.
 *
 * The file began as a comparison with the previous chronas.org frontend. That
 * frontend was removed on 2026-12-07, so the tests now assert the values this
 * app defines (Timeline.tsx, TimelineControls.module.css,
 * VisTimelineWrapper.module.css, YearMarkerLabel.module.css).
 *
 * Requirements: 17.1, 17.2, 17.3, 17.4, 17.5, 17.6
 */

import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';

const LOCAL_URL = '/';

// Acceptable per-pixel colour difference (5%)
const PIXEL_THRESHOLD = 0.05;

// TIMELINE_HEIGHT_COLLAPSED / TIMELINE_HEIGHT_EXPANDED in Timeline.tsx
const COLLAPSED_HEIGHT = 110;
const EXPANDED_HEIGHT = 280;

/** The part of the MapLibre instance (window.__chronasMap, dev builds only) these tests read. */
interface IdleProbeMap {
  loaded: () => boolean;
  isMoving: () => boolean;
  areTilesLoaded: () => boolean;
}

/**
 * Waits until the page is ready for a stable snapshot: the year label sits on
 * the year marker, the timeline axis is laid out with the loaded web font and
 * the map behind the translucent timeline has finished loading and drawing.
 */
async function waitForStableTimeline(page: Page): Promise<void> {
  await expect(page.locator('.vis-custom-time.selectedYear button')).toBeVisible();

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

test.describe('Timeline Layout', () => {
  test.describe('Visual Parity', () => {
    test('should capture local timeline for comparison', async ({ page }) => {
      // networkidle: the areas, markers and metadata responses have arrived
      await page.goto(LOCAL_URL, { waitUntil: 'networkidle' });
      await page.waitForSelector('[data-testid="timeline"]');
      await waitForStableTimeline(page);

      const timeline = page.locator('[data-testid="timeline"]');
      await expect(timeline).toHaveScreenshot('local-timeline.png', {
        threshold: PIXEL_THRESHOLD,
      });
    });
  });

  test.describe('Year Marker Position', () => {
    test('should verify year marker color is #FF7F6E', async ({ page }) => {
      await page.goto(LOCAL_URL);
      await page.waitForSelector('[data-testid="timeline"]');

      // The year marker is vis-timeline's custom time bar with the id "selectedYear"
      const yearMarker = page.locator('.vis-custom-time.selectedYear');
      await expect(yearMarker).toBeVisible();
      await expect(yearMarker).toHaveCSS('background-color', 'rgb(255, 127, 110)');
    });
  });

  test.describe('Control Button Positions', () => {
    test('should verify control buttons are positioned at left: 64px', async ({ page }) => {
      await page.goto(LOCAL_URL);
      await page.waitForSelector('[data-testid="timeline-controls"]');

      const controls = page.locator('[data-testid="timeline-controls"]');
      const boundingBox = await controls.boundingBox();

      // 50px sidebar + 14px gap (controlsLeft in Timeline.tsx)
      expect(boundingBox?.x).toBe(64);
    });

    test('should verify control buttons are stacked vertically', async ({ page }) => {
      await page.goto(LOCAL_URL);
      await page.waitForSelector('[data-testid="timeline-controls"]');

      const boxOf = async (testId: string): Promise<{ x: number; y: number; width: number; height: number }> => {
        const box = await page.locator(`[data-testid="${testId}"]`).boundingBox();
        if (box === null) {
          throw new Error(`${testId} has no bounding box`);
        }
        return box;
      };

      // The controls are a column-reverse flex box: the first button in the
      // DOM (expand) is at the bottom edge of the viewport and each next one
      // sits 48px higher.
      const expandBox = await boxOf('expand-button');
      expect(expandBox.y + expandBox.height).toBe(page.viewportSize()?.height);

      const bottomToTop = ['expand-button', 'reset-button', 'search-button', 'autoplay-button'];
      for (const [index, testId] of bottomToTop.entries()) {
        const box = await boxOf(testId);
        expect(box.width, `${testId} width`).toBe(48);
        expect(box.height, `${testId} height`).toBe(48);
        expect(box.x, `${testId} x`).toBe(expandBox.x);
        expect(box.y, `${testId} y`).toBe(expandBox.y - index * 48);
      }
    });
  });

  test.describe('Timeline Heights', () => {
    test('should verify collapsed height is 110px', async ({ page }) => {
      await page.goto(LOCAL_URL);
      await page.waitForSelector('[data-testid="timeline"]');

      const timeline = page.locator('[data-testid="timeline"]');
      const boundingBox = await timeline.boundingBox();

      expect(boundingBox?.height).toBe(COLLAPSED_HEIGHT);
    });

    test('should verify expanded height is 280px', async ({ page }) => {
      await page.goto(LOCAL_URL);
      await page.waitForSelector('[data-testid="timeline"]');

      // Expand the timeline using JavaScript click
      await page.locator('[data-testid="expand-button"]').evaluate((btn) => (btn as HTMLButtonElement).click());
      await page.waitForTimeout(600); // Wait for animation

      const timeline = page.locator('[data-testid="timeline"]');
      const boundingBox = await timeline.boundingBox();

      expect(boundingBox?.height).toBe(EXPANDED_HEIGHT);
    });
  });

  test.describe('Year Label Styling', () => {
    test('should verify year label font size is 16px', async ({ page }) => {
      await page.goto(LOCAL_URL);
      await page.waitForSelector('[data-testid="timeline"]');

      // The year label is the button YearMarkerLabel renders into the year marker
      const yearLabel = page.locator('.vis-custom-time.selectedYear button');
      await expect(yearLabel).toBeVisible();

      const year = await page.locator('[data-testid="timeline"]').getAttribute('data-year');
      await expect(yearLabel).toHaveText(year ?? '');
      await expect(yearLabel).toHaveCSS('font-size', '16px');
      await expect(yearLabel).toHaveCSS('font-weight', '600');
    });
  });

  test.describe('Timeline Interactions', () => {
    test('should verify expand/collapse changes the timeline height', async ({ page }) => {
      await page.goto(LOCAL_URL);
      await page.waitForSelector('[data-testid="timeline"]');

      const timeline = page.locator('[data-testid="timeline"]');
      const expandButton = page.locator('[data-testid="expand-button"]');

      // Initial state: collapsed
      let height = await timeline.evaluate((el) => (el as HTMLElement).offsetHeight);
      expect(height).toBe(COLLAPSED_HEIGHT);

      // Click to expand using JavaScript
      await expandButton.evaluate((btn) => (btn as HTMLButtonElement).click());
      await page.waitForTimeout(600);

      // Expanded state
      height = await timeline.evaluate((el) => (el as HTMLElement).offsetHeight);
      expect(height).toBe(EXPANDED_HEIGHT);

      // Click to collapse
      await expandButton.evaluate((btn) => (btn as HTMLButtonElement).click());
      await page.waitForTimeout(600);

      // Back to collapsed
      height = await timeline.evaluate((el) => (el as HTMLElement).offsetHeight);
      expect(height).toBe(COLLAPSED_HEIGHT);
    });
  });
});
