/**
 * Links from the legacy app (issue #83).
 *
 * The legacy app wrote its state in front of the hash and ended on a route this
 * app does not have: `/?year=1789&type=area&value=France#/article`. Such links
 * must open the map with that year and selection, not a placeholder page.
 *
 * Run with: npx playwright test tests/e2e/legacy-links.spec.ts
 */

import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';

test.setTimeout(60_000);

async function waitForMap(page: Page): Promise<void> {
  await page.waitForSelector('[data-testid="app-shell"]', { timeout: 30_000 });
  await page.waitForSelector('[data-testid="map-container"]', { timeout: 15_000 });
  await page.waitForSelector('[data-testid="nav-item-layers"]', { timeout: 10_000 });
}

/** Query parameters behind the hash (`/#/?year=1789&…`). */
function hashParams(page: Page): Record<string, string> {
  const hash = new URL(page.url()).hash;
  const queryIndex = hash.indexOf('?');
  return Object.fromEntries(new URLSearchParams(queryIndex === -1 ? '' : hash.slice(queryIndex + 1)));
}

/** Centre and zoom of the map (the dev build exposes it as `window.__chronasMap`). */
async function mapView(page: Page): Promise<{ lat: number; lng: number; zoom: number }> {
  await page.waitForFunction(() => Boolean((window as { __chronasMap?: unknown }).__chronasMap));
  return page.evaluate(() => {
    const map = (
      window as unknown as {
        __chronasMap: { getCenter: () => { lat: number; lng: number }; getZoom: () => number };
      }
    ).__chronasMap;
    const { lat, lng } = map.getCenter();
    return { lat, lng, zoom: map.getZoom() };
  });
}

