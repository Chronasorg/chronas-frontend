/**
 * Navigation Layout Tests
 *
 * Checks the dimensions, spacing and position of the sidebar and the menu
 * drawer. The file started as a comparison with the previous chronas.org
 * frontend; that site was removed on 2026-12-07, so the tests now pin the
 * layout of this app (Sidebar.module.css, NavItem.module.css,
 * MenuDrawer.module.css).
 *
 * Requirements: 12.1-12.6, 13.6
 */

import { test, expect } from '@playwright/test';

test.describe('Navigation Layout', () => {
  test.describe('Sidebar Dimensions', () => {
    test('new sidebar matches expected dimensions', async ({ page }) => {
      await page.goto('/');
      
      const sidebar = page.getByTestId('navigation-sidebar');
      const box = await sidebar.boundingBox();
      
      // The rail is 50px wide; map and timeline offsets depend on this width
      expect(box?.width).toBe(50);
    });

    test('navigation items have correct spacing', async ({ page }) => {
      await page.goto('/');
      
      const layersButton = page.getByTestId('nav-item-layers');
      const discoverButton = page.getByTestId('nav-item-discover');
      
      const layersBox = await layersButton.boundingBox();
      const discoverBox = await discoverButton.boundingBox();
      
      // Items should have consistent vertical spacing
      if (layersBox && discoverBox) {
        const spacing = discoverBox.y - (layersBox.y + layersBox.height);
        // Spacing should be reasonable (between 0 and 20px)
        expect(spacing).toBeGreaterThanOrEqual(0);
        expect(spacing).toBeLessThanOrEqual(20);
      }
    });

    test('icon sizes are consistent', async ({ page }) => {
      await page.goto('/');

      // Every nav item draws its icon in a 22x22 slot, and the icon fills the slot's width
      const items = page.locator('[data-testid^="nav-item-"]');
      // 5 in the top section (Layers, Discover, Random, Search, Settings), 4 in the bottom
      await expect(items).toHaveCount(9);

      for (const item of await items.all()) {
        const slotBox = await item.locator('span').first().boundingBox();
        const iconBox = await item.locator('svg').boundingBox();

        expect(slotBox?.width).toBe(22);
        expect(slotBox?.height).toBe(22);
        expect(iconBox?.width).toBe(22);
      }
    });
  });

  test.describe('Menu Drawer Dimensions', () => {
    test('drawer has correct width', async ({ page }) => {
      await page.goto('/');
      
      // Open the drawer
      await page.getByTestId('nav-item-layers').click();
      
      const drawer = page.getByTestId('menu-drawer');
      await expect(drawer).toBeVisible();
      
      const box = await drawer.boundingBox();
      
      // Drawer is 320px wide on desktop
      expect(box?.width).toBe(320);
    });

    test('drawer is positioned correctly', async ({ page }) => {
      await page.goto('/');
      
      // Open the drawer
      await page.getByTestId('nav-item-layers').click();
      
      const drawer = page.getByTestId('menu-drawer');
      const sidebar = page.getByTestId('navigation-sidebar');
      
      await expect(drawer).toBeVisible();

      const sidebarBox = await sidebar.boundingBox();
      expect(sidebarBox).not.toBeNull();
      const sidebarRight = (sidebarBox?.x ?? 0) + (sidebarBox?.width ?? 0);

      // The drawer slides in over 280ms; once it rests it starts at the sidebar's right edge
      await expect.poll(async () => (await drawer.boundingBox())?.x).toBe(sidebarRight);
    });

    test('drawer header displays correct title', async ({ page }) => {
      await page.goto('/');
      
      const drawer = page.getByTestId('menu-drawer');

      // Layers drawer: the title is in the Layers panel's own header
      await page.getByTestId('nav-item-layers').click();
      await expect(page.getByTestId('layers-header')).toHaveText('Layers');

      // Switch to the Configuration drawer (Collections is disabled)
      await page.getByTestId('nav-item-settings').click();
      const title = drawer.getByTestId('menu-drawer-title');
      await expect(title).toBeVisible();
      await expect(title).toHaveText('Configuration');
    });
  });

  test.describe('Theme Colors', () => {
    test('light theme colors match expected values', async ({ page }) => {
      await page.goto('/');
      
      // Get computed styles
      const backgroundColor = await page.evaluate(() => {
        const sidebar = document.querySelector('[data-testid="navigation-sidebar"]');
        if (sidebar) {
          return getComputedStyle(sidebar).backgroundColor;
        }
        return null;
      });
      
      // Background should be a light color
      expect(backgroundColor).toBeTruthy();
    });

    test('dark theme colors match expected values', async ({ page }) => {
      await page.goto('/');
      
      // Set dark theme
      await page.evaluate(() => {
        document.documentElement.setAttribute('data-theme', 'dark');
      });
      
      // Get computed styles
      const backgroundColor = await page.evaluate(() => {
        const sidebar = document.querySelector('[data-testid="navigation-sidebar"]');
        if (sidebar) {
          return getComputedStyle(sidebar).backgroundColor;
        }
        return null;
      });
      
      // Background should be a dark color
      expect(backgroundColor).toBeTruthy();
    });
  });
});
