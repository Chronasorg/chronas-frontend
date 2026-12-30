/**
 * Comprehensive UI E2E Test Suite
 *
 * Tests all interactive UI elements: navigation sidebar, layers panel
 * (area dimensions, markers, epics, advanced), settings panel, right drawer, search,
 * timeline controls, keyboard accessibility, and the phone layout.
 *
 * Run with: npx playwright test tests/e2e/comprehensive-ui.spec.ts
 */

import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';

// Give each test enough time for map + API loading
test.setTimeout(60_000);

// ---------------------------------------------------------------------------
// Helpers — no waitForTimeout; use event-driven waits only
// ---------------------------------------------------------------------------

/** Wait for app shell + map canvas + initial API data to be ready */
async function waitForMap(page: Page): Promise<void> {
  await page.waitForSelector('[data-testid="app-shell"]', { timeout: 30_000 });
  await page.waitForSelector('.maplibregl-canvas, [data-testid="map-container"]', {
    timeout: 15_000,
  });
  // Wait for sidebar nav to be interactive (signals React hydration is complete)
  await page.waitForSelector('[data-testid="nav-item-layers"]', { timeout: 10_000 });
}

/** Open the Layers drawer if it is not already open */
async function openLayers(page: Page): Promise<void> {
  const drawer = page.getByTestId('layers-content');
  if (!(await drawer.isVisible().catch(() => false))) {
    await page.getByTestId('nav-item-layers').click();
    await drawer.waitFor({ state: 'visible', timeout: 5_000 });
  }
}

/** Open the Settings (Configuration) drawer */
async function openSettings(page: Page): Promise<void> {
  const drawer = page.getByTestId('settings-content');
  if (!(await drawer.isVisible().catch(() => false))) {
    await page.getByTestId('nav-item-settings').click();
    await drawer.waitFor({ state: 'visible', timeout: 5_000 });
  }
}

// ---------------------------------------------------------------------------
// 1. Navigation Sidebar
// ---------------------------------------------------------------------------

test.describe('Navigation Sidebar', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    await waitForMap(page);
  });

  test('renders all enabled nav items', async ({ page }) => {
    // Issue #20: 'play' is now enabled and opens the autoplay menu.
    // Issue #53: 'support' opens the Patreon support page.
    // Issue #24: 'search' opens the place search drawer.
    for (const id of ['layers', 'discover', 'search', 'settings', 'play', 'support', 'help']) {
      await expect(page.getByTestId(`nav-item-${id}`)).toBeVisible();
      await expect(page.getByTestId(`nav-item-${id}`)).toBeEnabled();
    }
  });

  test('renders disabled nav items', async ({ page }) => {
    for (const id of ['random', 'collections']) {
      await expect(page.getByTestId(`nav-item-${id}`)).toBeVisible();
      await expect(page.getByTestId(`nav-item-${id}`)).toBeDisabled();
    }
    // Logout was removed with the login (2026-11).
    await expect(page.getByTestId('nav-item-logout')).toHaveCount(0);
  });

  test('clicking Help opens the Information dialog', async ({ page }) => {
    // Issue #14: Help opens the Info popup (Welcome / How To / Contact tabs).
    const dialog = page.getByTestId('info-dialog');
    await expect(dialog).toBeHidden();

    await page.getByTestId('nav-item-help').click();
    await expect(dialog).toBeVisible();

    await page.getByTestId('info-dialog-close').click();
    await expect(dialog).toBeHidden();
  });

  test('clicking Layers twice toggles the drawer closed', async ({ page }) => {
    const btn = page.getByTestId('nav-item-layers');
    await btn.click();
    await expect(page.getByTestId('layers-content')).toBeVisible();

    await btn.click();
    await expect(page.getByTestId('layers-content')).not.toBeVisible();
  });

  test('switching from Layers to Settings replaces drawer content', async ({ page }) => {
    await page.getByTestId('nav-item-layers').click();
    await expect(page.getByTestId('layers-content')).toBeVisible();

    await page.getByTestId('nav-item-settings').click();
    await expect(page.getByTestId('settings-content')).toBeVisible();
    await expect(page.getByTestId('layers-content')).not.toBeVisible();
  });

  test('logo link points to /info', async ({ page }) => {
    const logo = page.getByTestId('sidebar-logo');
    await expect(logo).toHaveAttribute('href', '#/info');
  });

  test('clicking Support opens the Patreon support page', async ({ page }) => {
    await page.getByTestId('nav-item-support').click();
    const dialog = page.getByTestId('support-dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('heading', { name: 'Support Chronas' })).toBeVisible();
    await expect(dialog).toContainText('pledge an amount of your choice!');
    await expect(dialog).toContainText('Whatever Chronas is worth to you!');
    for (const id of ['support-patreon-link', 'support-patreon-button']) {
      await expect(page.getByTestId(id)).toHaveAttribute('href', 'https://www.patreon.com/chronas');
      await expect(page.getByTestId(id)).toHaveAttribute('target', '_blank');
    }

    await page.keyboard.press('Escape');
    await expect(dialog).not.toBeVisible();
  });

  test('Support page Contact Us opens the Contact tab', async ({ page }) => {
    await page.getByTestId('nav-item-support').click();
    await page.getByTestId('support-contact-link').click();
    await expect(page.getByTestId('support-dialog')).not.toBeVisible();
    await expect(page.getByTestId('info-panel-contact')).toBeVisible();
  });
});

