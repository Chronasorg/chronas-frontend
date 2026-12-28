import { expect, test } from '@playwright/test';

for (const width of [390, 1280]) {
  test(`closing a translated drawer preserves the map at ${String(width)}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.route('**/*', (route) => {
      const url = new URL(route.request().url());
      if (url.pathname === '/v1/metadata' && url.searchParams.get('type') === 'g') {
        return route.fulfill({
          json: { ruler: { BYZ: ['Byzantine Empire', '#633', 'Byzantine_Empire'] } },
        });
      }
      if (url.pathname === '/v1/areas/1025') {
        return route.fulfill({ json: { Thrace: ['BYZ', 'greek', 'orthodox', null, 1] } });
      }
      if (url.pathname === '/v1/metadata/a_ruler_BYZ') {
        return route.fulfill({ path: 'tests/fixtures/empire-story/byz-influence.json' });
      }
      if (url.pathname === '/v1/metadata/links/getLinked') {
        return route.fulfill({ path: 'tests/fixtures/empire-story/byz-linked.json' });
      }
      if (url.pathname.startsWith('/v1/')) return route.fulfill({ json: [] });
      if (url.hostname !== 'localhost') return route.abort();
      if (url.pathname === '/styles/liberty.json') {
        return route.fulfill({ path: 'public/styles/empty.json', contentType: 'application/json' });
      }
      return route.continue();
    });

    const title = page.getByTestId('right-drawer-title');
    const link = '/#/?year=1025&type=area&value=Thrace&story=BYZ';
    await page.goto(link);
    const primary = width === 390 ? 'Byzantine Empire' : 'Thrace';
    await expect(title).toContainText(primary);
    // Browser translation can replace a text node without touching its parent.
    await title.evaluate((heading) => {
      const text = document.createTreeWalker(heading, NodeFilter.SHOW_TEXT).nextNode();
      if (!text?.parentNode) throw new Error('Missing title text');
      const translation = document.createElement('span');
      translation.textContent = 'Übersetzt';
      text.parentNode.replaceChild(translation, text);
    });
    await expect(title).toContainText('Übersetzt');
    await page.getByTestId('right-drawer-close').click();
    await expect(page.getByTestId('app-error')).toHaveCount(0);
    await expect(page.getByTestId('map-container')).toBeVisible();
    await expect(title).toBeEmpty();
    await expect(page).toHaveURL(/year=1025/);
    await expect(page).not.toHaveURL(/value=Thrace/);
    await page.evaluate((hash) => {
      window.location.hash = hash;
    }, link.slice(1));
    await expect(title).toContainText(primary);
    await expect(title).not.toContainText('Übersetzt');
  });
}
