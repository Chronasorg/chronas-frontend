/**
 * i18n Configuration
 *
 * Sets up react-i18next with 17 supported languages.
 * English is the default and fallback language.
 * Other languages load on demand.
 *
 * Requirements: US-9.1, US-9.2
 */

import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import en from './locales/en.json';
import de from './locales/de.json';
import fr from './locales/fr.json';
import es from './locales/es.json';
import ru from './locales/ru.json';
import it from './locales/it.json';
import pt from './locales/pt.json';
import nl from './locales/nl.json';
import pl from './locales/pl.json';
import sv from './locales/sv.json';
import el from './locales/el.json';
import tr from './locales/tr.json';
import ar from './locales/ar.json';
import hi from './locales/hi.json';
import ja from './locales/ja.json';
import zh from './locales/zh.json';
import vi from './locales/vi.json';
import ca from './locales/ca.json';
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
function applyLocaleToDocument(locale: string): void {
  if (typeof document === 'undefined') return;
  document.documentElement.lang = locale;
  document.title = i18n.t('app.title');
}

// Registered before init, so it also runs for the language the app starts with
i18n.on('languageChanged', applyLocaleToDocument);

void i18n
  .use(initReactI18next)
  .init({
    resources: {
      en: { translation: en },
      de: { translation: de },
      fr: { translation: fr },
      es: { translation: es },
      ru: { translation: ru },
      it: { translation: it },
      pt: { translation: pt },
      nl: { translation: nl },
      pl: { translation: pl },
      sv: { translation: sv },
      el: { translation: el },
      tr: { translation: tr },
      ar: { translation: ar },
      hi: { translation: hi },
      ja: { translation: ja },
      zh: { translation: zh },
      vi: { translation: vi },
      ca: { translation: ca },
    },
    lng: initialLocale,
    fallbackLng: 'en',
    interpolation: {
      escapeValue: false,
    },
  });

export { getSubdomainLocale, getInitialLocale, getBrowserLocale, isSupportedLocale };
export default i18n;