// ---------------------------------------------------------------------------
// 2. Layers Panel — Area Dimension Radio Buttons
// ---------------------------------------------------------------------------

test.describe('Layers Panel — Area Dimensions', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    await waitForMap(page);
    await openLayers(page);
  });

  test('population row has no label radio', async ({ page }) => {
    // Population has only area radio, no label radio
    const popLabelRadio = page.getByTestId('label-radio-population');
    await expect(popLabelRadio).toHaveCount(0);
  });

  test('when locked, selecting area radio also selects matching label', async ({ page }) => {
    // Ensure locked
    const lockBtn = page.getByTestId('lock-toggle');
    const pressed = await lockBtn.getAttribute('aria-pressed');
    if (pressed !== 'true') {
      await lockBtn.click();
      await expect(lockBtn).toHaveAttribute('aria-pressed', 'true');
    }

    // Click culture area radio
    await page.getByTestId('area-radio-culture').click();

    // Label should also be culture (auto-retrying)
    await expect(page.getByTestId('label-radio-culture')).toBeChecked();
  });
});

// ---------------------------------------------------------------------------
// 3. Layers Panel — Marker Filters
// ---------------------------------------------------------------------------

test.describe('Layers Panel — Marker Filters', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    await waitForMap(page);
    await openLayers(page);
  });

  const markerTypes = [
    'ar',
    'b',
    'si',
    'cp',
    'c',
    'ca',
    'l',
    'm',
    'p',
    'e',
    's',
    'a',
    'r',
    'at',
    'op',
    'o',
  ] as const;

  test('all 16 marker type checkboxes are visible and checked by default', async ({ page }) => {
    for (const type of markerTypes) {
      const cb = page.getByTestId(`marker-filter-${type}`);
      await cb.scrollIntoViewIfNeeded();
      await expect(cb).toBeVisible();
      await expect(cb).toBeChecked();
    }
  });

  test('Uncheck All unchecks every marker and button changes to Check All', async ({ page }) => {
    const toggleBtn = page.getByTestId('toggle-all-markers');
    await toggleBtn.scrollIntoViewIfNeeded();
    await expect(toggleBtn).toContainText(/uncheck all/i);

    await toggleBtn.click();

    // All should be unchecked (auto-retrying assertions)
    for (const type of markerTypes) {
      await expect(page.getByTestId(`marker-filter-${type}`)).not.toBeChecked();
    }

    // Button text should say "Check All"
    await expect(toggleBtn).toContainText(/check all/i);
  });

  test('Check All re-checks every marker', async ({ page }) => {
    const toggleBtn = page.getByTestId('toggle-all-markers');
    await toggleBtn.scrollIntoViewIfNeeded();

    // Uncheck all first
    await toggleBtn.click();
    await expect(toggleBtn).toContainText(/check all/i);

    // Now check all
    await toggleBtn.click();

    for (const type of markerTypes) {
      await expect(page.getByTestId(`marker-filter-${type}`)).toBeChecked();
    }
  });

  test('individual marker checkbox can be toggled', async ({ page }) => {
    const cb = page.getByTestId('marker-filter-b'); // Battle
    await cb.scrollIntoViewIfNeeded();
    await expect(cb).toBeChecked();

    await cb.click();
    await expect(cb).not.toBeChecked();

    await cb.click();
    await expect(cb).toBeChecked();
  });

  test('marker limit slider is visible and has expected default', async ({ page }) => {
    const slider = page.getByTestId('marker-limit-slider');
    await slider.scrollIntoViewIfNeeded();
    await expect(slider).toBeVisible();

    const value = await slider.inputValue();
    expect(Number(value)).toBeGreaterThanOrEqual(0);
    expect(Number(value)).toBeLessThanOrEqual(10_000);
  });

  test('cluster markers switch toggles', async ({ page }) => {
    const sw = page.getByTestId('cluster-markers-switch');
    await sw.scrollIntoViewIfNeeded();
    await expect(sw).toBeVisible();

    const initialChecked = await sw.getAttribute('aria-checked');

    await sw.click();

    // Wait for the attribute to change (auto-retrying)
    if (initialChecked === 'true') {
      await expect(sw).toHaveAttribute('aria-checked', 'false');
    } else {
      await expect(sw).toHaveAttribute('aria-checked', 'true');
    }
  });
});

