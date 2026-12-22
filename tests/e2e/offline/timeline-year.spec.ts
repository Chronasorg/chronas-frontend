import { expect, test } from '@playwright/test';

for (const [start, year, width, height] of [
  [1000, 1100, 1280, 720],
  [400, 500, 1280, 720],
  [1000, 1100, 1366, 800],
] as const) {
  test(`mouse selects printed year ${String(year)} and intermediate years at ${String(width)}px (#138)`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    const requested: number[] = [];
    const traffic: string[] = [];
    page.on('request', (request) => {
      if (['xhr', 'fetch'].includes(request.resourceType()))
        traffic.push(new URL(request.url()).pathname);
    });
    // Test the real timeline, URL sync and debounced area loader without live data or tiles.
    await page.route(
      (url) => url.protocol === 'https:' || url.pathname.startsWith('/v1/'),
      (route) => {
        const path = new URL(route.request().url()).pathname;
        const area = /^\/v1\/areas\/(-?\d+)$/.exec(path);
        if (area) {
          requested.push(Number(area[1]));
          return route.fulfill({ json: { Thrace: ['BYZ', 'greek', 'orthodox', '', 100] } });
        }
        if (path.startsWith('/v1/')) {
          return route.fulfill({ json: path === '/v1/metadata' ? {} : [] });
        }
        return route.abort();
      }
    );
    await page.route('**/styles/liberty.json', (route) =>
      route.fulfill({ path: 'public/styles/empty.json', contentType: 'application/json' })
    );
    await page.goto(`/#/?year=${String(start)}`);
    const marker = page.locator('.vis-custom-time.selectedYear button');
    await expect(marker, 'Initial year on the timeline').toHaveText(String(start));
    expect(errors).toEqual([]);
    await expect
      .poll(() => requested, `Initial area request among ${traffic.join(', ')}`)
      .toContain(start);
    const tick = page.locator(`.vis-text.vis-minor.vis-year${String(year)}`).first();
    await expect(tick).toHaveText(String(year).padStart(4, '0'));
    await page.evaluate(() => document.fonts.ready);
    const point = await tick.evaluate((label) => {
      const range = document.createRange();
      range.selectNodeContents(label);
      const text = range.getBoundingClientRect();
      return { x: text.left + text.width / 2, y: text.top + text.height / 2 };
    });
    requested.length = 0;
    await expect(tick).toBeInViewport();
    await page.mouse.click(point.x, point.y);
    await expect(marker).toHaveText(String(year));
    await expect(page).toHaveURL(new RegExp(`[?&]year=${String(year)}(?:&|$)`));
    await expect.poll(() => requested).toEqual([year]);

    // The element spans the whole century. Its midpoint must still select a year near halfway.
    const middle = await tick.evaluate((label) => {
      const rect = label.getBoundingClientRect();
      return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    });
    await page.mouse.click(middle.x, middle.y);
    await expect.poll(() => requested.length).toBe(2);
    const between = requested[1]!;
    expect(between).toBeGreaterThanOrEqual(year + 48);
    expect(between).toBeLessThanOrEqual(year + 52);
    await expect(marker).toHaveText(String(between));
    await expect(page).toHaveURL(new RegExp(`[?&]year=${String(between)}(?:&|$)`));
    expect(requested).toEqual([year, between]);
  });
}
