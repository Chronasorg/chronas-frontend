/**
 * The empire story in the area panel (issue #17), on the real UI.
 *
 * The story reads (`/v1/metadata/a_ruler_<id>` and getLinked of
 * `ae|ruler|<id>`) come from tests/fixtures/empire-story/ or from the spec, so
 * the spec does not depend on what the Wikidata import adds. The area data of
 * 1025 comes from the production API with Thrace pinned to the Byzantine Empire
 * (BYZ) and Kiev to the Kievan Rus' (KRU), so a change of those rulers in the
 * data does not break the spec. The map itself (provinces, metadata) still
 * comes from the production API, as for every E2E spec: the fixture tests need
 * it to be up. Wikipedia articles get one small HTML page, and Wikimedia
 * thumbnails in the widths the app asks for (120 the flag, 250 a tile, 960 the
 * picture view) one small PNG; any other Wikimedia address (an original, a
 * stored thumbnail width) gets a 400 and fails the test. The last describe
 * block reads the production API without mocks.
 */

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { expect, test, type Page } from '@playwright/test';

import type { Map as LibreMap, GeoJSONSource } from 'maplibre-gl';
import type { FeatureCollection, Polygon, MultiPolygon } from 'geojson';

type MapWindow = Window & { __chronasMap?: LibreMap };

const FIXTURE_DIR = join(dirname(fileURLToPath(import.meta.url)), '../fixtures/empire-story');
const INFLUENCE = readFileSync(join(FIXTURE_DIR, 'byz-influence.json'), 'utf8');
const LINKED = readFileSync(join(FIXTURE_DIR, 'byz-linked.json'), 'utf8');
const PICTURE = readFileSync(join(FIXTURE_DIR, 'picture.png'));
const ARTICLE =
  '<!doctype html><html lang="en"><body><h1>Fixture article</h1><p>An article.</p></body></html>';
/** Provinces of the Kievan Rus' per year: a lifetime of 860 to 1240 around 1025. */
const KRU_INFLUENCE = JSON.stringify({
  _id: 'a_ruler_KRU',
  score: 0,
  data: {
    influence: [
      { '860': [0, 0, 0] },
      { '900': [20, 19600, 0.11] },
      { '1025': [40, 400000, 3.2] },
      { '1240': [0, 0, 0] },
    ],
  },
});

const THRACE_1025 = '/#/?year=1025&type=area&value=Thrace';

/** Whether a request is getLinked of `ae|<dimension>|<id>`. */
function isLinkedOf(url: URL, dimension: string, id: string): boolean {
  return (
    url.pathname.endsWith('/v1/metadata/links/getLinked') &&
    url.searchParams.get('source') === `1:ae|${dimension}|${id}`
  );
}

/**
 * A thumbnail address as `wikimediaSources()` builds it:
 * `/wikipedia/<project>/thumb/<a>/<ab>/<file>/[lossy-page1-]<width>px-<file>`.
 */
const THUMBNAIL_PATH =
  /^\/wikipedia\/[a-z0-9-]+\/thumb\/[0-9a-f]\/[0-9a-f]{2}\/[^/]+\/(?:lossy-|lossless-)?(?:page\d+-)?(\d+)px-[^/]+$/;
/** The widths the story asks for: the flag (52 px → 120), a tile (250), the picture view (960). */
const STORY_WIDTHS = new Set(['120', '250', '960']);

/** The Wikimedia addresses of the current test: served, and refused (they fail the test). */
let wikimedia: { served: string[]; refused: string[] } = { served: [], refused: [] };

test.beforeEach(() => {
  wikimedia = { served: [], refused: [] };
});

test.afterEach(() => {
  // Never the stored address, never an original, only the widths of the story
  expect(wikimedia.refused).toEqual([]);
});

/** One PNG for each thumbnail in a width of `STORY_WIDTHS`, a 400 for any other address. */
async function mockWikimedia(page: Page): Promise<void> {
  await page.route('https://upload.wikimedia.org/**', (route) => {
    const url = new URL(route.request().url());
    const width = THUMBNAIL_PATH.exec(url.pathname)?.[1];
    if (width === undefined || !STORY_WIDTHS.has(width)) {
      wikimedia.refused.push(url.href);
      return route.fulfill({ status: 400, contentType: 'text/html', body: 'refused' });
    }
    wikimedia.served.push(url.href);
    return route.fulfill({ status: 200, contentType: 'image/png', body: PICTURE });
  });
}

