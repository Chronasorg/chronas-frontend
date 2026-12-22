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
            culture: { gr: ['Greek', '#497455'] },
          },
        });
      }
      if (url.pathname.startsWith('/v1/areas/')) {
        return route.fulfill({ json: { TestProvince: ['BYZ', 'gr', '', null, 100] } });
      }
      if (url.pathname.startsWith('/v1/')) return route.fulfill({ json: [] });
      return route.abort();
    }
  );
});

for (const viewport of [{ width: 320, height: 568 }, { width: 1280, height: 720 }]) {
  const phone = viewport.width === 320;
  test.describe(`German colour key at ${String(viewport.width)} px`, () => {
    test.use({ viewport, locale: 'de-DE', hasTouch: phone, isMobile: phone });

    test('opens the full grid and changes colours independently of labels', async ({ page }) => {
      await page.goto('/#/?year=1000');
      const key = page.getByTestId('map-color-key');
      await expect(key).toBeVisible({ timeout: 30_000 });
      await expect(key).toHaveAccessibleName('Farbe Herrscher');
      const keyBounds = await key.boundingBox();
      const credits = await page.locator('.maplibregl-ctrl-attrib').first().boundingBox();
      if (!keyBounds || !credits) throw new Error('Controls must be visible');
      expect(keyBounds.y + keyBounds.height).toBeLessThan(credits.y);
      expect(keyBounds.x).toBeGreaterThan(94);
      if (phone) await key.tap();
      else await key.press('Enter');

      const close = page.getByTestId('layers-collapse-button');
      await expect(close).toBeFocused();
      const label = page.getByRole('columnheader', { name: 'Beschriftung' });
      await expect(label).toBeInViewport({ ratio: 1 });
      expect(await label.evaluate((header) => header.scrollWidth <= header.clientWidth + 1)).toBe(true);
      const grid = page.getByTestId('layer-toggle');
      expect(await grid.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
      const lock = page.getByTestId('lock-toggle');
      const culture = page.getByTestId('area-radio-culture');
      if (phone) {
        await lock.tap();
        await culture.tap();
      } else {
        await lock.press('Space');
        await culture.press('Enter');
      }
      await expect(culture).toHaveAttribute('aria-checked', 'true');
      await expect(page.getByTestId('label-radio-ruler')).toHaveAttribute('aria-checked', 'true');
      if (phone) await close.tap();
      else await page.keyboard.press('Escape');
      await expect(key).toBeFocused();
      await expect(key).toHaveAccessibleName('Farbe Kultur');
      await expect(page).toHaveURL(/[?&]color=culture/);
      await expect(page.getByTestId('timeline')).toHaveAttribute('data-year', '1000');
      await page.reload();
      await expect(key).toHaveAccessibleName('Farbe Kultur', { timeout: 30_000 });
    });
  });
}
