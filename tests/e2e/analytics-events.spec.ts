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
  getLayer: (id: string) => unknown;
  getSource: (id: string) => unknown;
  isSourceLoaded: (id: string) => boolean;
  isMoving: () => boolean;
}

interface Point {
  x: number;
  y: number;
}

type MapFeatureKind = 'province' | 'marker' | 'label';

/** The sources the app fills itself: provinces, markers and the labels of the empires. */
const OWN_SOURCES = ['provinces', 'markers', 'area-label-lines', 'area-labels'];
const LABEL_LAYERS = ['area-labels-layer', 'area-labels-points'];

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
 * Waits until the app's own data is on the map and the map stands still: the
 * app reports its provinces as drawn (`data-map-state="ready"`), MapLibre has
 * worked through the provinces, markers and labels it was given, and two frames
 * have passed for it to place the labels and icons. The basemap is not waited
 * for (so not MapLibre's `idle` event either): its tiles can take minutes, and
 * the app does not wait for them (docs/adr/0001-openfreemap-hosted-basemaps.md).
 */
async function waitForOwnMapData(page: Page): Promise<void> {
  await expect(
    page.getByTestId('map-container'),
    'the map did not get ready: see its data-map-state'
  ).toHaveAttribute('data-map-state', 'ready', { timeout: 30_000 });
  await expect
    .poll(
      () =>
        page.evaluate((sources) => {
          const state = document
            .querySelector('[data-testid="map-container"]')
            ?.getAttribute('data-map-state');
          if (state !== 'ready') return `data-map-state is ${String(state)}`;
          const map = (window as unknown as { __chronasMap?: MapLike }).__chronasMap;
          if (!map) return 'window.__chronasMap is missing';
          if (map.isMoving()) return 'the map is moving';
          // Ask for a source only once the map has it: MapLibre reports an error otherwise
          const open = sources.filter((id) => !map.getSource(id) || !map.isSourceLoaded(id));
          return open.length === 0 ? 'loaded' : `still loading: ${open.join(', ')}`;
        }, OWN_SOURCES),
      { timeout: 30_000, message: 'the map did not finish loading its own sources' }
    )
    .toBe('loaded');
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            resolve();
          });
        });
      })
  );
}

/** How many features of these layers the map has drawn in the current view. */
async function renderedCount(page: Page, layers: string[]): Promise<number> {
  return page.evaluate((wanted) => {
    const map = (window as unknown as { __chronasMap?: MapLike }).__chronasMap;
    if (!map) return 0;
    // MapLibre reports an error for a query that names a layer it does not have yet
    const present = wanted.filter((id) => map.getLayer(id) !== undefined);
    if (present.length === 0) return 0;
    return map.queryRenderedFeatures(undefined, { layers: present }).length;
  }, layers);
}

/**
 * Opens the app and waits for everything that can lie on top of a province:
 * the markers of the year 1000 and the labels of the empires. Both arrive
 * after the provinces (the labels need /metadata as well). A click point picked
 * before that can have a marker or a label on it at the click, and a marker
 * may not be drawn yet. A year for which the API has no markers is fine.
 */
async function openAppWithMarkersAndLabels(page: Page): Promise<void> {
  const [response] = await Promise.all([
    page.waitForResponse(
      (candidate) => {
        const url = new URL(candidate.url());
        return (
          candidate.request().method() === 'GET' &&
          url.pathname.endsWith('/markers') &&
          url.searchParams.get('year') === '1000' &&
          url.searchParams.has('limit')
        );
      },
      { timeout: 30_000 }
    ),
    openApp(page),
  ]);
  expect(
    response.ok(),
    `the markers request failed: ${String(response.status())} ${response.url()}`
  ).toBe(true);
  const markers: unknown = await response.json();
  await waitForOwnMapData(page);

  if (Array.isArray(markers) && markers.length > 0) {
    await expect
      .poll(() => renderedCount(page, ['markers-layer']), {
        timeout: 30_000,
        message: `the API sent ${String(markers.length)} marker records for the year 1000, but the map has drawn no marker`,
      })
      .toBeGreaterThan(0);
  }
  await expect
    .poll(() => renderedCount(page, LABEL_LAYERS), {
      timeout: 30_000,
      message: 'the map has drawn no label of an empire',
    })
    .toBeGreaterThan(0);
  await waitForOwnMapData(page);
}