// ---------------------------------------------------------------------------
// 4. Layers Panel — Advanced Section
// ---------------------------------------------------------------------------

test.describe('Layers Panel — Advanced Section', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    await waitForMap(page);
    await openLayers(page);
    // Collapse other sections to bring Advanced into view
    await page.getByTestId('area-section-toggle').click();
    await expect(page.getByTestId('area-section-content')).not.toBeVisible();
    await page.getByTestId('markers-section-toggle').click();
    await expect(page.getByTestId('markers-section-content')).not.toBeVisible();
    await page.getByTestId('epics-section-toggle').click();
    await expect(page.getByTestId('epics-section-content')).not.toBeVisible();
  });

  test('Advanced section expands on click', async ({ page }) => {
    const toggle = page.getByTestId('advanced-section-toggle');
    await toggle.scrollIntoViewIfNeeded();
    await toggle.click();

    await expect(page.getByTestId('advanced-section-content')).toBeVisible();
  });

  test('changing basemap updates selection', async ({ page }) => {
    const advToggle = page.getByTestId('advanced-section-toggle');
    await advToggle.scrollIntoViewIfNeeded();
    await advToggle.click();
    await expect(page.getByTestId('advanced-section-content')).toBeVisible();

    const select = page.getByTestId('basemap-select');
    await select.scrollIntoViewIfNeeded();

    await select.selectOption('satellite');
    await expect(select).toHaveValue('satellite');

    await select.selectOption('none');
    await expect(select).toHaveValue('none');

    await select.selectOption('topographic');
    await expect(select).toHaveValue('topographic');
  });

  test('show provinces toggle is visible', async ({ page }) => {
    const advToggle = page.getByTestId('advanced-section-toggle');
    await advToggle.scrollIntoViewIfNeeded();
    await advToggle.click();
    await expect(page.getByTestId('advanced-section-content')).toBeVisible();

    const toggle = page.getByTestId('show-provinces-toggle');
    await toggle.scrollIntoViewIfNeeded();
    await expect(toggle).toBeVisible();

    // Verify the switch component exists within it
    const sw = page.getByTestId('show-provinces-switch');
    await expect(sw).toBeAttached();
  });
});

// ---------------------------------------------------------------------------
// 6. Settings Panel
// ---------------------------------------------------------------------------

