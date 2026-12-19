/**
 * Epic Items E2E Tests
 *
 * E2E tests for epic items on the timeline:
 * - Epic items appear on timeline
 * - Epic click opens right drawer
 * - Epic type filtering via Epics section in LayersContent
 *
 * Every epic type is off by default; the `epics` URL parameter (or the Epics
 * section of the Layers menu) turns types on. Tests that need epic items on the
 * timeline therefore open the app with all types enabled.
 *
 * Requirements: 6.2, 6.3, 7.3 (production-parity-fixes)
 *
 * Run with: npm run test:e2e (uses the local dev server; the tests read the
 * MapLibre instance the dev build exposes as window.__chronasMap).
 */

import { test, expect } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';

// Get URL from environment or use the local dev server
const BASE_URL = process.env['BASE_URL'] ?? 'http://localhost:5173';

/** Epic filter types, in the order of the Epics section. */
const EPIC_TYPES = ['war', 'empire', 'religion', 'culture', 'person', 'other'] as const;

/** URL query that opens the app with every epic type enabled. */
const ALL_EPICS_QUERY = `epics=${EPIC_TYPES.join(',')}`;

/** Selector of an epic item on the timeline. */
const EPIC_ITEM = '.vis-item.epic-item';

/** The part of the MapLibre instance (window.__chronasMap, dev build only) these tests read. */
interface MapHandle {
  getSource: (id: string) => { serialize: () => { data?: unknown } } | undefined;
  isMoving: () => boolean;
  areTilesLoaded: () => boolean;
}

type MapWindow = Window & { __chronasMap?: MapHandle };

/**
 * Opens the app at a year and waits until the shell is up and the map has its
 * data: the province polygons and the markers of that year.
 *
 * Waiting for the data matters under load: while the map ingests a few thousand
 * markers the main thread is busy and a click can take longer than the action
 * timeout.
 *
 * @param query - extra URL parameters, e.g. ALL_EPICS_QUERY
 */
async function loadApp(page: Page, year = 1000, query = ''): Promise<void> {
  const suffix = query === '' ? '' : `&${query}`;
  await page.goto(`${BASE_URL}/#/?year=${String(year)}${suffix}`, { waitUntil: 'load' });
  await expect(page.locator('[data-testid="app-shell"]')).toBeVisible();
  await expect(page.locator('.maplibregl-canvas')).toBeVisible({ timeout: 20_000 });
  await expect
    .poll(() => getSourceFeatureCount(page, 'provinces'), { timeout: 30_000 })
    .toBeGreaterThan(0);
  await expect
    .poll(() => getSourceFeatureCount(page, 'markers'), { timeout: 30_000 })
    .toBeGreaterThan(0);
  await expect(page.locator('[data-testid="vis-timeline"]')).toBeVisible();
  // Best effort: basemap tiles come from third parties and may still be loading
  await page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => undefined);
}

/** Opens the app with every epic type enabled and waits for the epic items. */
async function loadAppWithEpics(page: Page, year = 1000): Promise<void> {
  await loadApp(page, year, ALL_EPICS_QUERY);
  await expect(page.locator(EPIC_ITEM).first()).toBeVisible({ timeout: 20_000 });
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

/**
 * Settles the page for a screenshot: the year notification (shown for 6 s after
 * a year change) is gone, and the map is not moving and has no tile outstanding.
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
 * Opens the Layers drawer (no-op when it is already open). The Epics section is
 * expanded by default.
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
  await expect(page.locator('[data-testid="epics-section-content"]')).toBeVisible();
}

/** Closes the Layers drawer for a screenshot of the map and timeline alone. */
async function closeLayersMenu(page: Page): Promise<void> {
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-testid="layers-content"]')).toBeHidden();
}

/** The checkbox of one epic type in the Epics section. */
function epicCheckbox(page: Page, type: (typeof EPIC_TYPES)[number]): Locator {
  return page.locator(`[data-testid="epic-filter-${type}"] input[type="checkbox"]`);
}

/** Asserts the checked state of all six epic type checkboxes. */
async function expectAllEpicCheckboxes(page: Page, checked: boolean): Promise<void> {
  for (const type of EPIC_TYPES) {
    await expect(epicCheckbox(page, type)).toBeChecked({ checked });
  }
}

/**
 * Epic items overlap on the collapsed timeline, so `.first()` is often covered
 * by a later item. Returns the left-most item whose centre is its own.
 */
