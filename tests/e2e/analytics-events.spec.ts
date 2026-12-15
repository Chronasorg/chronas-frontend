/**
 * Custom Google Analytics events (issue #83).
 *
 * The dev server has no measurement ID, so Google Analytics is not loaded and
 * nothing leaves the browser. The spec defines `window.gtag` itself, before the
 * app starts, and checks which events the app hands to it.
 *
 * Run with: npx playwright test tests/e2e/analytics-events.spec.ts
 */

import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';

test.setTimeout(90_000);

type EventParams = Record<string, string | number | boolean>;
interface TrackedEvent {
  name: string;
  params: EventParams;
}

interface MapLike {
  queryRenderedFeatures: (
    point?: [number, number],
    options?: { layers?: string[] }
  ) => { layer: { id: string }; geometry: { type: string; coordinates: unknown } }[];
  project: (lngLat: [number, number]) => { x: number; y: number };
  getCanvas: () => HTMLCanvasElement;
}

/** Records `gtag()` calls, and starts with all markers visible and unclustered. */
async function recordGtag(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const calls: unknown[][] = [];
    const w = window as unknown as { __gtagCalls: unknown[][]; gtag: (...args: unknown[]) => void };
    w.__gtagCalls = calls;
    w.gtag = (...args: unknown[]) => {
      calls.push(args);
    };
    if (!localStorage.getItem('chs_ui_preferences')) {
      localStorage.setItem(
        'chs_ui_preferences',
        JSON.stringify({ state: { theme: 'light', locale: 'en', detailLevel: 'high' }, version: 2 })
      );
    }
  });
}

async function trackedEvents(page: Page, name?: string): Promise<TrackedEvent[]> {
  const events = await page.evaluate(() =>
    (window as unknown as { __gtagCalls: unknown[][] }).__gtagCalls
      .filter((call) => call[0] === 'event')
      .map((call) => ({ name: call[1] as string, params: call[2] as EventParams }))
  );
  return name ? events.filter((event) => event.name === name) : events;
}

async function openApp(page: Page, url = '/#/?year=1000'): Promise<void> {
  await recordGtag(page);
  await page.goto(url);
  await page.waitForSelector('[data-testid="app-shell"]', { timeout: 30_000 });
  await page.waitForSelector('[data-testid="map-container"] .maplibregl-canvas', {
    timeout: 30_000,
  });
  await page.waitForSelector('[data-testid="nav-item-layers"]', { timeout: 10_000 });
}

/**
 * A point of the page where a click hits the given kind of map feature and
 * nothing that lies above it. Null until the map has drawn such a feature.
 */
async function findMapPoint(
  page: Page,
  kind: 'province' | 'marker' | 'label'
): Promise<{ x: number; y: number } | null> {
  return page.evaluate((wanted) => {
    const map = (window as unknown as { __chronasMap?: MapLike }).__chronasMap;
    if (!map) return null;
    const rect = map.getCanvas().getBoundingClientRect();
    const above = ['markers-layer', 'clusters', 'area-labels-layer', 'area-labels-points'];
    const toPage = (x: number, y: number) => ({ x: rect.left + x, y: rect.top + y });

    if (wanted === 'marker') {
      for (const feature of map.queryRenderedFeatures(undefined, { layers: ['markers-layer'] })) {
        if (feature.geometry.type !== 'Point') continue;
        const { x, y } = map.project(feature.geometry.coordinates as [number, number]);
        // Away from the sidebar, the banner and the timeline, and the marker on top
        if (x < 80 || x > rect.width - 80 || y < 80 || y > rect.height - 220) continue;
        if (map.queryRenderedFeatures([x, y])[0]?.layer.id === 'markers-layer') return toPage(x, y);
      }
      return null;
    }

    if (wanted === 'label') {
      // The name of an empire, written across its territory. A finer grid than
      // for provinces: a label is a narrow strip.
      const labels = ['area-labels-layer', 'area-labels-points'];
      for (let fx = 0.25; fx <= 0.75; fx += 0.02) {
        for (let fy = 0.2; fy <= 0.6; fy += 0.02) {
          const x = rect.width * fx;
          const y = rect.height * fy;
          const top = map.queryRenderedFeatures([x, y])[0]?.layer.id;
          if (top !== undefined && labels.includes(top)) return toPage(x, y);
        }
      }
      return null;
    }

    for (let fx = 0.3; fx <= 0.7; fx += 0.05) {
      for (let fy = 0.25; fy <= 0.6; fy += 0.05) {
        const x = rect.width * fx;
        const y = rect.height * fy;
        const ids = map.queryRenderedFeatures([x, y]).map((feature) => feature.layer.id);
        if (ids.some((id) => id.endsWith('-fill')) && !ids.some((id) => above.includes(id))) {
          return toPage(x, y);
        }
      }
    }
    return null;
  }, kind);
}