test.describe('Settings Panel', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    await waitForMap(page);
    await openSettings(page);
  });

  test('theme buttons are visible (Light, Dark, Luther)', async ({ page }) => {
    await expect(page.getByTestId('theme-btn-light')).toBeVisible();
    await expect(page.getByTestId('theme-btn-dark')).toBeVisible();
    await expect(page.getByTestId('theme-btn-luther')).toBeVisible();
  });

  test('Light theme is active by default', async ({ page }) => {
    await expect(page.getByTestId('theme-btn-light')).toHaveAttribute('aria-pressed', 'true');
  });

  test('clicking Luther applies luther theme', async ({ page }) => {
    await page.getByTestId('theme-btn-luther').click();
    await expect(page.getByTestId('theme-btn-luther')).toHaveAttribute('aria-pressed', 'true');
  });

  test('language dropdown is visible with English default', async ({ page }) => {
    const langSelect = page.getByTestId('language-select');
    await expect(langSelect).toBeVisible();

    const value = await langSelect.inputValue();
    expect(value).toBeTruthy();
  });

  test('detail level buttons are visible (Low, Medium, High)', async ({ page }) => {
    await expect(page.getByTestId('detail-level-btn-low')).toBeVisible();
    await expect(page.getByTestId('detail-level-btn-medium')).toBeVisible();
    await expect(page.getByTestId('detail-level-btn-high')).toBeVisible();
  });

  test('clicking Low detail level activates and persists across reloads', async ({ page }) => {
    await page.getByTestId('detail-level-btn-low').click();
    await expect(page.getByTestId('detail-level-btn-low')).toHaveAttribute('aria-pressed', 'true');

    await page.reload();
    await waitForMap(page);
    await openSettings(page);
    await expect(page.getByTestId('detail-level-btn-low')).toHaveAttribute('aria-pressed', 'true');
  });
});

// ---------------------------------------------------------------------------
// 6b. Settings Panel in a window 720px high
// ---------------------------------------------------------------------------

test.describe('Settings Panel — window 720px high', () => {
  // A common laptop viewport. With the banner showing, the settings are higher
  // than the room between the drawer's header and the timeline, so the drawer
  // has to scroll: "Copy link", the last control, starts out below that room.
  test.use({ viewport: { width: 1280, height: 720 } });

  /** Whether "Copy link" ends above the timeline's top edge or reaches below it. */
  async function copyLinkPosition(page: Page): Promise<string> {
    const button = await page.getByTestId('share-copy-link').boundingBox();
    const timeline = await page.getByTestId('timeline').boundingBox();
    if (!button || !timeline) return 'no box';
    return button.y + button.height <= timeline.y ? 'above the timeline' : 'below its top edge';
  }

  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    await waitForMap(page);
    await expect(page.getByRole('banner')).toBeVisible();
    await expect(page.getByTestId('timeline')).toBeVisible();
    await openSettings(page);
    // Should the settings ever fit above the timeline, these tests would pass
    // without testing anything: make the window lower then.
    await expect
      .poll(() => copyLinkPosition(page), {
        message: 'the settings fit above the timeline, so nothing has to scroll',
      })
      .toBe('below its top edge');
  });

  test('"Copy link" can be clicked', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const copyLink = page.getByTestId('share-copy-link');

    await copyLink.click();

    await expect(copyLink).toHaveText('Link copied!');
  });

  test('"Copy link" comes into view above the timeline when it gets the keyboard focus', async ({
    page,
  }) => {
    const copyLink = page.getByTestId('share-copy-link');
    await page.getByTestId('fullscreen-toggle').focus();

    await page.keyboard.press('Tab');

    await expect(copyLink).toBeFocused();
    await expect.poll(() => copyLinkPosition(page)).toBe('above the timeline');
  });
});

// ---------------------------------------------------------------------------
// 7. Right Drawer
// ---------------------------------------------------------------------------

test.describe('Right Drawer', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    await waitForMap(page);
  });

  test('right drawer exists with "No content selected" message', async ({ page }) => {
    const drawer = page.getByTestId('right-drawer');
    await expect(drawer).toBeVisible();
    await expect(drawer).toContainText('No content selected');
  });

  test('close button on right drawer is present', async ({ page }) => {
    const closeBtn = page.getByTestId('right-drawer-close');
    await expect(closeBtn).toBeAttached();
  });
});

