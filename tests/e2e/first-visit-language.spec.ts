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

/**
 * The language files the page asks for (`/src/i18n/locales/de.json` on the dev
 * server), as language codes. English is part of the main bundle; on the dev
 * server it is a request like every module, so it is left out here.
 */
function recordLanguageFiles(page: Page): string[] {
  const codes: string[] = [];
  page.on('request', (request) => {
    const code = /^\/src\/i18n\/locales\/([a-z]{2})\.json$/.exec(new URL(request.url()).pathname)?.[1];
    if (code !== undefined && code !== 'en') codes.push(code);
  });
  return codes;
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

    test('loads no other language until one is picked, then only that one', async ({ page }) => {
      const languageFiles = recordLanguageFiles(page);
      await openApp(page);
      await expect(page.getByTestId('map-container')).toHaveAttribute('data-map-state', 'ready');
      expect(languageFiles).toEqual([]);

      await page.getByTestId('nav-item-settings').click();
      await page.getByTestId('language-select').selectOption('fr');

      await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
      await expect(page.getByTestId('nav-item-layers')).toHaveAttribute('aria-label', 'Couches');
      expect(languageFiles).toEqual(['fr']);
    });
  });

  test.describe('German browser', () => {
    test.use({ locale: 'de-DE' });

    test('loads German only, and shows no English text first', async ({ page }) => {
      const languageFiles = recordLanguageFiles(page);
      // Every text the banner shows from the moment it is on the page
      await page.addInitScript(() => {
        const seen: string[] = [];
        (window as unknown as { __bannerTexts: string[] }).__bannerTexts = seen;
        new MutationObserver(() => {
          const text = document.querySelector('[data-testid="banner-message"]')?.textContent;
          if (text && seen[seen.length - 1] !== text) seen.push(text);
        }).observe(document, { childList: true, subtree: true, characterData: true });
      });

      await openApp(page);
      await expect(page.getByTestId('nav-item-layers')).toHaveAttribute('aria-label', 'Ebenen');
      await expect(page.getByTestId('map-container')).toHaveAttribute('data-map-state', 'ready');
      expect([...new Set(languageFiles)]).toEqual(['de']);

      // The banner is read on a second load: on the first one a cold dev server
      // can take longer for the file than main.tsx waits before it renders (3 s)
      await page.reload();
      await page.waitForSelector('[data-testid="nav-item-layers"]', { timeout: 30_000 });
      await expect(page.getByTestId('nav-item-layers')).toHaveAttribute('aria-label', 'Ebenen');

      expect([...new Set(languageFiles)]).toEqual(['de']);
      const bannerTexts = await page.evaluate(
        () => (window as unknown as { __bannerTexts: string[] }).__bannerTexts
      );
      expect(bannerTexts).toEqual(['Willkommen bei Chronas! Fehler gefunden oder eine Idee?']);
    });

    test('starts in English when the German file does not load', async ({ page }) => {
      const consoleErrors: string[] = [];
      page.on('console', (message) => {
        if (message.type() === 'error') consoleErrors.push(message.text());
      });
      await page.route(/\/src\/i18n\/locales\/de\.json/, (route) => route.abort());

      await openApp(page);

      await expect(page.getByTestId('nav-item-layers')).toHaveAttribute('aria-label', 'Layers');
      await expect(page.locator('html')).toHaveAttribute('lang', 'en');
      await expect(page).toHaveTitle('Chronas - Interactive Historical Map');
      await expect(page.getByTestId('map-container')).toHaveAttribute('data-map-state', 'ready');
      expect(consoleErrors).toContain('[i18n] The language file for "de" did not load');
    });

    test('starts in English when the German file is slow, and changes when it arrives', async ({
      page,
    }) => {
      // The file is held back until the test lets it go
      let release: () => void = () => undefined;
      const released = new Promise<void>((resolve) => {
        release = resolve;
      });
      await page.route(/\/src\/i18n\/locales\/de\.json/, async (route) => {
        await released;
        await route.continue();
      });

      await openApp(page);

      // The page did not wait for the file (main.tsx renders after 3 s at the latest)
      await expect(page.getByTestId('nav-item-layers')).toHaveAttribute('aria-label', 'Layers');
      await expect(page.locator('html')).toHaveAttribute('lang', 'en');

      release();

      await expect(page.getByTestId('nav-item-layers')).toHaveAttribute('aria-label', 'Ebenen');
      await expect(page.locator('html')).toHaveAttribute('lang', 'de');
      await expect(page).toHaveTitle('Chronas - Interaktive Geschichtskarte');
      await expect(page.getByRole('banner')).toContainText('Willkommen bei Chronas!');
    });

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