/** One small page for every Wikipedia article. */
async function mockWikipedia(page: Page): Promise<void> {
  await page.route('https://*.wikipedia.org/**', (route) =>
    route.fulfill({ status: 200, contentType: 'text/html', body: ARTICLE })
  );
}

/** The area data of 1025 from the production API, with Thrace in BYZ and Kiev in KRU. */
async function pinRulers1025(page: Page): Promise<void> {
  await page.route(
    (url) => url.pathname.endsWith('/v1/areas/1025'),
    async (route) => {
      const response = await route.fetch();
      const areas = (await response.json()) as Record<string, unknown[]>;
      for (const [province, ruler] of [
        ['Thrace', 'BYZ'],
        ['Kiev', 'KRU'],
      ] as const) {
        const data = areas[province];
        if (!Array.isArray(data)) throw new Error(`The area data of 1025 has no ${province}`);
        data[0] = ruler;
      }
      await route.fulfill({ response, json: areas });
    }
  );
}

/** The province data, the article and the pictures every fixture test uses. */
async function mockStoryBase(page: Page): Promise<void> {
  await pinRulers1025(page);
  await mockWikipedia(page);
  await mockWikimedia(page);
}

/** The fixtures of the Byzantine Empire's story. */
async function mockByzantineStory(page: Page): Promise<void> {
  await mockStoryBase(page);
  await page.route('**/v1/metadata/a_ruler_BYZ', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: INFLUENCE })
  );
  await page.route(
    (url) => isLinkedOf(url, 'ruler', 'BYZ'),
    (route) => route.fulfill({ status: 200, contentType: 'application/json', body: LINKED })
  );
}

/** getLinked of the Kievan Rus' answers with no records. */
async function mockNoLinkedKievanRus(page: Page): Promise<void> {
  await page.route(
    (url) => isLinkedOf(url, 'ruler', 'KRU'),
    (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ map: [], media: [] }),
      })
  );
}

/** Asserts the article frame loaded the mocked page: no loading state, no error. */
async function expectArticleLoaded(page: Page): Promise<void> {
  const drawer = page.getByTestId('right-drawer');
  await expect(
    drawer.frameLocator('[data-testid="article-iframe"]').getByRole('heading', {
      name: 'Fixture article',
    })
  ).toBeVisible();
  await expect(drawer.getByText('Loading article...')).toHaveCount(0);
  await expect(drawer.getByTestId('article-iframe-error')).toHaveCount(0);
}

/** Opens a drawer link and waits for the panel and its story header. */
async function openStory(page: Page, link = THRACE_1025): Promise<void> {
  await page.goto(link);
  await expect(page.getByTestId('right-drawer')).toHaveAttribute('aria-hidden', 'false', {
    timeout: 30_000,
  });
  await expect(page.getByTestId('story-header')).toBeVisible({ timeout: 30_000 });
}