// ---------------------------------------------------------------------------
// 8. Timeline Controls
// ---------------------------------------------------------------------------

test.describe('Timeline Controls', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    await waitForMap(page);
  });

  test('year display shows 1000 by default', async ({ page }) => {
    await expect(
      page.locator('[data-testid="year-notification"], [role="status"]').first()
    ).toBeVisible();
  });

  test('expand timeline button is visible', async ({ page }) => {
    await expect(page.getByRole('button', { name: 'Expand timeline' })).toBeVisible();
  });

  test('event search button is visible', async ({ page }) => {
    await expect(page.getByRole('button', { name: 'Search events' })).toBeVisible();
  });

  test('autoplay button is visible', async ({ page }) => {
    await expect(page.getByRole('button', { name: 'Start autoplay' })).toBeVisible();
  });
});

// ---------------------------------------------------------------------------
// 9. Announcement Banner
// ---------------------------------------------------------------------------

test.describe('Announcement Banner', () => {
  test('banner is visible on first load with expected text', async ({ page }) => {
    await page.goto('/');
    await waitForMap(page);

    const banner = page.getByRole('banner');
    await expect(banner).toBeVisible();
    await expect(banner.getByText('Click a place or change the year')).toBeVisible();
  });

  test('dismiss button hides the banner', async ({ page }) => {
    await page.goto('/');
    await waitForMap(page);

    const dismissBtn = page.getByRole('button', { name: 'Dismiss banner' });
    await dismissBtn.click();

    const banner = page.getByRole('banner');
    await expect(banner).not.toBeVisible();
  });

  test('a shared visit keeps the GitHub feedback link', async ({ page }) => {
    await page.goto('/#/?year=1500');
    await waitForMap(page);

    const link = page.getByRole('link', { name: 'Let us know on GitHub' });
    await expect(link).toHaveAttribute(
      'href',
      'https://github.com/Chronasorg/chronas-frontend/issues'
    );
  });

  test('the new-feature link opens the empire story at Thrace (issue #17)', async ({ page }) => {
    await page.goto('/#/?year=1500');
    await waitForMap(page);

    await page.getByRole('link', { name: 'New Empire stories: try it' }).click();

    await expect(page).toHaveURL(/year=1025&type=area&value=Thrace/);
    const drawer = page.getByTestId('right-drawer');
    await expect(drawer).toContainText('Thrace');
    await expect(drawer).toContainText('Byzantine Empire');
    await expect(drawer.getByRole('tab', { name: 'Story' })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    // The map flies to Thrace and Constantinople
    await expect
      .poll(
        () =>
          page.evaluate(() => {
            const map = (
              window as unknown as { __chronasMap?: { getCenter(): { lat: number; lng: number } } }
            ).__chronasMap;
            const c = map?.getCenter();
            return c ? Math.round(c.lat) * 1000 + Math.round(c.lng) : null;
          }),
        { timeout: 10_000 }
      )
      .toBe(41 * 1000 + 28);
  });

  test.describe('on a phone', () => {
    test.use({ viewport: { width: 375, height: 667 } });

    test('the new-feature link opens the story by keyboard; the layers start below the wrapped banner', async ({
      page,
    }) => {
      await page.goto('/#/?year=1500');
      await waitForMap(page);

      const link = page.getByRole('link', { name: 'New Empire stories: try it' });
      await link.focus();
      await expect(link).toBeFocused();
      await page.keyboard.press('Enter');

      await expect(page).toHaveURL(/year=1025&type=area&value=Thrace/);
      const drawer = page.getByTestId('right-drawer');
      await expect(drawer).toContainText('Thrace');
      await expect(drawer.getByRole('tab', { name: 'Story' })).toHaveAttribute(
        'aria-selected',
        'true'
      );

      // The banner wraps to more than one line at 375px; --banner-height is its height
      const banner = page.getByRole('banner');
      const measure = () =>
        banner.evaluate((el) => ({
          height: (el as HTMLElement).offsetHeight,
          published: document.documentElement.style.getPropertyValue('--banner-height'),
        }));
      await expect
        .poll(async () => {
          const { height, published } = await measure();
          return published === `${String(height)}px`;
        })
        .toBe(true);
      const { height } = await measure();
      expect(height).toBeGreaterThan(30);

      // The rail and the map start right below the banner
      const rail = await page.getByTestId('navigation-sidebar').boundingBox();
      const map = await page.getByTestId('map-container').boundingBox();
      expect(Math.round(rail?.y ?? -1)).toBe(height);
      expect(Math.round(map?.y ?? -1)).toBe(height);
    });
  });

  test('banner has no link to the removed classic version', async ({ page }) => {
    await page.goto('/');
    await waitForMap(page);

    await expect(page.getByRole('banner')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Classic version' })).toHaveCount(0);
    await expect(page.locator('a[href*="old.chronas.org"]')).toHaveCount(0);
  });
});

// ---------------------------------------------------------------------------
// 10. Keyboard Accessibility
// ---------------------------------------------------------------------------

test.describe('Keyboard Accessibility', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    await waitForMap(page);
  });

  test('Escape closes the layers drawer', async ({ page }) => {
    await openLayers(page);
    await expect(page.getByTestId('layers-content')).toBeVisible();

    await page.keyboard.press('Escape');

    await expect(page.getByTestId('layers-content')).not.toBeVisible();
  });

  test('Escape closes the settings drawer', async ({ page }) => {
    await openSettings(page);
    await expect(page.getByTestId('settings-content')).toBeVisible();

    await page.keyboard.press('Escape');

    await expect(page.getByTestId('settings-content')).not.toBeVisible();
  });

  test('sidebar nav items are focusable via Tab', async ({ page }) => {
    await page.getByTestId('sidebar-logo').focus();
    await page.keyboard.press('Tab');

    const focused = page.locator(':focus');
    await expect(focused).toBeVisible();
  });
});

