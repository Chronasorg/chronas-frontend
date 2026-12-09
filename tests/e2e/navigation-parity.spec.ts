/**
 * Navigation Sidebar Markup E2E Tests
 *
 * These tests pin the markup and styling of the navigation sidebar: the logo,
 * the Material icons (same SVG paths the previous chronas.org frontend used),
 * their order, colours and sizes, and the sidebar's structure.
 *
 * The file started as a parity check against the previous frontend. That site
 * was removed on 2026-12-07, so nothing is compared with it any more; where the
 * left navigation was redesigned (2026-04-26), the expectations follow this app.
 *
 * Sidebar structure:
 * - Main container: flex column, padding 8px 0
 * - top section: Logo, Layers, Discover, Random, Search, Settings
 * - bottom section: Support, Collections, Play, Help (Logout removed with the login, 2026-11)
 * - Icons: viewBox 0 0 24 24, color rgb(120, 115, 106), fill currentcolor, 22px slot
 * - Logo SVG: viewBox 0 0 14930 16000, 50px
 *
 * Requirements: 1.1-1.6, 8.1-8.6, 9.1-9.4
 */

import { test, expect } from '@playwright/test';

const DEV_URL = process.env['BASE_URL'] ?? 'http://localhost:5173';

/**
 * Icon SVG paths (Material-UI icons, see src/components/navigation/navConfig.icons.tsx).
 * `logout` is the path of the icon that was removed with the login.
 */
const ICON_PATHS = {
  layers: 'M11.99 18.54l-7.37-5.73L3 14.07l9 7 9-7-1.63-1.27-7.38 5.74zM12 16l7.36-5.73L21 9l-9-7-9 7 1.63 1.27L12 16z',
  discover: 'M12 10.9c-.61 0-1.1.49-1.1 1.1s.49 1.1 1.1 1.1c.61 0 1.1-.49 1.1-1.1s-.49-1.1-1.1-1.1zM12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm2.19 12.19L6 18l3.81-8.19L18 6l-3.81 8.19z',
  random: 'M19 3H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zM7.5 18c-.83 0-1.5-.67-1.5-1.5S6.67 15 7.5 15s1.5.67 1.5 1.5S8.33 18 7.5 18zm0-9C6.67 9 6 8.33 6 7.5S6.67 6 7.5 6 9 6.67 9 7.5 8.33 9 7.5 9zm4.5 4.5c-.83 0-1.5-.67-1.5-1.5s.67-1.5 1.5-1.5 1.5.67 1.5 1.5-.67 1.5-1.5 1.5zm4.5 4.5c-.83 0-1.5-.67-1.5-1.5s.67-1.5 1.5-1.5 1.5.67 1.5 1.5-.67 1.5-1.5 1.5zm0-9c-.83 0-1.5-.67-1.5-1.5S15.67 6 16.5 6s1.5.67 1.5 1.5S17.33 9 16.5 9z',
  search: 'M15.5 14h-.79l-.28-.27C15.41 12.59 16 11.11 16 9.5 16 5.91 13.09 3 9.5 3S3 5.91 3 9.5 5.91 16 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z',
  settings: 'M19.43 12.98c.04-.32.07-.64.07-.98s-.03-.66-.07-.98l2.11-1.65c.19-.15.24-.42.12-.64l-2-3.46c-.12-.22-.39-.3-.61-.22l-2.49 1c-.52-.4-1.08-.73-1.69-.98l-.38-2.65C14.46 2.18 14.25 2 14 2h-4c-.25 0-.46.18-.49.42l-.38 2.65c-.61.25-1.17.59-1.69.98l-2.49-1c-.23-.09-.49 0-.61.22l-2 3.46c-.13.22-.07.49.12.64l2.11 1.65c-.04.32-.07.65-.07.98s.03.66.07.98l-2.11 1.65c-.19.15-.24.42-.12.64l2 3.46c.12.22.39.3.61.22l2.49-1c.52.4 1.08.73 1.69.98l.38 2.65c.03.24.24.42.49.42h4c.25 0 .46-.18.49-.42l.38-2.65c.61-.25 1.17-.59 1.69-.98l2.49 1c.23.09.49 0 .61-.22l2-3.46c.12-.22.07-.49-.12-.64l-2.11-1.65zM12 15.5c-1.93 0-3.5-1.57-3.5-3.5s1.57-3.5 3.5-3.5 3.5 1.57 3.5 3.5-1.57 3.5-3.5 3.5z',
  support: 'M1 11h4v11H1zm15-7.75C16.65 2.49 17.66 2 18.7 2 20.55 2 22 3.45 22 5.3c0 2.27-2.91 4.9-6 7.7-3.09-2.81-6-5.44-6-7.7C10 3.45 11.45 2 13.3 2c1.04 0 2.05.49 2.7 1.25zM20 17h-7l-2.09-.73.33-.94L13 16h2.82c.65 0 1.18-.53 1.18-1.18 0-.49-.31-.93-.77-1.11L8.97 11H7v9.02L14 22l8-3c-.01-1.1-.89-2-2-2z',
  collections: 'M4 6H2v14c0 1.1.9 2 2 2h14v-2H4V6zm16-4H8c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2zm0 10l-2.5-1.5L15 12V4h5v8z',
  play: 'M21 6H3c-1.1 0-2 .9-2 2v8c0 1.1.9 2 2 2h18c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2zm-10 7H8v3H6v-3H3v-2h3V8h2v3h3v2zm4.5 2c-.83 0-1.5-.67-1.5-1.5s.67-1.5 1.5-1.5 1.5.67 1.5 1.5-.67 1.5-1.5 1.5zm4-3c-.83 0-1.5-.67-1.5-1.5S18.67 9 19.5 9s1.5.67 1.5 1.5-.67 1.5-1.5 1.5z',
  help: 'M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 17h-2v-2h2v2zm2.07-7.75l-.9.92C13.45 12.9 13 13.5 13 15h-2v-.5c0-1.1.45-2.1 1.17-2.83l1.24-1.26c.37-.36.59-.86.59-1.41 0-1.1-.9-2-2-2s-2 .9-2 2H8c0-2.21 1.79-4 4-4s4 1.79 4 4c0 .88-.36 1.68-.93 2.25z',
  logout: 'M13 3h-2v10h2V3zm4.83 2.17l-1.42 1.42C17.99 7.86 19 9.81 19 12c0 3.87-3.13 7-7 7s-7-3.13-7-7c0-2.19 1.01-4.14 2.58-5.42L6.17 5.17C4.23 6.82 3 9.26 3 12c0 4.97 4.03 9 9 9s9-4.03 9-9c0-2.74-1.23-5.18-3.17-6.83z',
};

