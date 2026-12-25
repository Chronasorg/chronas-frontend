import { expect, test } from '@playwright/test';

// A synthetic province around the default camera. Keep MapLibre rendering and
// hit testing real, without contacting the API, basemap or article providers.
test.beforeEach(async ({ page }) => {
  page.on('pageerror', (error) => { console.error(error.message); });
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
            religion: { branch: ['Local tradition', '#a05060', '', 'family'] },
            religionGeneral: { family: ['Wider family', '#bfa459'] },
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
      await page.getByTestId('lock-toggle').click({ trial: true });
      await expect(page.getByText('Local tradition', { exact: true })).toBeVisible();
      await expect(page.getByText('Wider family', { exact: true })).toBeVisible();
      const label = page.getByRole('columnheader', { name: 'Beschriftung', exact: true });
      await expect(label).toBeInViewport({ ratio: 1 });
      const heading = await label.evaluate((el) => ({ inner: el.clientWidth, full: el.scrollWidth }));
      expect(heading.full).toBeLessThanOrEqual(heading.inner + 1);
      const grid = page.getByTestId('layer-toggle');
      const layout = await grid.evaluate((el) => ({ inner: el.clientWidth, full: el.scrollWidth }));
      expect(layout.full).toBeLessThanOrEqual(layout.inner + 1);
      const lock = page.getByTestId('lock-toggle');
      const culture = page.getByTestId('area-radio-culture');
      await expect(culture).toHaveAccessibleName('Farbe Kultur');
      await expect(page.getByTestId('label-radio-culture')).toHaveAccessibleName('Beschriftung Kultur');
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

test.describe('Arabic phone layout', () => {
  test.use({ viewport: { width: 390, height: 700 }, locale: 'ar-EG', isMobile: true, hasTouch: true });

  test('shows the shared dimension and keeps both controls visible', async ({ page }) => {
    // Chronas intentionally skips Arabic during browser-language detection.
    // Centre a real shared view on our single fixture polygon.
    const diagnostic: string[] = [];
    page.on('requestfailed', (request) => { diagnostic.push('failed ' + request.url().slice(0, 120)); });
    page.on('response', (response) => {
      const url = new URL(response.url());
      if (/^\/(v1|styles|fonts)\//.test(url.pathname)) diagnostic.push(url.pathname);
    });
    page.on('console', (message) => {
      if (message.type() === 'warning' || message.text().includes('[MapView]')) {
        diagnostic.push(message.text().slice(0, 180));
      }
    });
    await page.goto('/#/?year=1000&pos=37,37,4&color=culture&locale=ar');
    try {
      await expect(page.getByTestId('map-container')).toHaveAttribute('data-map-state', 'ready', {
        timeout: 30_000,
      });
    } catch (error) {
      console.error(page.url(), diagnostic.slice(-25));
      throw error;
    }
    const key = page.getByTestId('map-color-key');
    await expect(key).toBeVisible({ timeout: 30_000 });
    await expect(key).toContainText('الثقافة');
    await key.tap();
    await page.getByTestId('lock-toggle').click({ trial: true });
    await expect(page.getByTestId('area-radio-culture')).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByTestId('label-radio-culture')).toBeInViewport({ ratio: 1 });
    await expect(page.getByTestId('area-radio-population')).toBeInViewport({ ratio: 1 });
  });
});

test('the colour key follows a shared layer without coordinates', async ({ page }) => {
  await page.goto('/#/?year=1000&color=culture');
  await expect(page.getByTestId('map-container')).toHaveAttribute('data-map-state', 'ready', {
    timeout: 30_000,
  });
  await expect(page.getByTestId('map-color-key')).toHaveAccessibleName('Color Culture');
});
