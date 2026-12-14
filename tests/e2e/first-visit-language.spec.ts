/**
 * Language on the first visit (issue #83).
 *
 * Without a language subdomain and without a language picked in Settings, the
 * app starts in the first language of the browser that it supports, and it
 * keeps `<html lang>` and the page title in step with the UI language.
 *
 * playwright.config.ts pins the browser to `en-US`; the groups below override it.
 *
 * Run with: npx playwright test tests/e2e/first-visit-language.spec.ts
 */

import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';

test.setTimeout(60_000);

const STORAGE_KEY = 'chs_ui_preferences';

async function openApp(page: Page): Promise<void> {
  await page.goto('/');
  await page.waitForSelector('[data-testid="app-shell"]', { timeout: 30_000 });
  await page.waitForSelector('[data-testid="nav-item-layers"]', { timeout: 10_000 });
}

/** The `locale` in the stored UI preferences, or undefined if none is stored. */
async function storedLocale(page: Page): Promise<string | undefined> {
  return page.evaluate((key) => {
    const raw = localStorage.getItem(key);
    if (!raw) return undefined;
    return (JSON.parse(raw) as { state?: { locale?: string } }).state?.locale;
  }, STORAGE_KEY);
}

test.describe('Language on the first visit', () => {
  test.describe('English browser', () => {
    test('starts in English', async ({ page }) => {
      await openApp(page);

      await expect(page.getByTestId('nav-item-layers')).toHaveAttribute('aria-label', 'Layers');
      await expect(page.locator('html')).toHaveAttribute('lang', 'en');
      await expect(page).toHaveTitle('Chronas - Interactive Historical Map');
    });
  });

  test.describe('German browser', () => {
    test.use({ locale: 'de-DE' });

    test('starts in German, with <html lang> and a German title', async ({ page }) => {
      await openApp(page);

      await expect(page.getByTestId('nav-item-layers')).toHaveAttribute('aria-label', 'Ebenen');
      await expect(page.locator('html')).toHaveAttribute('lang', 'de');
      await expect(page).toHaveTitle('Chronas - Interaktive Geschichtskarte');

      // The store agrees with i18next: Settings shows German as selected
      await page.getByTestId('nav-item-settings').click();
      await expect(page.getByTestId('language-select')).toHaveValue('de');

      // A detected language is not stored: it is not the visitor's choice
      expect(await storedLocale(page)).toBeUndefined();
    });

    test('keeps the language picked in Settings on the next visit', async ({ page }) => {
      await openApp(page);
      await page.getByTestId('nav-item-settings').click();
      await page.getByTestId('language-select').selectOption('fr');

      await expect(page.getByTestId('nav-item-layers')).toHaveAttribute('aria-label', 'Couches');
      await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
      await expect(page).toHaveTitle('Chronas - Carte historique interactive');
      expect(await storedLocale(page)).toBe('fr');

      await page.reload();
      await page.waitForSelector('[data-testid="nav-item-layers"]', { timeout: 30_000 });

      await expect(page.getByTestId('nav-item-layers')).toHaveAttribute('aria-label', 'Couches');
      await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
      expect(await storedLocale(page)).toBe('fr');
    });

    test('keeps a stored English over the German browser', async ({ page }) => {
      // What every visit before this change left behind: the default, stored
      await page.addInitScript((key) => {
        localStorage.setItem(
          key,
          JSON.stringify({ state: { theme: 'light', locale: 'en', detailLevel: 'high' }, version: 2 })
        );
      }, STORAGE_KEY);

      await openApp(page);

      await expect(page.getByTestId('nav-item-layers')).toHaveAttribute('aria-label', 'Layers');
      await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    });
  });

  test.describe('Chinese browser', () => {
    test.use({ locale: 'zh-CN' });

    test('starts in Chinese', async ({ page }) => {
      await openApp(page);

      await expect(page.locator('html')).toHaveAttribute('lang', 'zh');
      await expect(page).toHaveTitle('Chronas - 交互式历史地图');
      await page.getByTestId('nav-item-settings').click();
      await expect(page.getByTestId('language-select')).toHaveValue('zh');
    });
  });

  // Arabic is written from right to left and the layout is left-to-right only,
  // so the app offers it in Settings but does not choose it for the visitor.
  test.describe('Arabic browser', () => {
    test.use({ locale: 'ar-EG' });

    test('starts in English, and in Arabic once it is picked in Settings', async ({ page }) => {
      await openApp(page);

      await expect(page.getByTestId('nav-item-layers')).toHaveAttribute('aria-label', 'Layers');
      await expect(page.locator('html')).toHaveAttribute('lang', 'en');

      await page.getByTestId('nav-item-settings').click();
      await page.getByTestId('language-select').selectOption('ar');
      await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
      expect(await storedLocale(page)).toBe('ar');

      await page.reload();
      await page.waitForSelector('[data-testid="nav-item-layers"]', { timeout: 30_000 });
      await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
    });
  });

  test.describe('stored language code the app does not have', () => {
    test.use({ locale: 'de-DE' });

    test('starts in the browser language', async ({ page }) => {
      await page.addInitScript((key) => {
        localStorage.setItem(
          key,
          JSON.stringify({ state: { theme: 'light', locale: 'xx', detailLevel: 'high' }, version: 2 })
        );
      }, STORAGE_KEY);

      await openApp(page);

      await expect(page.getByTestId('nav-item-layers')).toHaveAttribute('aria-label', 'Ebenen');
      await expect(page.locator('html')).toHaveAttribute('lang', 'de');
      await page.getByTestId('nav-item-settings').click();
      await expect(page.getByTestId('language-select')).toHaveValue('de');
    });
  });

  test.describe('browser language the app does not have', () => {
    test.use({ locale: 'id-ID' });

    test('starts in English', async ({ page }) => {
      await openApp(page);

      await expect(page.getByTestId('nav-item-layers')).toHaveAttribute('aria-label', 'Layers');
      await expect(page.locator('html')).toHaveAttribute('lang', 'en');
      await expect(page).toHaveTitle('Chronas - Interactive Historical Map');
    });
  });
});
