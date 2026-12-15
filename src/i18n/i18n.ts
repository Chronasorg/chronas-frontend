/**
 * i18n Configuration
 *
 * Sets up react-i18next with the 18 supported languages.
 * English is the default and fallback language and is part of the main bundle.
 * Each other language is a file of its own in the build and is fetched when
 * the app starts in it or the visitor picks it.
 *
 * Requirements: US-9.1, US-9.2
 */

import i18n, { type BackendModule } from 'i18next';
import { initReactI18next } from 'react-i18next';
import en from './locales/en.json';
import { getLegacyLocaleParam } from '../utils/legacyUrl';

/**
 * All supported language codes.
 * Matches legacy: ar, ca, de, en, es, fr, el, hi, it, ja, nl, pl, pt, ru, sv, tr, zh, vi
 */
export const SUPPORTED_LANGUAGES = [
  { code: 'en', name: 'English' },
  { code: 'de', name: 'Deutsch' },
  { code: 'fr', name: 'Français' },
  { code: 'es', name: 'Español' },
  { code: 'it', name: 'Italiano' },
  { code: 'pt', name: 'Português' },
  { code: 'nl', name: 'Nederlands' },
  { code: 'pl', name: 'Polski' },
  { code: 'sv', name: 'Svenska' },
  { code: 'ru', name: 'Русский' },
  { code: 'el', name: 'Ελληνικά' },
  { code: 'tr', name: 'Türkçe' },
  { code: 'ar', name: 'العربية' },
  { code: 'hi', name: 'हिन्दी' },
  { code: 'ja', name: '日本語' },
  { code: 'zh', name: '中文' },
  { code: 'vi', name: 'Tiếng Việt' },
  { code: 'ca', name: 'Català' },
] as const;

const SUPPORTED_CODES = new Set<string>(SUPPORTED_LANGUAGES.map((l) => l.code));

/**
 * Detect locale from a language subdomain (e.g. de.chronas.org → 'de').
 * Returns the locale code if matched, otherwise undefined.
 */
function getSubdomainLocale(): string | undefined {
  try {
    const host = window.location.hostname;
    const match = /^([a-z]{2})\.chronas\.org$/i.exec(host);
    const code = match?.[1];
    if (code && SUPPORTED_CODES.has(code)) {
      return code;
    }
  } catch {
    // SSR or test environment — ignore
  }
  return undefined;
}

/**
 * Language of a link from the legacy app (`?locale=de`), if it is one this app
 * supports. main.tsx removes the parameter from the URL once the app has started.
 *
 * `locale=en` does not count: the legacy app wrote it into every link unless
 * another language had been chosen, so it says nothing about the reader.
 */
function getLegacyUrlLocale(): string | undefined {
  try {
    const code = getLegacyLocaleParam()?.toLowerCase();
    if (code && code !== 'en' && SUPPORTED_CODES.has(code)) {
      return code;
    }
  } catch {
    // SSR or test environment — ignore
  }
  return undefined;
}

/** Whether `code` is a language this app has texts for. */
function isSupportedLocale(code: unknown): code is string {
  return typeof code === 'string' && SUPPORTED_CODES.has(code);
}

/**
 * Languages the app offers but does not choose for a visitor. Arabic is written
 * from right to left and the layout is left-to-right only, so it stays a choice:
 * Settings, `ar.chronas.org` or a legacy link. Remove it here once the layout
 * follows the direction of the language.
 */
const NOT_DETECTED = new Set(['ar']);

/**
 * The first of the browser's languages that this app supports
 * (`['pt-BR', 'en']` → `pt`). Regions and scripts are ignored: `zh-TW` → `zh`.
 * Languages in `NOT_DETECTED` are skipped: `['ar-EG', 'fr']` → `fr`.
 */
function getBrowserLocale(): string | undefined {
  try {
    const languages = navigator.languages.length > 0 ? navigator.languages : [navigator.language];
    for (const tag of languages) {
      const code = tag.toLowerCase().split(/[-_]/)[0];
      if (isSupportedLocale(code) && !NOT_DETECTED.has(code)) {
        return code;
      }
    }
  } catch {
    // SSR or test environment — ignore
  }
  return undefined;
}

