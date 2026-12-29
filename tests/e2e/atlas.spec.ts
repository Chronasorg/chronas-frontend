import { test, expect } from '@playwright/test';

test.use({ javaScriptEnabled: false });

test('atlas discovery files serve canonical URLs only', async ({ request, page }) => {
  const robots = await request.get('/robots.txt');
  expect(robots.headers()['content-type']).toContain('text/plain');
  expect(await robots.text()).toContain('Sitemap: https://chronas.org/sitemap.xml');
  const xml = await request.get('/sitemap.xml');
  expect(xml.headers()['content-type']).toContain('application/xml');
  const urls = await page.evaluate(
    (source) => {
      const doc = new DOMParser().parseFromString(source, 'application/xml');
      return Array.from(doc.querySelectorAll('loc'), (el) => el.textContent);
    },
    await xml.text()
  );
  expect(new Set(urls).size).toBe(5);
  expect(urls).toHaveLength(5);
  for (const url of urls) {
    expect(url).toMatch(/^https:\/\/chronas\.org\/(atlas(\/[a-z0-9-]+)?\.html)?$/);
    await page.goto(new URL(url).pathname);
    await expect(page.locator('link[rel=canonical]')).toHaveAttribute('href', url);
    await expect(page.locator('h1')).toHaveCount(1);
  }
});

for (const width of [320, 1280]) {
  test(`atlas works without scripts at ${String(width)}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/atlas.html');
    const paths = await page
      .locator('main a')
      .evaluateAll((nodes) => nodes.map((n) => n.getAttribute('href')));
    expect(paths).toHaveLength(3);
    for (const path of paths) {
      await page.goto(path ?? '');
      await expect(page.locator('script')).toHaveCount(0);
      await expect(page.getByRole('img')).toHaveJSProperty('naturalWidth', 1200);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        width
      );
      const href = await page.locator('.open').getAttribute('href');
      const map = new URL(href ?? '', page.url());
      expect(map.pathname).toBe('/');
      expect(map.searchParams.get('utm_source')).toBe('atlas');
      expect(map.searchParams.get('utm_medium')).toBe('referral');
      expect('/atlas/' + String(map.searchParams.get('utm_content')) + '.html').toBe(path);
      expect(map.hash).toMatch(/^#\/\?/);
      const query = new URLSearchParams(map.hash.slice(3));
      expect(path).toContain('-' + String(query.get('year')) + '.html');
      expect(await page.locator('img').getAttribute('src')).toBe(
        '/s/' + String(query.get('story')) + '-' + String(query.get('year')) + '-v2.jpg'
      );
    }
  });
}