test.describe('Empire story (fixtures)', () => {
  test.beforeEach(async ({ page }) => {
    await mockByzantineStory(page);
  });

  test('a province link opens Story with the header and the provinces line', async ({ page }) => {
    await openStory(page);
    const drawer = page.getByTestId('right-drawer');
    await expect(page.getByTestId('right-drawer-title')).toHaveText('Thrace');
    await expect(drawer.getByRole('tab', { name: 'Story' })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    const header = page.getByTestId('story-header');
    await expect(header.getByRole('heading', { name: 'Byzantine Empire' })).toBeVisible();
    await expect(page.getByTestId('story-lifetime')).toHaveText('395 to 1454');
    await expect(page.getByTestId('story-caption')).toContainText('1025');
    await expect(page.getByTestId('story-provinces')).toHaveText('150 provinces');
    await expect(page.getByTestId('story-chart')).toHaveAttribute('aria-valuenow', '1025');
  });

  test('the chart is a slider: the keys move the year', async ({ page }) => {
    await openStory(page);
    const slider = page.getByRole('slider', { name: 'Year in the history of Byzantine Empire' });
    await expect(slider).toHaveAttribute('aria-valuemin', '395');
    await expect(slider).toHaveAttribute('aria-valuemax', '1454');
    await slider.focus();

    await page.keyboard.press('ArrowRight');
    await expect(slider).toHaveAttribute('aria-valuenow', '1030');
    await expect(page).toHaveURL(/year=1030/);
    await page.keyboard.press('Shift+ArrowLeft');
    await expect(slider).toHaveAttribute('aria-valuenow', '980');
    await expect(page.getByTestId('story-provinces')).toHaveText('110 provinces');
    await page.keyboard.press('Home');
    await expect(slider).toHaveAttribute('aria-valuenow', '395');
    await page.keyboard.press('End');
    await expect(slider).toHaveAttribute('aria-valuenow', '1454');
    await expect(page).toHaveURL(/year=1454/);
  });

  test('"At this time" shows the events and people of the year, more and fewer', async ({
    page,
  }) => {
    await openStory(page);
    const section = page.getByRole('region', { name: 'At this time' });
    const rows = section.getByTestId('at-this-time-row');
    // 4 events and 4 people match 1025; the founder of 330 does not
    await expect(rows).toHaveCount(4);
    await expect(rows.first()).toContainText('Battle of Story Alpha');
    const more = section.getByTestId('at-this-time-more');
    await expect(more).toHaveText('Show 4 more');
    await expect(more).toHaveAttribute('aria-expanded', 'false');

    await more.click();
    await expect(rows).toHaveCount(8);
    await expect(more).toHaveText('Show fewer');
    await expect(more).toHaveAttribute('aria-expanded', 'true');
    await expect(section).toContainText('Story General');
    await expect(section).toContainText('scholar');
    await expect(section).not.toContainText('Story Founder');

    await more.click();
    await expect(rows).toHaveCount(4);
  });

  test('pictures: the strip, the gallery filter and a picture view Escape closes', async ({
    page,
  }) => {
    await openStory(page);
    const pictures = page.getByRole('region', { name: 'Pictures of this time' });
    // 6 pictures of `media` and the battle marker's picture
    const strip = pictures.getByTestId('strip-tile');
    await expect(strip).toHaveCount(7);
    // The picture nearest to 1025 first
    await expect(strip.first()).toHaveAttribute('title', 'Battle of Story Alpha');

    // A picture of the strip opens; Escape closes it and gives the focus back
    const opener = strip.nth(1);
    await opener.click();
    const view = page.getByTestId('picture-view');
    await expect(view).toBeVisible();
    await expect(page.getByTestId('story-body')).toHaveAttribute('inert', '');
    await page.keyboard.press('Escape');
    await expect(view).toHaveCount(0);
    await expect(opener).toBeFocused();
    await expect(page.getByTestId('right-drawer')).toHaveAttribute('aria-hidden', 'false');

    // The gallery filters by kind
    await pictures.getByTestId('story-pictures-all').click();
    const gallery = page.getByTestId('story-gallery');
    await expect(gallery).toBeVisible();
    const tiles = gallery.getByTestId('gallery-tile');
    await expect(tiles).toHaveCount(7);
    await expect(gallery.getByTestId('gallery-kind-all')).toHaveText('All 7');
    const battles = gallery.getByTestId('gallery-kind-battles');
    await expect(battles).toHaveText('Battles 2');
    await battles.click();
    await expect(battles).toHaveAttribute('aria-pressed', 'true');
    await expect(tiles).toHaveCount(2);
    await gallery.getByTestId('gallery-kind-people').click();
    await expect(tiles).toHaveCount(3);

    // A picture of the gallery: Escape closes the view, then the gallery
    const tile = tiles.first();
    await tile.click();
    await expect(view).toBeVisible();
    await expect(view.getByTestId('picture-view-article')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(view).toHaveCount(0);
    await expect(tile).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(gallery).toHaveCount(0);
    await expect(pictures.getByTestId('story-pictures-all')).toBeFocused();

    // Tiles in 250 px, the picture view in 960 px (the hook refuses everything else)
    expect(wikimedia.served.some((url) => /\/250px-[^/]+$/.test(url))).toBe(true);
    expect(wikimedia.served.some((url) => /\/960px-[^/]+$/.test(url))).toBe(true);
  });

  test('the panel follows the year of the timeline and says when the empire fell', async ({
    page,
  }) => {
    await openStory(page);
    await page.getByRole('button', { name: 'Jump to year 1500' }).click();
    await expect(page).toHaveURL(/year=1500/);
    await expect(page.getByTestId('story-caption')).toContainText('1500');
    await expect(page.getByTestId('story-provinces')).toHaveText('After its fall');
    await expect(page.getByTestId('story-outside')).toHaveText(
      'Byzantine Empire: its story ends in 1454.'
    );
    await expect(page.getByRole('region', { name: 'At this time' })).toBeHidden();
  });

  test('the Article tab loads the article', async ({ page }) => {
    await openStory(page);
    const drawer = page.getByTestId('right-drawer');
    await expect(drawer.getByTestId('article-iframe')).toHaveCount(0);
    await drawer.getByRole('tab', { name: 'Article' }).click();
    await expect(drawer.getByRole('tab', { name: 'Article' })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    await expect(drawer.getByTestId('article-iframe')).toHaveAttribute(
      'src',
      /^https:\/\/en\.wikipedia\.org\/wiki\/Byzantine_Empire/
    );
    await expectArticleLoaded(page);
    // The header stays above the views
    await expect(page.getByTestId('story-chart')).toBeVisible();
  });

  test('Play its history runs from 1025 to 1454; the timeline follows', async ({ page }) => {
    await openStory(page);
    const slider = page.getByTestId('story-chart');
    const yearLabel = page.locator('.vis-custom-time.selectedYear button');
    await expect(yearLabel).toContainText('1025');

    // The reads during the play: area data per step, none cancelled; markers
    // only for the year it ends on
    const markerYears: string[] = [];
    const areaReads: string[] = [];
    const cancelledAreaReads: string[] = [];
    page.on('request', (request) => {
      const url = new URL(request.url());
      if (url.pathname.endsWith('/v1/markers') && !url.searchParams.has('types')) {
        markerYears.push(url.searchParams.get('year') ?? '');
      }
      if (/\/v1\/areas\/-?\d+$/.test(url.pathname)) areaReads.push(url.pathname);
    });
    page.on('requestfailed', (request) => {
      if (/\/v1\/areas\/-?\d+$/.test(new URL(request.url()).pathname)) {
        cancelledAreaReads.push(request.url());
      }
    });

    // Every year of the play from one copy of the area data of 1025, read
    // once: the steps do not depend on how fast the production API answers
    let playYearData: Promise<Buffer> | null = null;
    await page.route(
      (url) => /\/v1\/areas\/-?\d+$/.test(url.pathname) && !url.pathname.endsWith('/areas/1025'),
      async (route) => {
        playYearData ??= route
          .fetch({
            url: route
              .request()
              .url()
              .replace(/\/areas\/-?\d+$/, '/areas/1025'),
          })
          .then((response) => response.body());
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: await playYearData,
        });
      }
    );

    await page.getByRole('button', { name: 'Play its history: Byzantine Empire' }).click();
    await expect(
      page.getByRole('button', { name: 'Pause the history of Byzantine Empire' })
    ).toHaveText('Pause');
    // Steps of 18 years (1059 years / 60, rounded up): 1043, 1061, ...
    await expect(slider).toHaveAttribute('aria-valuenow', /^(1043|1061|1079)$/, {
      timeout: 5_000,
    });
    // The timeline shows the years of the play as they come (1043, 1061, ... 1439)
    const steps = Array.from({ length: 23 }, (_, i) => String(1043 + 18 * i));
    await expect(yearLabel).toHaveText(new RegExp(`^(${steps.join('|')})$`), { timeout: 5_000 });

    // 24 steps of at least 500 ms (each waits for its area data, all together
    // at most PLAY_MAX_TOTAL_WAIT_MS): at most 22 s. The last one lands on
    // 1454 and the play stops there
    await expect(slider).toHaveAttribute('aria-valuenow', '1454', { timeout: 30_000 });
    await expect(page.getByTestId('story-caption')).toContainText('1454');
    await expect(page.getByTestId('story-provinces')).toHaveText('no territory');
    await expect(yearLabel).toContainText('1454');
    await expect(page).toHaveURL(/year=1454/);
    await expect(
      page.getByRole('button', { name: 'Play its history: Byzantine Empire' })
    ).toBeVisible();
    await page.waitForTimeout(1_000);
    await expect(slider).toHaveAttribute('aria-valuenow', '1454');
    await expect.poll(() => markerYears).toEqual(['1454']);
    expect(cancelledAreaReads).toEqual([]);
    // At most one read per step (a year read before comes from the cache)
    expect(areaReads.length).toBeLessThanOrEqual(24);
    expect(new Set(areaReads).size).toBe(areaReads.length);
  });

  test('Pause stops the play and restores only the markers of the paused year', async ({ page }) => {
    await page.route(
      (url) => url.pathname.endsWith('/v1/markers') && !url.searchParams.has('types'),
      (route) => {
        const year = Number(new URL(route.request().url()).searchParams.get('year'));
        return route.fulfill({
          json: [{ _id: String(year), name: 'Test city', type: 'c', year, coo: [28, 41] }],
        });
      }
    );
    const markerIds = () =>
      page.evaluate(async () => {
        const source = (window as MapWindow).__chronasMap?.getSource<GeoJSONSource>('markers');
        const data = await source?.getData();
        return data?.type === 'FeatureCollection'
          ? data.features.map((f) => f.properties?.['id'])
          : null;
      });
    await openStory(page);
    await expect.poll(markerIds).toEqual(['1025']);
    const slider = page.getByTestId('story-chart');
    await page.getByRole('button', { name: 'Play its history: Byzantine Empire' }).click();
    await expect(slider).not.toHaveAttribute('aria-valuenow', '1025', { timeout: 5_000 });
    await expect.poll(markerIds).toEqual([]);
    await page.getByRole('button', { name: 'Pause the history of Byzantine Empire' }).click();
    const paused = await slider.getAttribute('aria-valuenow');
    await expect.poll(markerIds).toEqual([paused]);
    await page.waitForTimeout(1_500);
    await expect(slider).toHaveAttribute('aria-valuenow', paused ?? '');
    await expect(
      page.getByRole('button', { name: 'Play its history: Byzantine Empire' })
    ).toBeVisible();
  });

  test('Share copies a link with the year, the area and the story; the link opens the same story', async ({
    page,
    context,
  }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await openStory(page);
    const share = page.getByRole('button', {
      name: 'Share · Copy the link to the story of Byzantine Empire',
    });
    await share.click();
    await expect(page.getByTestId('story-share-status')).toHaveText('Link to this story copied');
    await expect(page.getByTestId('story-share-status')).toHaveText('', { timeout: 5_000 });

    const link = await page.evaluate(() => navigator.clipboard.readText());
    const copied = new URL(link);
    expect(copied.pathname).toBe('/s/en/BYZ-1025-v2.html');
    expect(copied.origin).toBe(new URL(page.url()).origin);
    const query = new URLSearchParams(copied.hash.split('?')[1] ?? '');
    expect(query.get('year')).toBe('1025');
    expect(query.get('type')).toBe('area');
    expect(query.get('value')).toBe('Thrace');
    expect(query.get('story')).toBe('BYZ');

    // A fresh load of the copied link: the same panel, on Story, at the same year
    await page.goto('about:blank');
    await openStory(page, link);
    await expect(page.getByTestId('right-drawer-title')).toHaveText('Thrace');
    await expect(
      page.getByTestId('right-drawer').getByRole('tab', { name: 'Story' })
    ).toHaveAttribute('aria-selected', 'true');
    await expect(
      page.getByTestId('story-header').getByRole('heading', { name: 'Byzantine Empire' })
    ).toBeVisible();
    await expect(page.getByTestId('story-chart')).toHaveAttribute('aria-valuenow', '1025');
  });

  test('Share right after a year change copies that year and the story, also where the province has another ruler', async ({
    page,
    context,
  }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    // In 1030 Thrace belongs to the Kievan Rus' (production area data, one ruler changed)
    await page.route(
      (url) => url.pathname.endsWith('/v1/areas/1030'),
      async (route) => {
        const response = await route.fetch();
        const areas = (await response.json()) as Record<string, unknown[]>;
        const thrace = areas['Thrace'];
        if (!Array.isArray(thrace)) throw new Error('The area data of 1030 has no Thrace');
        thrace[0] = 'KRU';
        await route.fulfill({ response, json: areas });
      }
    );
    await mockNoLinkedKievanRus(page);
    await page.route('**/v1/metadata/a_ruler_KRU', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: KRU_INFLUENCE })
    );
    await openStory(page);
    const slider = page.getByRole('slider', { name: 'Year in the history of Byzantine Empire' });
    await slider.focus();
    await page.keyboard.press('ArrowRight');
    // At once, before the map writes the year into the URL (after a pause)
    await page
      .getByRole('button', { name: 'Share · Copy the link to the story of Byzantine Empire' })
      .click();
    await expect(page.getByTestId('story-share-status')).toHaveText('Link to this story copied');
    await expect(slider).toHaveAttribute('aria-valuenow', '1030');

    const link = await page.evaluate(() => navigator.clipboard.readText());
    const query = new URLSearchParams(new URL(link).hash.split('?')[1] ?? '');
    expect(query.get('year')).toBe('1030');
    expect(query.get('value')).toBe('Thrace');
    expect(query.get('story')).toBe('BYZ');

    // The copied link opens the Byzantine story, not the province's ruler of 1030
    await page.goto('about:blank');
    await openStory(page, link);
    await expect(page.getByTestId('right-drawer-title')).toHaveText('Thrace');
    await expect(
      page.getByTestId('story-header').getByRole('heading', { name: 'Byzantine Empire' })
    ).toBeVisible();
    await expect(page.getByTestId('story-chart')).toHaveAttribute('aria-valuenow', '1030');
    // The address keeps the story while it is shown: a reload opens the
    // Byzantine story again
    await expect(page).toHaveURL(/story=BYZ/);
    await page.reload();
    await expect(page.getByTestId('story-header')).toBeVisible({ timeout: 30_000 });
    await expect(
      page.getByTestId('story-header').getByRole('heading', { name: 'Byzantine Empire' })
    ).toBeVisible();
    await expect(page.getByTestId('story-chart')).toHaveAttribute('aria-valuenow', '1030');

    // A link without story keeps the old behaviour: the province's ruler of that year
    await page.evaluate(() => {
      window.location.hash = '#/?year=1030&type=area&value=Thrace';
    });
    await expect(page.getByTestId('story-lifetime')).toHaveText('860 to 1240');
    await expect(
      page.getByTestId('story-header').getByRole('heading', { name: 'Byzantine Empire' })
    ).toHaveCount(0);
    await expect(page).not.toHaveURL(/story=/);

    // Back to the story's history entry: the Byzantine story again, story kept
    await page.goBack();
    await expect(
      page.getByTestId('story-header').getByRole('heading', { name: 'Byzantine Empire' })
    ).toBeVisible();
    await expect(page.getByTestId('story-chart')).toHaveAttribute('aria-valuenow', '1030');
    await expect(page).toHaveURL(/story=BYZ/);
    // Closing the drawer removes it, so Settings shares no story that is not shown
    await page.getByTestId('right-drawer-close').click();
    await expect(page).not.toHaveURL(/story=/);
  });
});