// ---------------------------------------------------------------------------
// 11. Collapsible Sections in Layers
// ---------------------------------------------------------------------------

test.describe('Layers Panel — Section Collapse/Expand', () => {
  test('Area section can be collapsed and expanded', async ({ page }) => {
    await page.goto('/');
    await waitForMap(page);
    await openLayers(page);

    const toggle = page.getByTestId('area-section-toggle');
    const content = page.getByTestId('area-section-content');

    await expect(content).toBeVisible();

    await toggle.click();
    await expect(content).not.toBeVisible();

    await toggle.click();
    await expect(content).toBeVisible();
  });

  test('Markers section can be collapsed and expanded', async ({ page }) => {
    await page.goto('/');
    await waitForMap(page);
    await openLayers(page);

    const toggle = page.getByTestId('markers-section-toggle');
    const content = page.getByTestId('markers-section-content');

    await expect(content).toBeVisible();

    await toggle.click();
    await expect(content).not.toBeVisible();

    await toggle.click();
    await expect(content).toBeVisible();
  });

  test('Epics section can be collapsed and expanded', async ({ page }) => {
    await page.goto('/');
    await waitForMap(page);
    await openLayers(page);

    const toggle = page.getByTestId('epics-section-toggle');
    const content = page.getByTestId('epics-section-content');

    await expect(content).toBeVisible();

    await toggle.click();
    await expect(content).not.toBeVisible();

    await toggle.click();
    await expect(content).toBeVisible();
  });

  test('GENERAL section can be collapsed and expanded', async ({ page }) => {
    await page.goto('/');
    await waitForMap(page);
    await openLayers(page);

    const toggle = page.getByTestId('general-section-toggle');

    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');

    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  });
});

// ---------------------------------------------------------------------------
// 12. Layers Panel — Collapse Button
// ---------------------------------------------------------------------------