test.describe('Legacy links', () => {
  test('opens the map with the year and the area of an /article link', async ({ page }) => {
    await page.goto('/?year=1789&type=area&value=France#/article');
    await waitForMap(page);

    await expect(page.getByTestId('feature-placeholder')).toHaveCount(0);
    await expect(page.getByTestId('map-container')).toBeVisible();

    // The route is gone and the state is where this app keeps it: behind the hash
    await expect(page).toHaveURL(/\/#\/\?/);
    expect(new URL(page.url()).search).toBe('');
    expect(hashParams(page)).toMatchObject({ year: '1789', type: 'area', value: 'France' });

    // Year on the timeline, area in the right drawer
    await expect(page.locator('button[title="Click to select exact year"]')).toContainText('1789');
    await expect(page.getByTestId('right-drawer')).toBeVisible();
    await expect(page.getByTestId('right-drawer-title')).toContainText('France');
  });

  test('keeps the selection in the URL after the map has written its position', async ({
    page,
  }) => {
    await page.goto('/?year=1789&type=area&value=France#/');
    await waitForMap(page);

    // The map writes `pos` once it has settled; that update used to drop the rest
    await expect.poll(() => hashParams(page)['pos']).toBeTruthy();
    expect(hashParams(page)).toMatchObject({ year: '1789', type: 'area', value: 'France' });
    await expect(page.getByTestId('right-drawer-title')).toContainText('France');
  });

  test('translates position, fill and locale of a complete legacy link', async ({ page }) => {
    await page.goto(
      '/?year=1789&epics=&markers=a,ar,at,b,c&limit=2000&type=area&fill=religion&label=ruler' +
        '&value=France&locale=de&position=48.5,2.3,4.5#/article'
    );
    await waitForMap(page);

    // position → pos: the map starts where the link points
    const view = await mapView(page);
    expect(view.lat).toBeCloseTo(48.5, 1);
    expect(view.lng).toBeCloseTo(2.3, 1);
    expect(view.zoom).toBeCloseTo(4.5, 1);

    // fill → color, and the legacy names are gone from the URL
    const params = hashParams(page);
    expect(params).toMatchObject({ year: '1789', color: 'religion', value: 'France' });
    expect(params['pos']).toBeTruthy();
    expect(params).not.toHaveProperty('position');
    expect(params).not.toHaveProperty('fill');
    expect(params).not.toHaveProperty('locale');

    // locale → language of the UI
    await expect(page.getByTestId('nav-item-layers')).toHaveAttribute('aria-label', 'Ebenen');
    await page.getByTestId('nav-item-settings').click();
    await expect(page.getByTestId('language-select')).toHaveValue('de');
  });

  // Google Analytics reads campaign tags and click IDs from the query string in
  // front of the hash. They must still be there after the app has started and
  // has written its own state behind the hash.
  for (const [name, url] of [
    [
      'a legacy link',
      '/?utm_source=newsletter&utm_medium=email&year=1789&type=area&value=France#/article',
    ],
    [
      'a link of this app',
      '/?utm_source=newsletter&utm_medium=email#/?year=1789&type=area&value=France',
    ],
  ] as const) {
    test(`keeps campaign parameters in the query string of ${name}`, async ({ page }) => {
      await page.goto(url);
      await waitForMap(page);

      // Wait for the app's own URL update: the map writes `pos` once it has settled
      await expect.poll(() => hashParams(page)['pos']).toBeTruthy();

      expect(new URL(page.url()).search).toBe('?utm_source=newsletter&utm_medium=email');
      expect(hashParams(page)).toMatchObject({ year: '1789', type: 'area', value: 'France' });
      await expect(page.getByTestId('right-drawer-title')).toContainText('France');

      // A later update keeps them too: closing the drawer removes type and value
      await page.keyboard.press('Escape');
      await expect.poll(() => hashParams(page)['type']).toBeUndefined();
      expect(new URL(page.url()).search).toBe('?utm_source=newsletter&utm_medium=email');
    });
  }

  // The map takes its start position when it mounts. On the home route it mounts
  // with the first render, so the position must be known before that.
  for (const [name, url] of [
    ['a legacy link on the home route', '/?year=1500&position=48.5,2.3,4.5#/'],
    ['a link of this app', '/#/?year=1500&pos=48.5,2.3,4.5'],
  ] as const) {
    test(`starts the map at the position of ${name}`, async ({ page }) => {
      await page.goto(url);
      await waitForMap(page);

      const view = await mapView(page);
      expect(view.lat).toBeCloseTo(48.5, 1);
      expect(view.lng).toBeCloseTo(2.3, 1);
      expect(view.zoom).toBeCloseTo(4.5, 1);

      // ...and keeps it once the map has written its position back
      await expect.poll(() => hashParams(page)['pos']).toMatch(/^48\.5\d*,2\.3\d*,4\.5\d*$/);
    });
  }

  for (const route of ['discover', 'configuration']) {
    test(`redirects the legacy /${route} route to the map`, async ({ page }) => {
      await page.goto(`/?year=1500#/${route}`);
      await waitForMap(page);

      await expect(page.getByTestId('feature-placeholder')).toHaveCount(0);
      await expect(page.getByTestId('map-container')).toBeVisible();
      await expect(page).not.toHaveURL(new RegExp(route));
      expect(hashParams(page)).toMatchObject({ year: '1500' });
    });
  }
});

test('keeps the destination year across a malformed route and history traversal', async ({ page }) => {
  await page.goto('/#/?year=1025');
  await waitForMap(page);
  const year = page.locator('button[title="Click to select exact year"]');
  await expect(year).toContainText('1025');
  const length = await page.evaluate(() => history.length);
  await page.evaluate(() => { location.hash = '/%ZZ?year=1789'; });
  await expect(page).toHaveURL(/#\/\?year=1789/);
  await expect(year).toContainText('1789');
  expect(await page.evaluate(() => history.length)).toBe(length + 1);
  await page.goBack();
  await expect(page).toHaveURL(/#\/\?year=1025(?:&|$)/);
  await expect(year).toContainText('1025');
  await page.goForward();
  await expect(page).toHaveURL(/#\/\?year=1789(?:&|$)/);
  await expect(year).toContainText('1789');
  await page.reload();
  await expect(year).toContainText('1789');
});

test('opens the map on non-routing fragments without losing selection', async ({ page }) => {
  for (const fragment of ['.', '/%0a', '/%0D', '/%E2%80%A8']) {
    await page.goto('/#' + fragment + '?year=1789&type=area&value=France');
    await expect(page).toHaveURL(/#\/\?year=1789/);
    await waitForMap(page);
    await expect(page.getByTestId('right-drawer-title')).toContainText('France');
  }
});