/**
 * A point of the page where a click hits the given kind of map feature and
 * nothing that lies above it. Null while the map has not drawn such a feature.
 */
async function findMapPoint(page: Page, kind: MapFeatureKind): Promise<Point | null> {
  return page.evaluate(
    ({ wanted, labelLayers }) => {
      const map = (window as unknown as { __chronasMap?: MapLike }).__chronasMap;
      if (!map) return null;
      const rect = map.getCanvas().getBoundingClientRect();
      const above = ['markers-layer', 'clusters', ...labelLayers];
      const toPage = (x: number, y: number) => ({ x: rect.left + x, y: rect.top + y });
      // Of all layers, not only of those a click sees (`interactiveLayerIds`):
      // stricter than needed, so a point may be refused, never wrongly accepted
      const topLayer = (x: number, y: number) => map.queryRenderedFeatures([x, y])[0]?.layer.id;

      if (wanted === 'marker') {
        // MapLibre reports an error for a query that names a layer it does not have yet
        if (!map.getLayer('markers-layer')) return null;
        for (const feature of map.queryRenderedFeatures(undefined, { layers: ['markers-layer'] })) {
          if (feature.geometry.type !== 'Point') continue;
          const projected = map.project(feature.geometry.coordinates as [number, number]);
          const x = Math.round(projected.x);
          const y = Math.round(projected.y);
          // Away from the sidebar, the banner and the timeline, and the marker on top
          if (x < 80 || x > rect.width - 80 || y < 80 || y > rect.height - 220) continue;
          if (topLayer(x, y) === 'markers-layer') return toPage(x, y);
        }
        return null;
      }

      if (wanted === 'label') {
        // The name of an empire, written across its territory. A finer grid than
        // for provinces: a label is a narrow strip.
        const labels = labelLayers.filter((id) => map.getLayer(id) !== undefined);
        if (labels.length === 0) return null;
        for (let column = 0; column <= 25; column++) {
          for (let row = 0; row <= 20; row++) {
            const x = Math.round(rect.width * (0.25 + column * 0.02));
            const y = Math.round(rect.height * (0.2 + row * 0.02));
            if (map.queryRenderedFeatures([x, y], { layers: labels }).length === 0) continue;
            if (labels.includes(topLayer(x, y) ?? '')) return toPage(x, y);
          }
        }
        return null;
      }

      for (let column = 0; column <= 8; column++) {
        for (let row = 0; row <= 7; row++) {
          const x = Math.round(rect.width * (0.3 + column * 0.05));
          const y = Math.round(rect.height * (0.25 + row * 0.05));
          const ids = map.queryRenderedFeatures([x, y]).map((feature) => feature.layer.id);
          if (ids.some((id) => id.endsWith('-fill')) && !ids.some((id) => above.includes(id))) {
            return toPage(x, y);
          }
        }
      }
      return null;
    },
    { wanted: kind, labelLayers: LABEL_LAYERS }
  );
}

/** The point to click, once the map has one: the point the last look found, not a second look. */
async function mapPoint(page: Page, kind: MapFeatureKind): Promise<Point> {
  // An object, because TypeScript would take a `let` set inside the callback for still null
  const found: { point: Point | null } = { point: null };
  await expect
    .poll(
      async () => {
        found.point = await findMapPoint(page, kind);
        return found.point;
      },
      { timeout: 30_000, message: `the map shows no ${kind} to click on` }
    )
    .not.toBeNull();
  if (!found.point) throw new Error(`the map shows no ${kind} to click on`);
  return found.point;
}

/**
 * The helpers above read the map directly. A query that names a layer the map
 * does not have yet makes MapLibre report an error, and the app then shows its
 * map as broken (`data-map-state="error"`) for the rest of the page's life.
 */
