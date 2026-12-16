/**
 * What the app does with links, API data and basemap content it can't rely on.
 *
 * - Drawer links (`?type=area|marker&value=…`) open only what the loaded data
 *   has, under the data's own name (src/utils/drawerDeepLink.ts).
 * - The address keeps working on any path (src/utils/historyUrl.ts); a path
 *   that starts with two slashes is given one on startup.
 * - A malformed entry in the API data costs that entry, not the page
 *   (src/api/sanitize.ts); epic subtypes become known class names only.
 * - Provider stylesheets and TileJSON go through src/config/basemapGuard.ts:
 *   the credits stay as they are, content that fails the checks is not used.
 *
 * API responses are changed with route mocks of the app's own requests; no
 * request leaves for any other host (requests to example.org are recorded and
 * aborted). Reads `window.__chronasMap`, so this suite is dev-server-only.
 *
 * Run with: npx playwright test tests/e2e/input-checks.spec.ts
 */

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';

test.setTimeout(120_000);

const BASE_URL = process.env['BASE_URL'] ?? 'http://localhost:5173';
const ALL_EPICS_QUERY = 'epics=war,empire,religion,culture,person,other';
const EPIC_ITEM = '.vis-item.epic-item';
const PLANET_TILEJSON = 'https://tiles.openfreemap.org/planet';
const POSITRON_STYLE = 'https://tiles.openfreemap.org/styles/positron';
const FIXTURE_DIR = join(dirname(fileURLToPath(import.meta.url)), '../fixtures/openfreemap');

/** The credit MapView adds itself (ATTRIBUTION_OPTIONS in MapView.constants.ts). */
const RELIEF_CREDIT =
  'Relief: <a href="https://www.naturalearthdata.com/" target="_blank" rel="noreferrer">Natural Earth</a>';

/** The part of the MapLibre instance (window.__chronasMap, dev build only) these tests read. */
interface MapHandle {
  getSource: (id: string) => { serialize: () => { data?: unknown } } | undefined;
  getLayer: (id: string) => unknown;
  getStyle: () => { name?: string; sources: Record<string, unknown>; layers: { id: string }[] };
  getPaintProperty: (layerId: string, name: string) => unknown;
  queryRenderedFeatures: (options: { layers: string[] }) => {
    properties: Record<string, unknown> | null;
    layer?: { paint?: Record<string, unknown> };
  }[];
  jumpTo: (options: { center: [number, number]; zoom: number }) => void;
}

type MapWindow = Window & { __chronasMap?: MapHandle };

interface PageWatch {
  /** Uncaught errors of the page */
  pageErrors: string[];
  /** console.error and console.warn messages */
  messages: string[];
  /** Requests to example.org (aborted) */
  outside: string[];
}

/** Records page errors and console messages, and aborts every request to example.org. */
async function watchPage(page: Page): Promise<PageWatch> {
  const watch: PageWatch = { pageErrors: [], messages: [], outside: [] };
  page.on('pageerror', (error) => watch.pageErrors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error' || message.type() === 'warning') {
      watch.messages.push(message.text());
    }
  });
  await page.route(/^https?:\/\/([^/]*\.)?example\.org\//, async (route) => {
    watch.outside.push(route.request().url());
    await route.abort();
  });
  return watch;
}

/** Number of GeoJSON features the app has put into one of its own map sources. */
async function featureCount(page: Page, sourceId: string): Promise<number> {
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

/** The `name` of the marker `id` in the map's `markers` source, which its label shows. */
async function markerFeatureName(page: Page, id: string): Promise<unknown> {
  return page.evaluate((markerId) => {
    const map = (window as MapWindow).__chronasMap;
    try {
      const data = map?.getSource('markers')?.serialize().data;
      const features = (
        data as { features?: { properties?: Record<string, unknown> }[] } | undefined
      )?.features;
      const feature = features?.find((entry) => entry.properties?.['id'] === markerId);
      return feature?.properties?.['name'] ?? null;
    } catch {
      // The style is being swapped
      return null;
    }
  }, id);
}

/** Opens `url` and waits for the shell, the map and the provinces of the year. */
async function openMap(page: Page, url: string): Promise<void> {
  await page.goto(url, { waitUntil: 'load' });
  await expect(page.getByTestId('app-shell')).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('.maplibregl-canvas')).toBeVisible({ timeout: 20_000 });
  await expect.poll(() => featureCount(page, 'provinces'), { timeout: 30_000 }).toBeGreaterThan(0);
}

