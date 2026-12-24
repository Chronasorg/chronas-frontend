import { expect, test } from '@playwright/test';

// A synthetic province around the default camera. Keep the live map pipeline
// in the test, without contacting the API, basemap or article providers.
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

test.use({ viewport: { width: 320, height: 568 }, locale: 'de-DE', isMobile: true, hasTouch: true });

test('retry a search in another year without losing the query', async ({ page }) => {
  await page.goto('/#/?year=1000');
  await expect(page.getByTestId('map-container')).toHaveAttribute('data-map-state', 'ready', {
    timeout: 30_000,
  });
  await page.getByTestId('nav-item-search').tap();
  const query = page.getByTestId('search-input');
  await query.fill('zzzzzz');
  const empty = page.getByTestId('search-empty');
  await expect(empty).toContainText('1000');
  const year = empty.getByRole('spinbutton');
  await year.fill('1100');
  await expect(page).toHaveURL(/[?&]year=1000/);
  await year.press('Escape');
  await expect(year).toHaveValue('1000');
  await expect(query).toBeFocused();
  await year.fill('1100');
  const submit = empty.getByRole('button', { name: 'Zum Jahr springen' });
  await expect(submit).toBeInViewport({ ratio: 1 });
  await submit.tap();
  await expect(page).toHaveURL(/[?&]year=1100/);
  await expect(query).toHaveValue('zzzzzz');
  await expect(empty).toContainText('1100');
  await expect(query).toBeFocused();
  await year.fill('1200');
  await year.press('Enter');
  await expect(page).toHaveURL(/[?&]year=1200/);
  await expect(query).toHaveValue('zzzzzz');
});