async function expectHealthyMap(page: Page): Promise<void> {
  await expect(page.getByTestId('map-container')).toHaveAttribute('data-map-state', 'ready');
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

    await expect
      .poll(() => trackedEvents(page, 'year_change'), { timeout: 5_000 })
      .toEqual([{ name: 'year_change', params: { year: 1500 } }]);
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
    await openAppWithMarkersAndLabels(page);

    const point = await mapPoint(page, 'province');
    await page.mouse.click(point.x, point.y);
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
    await expectHealthyMap(page);
  });

  test('select_area for a click on the label of an empire', async ({ page }) => {
    // Labels lie above the markers, so this test does not wait for them
    await openApp(page);
    await waitForOwnMapData(page);

    const point = await mapPoint(page, 'label');
    await page.mouse.click(point.x, point.y);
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
    await expectHealthyMap(page);
  });

  test('select_marker for a click on a marker', async ({ page }) => {
    await openAppWithMarkersAndLabels(page);

    const point = await mapPoint(page, 'marker');
    await page.mouse.click(point.x, point.y);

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
    await expectHealthyMap(page);
  });
});

/** Athens in 1000: the Byzantine Empire (`BYZ`) rules it; data from the production API. */
const STORY_LINK = '/#/?year=1000&type=area&value=Athens';

async function openStory(page: Page): Promise<void> {
  await openApp(page, STORY_LINK);
  await expect(page.getByTestId('right-drawer')).toHaveClass(/open/, { timeout: 30_000 });
  await expect(page.getByTestId('story-chart')).toBeVisible({ timeout: 30_000 });
}

/** A 1x1 PNG for the mocked Wikimedia pictures. */
const PIXEL_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64'
);

/** A point record of getLinked, as the API sends it. */
function linkedFeature(properties: Record<string, unknown>): unknown {
  return { type: 'Feature', properties, geometry: { type: 'Point', coordinates: [23.73, 37.98] } };
}

/**
 * The linked records of the Byzantine Empire, mocked: every record has
 * coordinates, so each picture has "Show on the map" and each row of "At this
 * time" flies the map, whatever the production data holds today. The pictures
 * themselves are served locally.
 */
async function mockStoryLinks(page: Page): Promise<void> {
  await page.route(
    (url) =>
      url.pathname.endsWith('/v1/metadata/links/getLinked') &&
      url.searchParams.get('source') === '1:ae|ruler|BYZ',
    (route) =>
      route.fulfill({
        json: {
          map: [
            linkedFeature({
              n: 'Battle of Kleidion',
              w: 'Battle_of_Kleidion',
              y: 1005,
              t: 'b',
              ct: 'marker',
            }),
            linkedFeature({
              n: 'Basil II',
              w: 'Basil_II',
              y: 958,
              end: 1025,
              t: 'p',
              ct: 'marker',
            }),
          ],
          media: [
            linkedFeature({
              n: 'Justin II',
              id: 'https://upload.wikimedia.org/wikipedia/commons/f/f9/Justin_II.jpg',
              w: 'Justin_II',
              y: 990,
              t: 'people',
              ct: 'metadata',
            }),
            linkedFeature({
              n: 'Anatolios',
              id: 'https://upload.wikimedia.org/wikipedia/commons/2/27/Anatolios.jpg',
              w: 'Anatolios',
              y: 1010,
              t: 'artefacts',
              ct: 'metadata',
            }),
          ],
        },
      })
  );
  await page.route('https://upload.wikimedia.org/**', (route) =>
    route.fulfill({ contentType: 'image/png', body: PIXEL_PNG })
  );
}