/** The page shows neither the app's error page nor the map's. */
async function expectNoErrorPage(page: Page, watch: PageWatch): Promise<void> {
  await expect(page.getByTestId('app-error')).toHaveCount(0);
  await expect(page.getByText('Something went wrong')).toHaveCount(0);
  expect(watch.pageErrors).toEqual([]);
  expect(watch.messages.filter((text) => text.includes('failed to render'))).toEqual([]);
}

async function expectDrawerClosed(page: Page): Promise<void> {
  await expect(page.getByTestId('right-drawer')).toHaveAttribute('aria-hidden', 'true');
  await expect(
    page.locator('[data-testid="right-drawer"] [data-testid="article-iframe"]')
  ).toHaveCount(0);
}

/** Sets the hash the way a click on a link or the browser's back button would. */
async function setHash(page: Page, hash: string): Promise<void> {
  await page.evaluate((value) => {
    window.location.hash = value;
  }, hash);
}

async function attributionHtml(page: Page): Promise<string> {
  return page.evaluate(
    () => document.querySelector('.maplibregl-ctrl-attrib-inner')?.innerHTML ?? ''
  );
}

/** `html` the way the browser writes it back (`&copy;` becomes ©). */
async function normalizeHtml(page: Page, html: string): Promise<string> {
  return page.evaluate((value) => {
    const template = document.createElement('template');
    template.innerHTML = value;
    return template.innerHTML;
  }, html);
}

/** Changes the JSON of the app's own requests matching `url`. */
async function mutateJson(
  page: Page,
  url: RegExp | string,
  mutate: (data: any) => unknown
): Promise<void> {
  await page.route(url, async (route) => {
    const response = await route.fetch();
    const data: unknown = await response.json();
    const changed = mutate(data);
    await route.fulfill({
      response,
      body: typeof changed === 'string' ? changed : JSON.stringify(changed),
    });
  });
}

// ---------------------------------------------------------------------------
// Drawer links
// ---------------------------------------------------------------------------

