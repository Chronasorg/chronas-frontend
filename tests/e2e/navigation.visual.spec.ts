/**
 * Navigation Visual Regression Tests
 *
 * Visual snapshot tests for sidebar and drawer components across themes and states.
 *
 * Requirements: 13.1-13.5
 */

import { test, expect, type Locator, type Page } from '@playwright/test';

type Theme = 'light' | 'dark' | 'luther';

/** The part of the MapLibre instance these tests read. */
interface TestMap {
  loaded: () => boolean;
  isMoving: () => boolean;
}

type MapWindow = Window & { __chronasMap?: TestMap };

/**
 * Chromium draws the drawer's web-font text (Inter, Cinzel) in one of two
 * ways, chosen once per page load: the layout is identical, but the glyph
 * edges are anti-aliased slightly differently (roughly 1 load in 10 here;
 * not tied to font loading, the map or the slide-in transition). Between the
 * two, 57 to 79 of the drawer's 230,400 pixels are beyond the comparison
 * threshold, so drawer screenshots may differ by 0.1% (230 pixels).
 * The sidebar and the nav items have no text and are compared exactly.
 */
const DRAWER_TEXT_TOLERANCE = { maxDiffPixelRatio: 0.001 };

/**
 * Opens the app, waits until the map has finished loading and dismisses the
 * announcement banner.
 *
 * - While MapLibre loads the map the page answers slowly, so the tests start
 *   clicking only once it is idle (`window.__chronasMap` is installed by
 *   MapView in dev and test builds).
 * - The banner is fixed over the top 30px of the whole page, so it would
 *   cover the top of the sidebar and of the drawer in their screenshots.
 */
async function openApp(page: Page): Promise<void> {
  await page.goto('/');
  await page.waitForFunction(
    () => {
      const map = (window as unknown as MapWindow).__chronasMap;
      return map !== undefined && map.loaded() && !map.isMoving();
    },
    undefined,
    { timeout: 30_000, polling: 250 }
  );

  await page.getByRole('button', { name: 'Dismiss banner' }).click();
  await expect(page.getByRole('banner')).toBeHidden();
}

/**
 * Selects a theme the way a visitor does: Configuration panel -> theme button.
 * Setting `data-theme` on <html> by hand is not enough, the logo and the
 * sidebar take the theme from the UI store.
 */
async function selectTheme(page: Page, theme: Theme): Promise<void> {
  await page.getByTestId('nav-item-settings').click();
  await page.getByTestId(`theme-btn-${theme}`).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
  await expect(page.getByTestId('navigation-sidebar')).toHaveAttribute('data-theme', theme);

  await page.getByTestId('menu-drawer-close').click();
  await expect(page.getByTestId('menu-drawer')).toBeHidden();
}

/**
 * The timeline and its floating controls are drawn over the lower part of the
 * open drawer and change with the loaded data, so they are masked in drawer
 * screenshots.
 */
function drawerOverlays(page: Page): Locator[] {
  return [page.getByTestId('timeline'), page.getByTestId('timeline-controls')];
}

test.describe('Navigation Visual Regression', () => {
  test.describe('Sidebar Snapshots', () => {
    test.describe('Light Theme', () => {
      test('sidebar - light theme', async ({ page }) => {
        await openApp(page);

        const sidebar = page.getByTestId('navigation-sidebar');
        await expect(sidebar).toHaveAttribute('data-theme', 'light');
        await expect(sidebar).toHaveScreenshot('sidebar-light.png');
      });
    });

    test.describe('Dark Theme', () => {
      test('sidebar - dark theme', async ({ page }) => {
        await openApp(page);
        await selectTheme(page, 'dark');

        const sidebar = page.getByTestId('navigation-sidebar');
        await expect(sidebar).toHaveScreenshot('sidebar-dark.png');
      });
    });

    test.describe('Luther Theme', () => {
      test('sidebar - luther theme', async ({ page }) => {
        await openApp(page);
        await selectTheme(page, 'luther');

        const sidebar = page.getByTestId('navigation-sidebar');
        await expect(sidebar).toHaveScreenshot('sidebar-luther.png');
      });
    });
  });

  test.describe('Menu Drawer Snapshots', () => {
    test('drawer - layers content, light theme', async ({ page }) => {
      await openApp(page);

      // Open layers drawer
      await page.getByTestId('nav-item-layers').click();

      const drawer = page.getByTestId('menu-drawer');
      await expect(drawer).toBeVisible();
      await page.mouse.move(0, 0);
      await expect(drawer).toHaveScreenshot('drawer-layers-light.png', {
        mask: drawerOverlays(page),
        ...DRAWER_TEXT_TOLERANCE,
      });
    });

    test('drawer - configuration content, light theme', async ({ page }) => {
      await openApp(page);

      // Open configuration drawer
      await page.getByTestId('nav-item-settings').click();

      const drawer = page.getByTestId('menu-drawer');
      await expect(drawer).toBeVisible();
      await expect(page.getByTestId('settings-content')).toBeVisible();

      // The default detail level is detected from the machine's hardware
      // (detailLevelUtils.ts), so choose one to get the same panel everywhere
      await page.getByTestId('detail-level-btn-medium').click();
      await expect(page.getByTestId('detail-level-btn-medium')).toHaveAttribute('aria-pressed', 'true');
      // Move the pointer off the button so it is not drawn in its hover state
      await page.getByTestId('menu-drawer-title').hover();

      await expect(drawer).toHaveScreenshot('drawer-configuration-light.png', {
        mask: drawerOverlays(page),
        ...DRAWER_TEXT_TOLERANCE,
      });
    });

    test('drawer - layers content, dark theme', async ({ page }) => {
      await openApp(page);
      await selectTheme(page, 'dark');

      // Open layers drawer
      await page.getByTestId('nav-item-layers').click();

      const drawer = page.getByTestId('menu-drawer');
      await expect(drawer).toBeVisible();
      await expect(drawer).toHaveScreenshot('drawer-layers-dark.png', {
        mask: drawerOverlays(page),
        ...DRAWER_TEXT_TOLERANCE,
      });
    });
  });

  test.describe('Viewport Snapshots', () => {
    test.describe('Mobile viewport', () => {
      test.use({ viewport: { width: 375, height: 667 } });

      test('sidebar - mobile viewport', async ({ page }) => {
        await openApp(page);

        const sidebar = page.getByTestId('navigation-sidebar');
        await expect(sidebar).toHaveScreenshot('sidebar-mobile.png');
      });
    });

    test.describe('Desktop viewport', () => {
      test.use({ viewport: { width: 1280, height: 720 } });

      test('sidebar - desktop viewport', async ({ page }) => {
        await openApp(page);

        const sidebar = page.getByTestId('navigation-sidebar');
        await expect(sidebar).toHaveScreenshot('sidebar-desktop.png');
      });
    });
  });

  test.describe('Interaction State Snapshots', () => {
    test('nav item - hover state', async ({ page }) => {
      await openApp(page);

      const layersButton = page.getByTestId('nav-item-layers');
      await layersButton.hover();

      await expect(layersButton).toHaveScreenshot('nav-item-hover.png');
    });

    test('nav item - active state (drawer open)', async ({ page }) => {
      await openApp(page);

      // Open layers drawer to make the button active
      await page.getByTestId('nav-item-layers').click();
      await expect(page.getByTestId('menu-drawer')).toBeVisible();

      // Move the pointer off the button so the snapshot shows the active state, not active + hover
      await page.getByTestId('layers-header').hover();

      const layersButton = page.getByTestId('nav-item-layers');
      await expect(layersButton).toHaveScreenshot('nav-item-active.png');
    });
  });
});
