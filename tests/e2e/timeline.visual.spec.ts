/**
 * Timeline Visual Regression Tests
 *
 * Visual snapshot tests for the timeline component.
 * Captures snapshots in different states and themes.
 *
 * The timeline is translucent and lies over the map, so every snapshot also
 * shows the map behind it. Each test therefore waits until the map has drawn
 * the year's data and is idle before it compares.
 *
 * Requirements: 16.1, 16.2, 16.3, 16.4, 16.5
 */

import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';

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

/**
 * Expands the timeline and waits until vis-timeline has taken the expanded
 * height. It used to stay at the collapsed 110px: the axis and the year marker
 * filled only the top of the 280px bar and stacked items were drawn over the
 * map. The heights are asserted here so that cannot come back unnoticed.
 */
async function expandTimeline(page: Page): Promise<void> {
  await page.locator('[data-testid="expand-button"]').click();
  await expect(page.locator('[data-testid="timeline"]')).toHaveAttribute('data-expanded', 'true');
  const heights = (): Promise<number[]> =>
    page.evaluate(() =>
      ['[data-testid="timeline"]', '.vis-timeline'].map((selector) =>
        Math.round(document.querySelector(selector)?.getBoundingClientRect().height ?? 0)
      )
    );
  await expect.poll(heights).toEqual([280, 280]);
  // The item panel fills the bar between the century bar and the axis
  await expect
    .poll(() => page.locator('.vis-panel.vis-center').evaluate((el) => el.getBoundingClientRect().height))
    .toBeGreaterThan(200);
  // Park the pointer on the banner: over the button its tooltip is part of
  // the snapshot, and over the map a province tooltip is
  await page.mouse.move(640, 12);
  await expect(page.locator('[role="tooltip"][aria-hidden="false"]')).toHaveCount(0);
  await waitForStableTimeline(page);
}

test.describe('Timeline Visual Regression', () => {
  test.beforeEach(async ({ page }) => {
    // networkidle: the areas, markers and metadata responses have arrived
    await page.goto('/', { waitUntil: 'networkidle' });
    await page.waitForSelector('[data-testid="timeline"]');
    await waitForStableTimeline(page);
  });

  test.describe('Collapsed State', () => {
    test('should match snapshot in collapsed state', async ({ page }) => {
      const timeline = page.locator('[data-testid="timeline"]');
      await expect(timeline).toHaveScreenshot('timeline-collapsed.png');
    });

    test('should match snapshot with control buttons visible', async ({ page }) => {
      const controls = page.locator('[data-testid="timeline-controls"]');
      await expect(controls).toHaveScreenshot('timeline-controls.png');
    });
  });

  test.describe('Expanded State', () => {
    test('should match snapshot in expanded state', async ({ page }) => {
      await expandTimeline(page);

      const timeline = page.locator('[data-testid="timeline"]');
      await expect(timeline).toHaveScreenshot('timeline-expanded.png');
    });
  });

  test.describe('Theme Variations', () => {
    test('should match snapshot in light theme', async ({ page }) => {
      // Ensure light theme (default)
      await page.evaluate(() => {
        document.documentElement.removeAttribute('data-theme');
      });

      const timeline = page.locator('[data-testid="timeline"]');
      await expect(timeline).toHaveScreenshot('timeline-light-theme.png');
    });

    test('should match snapshot in dark theme', async ({ page }) => {
      // Set dark theme
      await page.evaluate(() => {
        document.documentElement.setAttribute('data-theme', 'dark');
      });
      await page.waitForTimeout(100); // Wait for theme to apply

      const timeline = page.locator('[data-testid="timeline"]');
      await expect(timeline).toHaveScreenshot('timeline-dark-theme.png');
    });

    test('should match snapshot in luther theme', async ({ page }) => {
      // Set luther theme
      await page.evaluate(() => {
        document.documentElement.setAttribute('data-theme', 'luther');
      });
      await page.waitForTimeout(100); // Wait for theme to apply

      const timeline = page.locator('[data-testid="timeline"]');
      await expect(timeline).toHaveScreenshot('timeline-luther-theme.png');
    });
  });

  test.describe('Button States', () => {
    test('should match snapshot with expand button hovered', async ({ page }) => {
      const expandButton = page.locator('[data-testid="expand-button"]');
      await expandButton.hover();
      // The icon turns to the highlight colour on :hover (450ms transition)
      await expect(expandButton.locator('svg')).toHaveCSS('color', 'rgb(173, 135, 27)');

      await expect(expandButton).toHaveScreenshot('expand-button-hover.png');
    });

    test('should match snapshot with reset button disabled', async ({ page }) => {
      const resetButton = page.locator('[data-testid="reset-button"]');
      await expect(resetButton).toBeDisabled();
      await expect(resetButton).toHaveScreenshot('reset-button-disabled.png');
    });

    test('should match snapshot with tooltip visible', async ({ page }) => {
      const expandButton = page.locator('[data-testid="expand-button"]');
      await expandButton.hover();

      const buttonWrapper = expandButton.locator('..');
      const tooltip = buttonWrapper.locator('[role="tooltip"]');
      await expect(tooltip).toBeVisible();
      await expect(tooltip).toHaveText('Expand Timeline');

      // The tooltip sits to the right of the button, outside the wrapper's box,
      // so the snapshot is clipped to the area that holds both.
      const wrapperBox = await buttonWrapper.boundingBox();
      const tooltipBox = await tooltip.boundingBox();
      if (wrapperBox === null || tooltipBox === null) {
        throw new Error('Expand button or its tooltip has no bounding box');
      }
      const top = Math.min(wrapperBox.y, tooltipBox.y);
      const bottom = Math.max(wrapperBox.y + wrapperBox.height, tooltipBox.y + tooltipBox.height);
      await expect(page).toHaveScreenshot('button-with-tooltip.png', {
        clip: {
          x: wrapperBox.x,
          y: top,
          width: tooltipBox.x + tooltipBox.width - wrapperBox.x,
          height: bottom - top,
        },
      });
    });
  });

  test.describe('Full Page Context', () => {
    test('should match full page snapshot with timeline', async ({ page }) => {
      await expect(page).toHaveScreenshot('full-page-with-timeline.png', {
        fullPage: true,
      });
    });

    test('should match full page snapshot with expanded timeline', async ({ page }) => {
      await expandTimeline(page);

      await expect(page).toHaveScreenshot('full-page-timeline-expanded.png', {
        fullPage: true,
      });
    });
  });
});