async function findClickableEpic(page: Page): Promise<Locator> {
  const index = await page.evaluate((selector) => {
    let bestIndex = -1;
    let bestX = Number.POSITIVE_INFINITY;
    document.querySelectorAll(selector).forEach((item, i) => {
      const box = item.getBoundingClientRect();
      if (box.width < 6 || box.left < 0 || box.right > window.innerWidth) return;
      const x = box.left + box.width / 2;
      const top = document.elementFromPoint(x, box.top + box.height / 2);
      if (top !== null && item.contains(top) && x < bestX) {
        bestIndex = i;
        bestX = x;
      }
    });
    return bestIndex;
  }, EPIC_ITEM);
  expect(index, 'an epic item on the timeline that is not covered by another').toBeGreaterThanOrEqual(0);
  return page.locator(EPIC_ITEM).nth(index);
}

/**
 * Clicks an epic item on the timeline and returns its name.
 *
 * The timeline can still re-lay its items shortly after they appear, so the
 * item is looked up again when a click attempt does not get through to it.
 */
async function clickEpicItem(page: Page): Promise<string> {
  let name = '';
  await expect(async () => {
    const epic = await findClickableEpic(page);
    name = ((await epic.textContent({ timeout: 2000 })) ?? '').trim();
    await epic.click({ timeout: 3000 });
  }).toPass({ timeout: 20_000 });
  expect(name).not.toBe('');
  return name;
}

/** Asserts the right drawer is open (slid into the viewport) or closed. */
async function expectRightDrawer(page: Page, state: 'open' | 'closed'): Promise<void> {
  const drawer = page.locator('[data-testid="right-drawer"]');
  const mapContainer = page.locator('[data-testid="map-container"]');
  if (state === 'open') {
    await expect(drawer).toHaveAttribute('aria-hidden', 'false');
    await expect(drawer).toBeInViewport();
    await expect(mapContainer).toHaveAttribute('data-right-drawer-open', 'true');
  } else {
    await expect(drawer).toHaveAttribute('aria-hidden', 'true');
    await expect(drawer).not.toBeInViewport();
    await expect(mapContainer).toHaveAttribute('data-right-drawer-open', 'false');
  }
}

// Configure tests to run serially to avoid race conditions
test.describe.configure({ mode: 'serial' });

// ============================================================================
// EPIC ITEMS ON TIMELINE TESTS (Requirement 6.2)
// ============================================================================

test.describe('Epic Items on Timeline Tests', () => {
  test.beforeAll(() => {
    console.log(`\n📜 Epic Items on Timeline Tests at: ${BASE_URL}\n`);
  });

  test('should have timeline component visible', async ({ page }) => {
    await loadApp(page);

    await expect(page.locator('[data-testid="timeline"]')).toBeVisible();
    await expect(page.locator('[data-testid="vis-timeline"]')).toBeVisible();
    await expect(page.locator('[data-testid="timeline-controls"]')).toBeVisible();
  });

  test('should display epic items on the timeline', async ({ page }) => {
    await loadAppWithEpics(page);

    const epicItems = page.locator(EPIC_ITEM);
    expect(await epicItems.count()).toBeGreaterThan(0);

    // Every item carries a name
    const names = await epicItems.allTextContents();
    expect(names.every((name) => name.trim().length > 0)).toBe(true);
  });

  test('should display epic items with correct styling', async ({ page }) => {
    await loadAppWithEpics(page);

    // Epics have a start and an end, so they are range items, and each one is
    // styled by its subtype (timelineItem_ei, timelineItem_ew, ...)
    const classNames = await page
      .locator(EPIC_ITEM)
      .evaluateAll((items) => items.map((item) => item.getAttribute('class') ?? ''));
    expect(classNames.length).toBeGreaterThan(0);
    for (const className of classNames) {
      expect(className).toContain('vis-range');
      expect(className).toMatch(/\btimelineItem_\w+/);
    }
  });

  test('should expand and collapse the timeline with epic items', async ({ page }) => {
    await loadAppWithEpics(page);

    const timeline = page.locator('[data-testid="timeline"]');
    const expandButton = page.locator('[data-testid="expand-button"]');
    const itemCount = await page.locator(EPIC_ITEM).count();
    await expect(timeline).toHaveAttribute('data-expanded', 'false');
    await expect(timeline).toHaveCSS('height', '110px');
    await expect(expandButton).toHaveAttribute('aria-label', 'Expand Timeline');

    await expandButton.click();

    await expect(timeline).toHaveAttribute('data-expanded', 'true');
    await expect(timeline).toHaveCSS('height', '280px');
    await expect(expandButton).toHaveAttribute('aria-label', 'Collapse Timeline');
    await expect(page.locator(EPIC_ITEM)).toHaveCount(itemCount);

    await expandButton.click();

    await expect(timeline).toHaveAttribute('data-expanded', 'false');
    await expect(timeline).toHaveCSS('height', '110px');
    await expect(expandButton).toHaveAttribute('aria-label', 'Expand Timeline');
    await expect(page.locator(EPIC_ITEM)).toHaveCount(itemCount);
  });

  test('should capture timeline with epic items screenshot', async ({ page }) => {
    await loadAppWithEpics(page);
    await settleForScreenshot(page);

    await expect(page).toHaveScreenshot('timeline-with-epics.png', {
      fullPage: false,
      maxDiffPixelRatio: 0.05,
    });
  });
});