test.describe('Empire story on a phone (fixtures)', () => {
  test.use({ viewport: { width: 375, height: 667 }, hasTouch: true, isMobile: true });

  /** Where [26, 41.5] (Battle of Story Alpha) is on the page once the map stands still. */
  async function alphaOnScreen(page: Page): Promise<{ x: number; y: number }> {
    await expect
      .poll(() =>
        page.evaluate(() => {
          const map = (
            window as unknown as {
              __chronasMap?: { isMoving: () => boolean };
            }
          ).__chronasMap;
          return map !== undefined && !map.isMoving();
        })
      )
      .toBe(true);
    return page.evaluate(() => {
      const map = (
        window as unknown as {
          __chronasMap: {
            project: (lngLat: [number, number]) => { x: number; y: number };
            getContainer: () => HTMLElement;
          };
        }
      ).__chronasMap;
      const point = map.project([26, 41.5]);
      const rect = map.getContainer().getBoundingClientRect();
      return { x: rect.left + point.x, y: rect.top + point.y };
    });
  }

  test('the half-open sheet shows the chart and expands; a map action collapses it', async ({
    page,
  }) => {
    await mockByzantineStory(page);
    await openStory(page);
    const handle = page.getByTestId('right-drawer-sheet-handle');
    const drawer = page.getByTestId('right-drawer');
    await expect(handle).toHaveAttribute('aria-expanded', 'false');
    await expect(page.getByTestId('story-header')).toHaveAttribute('data-compact', 'true');
    await expect(page.getByTestId('story-chart')).toBeInViewport();
    await expect(page.getByTestId('story-provinces')).toHaveText('150 provinces');

    await handle.click();
    await expect(handle).toHaveAttribute('aria-expanded', 'true');
    await expect(page.getByTestId('story-chart')).toBeVisible();
    const section = page.getByRole('region', { name: 'At this time' });
    await expect(section).toBeAttached();

    // A row of "At this time" from the expanded sheet: the sheet collapses, the
    // drawer stays open, and the place is on the map above the half-height sheet
    const row = section.getByTestId('at-this-time-row').first();
    await expect(row).toContainText('Battle of Story Alpha');
    await row.click();
    await expect(handle).toHaveAttribute('aria-expanded', 'false');
    await expect(drawer).toHaveAttribute('aria-hidden', 'false');
    let point = await alphaOnScreen(page);
    let sheetTop = (await drawer.boundingBox())?.y ?? 0;
    expect(point.x).toBeGreaterThan(0);
    expect(point.x).toBeLessThan(375);
    expect(point.y).toBeGreaterThan(0);
    expect(point.y).toBeLessThan(sheetTop);

    // "Show on the map" of a picture from the expanded sheet: the same, and the
    // picture view closes
    await page.evaluate(() => {
      (window as unknown as { __chronasMap: { jumpTo: (o: object) => void } }).__chronasMap.jumpTo({
        center: [0, 0],
        zoom: 2,
      });
    });
    await handle.click();
    await expect(handle).toHaveAttribute('aria-expanded', 'true');
    const strip = page.getByTestId('strip-tile').first();
    await expect(strip).toHaveAttribute('title', 'Battle of Story Alpha');
    await strip.click();
    const view = page.getByTestId('picture-view');
    await expect(view).toBeVisible();
    await view.getByTestId('picture-view-map').click();
    await expect(view).toHaveCount(0);
    await expect(handle).toHaveAttribute('aria-expanded', 'false');
    await expect(drawer).toHaveAttribute('aria-hidden', 'false');
    point = await alphaOnScreen(page);
    sheetTop = (await drawer.boundingBox())?.y ?? 0;
    expect(point.x).toBeGreaterThan(0);
    expect(point.x).toBeLessThan(375);
    expect(point.y).toBeGreaterThan(0);
    expect(point.y).toBeLessThan(sheetTop);
  });
});

