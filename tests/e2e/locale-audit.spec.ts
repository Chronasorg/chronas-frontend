import { expect, test } from '@playwright/test';
import en from '../../src/i18n/locales/en.json' with { type: 'json' };
import de from '../../src/i18n/locales/de.json' with { type: 'json' };
import zh from '../../src/i18n/locales/zh.json' with { type: 'json' };

for (const [locale, strings] of Object.entries({ en, de, zh })) {
  for (const width of [320, 390, 1280]) {
    test.describe(`${locale} at ${String(width)}`, () => {
      test.use({
        locale: locale === 'zh' ? 'zh-Hans' : locale,
        viewport: { width, height: 844 },
        hasTouch: width < 1280,
      });

      test('keeps the linked year and localized layer controls', async ({ page }, info) => {
        test.setTimeout(120_000);
        // Keep the marker name stable across edits to historical data.
        await page.route(/\/v1\/markers\?year=1500&limit=\d+$/, (route) =>
          route.fulfill({
            json: [{ _id: 'Romano', name: 'Romano', type: 'p', year: 1500, coo: [12, 41] }],
          })
        );
        await page.goto('/#/?year=1789');
        await expect(page.locator('html')).toHaveAttribute('lang', locale);
        await expect(page).toHaveTitle(strings.app.title);
        await expect(page.getByTestId('map-container')).toHaveAttribute('data-map-state', 'ready', {
          timeout: 30000,
        });
        const layers = page.getByTestId('nav-item-layers');
        await expect(layers).toHaveAccessibleName(strings.layers.title);
        if (width < 1280) await layers.tap({ timeout: 30000 });
        else await layers.press('Enter', { timeout: 30000 });
        const epics = page.getByTestId('toggle-all-epics');
        await expect(epics).toHaveAccessibleName(strings.layers.checkAllEpics);
        await expect(epics).toHaveText(strings.layers.checkAll);
        const advanced = page.getByTestId('advanced-section-toggle');
        await advanced.scrollIntoViewIfNeeded();
        if (width < 1280) await advanced.tap();
        else await advanced.press('Enter');
        const select = page.getByTestId('basemap-select');
        await expect(select).toHaveAccessibleName(strings.layers.basemap);
        for (const value of ['satellite', 'light'] as const) {
          await expect(select.locator(`option[value="${value}"]`)).toHaveText(
            strings.layers.basemapTypes[value]
          );
        }
        await expect(page.getByTestId('timeline')).toHaveAttribute('data-year', '1789');
        await select.scrollIntoViewIfNeeded();
        await expect(select).toBeInViewport({ ratio: 0.99 });
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
        await page.screenshot({ path: info.outputPath(`${locale}-${String(width)}.png`) });
        await layers.press('Enter');
        await page.getByTitle(strings.timeline.selectExactYear, { exact: true }).press('Enter');
        const input = page.getByTestId('year-dialog-input');
        await expect(input).toHaveAccessibleName(strings.timeline.yearDialog.enterYear);
        if (width < 1280) await input.tap();
        await expect(input).toBeFocused();
        await input.fill('1500');
        await expect(input).toHaveValue('1500');
        await input.press('Enter');
        await expect(page.getByTestId('timeline')).toHaveAttribute('data-year', '1500');
        await page.getByTestId('nav-item-search').press('Enter');
        const search = page.getByTestId('search-input');
        await expect(search).toHaveAccessibleName(strings.search.placeholder);
        await search.fill('rom');
        await expect(page.locator('[data-testid^="search-province-"]').first()).toContainText(
          strings.search.province
        );
        await expect(page.getByTestId('search-marker-Romano')).toContainText('Romano');
        await expect(page.getByTestId('search-story-ROM')).toContainText(strings.nav.empires.ROM);
        await page.getByTestId('nav-item-discover').press('Enter');
        await expect(
          page.getByTestId('stories-content').getByRole('heading', {
            name: strings.nav.empires.ROM,
            exact: true,
          })
        ).toBeVisible();
      });
    });
  }
}
