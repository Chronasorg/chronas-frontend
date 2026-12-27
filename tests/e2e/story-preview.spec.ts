import { expect, test } from '@playwright/test';

for (const [id, year, province, name] of [
  ['KHA', '1263', 'Altai', 'Mongol Empire'],
  ['BYZ', '1025', 'Thrace', 'Byzantine Empire'],
] as const) {
  const path = `/s/${id}-${year}-v1`;
  test(`${id} serves a crawler card without JS or fragment`, async ({ browser, baseURL }) => {
    const page = await browser.newPage({
      javaScriptEnabled: false,
      baseURL: baseURL ?? 'http://localhost:5173',
    });
    await page.goto(path + '.html');
    await expect(page.locator('meta[property="og:title"]')).toHaveAttribute(
      'content',
      name + ' in ' + year + ' · Chronas'
    );
    await expect(page.locator('meta[property="og:image"]')).toHaveAttribute(
      'content',
      'https://chronas.org' + path + '.jpg'
    );
    await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute(
      'content',
      'summary_large_image'
    );
    const image = await page.request.get(path + '.jpg');
    expect(image.headers()['content-type']).toBe('image/jpeg');
    await page.close();
  });

  test(`${id} opens its story on phones even when the fragment is stripped`, async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto(path + '.html');
    await expect(page.getByTestId('story-chart')).toHaveAttribute('aria-valuenow', year);
    const title = page.getByTestId('right-drawer-title');
    await expect(title).toContainText(name);
    await expect(title.locator('small')).toHaveText(province);
    expect(new URL(page.url()).pathname).toBe('/');
    const credits = page.locator('.maplibregl-ctrl-attrib');
    await expect(credits).toBeVisible();
    const box = await credits.boundingBox();
    expect(box?.y).toBeGreaterThan(220);
  });
}

test.describe('localized Share URLs', () => {
  test.use({ locale: 'de-DE', viewport: { width: 375, height: 812 } });
  for (const [id, year, province] of [
    ['GLH', '1300', 'Sarai'],
    ['ROM', '117', 'Roma'],
    ['TUR', '1683', 'Thrace'],
  ] as const) {
    test(`${id} opens without a hash and shares in the interface language`, async ({ page }) => {
      await page.addInitScript(() => {
        Object.defineProperty(navigator, 'share', {
          value: (data: ShareData) => {
            document.body.dataset['shared'] = data.url;
            return Promise.resolve();
          },
        });
      });
      // Start on a different language's card. It must not change the app language.
      await page.goto(`/s/fr/${id}-${year}-v2.html`);
      await expect(page.getByTestId('story-chart')).toHaveAttribute('aria-valuenow', year, {
        timeout: 30000,
      });
      const button = page.getByTestId('story-share');
      await expect(button).toHaveText('Teilen');
      await button.click();
      const link = new URL((await page.locator('body').getAttribute('data-shared')) ?? '');
      expect(link.pathname).toBe(`/s/de/${id}-${year}-v2.html`);
      const params = new URLSearchParams(link.hash.split('?')[1]);
      expect(params.get('story')).toBe(id);
      expect(params.get('value')).toBe(province);
      expect(params.get('year')).toBe(year);
    });
  }
});

test.describe('Stories in the sidebar', () => {
  for (const [width, height, ruler, year, province] of [
    [375, 812, 'KHA', 1263, 'Altai'],
    [1280, 800, 'BYZ', 1025, 'Thrace'],
    [375, 812, 'GLH', 1300, 'Sarai'],
    [1280, 800, 'GLH', 1300, 'Sarai'],
  ] as const) {
    test(`opens ${ruler} from the catalogue at ${String(width)}px`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await page.goto('/?utm_source=stories#/?year=1000');
      await expect(page.getByTestId('map-container')).toHaveAttribute('data-map-state', 'ready', {
        timeout: 30000,
      });
      const compass = page.getByTestId('nav-item-discover');
      await expect(compass).toHaveText('Stories');
      await compass.click();
      const catalogue = page.getByTestId('stories-content');
      await expect(catalogue.locator('section a')).toHaveCount(9);
      await expect(catalogue.getByRole('link', { name: 'Historical atlas' })).toHaveAttribute(
        'href',
        '/atlas.html'
      );
      await expect(catalogue.getByRole('heading')).toHaveCount(5);
      const entry = page.getByTestId(`story-entry-${ruler}-${String(year)}`);
      if (width === 375) await entry.click();
      else await entry.press('Enter');
      await expect(catalogue).toBeHidden();
      await expect(page.getByTestId('story-chart')).toHaveAttribute('aria-valuenow', String(year), {
        timeout: 30000,
      });
      await expect(page.getByTestId('right-drawer-title')).toContainText(province);
      await expect(page).toHaveURL(new RegExp('story=' + ruler));
      expect(new URL(page.url()).searchParams.get('utm_source')).toBe('stories');
      await page.goBack();
      await expect(page.getByTestId('right-drawer')).toHaveAttribute('aria-hidden', 'true');
      await expect(page).toHaveURL(/year=1000/);
    });
  }
});