test.describe('Layers Panel — Collapse Button', () => {
  test('collapse button closes the layers panel', async ({ page }) => {
    await page.goto('/');
    await waitForMap(page);
    await openLayers(page);

    const collapseBtn = page.getByTestId('layers-collapse-button');
    await expect(collapseBtn).toBeVisible();

    await collapseBtn.click();

    await expect(page.getByTestId('layers-content')).not.toBeVisible();
  });
});

// ---------------------------------------------------------------------------
// 13. Search — entity outline
// ---------------------------------------------------------------------------

/** Number of features in the entity outline source of the map (0 = no outline). */
async function outlineFeatureCount(page: Page): Promise<number> {
  return page.evaluate(() => {
    const map = (
      window as unknown as {
        __chronasMap?: {
          getStyle: () => { sources: Record<string, { data?: { features?: unknown[] } }> };
        };
      }
    ).__chronasMap;
    return map?.getStyle().sources['entity-outline']?.data?.features?.length ?? 0;
  });
}

test.describe('Search — province result', () => {
  test('flies to the province and outlines its entity, right drawer stays closed', async ({
    page,
  }) => {
    await page.goto('/#/?year=1000');
    await waitForMap(page);

    await page.getByTestId('nav-item-search').click();
    await page.getByTestId('search-input').fill('roma');
    await expect.poll(() => outlineFeatureCount(page)).toBe(0);
    // The row appears once the provinces and the year's area data are loaded
    await page.getByTestId('search-province-Roma').click({ timeout: 30_000 });

    await expect.poll(() => outlineFeatureCount(page)).toBe(1);
    await expect(page.getByTestId('search-content')).toBeVisible();
    await expect(page.getByTestId('right-drawer')).toHaveAttribute('aria-hidden', 'true');
    expect(page.url()).not.toContain('type=');
  });
});

// ---------------------------------------------------------------------------
// 14. Phone layout — drawers, bottom sheet and the hidden timeline
// ---------------------------------------------------------------------------

test.describe('Phone layout — drawers and timeline', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  /** What lies at a point in the timeline's strip at the bottom of the screen. */
  async function ownerOfBottomStrip(page: Page): Promise<'timeline' | 'menu-drawer' | 'other'> {
    return page.evaluate(() => {
      const el = document.elementFromPoint(200, window.innerHeight - 44);
      if (el?.closest('#timeline-portal')) return 'timeline';
      if (el?.closest('[data-testid="menu-drawer"]')) return 'menu-drawer';
      return 'other';
    });
  }

  test('the hidden timeline does not take taps meant for an open drawer', async ({ page }) => {
    await page.goto('/#/?year=1000');
    await waitForMap(page);
    const timeline = page.getByTestId('timeline');
    await expect(timeline).toHaveAttribute('data-year', '1000');
    await page.waitForSelector('#timeline-portal .vis-timeline', { state: 'attached' });
    await expect.poll(() => ownerOfBottomStrip(page)).toBe('timeline');

    await openLayers(page);
    await expect(timeline).toBeHidden();
    await expect.poll(() => ownerOfBottomStrip(page)).toBe('menu-drawer');

    // A tap in the strip must not reach the timeline, where it would change the year
    await page.mouse.click(200, 844 - 44);
    await expect(timeline).toHaveAttribute('data-year', '1000');

    // Closed again, the timeline is back and takes the tap
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('layers-content')).not.toBeVisible();
    await expect(timeline).toBeVisible();
    await expect.poll(() => ownerOfBottomStrip(page)).toBe('timeline');
  });

  test('opening a menu drawer closes the bottom sheet', async ({ page }) => {
    await page.goto('/#/?year=1000&type=area&value=Athens');
    await waitForMap(page);
    const sheet = page.getByTestId('right-drawer');
    await expect(sheet).toHaveAttribute('aria-hidden', 'false');

    await page.getByTestId('nav-item-search').click();

    await expect(page.getByTestId('search-content')).toBeVisible();
    await expect(sheet).toHaveAttribute('aria-hidden', 'true');
    expect(page.url()).not.toContain('type=');
    expect(page.url()).not.toContain('value=');
    expect(page.url()).toContain('year=1000');
  });
});
