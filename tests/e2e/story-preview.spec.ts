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