test.describe('Mongol Empire on a phone', () => {
  test.use({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true });

  test('Play fits every 1259 province above the sheet', async ({ page }) => {
    await openStory(page, '/#/?year=1259&type=area&value=Altai');
    await expect(page.getByTestId('story-header')).toContainText('Mongol Empire');
    // Keep the actual start-year geometry in the browser while the map advances.
    const vertices = await page.waitForFunction(async () => {
      const source = (window as MapWindow).__chronasMap?.getSource<GeoJSONSource>('provinces');
      const data = (await source?.getData()) as
        FeatureCollection<Polygon | MultiPolygon> | undefined;
      const provinces = data?.features.filter((f) => f.properties?.['r'] === 'KHA');
      if (!provinces?.length) return false;
      return provinces.flatMap(({ geometry }) =>
        geometry.type === 'Polygon' ? geometry.coordinates.flat() : geometry.coordinates.flat(2)
      );
    });
    await page.getByTestId('story-play').click();
    await expect(page.getByTestId('story-chart')).not.toHaveAttribute('aria-valuenow', '1259');
    await expect
      .poll(() =>
        vertices.evaluate((points) => {
          const map = (window as MapWindow).__chronasMap;
          const sheet = document.querySelector('[data-testid="right-drawer"]');
          if (!points || !map || map.isMoving() || !sheet) return false;
          const rect = map.getContainer().getBoundingClientRect();
          const bottom = Math.min(rect.height, sheet.getBoundingClientRect().top - rect.top);
          return points.every(([lng, lat]) => {
            if (lng === undefined || lat === undefined) return false;
            const { x, y } = map.project([lng, lat]);
            return x >= 0 && x <= rect.width && y >= 0 && y <= bottom;
          });
        })
      )
      .toBe(true);
  });
});