// ============================================================================
// EPIC CLICK OPENS RIGHT DRAWER TESTS (Requirement 6.3)
// ============================================================================

test.describe('Epic Click Opens Right Drawer Tests', () => {
  test.beforeAll(() => {
    console.log(`\n🖱️ Epic Click Opens Right Drawer Tests\n`);
  });

  test('should open right drawer when epic item is clicked', async ({ page }) => {
    await loadAppWithEpics(page);
    await expectRightDrawer(page, 'closed');

    await clickEpicItem(page);

    await expectRightDrawer(page, 'open');
  });

  test('should display epic content in right drawer', async ({ page }) => {
    await loadAppWithEpics(page);

    const epic = await clickEpicItem(page);
    await expectRightDrawer(page, 'open');

    // The drawer is titled with the epic and shows its Wikipedia article
    await expect(page.locator('[data-testid="right-drawer-title"]')).toHaveText(epic);
    const article = page.locator('[data-testid="right-drawer"] [data-testid="article-iframe"]');
    await expect(article).toBeVisible();
    await expect(article).toHaveAttribute('src', /^https:\/\/en\.wikipedia\.org\/wiki\/.+/);
  });

  test('should close right drawer when close button is clicked', async ({ page }) => {
    await loadAppWithEpics(page);

    await clickEpicItem(page);
    await expectRightDrawer(page, 'open');

    // The announcement banner is a fixed strip over the top of the page. The
    // drawer starts below it, so the close button is clickable with the banner
    // still shown (the banner once covered the button's centre).
    await expect(page.getByRole('banner')).toBeVisible();
    await page.locator('[data-testid="right-drawer-close"]').click();

    await expectRightDrawer(page, 'closed');
    await expect(page).not.toHaveURL(/[?&](type|value)=/);
  });
});

// ============================================================================
// EPIC TYPE FILTERING TESTS (Requirement 7.3)
// ============================================================================

