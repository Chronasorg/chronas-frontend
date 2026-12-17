/**
 * The empire story in the area panel (issue #17), on the real UI.
 *
 * The story reads of the Byzantine Empire (`/v1/metadata/a_ruler_BYZ` and
 * getLinked of `ae|ruler|BYZ`) come from tests/fixtures/empire-story/, so the
 * spec does not depend on what the Wikidata import adds; the map, the area
 * data and the metadata come from the production API (Thrace and Athens are
 * Byzantine in 1025). The pictures on upload.wikimedia.org are answered with
 * one small PNG. The last describe block reads the production API without
 * mocks.
 */

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { expect, test, type Page } from '@playwright/test';

const FIXTURE_DIR = join(dirname(fileURLToPath(import.meta.url)), '../fixtures/empire-story');
const INFLUENCE = readFileSync(join(FIXTURE_DIR, 'byz-influence.json'), 'utf8');
const LINKED = readFileSync(join(FIXTURE_DIR, 'byz-linked.json'), 'utf8');
const PICTURE = readFileSync(join(FIXTURE_DIR, 'picture.png'));

const THRACE_1025 = '/#/?year=1025&type=area&value=Thrace';

/** Whether a request is getLinked of `ae|<dimension>|<id>`. */
function isLinkedOf(url: URL, dimension: string, id: string): boolean {
  return (
    url.pathname.endsWith('/v1/metadata/links/getLinked') &&
    url.searchParams.get('source') === `1:ae|${dimension}|${id}`
  );
}

/** The fixtures of the Byzantine Empire's story, and one picture for every Wikimedia file. */
async function mockByzantineStory(page: Page): Promise<void> {
  await page.route('**/v1/metadata/a_ruler_BYZ', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: INFLUENCE })
  );
  await page.route(
    (url) => isLinkedOf(url, 'ruler', 'BYZ'),
    (route) => route.fulfill({ status: 200, contentType: 'application/json', body: LINKED })
  );
  await page.route('https://upload.wikimedia.org/**', (route) =>
    route.fulfill({ status: 200, contentType: 'image/png', body: PICTURE })
  );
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
    // The header stays above the views
    await expect(page.getByTestId('story-chart')).toBeVisible();
  });
});

test.describe('Empire story on a phone (fixtures)', () => {
  test.use({ viewport: { width: 375, height: 667 }, hasTouch: true, isMobile: true });

  test('the half-open sheet shows the chart and expands', async ({ page }) => {
    await mockByzantineStory(page);
    await openStory(page);
    const handle = page.getByTestId('right-drawer-sheet-handle');
    await expect(handle).toHaveAttribute('aria-expanded', 'false');
    await expect(page.getByTestId('story-header')).toHaveAttribute('data-compact', 'true');
    await expect(page.getByTestId('story-chart')).toBeInViewport();
    await expect(page.getByTestId('story-provinces')).toHaveText('150 provinces');

    await handle.click();
    await expect(handle).toHaveAttribute('aria-expanded', 'true');
    await expect(page.getByTestId('story-chart')).toBeVisible();
    await expect(page.getByRole('region', { name: 'At this time' })).toBeAttached();
  });
});

test.describe('Empire story without linked data', () => {
  test('shows the header without a chart, and the article', async ({ page }) => {
    // Kiev is of the Kievan Rus' (KRU) in 1025
    await page.route('**/v1/metadata/a_ruler_KRU', (route) =>
      route.fulfill({
        status: 404,
        contentType: 'application/json',
        body: '{"message":"Not Found"}',
      })
    );
    await page.route(
      (url) => isLinkedOf(url, 'ruler', 'KRU'),
      (route) =>
        route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ map: [], media: [] }),
        })
    );
    await openStory(page, '/#/?year=1025&type=area&value=Kiev');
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