/**
 * The markers arrive after the provinces, and the map draws them again when a
 * second response replaces them. A point picked before that can have a marker
 * on it at the click, and a marker can be gone for a moment. Wait until the
 * same number of markers was drawn three looks in a row.
 */
async function waitForSettledMarkers(page: Page): Promise<void> {
  let previous = -1;
  let unchanged = 0;
  await expect
    .poll(
      async () => {
        const count = await page.evaluate(() => {
          const map = (window as unknown as { __chronasMap?: MapLike }).__chronasMap;
          return map?.queryRenderedFeatures(undefined, { layers: ['markers-layer'] }).length ?? 0;
        });
        unchanged = count > 0 && count === previous ? unchanged + 1 : 0;
        previous = count;
        return unchanged;
      },
      { timeout: 30_000, intervals: [400] }
    )
    .toBeGreaterThanOrEqual(2);
}

/** Every parameter of select_area, sorted: a misspelled or extra name fails the test. */
const SELECT_AREA_PARAMS = ['area_id', 'area_type', 'dimension', 'method', 'year'];

test.describe('Analytics events', () => {
  test('sends no custom event while the app loads', async ({ page }) => {
    await openApp(page);
    await page.waitForTimeout(2_500);

    const names = (await trackedEvents(page)).map((event) => event.name);
    // page_view comes from useAnalytics; nothing the visitor did not do
    expect(names.filter((name) => name !== 'page_view')).toEqual([]);
  });

  test('sends no custom event for a link that opens an area in another year', async ({ page }) => {
    await openApp(page, '/#/?year=1789&type=area&value=France');
    await expect(page.getByTestId('right-drawer-title')).toContainText('France', {
      timeout: 15_000,
    });
    await page.waitForTimeout(2_500);

    // The link chose the year and the area, not the visitor
    const names = (await trackedEvents(page)).map((event) => event.name);
    expect(names.filter((name) => name !== 'page_view')).toEqual([]);
  });

  test('support_open and patreon_click', async ({ page, context }) => {
    // The link opens patreon.com in a new tab; the test does not need the site
    await context.route('https://www.patreon.com/**', (route) => route.abort());
    await openApp(page);

    await page.getByTestId('nav-item-support').click();
    await expect(page.getByTestId('support-dialog')).toBeVisible();
    expect(await trackedEvents(page, 'support_open')).toHaveLength(1);

    const popup = context.waitForEvent('page');
    await page.getByTestId('support-patreon-button').click();
    await (await popup).close();

    expect(await trackedEvents(page, 'patreon_click')).toEqual([
      { name: 'patreon_click', params: { link: 'button' } },
    ]);
  });

  test('language_change and share_copy', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await openApp(page);
    await page.getByTestId('nav-item-settings').click();

    await page.getByTestId('share-copy-link').click();
    await expect.poll(() => trackedEvents(page, 'share_copy')).toHaveLength(1);

    await page.getByTestId('language-select').selectOption('de');
    expect(await trackedEvents(page, 'language_change')).toEqual([
      { name: 'language_change', params: { new_language: 'de', previous_language: 'en' } },
    ]);
  });

  test('layer_change for area colour, markers, epics and basemap', async ({ page }) => {
    await openApp(page);
    await page.getByTestId('nav-item-layers').click();
    await expect(page.getByTestId('layers-content')).toBeVisible();

    await page.getByTestId('area-radio-religion').click();
    await page.getByTestId('toggle-all-markers').click();
    await page.getByTestId('epic-filter-war').locator('input').check();
    await page.getByTestId('advanced-section-toggle').click();
    await page.getByTestId('basemap-select').selectOption('light');

    const changes = (await trackedEvents(page, 'layer_change')).map((event) => event.params);
    // Colour and label are locked together: one click, one event
    expect(changes.filter((params) => String(params['layer']).startsWith('area_'))).toEqual([
      { layer: 'area_color', layer_value: 'religion' },
    ]);
    // One event for all marker types, not one per type
    expect(changes.filter((params) => params['layer'] === 'marker')).toEqual([
      { layer: 'marker', layer_value: 'all', enabled: false },
    ]);
    expect(changes).toContainEqual({ layer: 'epic', layer_value: 'war', enabled: true });
    expect(changes).toContainEqual({ layer: 'basemap', layer_value: 'light' });
  });

  test('year_change once for a year typed into the year dialog', async ({ page }) => {
    await openApp(page);

    await page.locator('button[title="Click to select exact year"]').click();
    await page.getByTestId('year-dialog-input').fill('1500');
    await page.getByTestId('year-dialog-search').click();

    await expect.poll(() => trackedEvents(page, 'year_change'), { timeout: 5_000 }).toEqual([
      { name: 'year_change', params: { year: 1500 } },
    ]);
  });

  test('autoplay_start, and no year_change for the steps of autoplay', async ({ page }) => {
    await openApp(page);

    await page.getByTestId('nav-item-play').click();
    await expect(page.getByTestId('autoplay-menu')).toBeVisible();
    await page.getByTestId('autoplay-start-button').click();

    // The menu starts the autoplay in a timeout, after it has validated its inputs
    await expect.poll(() => trackedEvents(page, 'autoplay_start')).toHaveLength(1);
    const starts = await trackedEvents(page, 'autoplay_start');
    expect(starts[0]?.params).toMatchObject({ direction: 'forward' });
    expect(typeof starts[0]?.params['step_years']).toBe('number');

    // A few steps of the autoplay later
    await page.waitForTimeout(3_500);
    expect(await trackedEvents(page, 'year_change')).toEqual([]);

    // Stop it again
    await page.getByTestId('nav-item-play').click();
  });

  test('search without the query text, and select_area for a picked result', async ({ page }) => {
    await openApp(page);
    await page.getByTestId('nav-item-search').click();
    await page.getByTestId('search-input').fill('rom');
    await expect(page.locator('[data-testid^="search-province-"]').first()).toBeVisible();

    await expect.poll(() => trackedEvents(page, 'search'), { timeout: 5_000 }).toHaveLength(1);
    const [search] = await trackedEvents(page, 'search');
    expect(search?.params['query_length']).toBe(3);
    expect(search?.params['result_count']).toBeGreaterThan(0);
    expect(JSON.stringify(search)).not.toContain('rom');

    await page.locator('[data-testid^="search-province-"]').first().click();
    const selections = await trackedEvents(page, 'select_area');
    expect(selections).toHaveLength(1);
    expect(selections[0]?.params).toMatchObject({
      area_type: 'province',
      method: 'search',
      year: 1000,
    });
    expect(Object.keys(selections[0]?.params ?? {}).sort()).toEqual(SELECT_AREA_PARAMS);
  });

  test('select_area for a click on a province', async ({ page }) => {
    await openApp(page);
    await waitForSettledMarkers(page);

    await expect.poll(() => findMapPoint(page, 'province'), { timeout: 30_000 }).not.toBeNull();
    const point = await findMapPoint(page, 'province');
    await page.mouse.click(point?.x ?? 0, point?.y ?? 0);
    await expect(page.getByTestId('right-drawer-title')).toBeVisible();

    const selections = await trackedEvents(page, 'select_area');
    expect(selections).toHaveLength(1);
    expect(selections[0]?.params).toMatchObject({
      area_type: 'province',
      dimension: 'ruler',
      method: 'map',
      year: 1000,
    });
    expect(Object.keys(selections[0]?.params ?? {}).sort()).toEqual(SELECT_AREA_PARAMS);
    expect(String(selections[0]?.params['area_id'])).not.toBe('');
  });

  test('select_area for a click on the label of an empire', async ({ page }) => {
    await openApp(page);
    await waitForSettledMarkers(page);

    await expect.poll(() => findMapPoint(page, 'label'), { timeout: 30_000 }).not.toBeNull();
    const point = await findMapPoint(page, 'label');
    await page.mouse.click(point?.x ?? 0, point?.y ?? 0);
    await expect(page.getByTestId('right-drawer-title')).toBeVisible();

    // The label stands for the whole empire, not for the province under it
    const selections = await trackedEvents(page, 'select_area');
    expect(selections).toHaveLength(1);
    expect(selections[0]?.params).toMatchObject({
      area_type: 'entity',
      dimension: 'ruler',
      method: 'label',
      year: 1000,
    });
    expect(Object.keys(selections[0]?.params ?? {}).sort()).toEqual(SELECT_AREA_PARAMS);
    expect(String(selections[0]?.params['area_id'])).not.toBe('');
  });

  test('select_marker for a click on a marker', async ({ page }) => {
    await openApp(page);
    await waitForSettledMarkers(page);

    await expect.poll(() => findMapPoint(page, 'marker'), { timeout: 30_000 }).not.toBeNull();
    const point = await findMapPoint(page, 'marker');
    await page.mouse.click(point?.x ?? 0, point?.y ?? 0);

    await expect.poll(() => trackedEvents(page, 'select_marker')).toHaveLength(1);
    const [selection] = await trackedEvents(page, 'select_marker');
    expect(selection?.params).toMatchObject({ method: 'map', year: 1000 });
    expect(Object.keys(selection?.params ?? {}).sort()).toEqual([
      'marker_id',
      'marker_type',
      'method',
      'year',
    ]);
    expect(String(selection?.params['marker_id'])).not.toBe('');
    expect(await trackedEvents(page, 'select_area')).toEqual([]);
  });
});
