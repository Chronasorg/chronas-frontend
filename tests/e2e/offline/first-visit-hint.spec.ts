import { expect, test } from '@playwright/test';

// A synthetic province around the default camera. Keep MapLibre rendering and
// hit testing real, without contacting the API, basemap or article providers.
test.beforeEach(async ({ page }) => {
  await page.route('**/styles/liberty.json', (route) =>
    route.fulfill({ path: 'public/styles/empty.json', contentType: 'application/json' })
  );
  await page.route(
    (url) => url.protocol === 'https:' || url.pathname.startsWith('/v1/'),
    (route) => {
      const url = new URL(route.request().url());
      if (url.pathname === '/v1/metadata' && url.searchParams.get('f')?.startsWith('provinces,')) {
        return route.fulfill({
          json: {
            provinces: {
              type: 'FeatureCollection',
              features: [
                {
                  type: 'Feature',
                  properties: { name: 'TestProvince' },
                  geometry: {
                    type: 'Polygon',
                    coordinates: [
                      [
                        [25, 25],
                        [49, 25],
                        [49, 49],
                        [25, 49],
                        [25, 25],
                      ],
                    ],
                  },
                },
              ],
            },
            ruler: { BYZ: ['Byzantium', '#a05060'] },
          },
        });
      }
      if (url.pathname.startsWith('/v1/areas/')) {
        return route.fulfill({ json: { TestProvince: ['BYZ', '', '', null, 100] } });
      }
      if (url.pathname.startsWith('/v1/')) return route.fulfill({ json: [] });
      return route.abort();
    }
  );
});

test.describe('first tap in German', () => {
  test.use({
    hasTouch: true,
    isMobile: true,
    locale: 'de-DE',
    viewport: { width: 320, height: 568 },
  });

  test('shows one hint without covering the map or stealing the first tap', async ({ page }) => {
    await page.goto('/');
    const map = page.getByTestId('map-container');
    await expect(map).toHaveAttribute('data-map-state', 'ready', { timeout: 30_000 });
    const hint = page.getByTestId('first-visit-hint');
    await expect(hint.getByText('Ort antippen oder Jahr ändern')).toBeVisible();
    await expect(hint.getByText('Ort anklicken oder Jahr ändern')).toBeHidden();
    await expect(page.getByTestId('nav-item-discover')).toBeVisible();
    await expect(page.getByTestId('nav-item-search')).toHaveAccessibleName('Orte suchen');
    await expect(page.getByTestId('search-button')).toHaveAccessibleName('Ereignisse suchen');
    const banner = await page.getByRole('banner').boundingBox();
    const canvas = await page.locator('.maplibregl-canvas').boundingBox();
    if (!banner || !canvas) throw new Error('Missing layout bounds');
    expect(banner.y + banner.height).toBeLessThanOrEqual(canvas.y + 1);
    await page.touchscreen.tap(canvas.x + canvas.width / 2, canvas.y + canvas.height / 2 + 40);
    await expect(page).toHaveURL(/[?&]type=area/);
    await expect(page.getByTestId('right-drawer')).toBeVisible();
  });
});

test('dismiss with the keyboard and keep the banner closed', async ({ page }) => {
  await page.goto('/#/');
  await expect(page.getByText('Click a place or change the year')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('nav-item-random')).toHaveCount(0);
  await expect(page.getByTestId('nav-item-collections')).toHaveCount(0);
  await page.getByRole('button', { name: 'Dismiss banner' }).press('Enter');
  await expect(page.getByRole('banner')).toHaveCount(0);
  await page.goto('/');
  await expect(page.getByTestId('app-shell')).toBeVisible();
  await expect(page.getByTestId('first-visit-hint')).toHaveCount(0);
  await expect(page.locator('[role="banner"]')).toHaveCount(0);
});

test('skip the hint on a fresh shared destination', async ({ page }) => {
  await page.goto('/#/?year=1805&pos=41,28,5');
  await expect(page.getByTestId('banner-message')).toBeVisible();
  await expect(page.getByTestId('first-visit-hint')).toHaveCount(0);
  await expect(page.getByTestId('timeline')).toHaveAttribute('data-year', '1805');
});