test.describe('Drawer links', () => {
  test('a province link opens the province under its name, with its story and article', async ({
    page,
  }) => {
    const watch = await watchPage(page);
    await openMap(page, `${BASE_URL}/#/?year=1000&type=area&value=Athens`);

    await expect(page.getByTestId('right-drawer')).toHaveAttribute('aria-hidden', 'false');
    await expect(page.getByTestId('right-drawer-title')).toHaveText('Athens');
    // The Byzantine Empire has linked records, so its story opens first (issue #17);
    // the article is one tab away and loads when that tab is shown
    const drawer = page.getByTestId('right-drawer');
    await expect(drawer.getByRole('tab', { name: 'Story' })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    await drawer.getByRole('tab', { name: 'Article' }).click();
    const article = page.locator('[data-testid="right-drawer"] [data-testid="article-iframe"]');
    await expect(article).toHaveAttribute(
      'src',
      /^https:\/\/en\.wikipedia\.org\/wiki\/Byzantine_Empire/
    );
    // The link stays in the address, as a click on the map leaves it
    expect(page.url()).toContain('type=area&value=Athens');
    await expectNoErrorPage(page, watch);
  });

  test('an entity link opens the entity under its own name', async ({ page }) => {
    const watch = await watchPage(page);
    await openMap(page, `${BASE_URL}/#/?year=1000&type=area&value=BYZ`);
    await expect(page.getByTestId('right-drawer-title')).toHaveText('Byzantine Empire');
    await expectNoErrorPage(page, watch);
  });

  test('the address an old link is moved to opens its drawer', async ({ page }) => {
    // `/?year=1789&type=area&value=France#/article` (the former app's links)
    // is moved to this address before the app starts
    const watch = await watchPage(page);
    await openMap(page, `${BASE_URL}/#/?year=1789&type=area&value=France`);
    await expect(page.getByTestId('right-drawer-title')).toHaveText('France');
    await expectNoErrorPage(page, watch);
  });

  test("an old link that names an entity opens it in the visitor's language too", async ({
    page,
  }) => {
    const watch = await watchPage(page);
    await page.addInitScript(() => {
      localStorage.setItem(
        'chs_ui_preferences',
        JSON.stringify({ state: { locale: 'de' }, version: 2 })
      );
    });
    const localized = page.waitForResponse((response) =>
      response.url().includes('/v1/metadata?type=g&locale=de&')
    );
    await openMap(page, `${BASE_URL}/#/?year=1789&type=area&value=France`);
    const names = (await (await localized).json()) as { ruler?: Record<string, unknown> };
    const germanName = Object.values(names.ruler ?? {}).find((name) => name === 'Frankreich');
    expect(germanName, 'the German name of France').toBe('Frankreich');

    // The link names France in English; the drawer shows the name of the UI language
    await expect(page.getByTestId('right-drawer')).toHaveAttribute('aria-hidden', 'false');
    await expect(page.getByTestId('right-drawer-title')).toHaveText('Frankreich');
    expect(page.url()).toContain('type=area&value=France');
    await expectNoErrorPage(page, watch);
  });

  test('a province link the data has no match for opens nothing', async ({ page }) => {
    const watch = await watchPage(page);
    for (const value of ['Unknown Heading', 'https://example.org/', '__proto__']) {
      await page.goto('about:blank');
      await openMap(page, `${BASE_URL}/#/?year=1000&type=area&value=${encodeURIComponent(value)}`);
      // Removed from the address once the data is there; the year stays
      await expect.poll(() => page.url(), { message: value }).not.toContain('type=');
      expect(page.url(), value).not.toContain('value=');
      expect(page.url(), value).toContain('year=1000');
      await expectDrawerClosed(page);
    }
    await expectNoErrorPage(page, watch);
    expect(watch.outside).toEqual([]);
  });

  test('a marker link opens the marker of the year, and only that', async ({ page }) => {
    const watch = await watchPage(page);
    const markersResponse = page.waitForResponse((response) =>
      /\/v1\/markers\?year=1000&limit=\d+$/.test(response.url())
    );
    await openMap(page, `${BASE_URL}/#/?year=1000`);
    const markers = (await (await markersResponse).json()) as { _id?: unknown; name?: unknown }[];
    // A name without a percent sign: one the API stored URL-encoded is shown
    // decoded (see "a name the API stored URL-encoded" below)
    const marker = markers.find(
      (entry) =>
        typeof entry._id === 'string' &&
        typeof entry.name === 'string' &&
        entry.name !== '' &&
        !entry.name.includes('%')
    );
    expect(marker, 'a marker of the year 1000').toBeDefined();
    await expect.poll(() => featureCount(page, 'markers'), { timeout: 30_000 }).toBeGreaterThan(0);

    await setHash(
      page,
      `#/?year=1000&type=marker&value=${encodeURIComponent(String(marker?._id))}`
    );
    await expect(page.getByTestId('right-drawer-title')).toHaveText(String(marker?.name));

    // A marker the year doesn't have: the drawer closes and the link goes
    await setHash(
      page,
      `#/?year=1000&type=marker&value=${encodeURIComponent('https://example.org/')}`
    );
    await expectDrawerClosed(page);
    await expect.poll(() => page.url()).not.toContain('type=');
    await expectNoErrorPage(page, watch);
    expect(watch.outside).toEqual([]);
  });

  test("a marker link beyond the visitor's marker limit opens the marker", async ({ page }) => {
    // The low detail level (a phone) loads 2000 markers; the link was shared from
    // the high level, which loads them all
    const watch = await watchPage(page);
    await page.addInitScript(() => {
      localStorage.setItem(
        'chs_ui_preferences',
        JSON.stringify({ state: { detailLevel: 'low' }, version: 2 })
      );
    });
    await mutateJson(page, /\/v1\/markers\?year=1789&limit=10000$/, (data: unknown[]) => {
      data.push({
        _id: 'Linked_marker',
        name: 'Linked marker',
        type: 'b',
        year: 1789,
        coo: [2.35, 48.85],
      });
      return data;
    });
    const lowResponse = page.waitForResponse((response) =>
      response.url().endsWith('/v1/markers?year=1789&limit=2000')
    );
    await openMap(page, `${BASE_URL}/#/?year=1789&type=marker&value=Linked_marker`);
    expect(((await (await lowResponse).json()) as unknown[]).length).toBe(2000);

    await expect(page.getByTestId('right-drawer-title')).toHaveText('Linked marker');
    expect(page.url()).toContain('type=marker&value=Linked_marker');
    await expectNoErrorPage(page, watch);
  });
});

// ---------------------------------------------------------------------------
// The address
// ---------------------------------------------------------------------------

test.describe('The address', () => {
  test('a path that starts with two slashes is given one, and the map and its address work', async ({
    page,
  }) => {
    const watch = await watchPage(page);
    const url = new URL(`${BASE_URL}//example.org/#/?year=1000`);
    expect(url.host).toBe(new URL(BASE_URL).host);
    await openMap(page, url.href);

    // Given a single slash before the app writes the address, so an address
    // written relative to the path stays on the page too
    expect(new URL(page.url()).pathname).toBe('/example.org/');
    const relativeWrite = await page.evaluate(() => {
      try {
        window.history.replaceState(
          window.history.state,
          '',
          `${window.location.pathname}${window.location.hash}`
        );
        return 'written';
      } catch (error) {
        return String(error);
      }
    });
    expect(relativeWrite).toBe('written');

    await page.evaluate(() => {
      (window as MapWindow).__chronasMap?.jumpTo({ center: [10, 50], zoom: 4 });
    });
    // The map writes its position into the address, on the same page
    await expect
      .poll(() => new URLSearchParams(new URL(page.url()).hash.split('?')[1] ?? '').get('pos'))
      .toMatch(/^50(\.0+)?,10(\.0+)?,4(\.0+)?$/);
    expect(new URL(page.url()).host).toBe(new URL(BASE_URL).host);
    expect(new URL(page.url()).pathname).toBe('/example.org/');
    expect(page.url()).toContain('year=1000');

    // And the drawer link of a province
    await setHash(page, '#/?year=1000&type=area&value=Athens');
    await expect(page.getByTestId('right-drawer-title')).toHaveText('Athens');
    await expectNoErrorPage(page, watch);
    expect(watch.messages.filter((text) => text.includes('Could not update the address'))).toEqual(
      []
    );
    expect(watch.outside).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// API data
// ---------------------------------------------------------------------------

test.describe('API data', () => {
  test('malformed entries cost those entries, not the map, the timeline or the drawer', async ({
    page,
  }) => {
    const watch = await watchPage(page);

    // Provinces of the year: empty, a number, a key named like a prototype member
    await mutateJson(page, /\/v1\/areas\/1000$/, (data: Record<string, unknown>) => {
      data['Broken province'] = null;
      data['Number province'] = 5;
      return `{"__proto__":["x","y","z","w",1],${JSON.stringify(data).slice(1)}`;
    });
    // Metadata: a shape without geometry, an empty ruler, a color that is not one
    await mutateJson(page, /\/v1\/metadata\?type=g&f=/, (data: any) => {
      data.provinces.features.push({
        type: 'Feature',
        properties: { name: 'Broken' },
        geometry: null,
      });
      data.ruler['Broken ruler'] = null;
      const firstRuler = Object.keys(data.ruler)[0] as string;
      data.ruler[firstRuler][1] = 'not-a-color';
      return data;
    });
    // Markers of the year: empty, a numeric type, coordinates that are not numbers
    await mutateJson(page, /\/v1\/markers\?year=1000&limit=\d+$/, (data: unknown[]) => {
      data.push(null);
      data.push({ _id: 'number_type', name: 'Number type', type: 5, year: 1000, coo: [10, 10] });
      data.push({
        _id: 'text_coo',
        name: 'Text coordinates',
        type: 'b',
        year: 1000,
        coo: ['a', null],
      });
      return data;
    });
    // Cities: nothing of the expected types
    await mutateJson(page, /\/v1\/markers\?types=c&/, (data: unknown[]) => {
      data.push({ _id: 5, name: null, type: 'c', year: 'x', coo: [1e9, 1e9] });
      return data;
    });
    // Epics: a repeated id, an unknown subtype, a year far out of range
    await mutateJson(page, /\/v1\/metadata\?type=e&/, (data: any[]) => {
      const epics = data.filter((item) => item && typeof item === 'object' && '_id' in item);
      data.push(JSON.parse(JSON.stringify(epics[0])));
      epics[1].subtype = 'ew extra-class';
      epics[2].data.start = 1e300;
      return data;
    });

    await openMap(page, `${BASE_URL}/#/?year=1000&${ALL_EPICS_QUERY}`);
    await expect.poll(() => featureCount(page, 'markers'), { timeout: 30_000 }).toBeGreaterThan(0);
    await expect(page.locator(EPIC_ITEM).first()).toBeVisible({ timeout: 20_000 });
    // The unknown subtype is not a class name
    await expect(page.locator('.extra-class')).toHaveCount(0);
    const subtypeClasses = await page
      .locator(EPIC_ITEM)
      .evaluateAll((items) => [
        ...new Set(
          items.flatMap((item) =>
            [...item.classList].filter((name) => name.startsWith('timelineItem_'))
          )
        ),
      ]);
    for (const name of subtypeClasses) {
      expect([
        'timelineItem_ew',
        'timelineItem_ei',
        'timelineItem_ps',
        'timelineItem_other',
      ]).toContain(name);
    }

    // The data that is fine still works: a province opens its drawer
    await setHash(page, `#/?year=1000&${ALL_EPICS_QUERY}&type=area&value=Athens`);
    await expect(page.getByTestId('right-drawer-title')).toHaveText('Athens');
    await expectNoErrorPage(page, watch);
  });

  test('a name the API stored URL-encoded is shown and found as it is written', async ({
    page,
  }) => {
    const watch = await watchPage(page);
    // As the API has it for some persons: the id as it is written, the name encoded
    await mutateJson(page, /\/v1\/markers\?year=1000&limit=\d+$/, (data: unknown[]) => {
      data.push({
        _id: 'Zoë_of_Ñandú',
        name: 'Zo%C3%AB of %C3%91and%C3%BA',
        type: 'p',
        year: 1000,
        coo: [10, 45],
      });
      return data;
    });

    await openMap(
      page,
      `${BASE_URL}/#/?year=1000&type=marker&value=${encodeURIComponent('Zoë_of_Ñandú')}`
    );
    await expect(page.getByTestId('right-drawer-title')).toHaveText('Zoë of Ñandú');

    // The search finds it by its name, with or without the accents
    await page.getByTestId('nav-item-search').click();
    const result = page.getByTestId('search-marker-Zoë_of_Ñandú');
    await page.getByTestId('search-input').fill('zoe of nandu');
    await expect(result).toContainText('Zoë of Ñandú');
    await page.getByTestId('search-input').fill('Ñandú');
    await expect(result).toContainText('Zoë of Ñandú');
    // The marker on the map has the name too: its label reads it
    await expect
      .poll(() => markerFeatureName(page, 'Zoë_of_Ñandú'), { timeout: 30_000 })
      .toBe('Zoë of Ñandú');
    await expectNoErrorPage(page, watch);
  });
});

test.describe('API data: ids named like prototype members', () => {
  /** The color MapLibre draws the first rendered province of `ruler` with, as 0-255 RGB. */
  async function renderedRulerColor(page: Page, ruler: string): Promise<number[] | null> {
    return page.evaluate((id) => {
      const map = (window as MapWindow).__chronasMap;
      const feature = map
        ?.queryRenderedFeatures({ layers: ['ruler-fill'] })
        .find((candidate) => candidate.properties?.['r'] === id);
      const color = feature?.layer?.paint?.['fill-color'] as
        { r: number; g: number; b: number } | undefined;
      return color ? [color.r, color.g, color.b].map((value) => Math.round(value * 255)) : null;
    }, ruler);
  }

  test('every province keeps its color, also those of such rulers', async ({ page }) => {
    const watch = await watchPage(page);
    // The provinces of the Byzantine Empire in the year 1000 get rulers called
    // `constructor` (Athens) and `__proto__` (the others), each with a color
    await mutateJson(page, /\/v1\/areas\/1000$/, (data: Record<string, unknown[]>) => {
      for (const [name, province] of Object.entries(data)) {
        if (Array.isArray(province) && province[0] === 'BYZ') {
          province[0] = name === 'Athens' ? 'constructor' : '__proto__';
        }
      }
      return data;
    });
    await mutateJson(page, /\/v1\/metadata\?type=g&f=/, (data: any) => {
      data.ruler.constructor = ['Constructor ruler', 'rgb(10,200,30)'];
      // JSON.stringify can't write an own `__proto__` key, so it goes into the text
      const rulers = JSON.stringify(data.ruler);
      data.ruler = '__RULERS__';
      return JSON.stringify(data).replace(
        '"__RULERS__"',
        `{"__proto__":["Proto ruler","rgb(200,10,30)"],${rulers.slice(1)}`
      );
    });

    await openMap(page, `${BASE_URL}/#/?year=1000`);
    await page.evaluate(() => {
      (window as MapWindow).__chronasMap?.jumpTo({ center: [24, 39], zoom: 4.5 });
    });

    // MapLibre took the colors: a `case` for those two ids in front of the `match`
    await expect
      .poll(() =>
        page.evaluate(() => {
          const paint = (window as MapWindow).__chronasMap?.getPaintProperty(
            'ruler-fill',
            'fill-color'
          );
          return Array.isArray(paint) ? paint[0] : paint;
        })
      )
      .toBe('case');
    await expect.poll(() => renderedRulerColor(page, 'constructor')).toEqual([10, 200, 30]);
    expect(await renderedRulerColor(page, '__proto__')).toEqual([200, 10, 30]);
    // and the other rulers keep theirs: a refused expression drew every province
    // in the one fallback color
    const distinctColors = await page.evaluate(() => {
      const features =
        (window as MapWindow).__chronasMap?.queryRenderedFeatures({ layers: ['ruler-fill'] }) ?? [];
      return new Set(
        features.map((feature) => JSON.stringify(feature.layer?.paint?.['fill-color']))
      ).size;
    });
    expect(distinctColors).toBeGreaterThan(10);
    expect(watch.messages.filter((text) => text.includes('Branch labels'))).toEqual([]);

    // The drawer of such a ruler's province works as well
    await setHash(page, '#/?year=1000&type=area&value=Athens');
    await expect(page.getByTestId('right-drawer-title')).toHaveText('Athens');
    await expectNoErrorPage(page, watch);
  });
});

// ---------------------------------------------------------------------------
// Basemap content
// ---------------------------------------------------------------------------

async function disableTimelinePointerEvents(page: Page): Promise<void> {
  await page.addStyleTag({
    content: `
      #timeline-portal, #timeline-portal * { pointer-events: none !important; }
      .vis-loading-screen { display: none !important; }
    `,
  });
}

/** Clicks `toggleTestId` until `revealsTestId` is visible (see basemap-maplibre.spec.ts). */
async function clickUntilVisible(
  page: Page,
  toggleTestId: string,
  revealsTestId: string
): Promise<void> {
  const target = page.getByTestId(revealsTestId);
  const toggle = page.getByTestId(toggleTestId);
  const visibleWithin = async (budgetMs: number): Promise<boolean> => {
    const deadline = Date.now() + budgetMs;
    for (;;) {
      if (await target.isVisible()) return true;
      if (Date.now() >= deadline) return false;
      await page.waitForTimeout(100);
    }
  };
  if (await visibleWithin(0)) return;
  await toggle.click({ force: true }).catch(() => undefined);
  if (await visibleWithin(3_000)) return;
  await toggle.evaluate((element: HTMLElement) => {
    element.click();
  });
  expect(await visibleWithin(10_000), `"${revealsTestId}" did not become visible`).toBe(true);
}

async function selectBasemap(page: Page, basemap: 'light' | 'topographic'): Promise<void> {
  await disableTimelinePointerEvents(page);
  await clickUntilVisible(page, 'nav-item-layers', 'layers-content');
  await clickUntilVisible(page, 'advanced-section-toggle', 'advanced-section-content');
  await page.getByTestId('basemap-select').selectOption(basemap);
}

async function styleFacts(
  page: Page
): Promise<{ name: string | null; sources: string[]; layers: string[] }> {
  return page.evaluate(() => {
    try {
      const style = (window as MapWindow).__chronasMap?.getStyle();
      return {
        name: style?.name ?? null,
        sources: Object.keys(style?.sources ?? {}),
        layers: (style?.layers ?? []).map((layer) => layer.id),
      };
    } catch {
      return { name: null, sources: [], layers: [] };
    }
  });
}

function positronFixture(): Record<string, any> {
  return JSON.parse(readFileSync(join(FIXTURE_DIR, 'positron.json'), 'utf8')) as Record<
    string,
    any
  >;
}

test.describe('Basemap content', () => {
  test('the credits read and link as the provider sends them', async ({ page }) => {
    const watch = await watchPage(page);
    const tileJSON = page.waitForResponse((response) => response.url() === PLANET_TILEJSON);
    await openMap(page, `${BASE_URL}/#/?year=1000`);
    const { attribution } = (await (await tileJSON).json()) as { attribution: string };

    const expected = `${RELIEF_CREDIT} | ${await normalizeHtml(page, attribution)}`;
    await expect.poll(() => attributionHtml(page), { timeout: 30_000 }).toBe(expected);
    for (const credit of ['OpenFreeMap', 'OpenMapTiles', 'OpenStreetMap', 'Natural Earth']) {
      expect(await attributionHtml(page)).toContain(credit);
    }
    await expectNoErrorPage(page, watch);
  });

  test('links to other sites and images in a TileJSON attribution become text', async ({
    page,
  }) => {
    const watch = await watchPage(page);
    let original = '';
    await mutateJson(page, PLANET_TILEJSON, (data: Record<string, unknown>) => {
      original = String(data['attribution']);
      data['attribution'] =
        '<a href="https://example.org/x" class="x" target="_top">' +
        '<img src="https://example.org/p.png">Other site</a> ' +
        original;
      return data;
    });
    await openMap(page, `${BASE_URL}/#/?year=1000`);

    await expect.poll(() => attributionHtml(page), { timeout: 30_000 }).toContain('Other site');
    const html = await attributionHtml(page);
    expect(html).not.toContain('example.org');
    expect(html).not.toContain('<img');
    expect(html).toContain(`Other site ${await normalizeHtml(page, original)}`);
    expect(watch.outside).toEqual([]);
    await expectNoErrorPage(page, watch);
  });

  test('a TileJSON with numbers out of range is not used, and the map keeps working', async ({
    page,
  }) => {
    const watch = await watchPage(page);
    await mutateJson(page, PLANET_TILEJSON, (data: Record<string, unknown>) => {
      data['tileSize'] = 1;
      data['maxzoom'] = 1e6;
      return data;
    });
    await openMap(page, `${BASE_URL}/#/?year=1000`);

    await expect
      .poll(() => watch.messages.some((text) => text.includes('TileJSON failed the checks')), {
        timeout: 30_000,
      })
      .toBe(true);
    const facts = await styleFacts(page);
    expect(facts.layers).toContain('ruler-fill');
    expect(await attributionHtml(page)).toContain('Natural Earth');
    expect(await attributionHtml(page)).not.toContain('OpenMapTiles');

    // The rest of the app works
    await setHash(page, '#/?year=1000&type=area&value=Athens');
    await expect(page.getByTestId('right-drawer-title')).toHaveText('Athens');
    await expectNoErrorPage(page, watch);
  });

  test('the light stylesheet as the provider sends it is used as it is', async ({ page }) => {
    const watch = await watchPage(page);
    const positron = positronFixture();
    await page.route(POSITRON_STYLE, async (route) => {
      await route.fulfill({ status: 200, contentType: 'application/json', json: positron });
    });
    await openMap(page, `${BASE_URL}/#/?year=1000`);
    await selectBasemap(page, 'light');

    // Every layer of the stylesheet, under Chronas's own (the topographic style
    // before the switch lacks some of them)
    const positronIds = (positron['layers'] as { id: string }[]).map((layer) => layer.id);
    await expect
      .poll(
        async () => {
          const { layers } = await styleFacts(page);
          return layers.includes('ruler-fill') && positronIds.every((id) => layers.includes(id));
        },
        { timeout: 60_000 }
      )
      .toBe(true);
    expect((await styleFacts(page)).sources).toContain('openmaptiles');
    expect(watch.messages.filter((text) => text.includes('[Basemap]'))).toEqual([]);
    await expectNoErrorPage(page, watch);
  });

  test('a stylesheet with a source on another host is replaced by the plain background', async ({
    page,
  }) => {
    const watch = await watchPage(page);
    const positron = positronFixture();
    const sources = positron['sources'] as Record<string, unknown>;
    sources['other'] = {
      type: 'raster',
      tiles: ['https://example.org/{z}/{x}/{y}.png'],
      tileSize: 256,
    };
    (positron['layers'] as unknown[]).push({ id: 'other', type: 'raster', source: 'other' });
    await page.route(POSITRON_STYLE, async (route) => {
      await route.fulfill({ status: 200, contentType: 'application/json', json: positron });
    });
    await openMap(page, `${BASE_URL}/#/?year=1000`);
    await selectBasemap(page, 'light');

    await expect
      .poll(() => watch.messages.some((text) => text.includes('Stylesheet failed the checks')), {
        timeout: 30_000,
      })
      .toBe(true);
    // The fallback, under Chronas's own layers
    await expect
      .poll(
        async () => {
          const { name, layers } = await styleFacts(page);
          return name === 'Empty' && layers.includes('ruler-fill');
        },
        { timeout: 30_000 }
      )
      .toBe(true);
    const facts = await styleFacts(page);
    expect(facts.sources).not.toContain('other');
    expect(facts.layers).not.toContain('other');
    expect(watch.outside).toEqual([]);
    await expectNoErrorPage(page, watch);
  });
});
