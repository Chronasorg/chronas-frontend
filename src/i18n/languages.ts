/**
 * The languages of the app, without side effects: importing this module does
 * not initialize i18next, so low-level code such as the API checks
 * (`src/api/sanitize.ts`) can use the codes. `i18n.ts` re-exports the list.
 */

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