test.describe('Navigation Sidebar Markup', () => {
  test.describe('Logo Component', () => {
    test('should have logo SVG with viewBox 0 0 14930 16000', async ({ page }) => {
      await page.goto(DEV_URL);
      await page.waitForLoadState('networkidle');
      
      // The logo SVG has viewBox="0 0 14930 16000"
      const logoSvg = page.locator('svg[viewBox="0 0 14930 16000"]');
      await expect(logoSvg).toBeVisible({ timeout: 10000 });
    });

    test('should have logo link to #/info', async ({ page }) => {
      await page.goto(DEV_URL);
      await page.waitForLoadState('networkidle');
      
      // The logo is wrapped in <a href="#/info">
      const logoLink = page.locator('a[href="#/info"], a[href="/info"]').first();
      await expect(logoLink).toBeVisible({ timeout: 10000 });
    });

    test('should have logo with correct dimensions (50px width)', async ({ page }) => {
      await page.goto(DEV_URL);
      await page.waitForLoadState('networkidle');
      
      // The logo SVG has width="50px" height="50px"
      const logoSvg = page.locator('svg[viewBox="0 0 14930 16000"]');
      await expect(logoSvg).toBeVisible({ timeout: 10000 });
      
      const width = await logoSvg.getAttribute('width');
      expect(width).toMatch(/50/);
    });
  });

  test.describe('Navigation Icons', () => {
    test('should have Layers icon with the Material SVG path', async ({ page }) => {
      await page.goto(DEV_URL);
      await page.waitForLoadState('networkidle');
      
      // Check for the Layers icon path
      const layersPath = page.locator(`path[d="${ICON_PATHS.layers}"]`);
      const hasLayersIcon = await layersPath.count() > 0;
      
      if (!hasLayersIcon) {
        // Log what icons we do have
        const allPaths = await page.evaluate(() => {
          const paths: string[] = [];
          document.querySelectorAll('svg path').forEach((p) => {
            const d = p.getAttribute('d');
            if (d && d.length > 50) {
              paths.push(d.substring(0, 50) + '...');
            }
          });
          return paths;
        });
        console.log('Available icon paths:', allPaths);
      }
      
      expect(hasLayersIcon).toBe(true);
    });

    test('should have Settings icon with the Material SVG path', async ({ page }) => {
      await page.goto(DEV_URL);
      await page.waitForLoadState('networkidle');
      
      const settingsPath = page.locator(`path[d="${ICON_PATHS.settings}"]`);
      await expect(settingsPath).toBeVisible({ timeout: 10000 });
    });

    test('should have Support icon (hand holding a heart) with the Material SVG path', async ({ page }) => {
      await page.goto(DEV_URL);
      await page.waitForLoadState('networkidle');
      
      // The Support Chronas icon replaced the Star (PRO) icon (#55)
      const supportPath = page.locator(`path[d="${ICON_PATHS.support}"]`);
      await expect(supportPath).toBeVisible({ timeout: 10000 });
    });

    test('should have Help icon with the Material SVG path', async ({ page }) => {
      await page.goto(DEV_URL);
      await page.waitForLoadState('networkidle');
      
      const helpPath = page.locator(`path[d="${ICON_PATHS.help}"]`);
      await expect(helpPath).toBeVisible({ timeout: 10000 });
    });

    test('should have no Logout icon (the site has no login)', async ({ page }) => {
      await page.goto(DEV_URL);
      await page.waitForLoadState('networkidle');

      await expect(page.locator(`path[d="${ICON_PATHS.logout}"]`)).toHaveCount(0);
    });

    test('should have Collections icon with the Material SVG path', async ({ page }) => {
      await page.goto(DEV_URL);
      await page.waitForLoadState('networkidle');
      
      const collectionsPath = page.locator(`path[d="${ICON_PATHS.collections}"]`);
      await expect(collectionsPath).toBeVisible({ timeout: 10000 });
    });
  });

  test.describe('Icon Styling', () => {
    test('should have icons with color rgb(120, 115, 106)', async ({ page }) => {
      await page.goto(DEV_URL);
      await page.waitForLoadState('networkidle');
      
      // Icons have: color: #78736a (NavItem.module.css); fill: currentcolor
      const iconSvg = page.locator('svg[viewBox="0 0 24 24"]').first();
      await expect(iconSvg).toBeVisible({ timeout: 10000 });
      
      const style = await iconSvg.evaluate((el) => {
        const computed = getComputedStyle(el);
        return { color: computed.color, fill: computed.fill };
      });
      
      console.log(`Icon color: ${style.color}`);
      
      // Should be rgb(120, 115, 106) which is #78736a, and the fill follows it
      expect(style.color).toBe('rgb(120, 115, 106)');
      expect(style.fill).toBe('rgb(120, 115, 106)');
    });

    test('should have icons 22px wide in a 22x22 slot', async ({ page }) => {
      await page.goto(DEV_URL);
      await page.waitForLoadState('networkidle');
      
      // Icons sit in a 22x22 slot (NavItem.module.css) and fill its width
      const iconSvg = page.locator('svg[viewBox="0 0 24 24"]').first();
      await expect(iconSvg).toBeVisible({ timeout: 10000 });
      
      const box = await iconSvg.boundingBox();
      expect(box?.width).toBe(22);
      
      const slotBox = await iconSvg.locator('..').boundingBox();
      expect(slotBox?.width).toBe(22);
      expect(slotBox?.height).toBe(22);
    });

    test('should darken the icon color on hover', async ({ page }) => {
      await page.goto(DEV_URL);
      await page.waitForLoadState('networkidle');
      
      // Find a clickable icon (button or link with SVG)
      const iconButton = page.locator('button svg[viewBox="0 0 24 24"]').first();
      await expect(iconButton).toBeVisible({ timeout: 10000 });
      await expect(iconButton).toHaveCSS('color', 'rgb(120, 115, 106)');
      
      // Hover the button that holds the icon
      await iconButton.locator('xpath=ancestor::button').hover();
      
      // Hover color is #2a2925 = rgb(42, 41, 37), reached after a 180ms transition
      await expect(iconButton).toHaveCSS('color', 'rgb(42, 41, 37)');
    });
  });

  test.describe('Sidebar Structure', () => {
    test('should have sidebar with flex column layout', async ({ page }) => {
      await page.goto(DEV_URL);
      await page.waitForLoadState('networkidle');
      
      // The sidebar has: display: flex; flex-direction: column
      const sidebar = page.getByTestId('navigation-sidebar');
      await expect(sidebar).toBeVisible({ timeout: 10000 });
      
      const display = await sidebar.evaluate((el) => {
        const style = getComputedStyle(el);
        return {
          display: style.display,
          flexDirection: style.flexDirection,
        };
      });
      
      expect(display.display).toBe('flex');
      expect(display.flexDirection).toBe('column');
    });

    test('should have sidebar with padding 8px 0', async ({ page }) => {
      await page.goto(DEV_URL);
      await page.waitForLoadState('networkidle');
      
      // The sidebar has: padding: 8px 0
      const sidebar = page.getByTestId('navigation-sidebar');
      await expect(sidebar).toBeVisible({ timeout: 10000 });
      
      const padding = await sidebar.evaluate((el) => {
        return getComputedStyle(el).padding;
      });
      
      console.log(`Sidebar padding: ${padding}`);
      
      expect(padding).toBe('8px 0px');
    });

    test('should have top and bottom menu sections', async ({ page }) => {
      await page.goto(DEV_URL);
      await page.waitForLoadState('networkidle');
      
      // The sidebar has a top and a bottom nav section
      const topSection = page.getByTestId('nav-section-top');
      const bottomSection = page.getByTestId('nav-section-bottom');
      
      await expect(topSection).toBeVisible({ timeout: 10000 });
      await expect(bottomSection).toBeVisible({ timeout: 10000 });
    });
  });

  test.describe('Navigation Order', () => {
    test('should have icons in order: Layers, Discover, Random, Search, Settings in top', async ({ page }) => {
      await page.goto(DEV_URL);
      await page.waitForLoadState('networkidle');
      
      // Get all icon paths in order from top section
      const topSection = page.getByTestId('nav-section-top');
      await expect(topSection).toBeVisible({ timeout: 10000 });
      
      const iconPaths = await topSection.evaluate((el) => {
        const paths: string[] = [];
        el.querySelectorAll('svg[viewBox="0 0 24 24"] path').forEach((p) => {
          paths.push(p.getAttribute('d') ?? '');
        });
        return paths;
      });
      
      expect(iconPaths).toEqual([
        ICON_PATHS.layers,
        ICON_PATHS.discover,
        ICON_PATHS.random,
        ICON_PATHS.search,
        ICON_PATHS.settings,
      ]);
    });

    test('should have icons in order: Support, Collections, Play, Help in bottom', async ({ page }) => {
      await page.goto(DEV_URL);
      await page.waitForLoadState('networkidle');
      
      // Get all icon paths in order from bottom section
      const bottomSection = page.getByTestId('nav-section-bottom');
      await expect(bottomSection).toBeVisible({ timeout: 10000 });
      
      const iconPaths = await bottomSection.evaluate((el) => {
        const paths: string[] = [];
        el.querySelectorAll('svg[viewBox="0 0 24 24"] path').forEach((p) => {
          paths.push(p.getAttribute('d') ?? '');
        });
        return paths;
      });
      
      // Support is first, Help is last (Logout was removed)
      expect(iconPaths).toEqual([
        ICON_PATHS.support,
        ICON_PATHS.collections,
        ICON_PATHS.play,
        ICON_PATHS.help,
      ]);
    });
  });

  test.describe('Drawer Functionality', () => {
    test('should open layers drawer when Layers icon is clicked', async ({ page }) => {
      await page.goto(DEV_URL);
      await page.waitForLoadState('networkidle');
      
      // Find Layers button by its SVG path
      const layersButton = page.locator(`button:has(path[d="${ICON_PATHS.layers}"])`);
      
      if (await layersButton.count() > 0) {
        await layersButton.click();
        
        // Drawer should open
        const drawer = page.getByTestId('menu-drawer');
        await expect(drawer).toBeVisible({ timeout: 5000 });
      } else {
        // Fallback to test ID
        const layersItem = page.getByTestId('nav-item-layers');
        await expect(layersItem).toBeVisible({ timeout: 10000 });
        await layersItem.click();
        
        const drawer = page.getByTestId('menu-drawer');
        await expect(drawer).toBeVisible({ timeout: 5000 });
      }
    });
  });
});