test.describe('Epic Type Filtering Tests', () => {
  test.beforeAll(() => {
    console.log(`\n🔍 Epic Type Filtering Tests\n`);
  });

  test('should have Epics section in Layers menu', async ({ page }) => {
    await loadApp(page);
    await openLayersMenu(page);

    await expect(page.locator('[data-testid="epics-section"]')).toBeVisible();
    await expect(page.locator('[data-testid="epics-section-toggle"]')).toHaveAttribute(
      'aria-expanded',
      'true'
    );
    await expect(page.locator('[data-testid="epic-filters"]')).toBeVisible();
  });

  test('should have epic type toggles in Epics section', async ({ page }) => {
    await loadApp(page);
    await openLayersMenu(page);

    await expect(page.locator('[data-testid^="epic-filter-"]')).toHaveText([
      /Wars/,
      /Empires/,
      /Religion/,
      /Culture/,
      /People/,
      /Other/,
    ]);
    for (const type of EPIC_TYPES) {
      await expect(page.locator(`[data-testid="epic-filter-${type}"]`)).toBeVisible();
    }

    // Every type is off by default, so the timeline shows no epic items
    await expectAllEpicCheckboxes(page, false);
    await expect(page.locator(EPIC_ITEM)).toHaveCount(0);
  });

  test('should filter epic items when type toggle is disabled', async ({ page }) => {
    await loadAppWithEpics(page);

    // "Empires" controls the items of subtype ei
    const empireItems = page.locator(`${EPIC_ITEM}.timelineItem_ei`);
    const allItems = page.locator(EPIC_ITEM);
    const initialEmpireCount = await empireItems.count();
    const initialCount = await allItems.count();
    expect(initialEmpireCount).toBeGreaterThan(0);

    await openLayersMenu(page);
    await expect(epicCheckbox(page, 'empire')).toBeChecked();
    await epicCheckbox(page, 'empire').uncheck();

    // Only those items leave the timeline, and the URL drops the type
    await expect(empireItems).toHaveCount(0);
    await expect(allItems).toHaveCount(initialCount - initialEmpireCount);
    await expect(page).toHaveURL(/epics=war%2Creligion%2Cculture%2Cperson%2Cother/);

    // Enabling the type again brings them back
    await epicCheckbox(page, 'empire').check();
    await expect(empireItems).toHaveCount(initialEmpireCount);
  });

  test('should show each type\'s own items: Wars shows wars, Empires shows empires', async ({ page }) => {
    // "Wars" once showed nothing and the wars appeared under "Other": the
    // API's subtype for wars (ew) was not mapped to the war type.
    const cases = [
      { type: 'war', subtypeClass: 'timelineItem_ew' },
      { type: 'empire', subtypeClass: 'timelineItem_ei' },
    ] as const;
    for (const { type, subtypeClass } of cases) {
      // A new document each time: the epics parameter is read when the app starts
      await page.goto('about:blank');
      await loadApp(page, 1000, `epics=${type}`);
      const items = page.locator(EPIC_ITEM);
      await expect(items.first()).toBeVisible({ timeout: 20_000 });
      const total = await items.count();
      expect(total).toBeGreaterThan(0);
      await expect(page.locator(`${EPIC_ITEM}.${subtypeClass}`)).toHaveCount(total);
    }

    // No war is left for "Other"
    await page.goto('about:blank');
    await loadApp(page, 1000, 'epics=other');
    await expect(page.locator('[data-testid="vis-timeline"]')).toBeVisible();
    await expect(page.locator(`${EPIC_ITEM}.timelineItem_ew`)).toHaveCount(0);
  });

  test('should have Check All / Uncheck All buttons for epic filters', async ({ page }) => {
    // Nothing enabled: the button offers to check all
    await loadApp(page);
    await openLayersMenu(page);
    const toggleAllButton = page.locator('[data-testid="toggle-all-epics"]');
    await expect(toggleAllButton).toBeVisible();
    await expect(toggleAllButton).toHaveText('Check All');
    await expect(toggleAllButton).toHaveAttribute('aria-label', 'Check all epic types');

    // Some enabled: it still offers to check all
    await epicCheckbox(page, 'war').check();
    await expect(toggleAllButton).toHaveText('Check All');

    // Every type enabled: the button offers to uncheck all
    for (const type of EPIC_TYPES) {
      await epicCheckbox(page, type).check();
    }
    await expect(toggleAllButton).toHaveText('Uncheck All');
    await expect(toggleAllButton).toHaveAttribute('aria-label', 'Uncheck all epic types');
  });

  test('should uncheck all epic types when Uncheck All is clicked', async ({ page }) => {
    await loadAppWithEpics(page);
    await openLayersMenu(page);
    await expectAllEpicCheckboxes(page, true);

    const toggleAllButton = page.locator('[data-testid="toggle-all-epics"]');
    await expect(toggleAllButton).toHaveText('Uncheck All');
    await toggleAllButton.click();

    await expectAllEpicCheckboxes(page, false);
    await expect(toggleAllButton).toHaveText('Check All');
    await expect(page.locator(EPIC_ITEM)).toHaveCount(0);
    await expect(page).not.toHaveURL(/epics=/);
  });

  test('should check all epic types when Check All is clicked', async ({ page }) => {
    await loadApp(page);
    await openLayersMenu(page);
    await expectAllEpicCheckboxes(page, false);

    const toggleAllButton = page.locator('[data-testid="toggle-all-epics"]');
    await expect(toggleAllButton).toHaveText('Check All');
    await toggleAllButton.click();

    await expectAllEpicCheckboxes(page, true);
    await expect(toggleAllButton).toHaveText('Uncheck All');
    await expect(page.locator(EPIC_ITEM).first()).toBeVisible();
    await expect(page).toHaveURL(/epics=war%2Cempire%2Creligion%2Cculture%2Cperson%2Cother/);
  });
});

// ============================================================================
// COMBINED EPIC ITEMS TESTS
// ============================================================================

