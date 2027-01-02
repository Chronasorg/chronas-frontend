import { expect, test } from '@playwright/test';

test('a blocked choice persists without switching names, then recovers on reload', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const names: string[] = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.pathname.endsWith('/metadata') && url.searchParams.has('locale')) {
      names.push(url.searchParams.get('locale')!);
    }
  });
  const chunk = /\/src\/i18n\/locales\/zh\.json/;
  await page.route(chunk, (route) => route.abort());
  await page.goto('/#/?year=1789');
  await page.getByTestId('nav-item-settings').click();
  const select = page.getByTestId('language-select');
  const failed = page.waitForEvent('console', (message) =>
    message.text().includes('The language file for "zh" did not load')
  );
  await select.selectOption('zh');
  await failed;
  await expect(select).toHaveValue('zh');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page).toHaveTitle('Chronas - Interactive Historical Map');
  await expect(page.getByTestId('map-container')).toHaveAttribute('data-map-state', 'ready');
  expect(names).toEqual([]);

  await page.unroute(chunk);
  await page.getByRole('button', { name: 'Refresh Page' }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh');
  await expect(page.getByTestId('timeline')).toHaveAttribute('data-year', '1789');
  await expect.poll(() => names).toContain('zh');
});

test('a late Chinese bundle cannot replace a newer German choice', async ({ page }) => {
  test.setTimeout(90000);
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  const chunk = /\/src\/i18n\/locales\/zh\.json/;
  await page.route(chunk, async (route) => {
    await pending;
    await route.continue();
  });
  await page.goto('/#/?year=1789');
  await page.getByTestId('nav-item-settings').click();
  const select = page.getByTestId('language-select');
  const request = page.waitForRequest(chunk);
  await select.selectOption('zh');
  await request;
  await select.selectOption('de');
  await expect(page.locator('html')).toHaveAttribute('lang', 'de');
  const delivered = page.waitForResponse(chunk);
  release();
  await (await delivered).finished();
  await expect(page.getByTestId('nav-item-layers')).toHaveAccessibleName('Ebenen');
  await expect(select).toHaveValue('de');
  await expect(page).toHaveTitle('Chronas - Interaktive Geschichtskarte');
  await expect(page.getByTestId('timeline')).toHaveAttribute('data-year', '1789');
});