/**
 * Read the persisted locale from localStorage so i18next starts
 * with the correct language before React renders. uiStore only stores a
 * language the visitor picked in Settings (see its `partialize`).
 *
 * A stored code the app does not have (edited storage, a language that was
 * removed) is not used: the next source decides.
 */
function getPersistedLocale(): string | undefined {
  try {
    const raw = localStorage.getItem('chs_ui_preferences');
    if (raw) {
      const parsed = JSON.parse(raw) as { state?: { locale?: unknown } };
      const locale = parsed.state?.locale;
      if (isSupportedLocale(locale)) {
        return locale;
      }
    }
  } catch {
    // Ignore parse errors — fall back to the next source
  }
  return undefined;
}

/**
 * Determine the initial locale, in this order:
 * 1. the language subdomain (`de.chronas.org`),
 * 2. the language the visitor picked in Settings (stored),
 * 3. the `locale` of a link from the legacy app,
 * 4. the first supported language of the browser,
 * 5. English.
 */
function getInitialLocale(): string {
  return (
    getSubdomainLocale() ??
    getPersistedLocale() ??
    getLegacyUrlLocale() ??
    getBrowserLocale() ??
    'en'
  );
}

/**
 * The locale this page load starts with. Read once, while the URL is still the
 * one the page was opened with; uiStore starts with the same value.
 */
export const initialLocale = getInitialLocale();

/**
 * Keeps `<html lang>` and the page title in step with the UI language, for
 * screen readers, the browser's translate prompt and search engines.
 * index.html has the English values until this runs.
 */
function applyLocaleToDocument(): void {
  if (typeof document === 'undefined') return;
  // The language whose texts are shown: English when the file of `locale` did
  // not load, `de` for a code like `de-DE`
  document.documentElement.lang = i18n.resolvedLanguage ?? 'en';
  document.title = i18n.t('app.title');
}

// Registered before init, so it also runs for the language the app starts with
i18n.on('languageChanged', applyLocaleToDocument);

/**
 * The language files other than English, by path. Each `import()` is a file of
 * its own in the build (`assets/de-<hash>.js`), so a visitor downloads English
 * and the one language they use, not all 18.
 */
const LOCALE_LOADERS = import.meta.glob<Record<string, unknown>>(
  ['./locales/*.json', '!./locales/en.json'],
  { import: 'default' }
);

/**
 * Gives i18next the texts of a language when it is first used: at the start
 * (`lng` below) and in `i18n.changeLanguage()`, which switches once they are
 * there.
 */
const localeFiles: BackendModule = {
  type: 'backend',
  init: () => undefined,
  read: (language, _namespace, callback) => {
    const path = `./locales/${language}.json`;
    const load = Object.hasOwn(LOCALE_LOADERS, path) ? LOCALE_LOADERS[path] : undefined;
    if (!load) {
      callback(new Error(`No language file for "${language}"`), null);
      return;
    }
    load().then(
      (texts) => {
        callback(null, texts);
      },
      (error: unknown) => {
        callback(error instanceof Error ? error : new Error(String(error)), null);
      }
    );
  },
};

// A file that does not arrive (offline, a network error): its texts stay
// English until the page is reloaded; i18next does not ask for it again.
// A deploy is not a cause: scripts/deploy.ts leaves the files of earlier
// builds in the bucket, so a tab from before it still gets its language.
i18n.on('failedLoading', (language: string) => {
  console.error(`[i18n] The language file for "${language}" did not load`);
});

/**
 * Resolves once the texts of the start language are there (at once for
 * English). main.tsx renders after it, so the page does not show English first
 * and switch a moment later.
 */
export const i18nReady: Promise<unknown> = i18n
  .use(localeFiles)
  .use(initReactI18next)
  .init({
    resources: {
      en: { translation: en },
    },
    // English is bundled, the other languages come from `localeFiles`
    partialBundledLanguages: true,
    lng: initialLocale,
    fallbackLng: 'en',
    interpolation: {
      escapeValue: false,
    },
    react: {
      // A component shown before a language file is there renders the English
      // text and again when the file arrives; it does not suspend the page
      useSuspense: false,
    },
  });

export { getSubdomainLocale, getInitialLocale, getBrowserLocale, isSupportedLocale };
export default i18n;