test.describe('Combined Epic Items Tests', () => {
  test.beforeAll(() => {
    console.log(`\n🎛️ Combined Epic Items Tests\n`);
  });

  test('should persist epic filter settings during navigation', async ({ page }) => {
    await loadApp(page);
    await openLayersMenu(page);

    // Enable one type
    await epicCheckbox(page, 'empire').check();
    await expect(page).toHaveURL(/epics=empire/);

    // Navigate to a different year with the timeline's century buttons
    await page.getByRole('button', { name: 'Jump to year 1500' }).click();
    await expect(page.getByTitle('Click to select exact year')).toHaveText('1500');
    await expect(page).toHaveURL(/year=1500/);

    // The filter is unchanged, in the menu and in the URL
    await expect(epicCheckbox(page, 'empire')).toBeChecked();
    for (const type of EPIC_TYPES.filter((t) => t !== 'empire')) {
      await expect(epicCheckbox(page, type)).not.toBeChecked();
    }
    await expect(page).toHaveURL(/epics=empire/);
  });

  test('should capture full application with epic filters visible', async ({ page }) => {
    await loadApp(page);
    await openLayersMenu(page);
    await page.locator('[data-testid="epic-filters"]').scrollIntoViewIfNeeded();
    await settleForScreenshot(page);

    await expect(page).toHaveScreenshot('epic-filters-visible.png', {
      fullPage: false,
      maxDiffPixelRatio: 0.05,
    });
  });

  test('should show/hide epic items based on filter state', async ({ page }) => {
    await loadAppWithEpics(page);
    await settleForScreenshot(page);

    // Screenshot with all epics visible
    await expect(page).toHaveScreenshot('epics-all-visible.png', {
      fullPage: false,
      maxDiffPixelRatio: 0.05,
    });

    // Open Layers menu and uncheck all epic types
    await openLayersMenu(page);
    await page.locator('[data-testid="toggle-all-epics"]').click();
    await expect(page.locator(EPIC_ITEM)).toHaveCount(0);

    // Close menu for clean screenshot
    await closeLayersMenu(page);
    await settleForScreenshot(page);

    // Screenshot with no epics visible
    await expect(page).toHaveScreenshot('epics-none-visible.png', {
      fullPage: false,
      maxDiffPixelRatio: 0.05,
    });
  });
});

// ============================================================================
// VISUAL REGRESSION TESTS FOR EPIC ITEMS
// ============================================================================

test.describe('Epic Items Visual Regression Tests', () => {
  test.beforeAll(() => {
    console.log(`\n📸 Epic Items Visual Regression Tests\n`);
  });

  test('should capture timeline at year 1000 with epics', async ({ page }) => {
    await loadAppWithEpics(page, 1000);
    await settleForScreenshot(page);

    await expect(page).toHaveScreenshot('epics-year-1000.png', {
      fullPage: false,
      maxDiffPixelRatio: 0.05,
    });
  });

  test('should capture timeline at year 1500 with epics', async ({ page }) => {
    await loadAppWithEpics(page, 1500);
    await settleForScreenshot(page);

    await expect(page).toHaveScreenshot('epics-year-1500.png', {
      fullPage: false,
      maxDiffPixelRatio: 0.05,
    });
  });

  test('should capture right drawer with epic content', async ({ page }) => {
    // Fix the linked place for the camera snapshot; the live catalogue changes.
    await page.route('**/metadata/links/getLinked?*', (route) =>
      route.fulfill({ json: { map: [{ geometry: { type: 'Point', coordinates: [9.5, 52] } }] } })
    );
    await loadAppWithEpics(page);

    const epic = await clickEpicItem(page);
    await expectRightDrawer(page, 'open');
    await expect(page.locator('[data-testid="right-drawer-title"]')).toHaveText(epic);
    const article = page.locator('[data-testid="right-drawer"] [data-testid="article-iframe"]');
    await expect(article).toBeVisible();

    // The timeline zooms to the epic under the pointer; park the pointer on an
    // empty part of the sidebar so no item tooltip is showing
    await page.mouse.move(25, 400);
    // The click moves the year to the epic and flies the map to it
    await settleForScreenshot(page);

    await expect(page).toHaveScreenshot('epic-right-drawer.png', {
      fullPage: false,
      maxDiffPixelRatio: 0.05,
      // The article is a live Wikipedia page
      mask: [article],
    });
  });
});