test.describe('Empire story without linked data', () => {
  // Kiev is of the Kievan Rus' (KRU) in 1025 (pinned by `pinRulers1025`)
  const KIEV_1025 = '/#/?year=1025&type=area&value=Kiev';

  test.beforeEach(async ({ page }) => {
    await mockStoryBase(page);
    await mockNoLinkedKievanRus(page);
  });

  test('a ruler with a chart but no linked records opens on Article; Story says so', async ({
    page,
  }) => {
    await page.route('**/v1/metadata/a_ruler_KRU', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: KRU_INFLUENCE })
    );
    await openStory(page, KIEV_1025);
    const drawer = page.getByTestId('right-drawer');
    await expect(page.getByTestId('story-header').getByRole('heading')).toBeVisible();
    await expect(page.getByTestId('story-chart')).toBeVisible();
    await expect(page.getByTestId('story-lifetime')).toHaveText('860 to 1240');
    await expect(page.getByTestId('story-provinces')).toHaveText('40 provinces');
    const articleTab = drawer.getByRole('tab', { name: 'Article' });
    await expect(articleTab).toHaveAttribute('aria-selected', 'true');
    await expectArticleLoaded(page);

    await drawer.getByRole('tab', { name: 'Story' }).click();
    await expect(drawer.getByRole('tab', { name: 'Story' })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    await expect(page.getByTestId('story-message')).toHaveText(/^Nothing is linked to .+ yet\.$/);
    await expect(page.getByRole('region', { name: 'At this time' })).toHaveCount(0);
    await expect(page.getByRole('region', { name: 'Pictures of this time' })).toHaveCount(0);
    // The chart stays above the views
    await expect(page.getByTestId('story-chart')).toBeVisible();
  });

  test('a ruler with neither provinces per year nor records: no chart, the article', async ({
    page,
  }) => {
    await page.route('**/v1/metadata/a_ruler_KRU', (route) =>
      route.fulfill({
        status: 404,
        contentType: 'application/json',
        body: '{"message":"Not Found"}',
      })
    );
    await openStory(page, KIEV_1025);
    const drawer = page.getByTestId('right-drawer');
    await expect(page.getByTestId('story-header').getByRole('heading')).toBeVisible();
    await expect(page.getByTestId('story-chart')).toHaveCount(0);
    await expect(drawer.getByRole('tab', { name: 'Article' })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    await expect(drawer.getByTestId('article-iframe')).toHaveAttribute(
      'src',
      /^https:\/\/en\.wikipedia\.org\/wiki\//
    );
    await expectArticleLoaded(page);
  });
});

test.describe('Empire story (production API)', () => {
  test('Byzantium in 1025 shows a chart and at least one row', async ({ page }) => {
    // A province link: an entity link (`value=BYZ`) opens the article only
    await openStory(page, THRACE_1025);
    await expect(page.getByTestId('story-header')).toContainText('Byzantine Empire');
    await expect(page.getByTestId('story-chart')).toBeVisible();
    await expect(page.getByTestId('at-this-time-row').first()).toBeVisible({ timeout: 30_000 });
  });
});