test.describe('Analytics events of the ruler story (issue #17)', () => {
  test('story_chart_drag once per burst, for arrow keys and for a pointer drag', async ({
    page,
  }) => {
    await openStory(page);
    const chart = page.getByTestId('story-chart');

    await chart.focus();
    for (let i = 0; i < 3; i += 1) await page.keyboard.press('ArrowRight');
    // Bundled: one event after the pause, with the first and the last year
    await expect.poll(() => trackedEvents(page, 'story_chart_drag')).toHaveLength(1);
    const [keys] = await trackedEvents(page, 'story_chart_drag');
    expect(keys?.params).toEqual({
      entity_type: 'ruler',
      entity_id: 'BYZ',
      from_year: 1000,
      to_year: 1015,
    });

    const box = await chart.boundingBox();
    if (!box) throw new Error('the story chart has no box');
    const y = box.y + box.height / 2;
    await page.mouse.move(box.x + box.width * 0.3, y);
    await page.mouse.down();
    for (let i = 1; i <= 5; i += 1) await page.mouse.move(box.x + box.width * (0.3 + i * 0.08), y);
    await page.mouse.up();

    await expect.poll(() => trackedEvents(page, 'story_chart_drag')).toHaveLength(2);
    await page.waitForTimeout(1_500);
    const drags = await trackedEvents(page, 'story_chart_drag');
    expect(drags).toHaveLength(2);
    const drag = drags[1]?.params;
    expect(drag).toMatchObject({ entity_type: 'ruler', entity_id: 'BYZ', from_year: 1015 });
    expect(Object.keys(drag ?? {}).sort()).toEqual([
      'entity_id',
      'entity_type',
      'from_year',
      'to_year',
    ]);
    // The drag ended right of where it started, at the year the caption shows
    expect(Number(drag?.['to_year'])).toBeGreaterThan(Number(drag?.['from_year']));
    await expect(page.getByTestId('story-caption')).toContainText(String(drag?.['to_year']));
  });

  test('story_view_change for a switch of the visitor, not for the first view', async ({
    page,
  }) => {
    await openStory(page);
    await page.waitForTimeout(1_500);
    expect(await trackedEvents(page, 'story_view_change')).toEqual([]);

    await page.getByTestId('story-view-article').click();
    await page.getByTestId('story-view-story').click();

    await expect.poll(() => trackedEvents(page, 'story_view_change')).toHaveLength(2);
    expect((await trackedEvents(page, 'story_view_change')).map((event) => event.params)).toEqual([
      { entity_id: 'BYZ', view: 'article' },
      { entity_id: 'BYZ', view: 'story' },
    ]);
  });

  test('story_picture_open from the strip and the gallery, story_show_on_map from a picture', async ({
    page,
  }) => {
    await mockStoryLinks(page);
    await openStory(page);

    await page.getByTestId('strip-tile').first().click();
    await expect(page.getByTestId('picture-view')).toBeVisible();
    await page.getByTestId('picture-view-close').click();
    await expect(page.getByTestId('picture-view')).toHaveCount(0);

    // The two pictures of the mock, not the production data
    await expect(page.getByTestId('story-pictures-all')).toContainText('2');
    await page.getByTestId('story-pictures-all').click();
    await expect(page.getByTestId('story-gallery')).toBeVisible();
    await page.getByTestId('gallery-tile').first().click();
    await expect(page.getByTestId('picture-view')).toBeVisible();

    const opened = (await trackedEvents(page, 'story_picture_open')).map((event) => event.params);
    expect(opened).toEqual([
      { entity_id: 'BYZ', picture_kind: expect.any(String), place: 'strip' },
      { entity_id: 'BYZ', picture_kind: expect.any(String), place: 'gallery' },
    ]);
    expect(await trackedEvents(page, 'story_show_on_map')).toEqual([]);

    await page.getByTestId('picture-view-map').click();
    await expect(page.getByTestId('picture-view')).toHaveCount(0);
    const shown = await trackedEvents(page, 'story_show_on_map');
    expect(shown.map((event) => event.params)).toEqual([
      { entity_id: 'BYZ', item_kind: opened[1]?.['picture_kind'], place: 'picture' },
    ]);
  });

  test('story_complete and story_next_click follow playback and the explicit choice', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await openApp(page, '/?utm_source=test#/?year=1271&type=area&value=Altai&story=KHA');
    const next = page.getByTestId('story-next');
    const play = page.getByTestId('story-play');
    await expect(play).toBeVisible({ timeout: 30000 });
    await expect(next).toHaveCount(0);
    await play.click();
    await expect(next).toHaveAccessibleName(/Next story.*Golden Horde.*1300/);
    await expect(page.getByTestId('story-chart')).toHaveAttribute('aria-valuenow', '1272');
    await expect(page).toHaveURL(/year=1272/);
    expect((await trackedEvents(page, 'story_complete')).map((e) => e.params)).toEqual([
      { entity_type: 'ruler', entity_id: 'KHA', from_year: 1271, to_year: 1272 },
    ]);
    expect(await trackedEvents(page, 'story_next_click')).toEqual([]);
    await next.click();
    await expect(page.getByTestId('story-chart')).toHaveAttribute('aria-valuenow', '1300', {
      timeout: 30000,
    });
    await expect(page.getByTestId('story-header')).toContainText('Golden Horde');
    await expect(page.getByTestId('story-play')).not.toHaveAttribute('data-playing', 'true');
    const url = new URL(page.url());
    expect(url.searchParams.get('utm_source')).toBe('test');
    const params = new URLSearchParams(url.hash.slice(3));
    expect(params.get('story')).toBe('GLH');
    expect(params.get('value')).toBe('Sarai');
    expect((await trackedEvents(page, 'story_next_click')).map((e) => e.params)).toEqual([
      { entity_type: 'ruler', entity_id: 'KHA', next_entity_id: 'GLH', to_year: 1300 },
    ]);
    await page.goBack();
    await expect(page.getByTestId('story-chart')).toHaveAttribute('aria-valuenow', '1272');
    await expect(next).toHaveCount(0);
    expect(await trackedEvents(page, 'story_complete')).toHaveLength(1);
    expect(await trackedEvents(page, 'story_next_click')).toHaveLength(1);
    expect(await trackedEvents(page, 'story_play')).toHaveLength(1);
  });

  test('story_play once per start, none for Pause or the steps, again for a new start (#116)', async ({
    page,
  }) => {
    await openStory(page);
    const chart = page.getByTestId('story-chart');
    const play = page.getByTestId('story-play');

    await play.click();
    await expect(play).toHaveAccessibleName(/^Pause the history of /);
    await expect.poll(() => trackedEvents(page, 'story_play')).toHaveLength(1);
    const [first] = await trackedEvents(page, 'story_play');
    expect(first?.params).toMatchObject({
      entity_type: 'ruler',
      entity_id: 'BYZ',
      from_year: 1000,
    });
    expect(Object.keys(first?.params ?? {}).sort()).toEqual([
      'entity_id',
      'entity_type',
      'from_year',
      'to_year',
    ]);
    const last = Number(first?.params['to_year']);
    expect(last).toBeGreaterThan(1000);

    // A few steps, then Pause: no event for either
    await expect(chart).not.toHaveAttribute('aria-valuenow', '1000', { timeout: 10_000 });
    await play.click();
    await expect(play).toHaveAccessibleName(/^Play its history: /);
    const paused = Number(await chart.getAttribute('aria-valuenow'));
    expect(paused).toBeGreaterThan(1000);
    await page.waitForTimeout(1_500);
    expect(await trackedEvents(page, 'story_play')).toHaveLength(1);
    expect(await trackedEvents(page, 'year_change')).toEqual([]);

    // Play again: a new play from the paused year
    await play.click();
    await expect.poll(() => trackedEvents(page, 'story_play')).toHaveLength(2);
    const plays = await trackedEvents(page, 'story_play');
    expect(plays[1]?.params).toEqual({
      entity_type: 'ruler',
      entity_id: 'BYZ',
      from_year: paused,
      to_year: last,
    });
    await play.click();
    await page.waitForTimeout(1_500);
    expect(await trackedEvents(page, 'story_play')).toHaveLength(2);
    expect(await trackedEvents(page, 'year_change')).toEqual([]);
  });

  test('story_show_on_map for a row of "At this time" that flies the map', async ({ page }) => {
    await mockStoryLinks(page);
    await openStory(page);
    const row = page.locator('button[data-testid="at-this-time-row"]').first();
    await row.scrollIntoViewIfNeeded();
    await row.click();

    await expect.poll(() => trackedEvents(page, 'story_show_on_map')).toHaveLength(1);
    const [shown] = await trackedEvents(page, 'story_show_on_map');
    expect(shown?.params).toEqual({
      entity_id: 'BYZ',
      // The battle of the mock: events come first
      item_kind: 'battles',
      place: 'at_this_time',
    });
  });
});
