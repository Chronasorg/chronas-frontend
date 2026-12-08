import { test, expect } from '@playwright/test';

/**
 * Application shell (src/components/layout/AppShell.tsx).
 *
 * The shell is: navigation sidebar, main content and the timeline. The early
 * scaffold's header and footer are no longer rendered (the sidebar logo is the
 * branding, the timeline took the footer's place), and the home route shows the
 * map instead of a feature placeholder.
 */
test.describe('Application Shell', () => {
  test('should render all layout areas', async ({ page }) => {
    await page.goto('/');

    await expect(page.locator('[data-testid="app-shell"]')).toBeVisible();
    await expect(page.locator('[data-testid="navigation-sidebar"]')).toBeVisible();
    await expect(page.locator('[data-testid="main-content"]')).toBeVisible();
    await expect(page.locator('[data-testid="timeline"]')).toBeVisible();

    // Removed scaffold areas must not come back unnoticed.
    await expect(page.locator('[data-testid="header"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="footer"]')).toHaveCount(0);
  });

  test('should display the map on the home page', async ({ page }) => {
    await page.goto('/');

    const homePage = page.locator('[data-testid="main-content"] [data-testid="home-page"]');
    await expect(homePage).toBeVisible();
    await expect(homePage.locator('[data-testid="map-container"]')).toBeVisible();
    await expect(page.locator('[data-testid="feature-placeholder"]')).toHaveCount(0);
  });
});
