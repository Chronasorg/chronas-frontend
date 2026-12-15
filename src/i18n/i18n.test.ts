import { describe, it, expect, afterEach, vi } from 'vitest';
import i18n, {
  getBrowserLocale,
  getInitialLocale,
  getSubdomainLocale,
  i18nReady,
  SUPPORTED_LANGUAGES,
} from './i18n';

/**
 * Must stay the first block of this file: it needs the state in which no
 * language but English was used yet, and the tests below load the others.
 */
describe('languages load on demand', () => {
  afterEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('starts with English only', async () => {
    await i18nReady;

    expect(i18n.language).toBe('en');
    expect(i18n.hasResourceBundle('en', 'translation')).toBe(true);
    for (const { code } of SUPPORTED_LANGUAGES) {
      if (code !== 'en') {
        expect(i18n.hasResourceBundle(code, 'translation'), code).toBe(false);
      }
    }
  });

  it('keeps the language until the file of the new one is there, then changes', async () => {
    const changed = i18n.changeLanguage('de');

    // Still English: the texts of the old language stay on the page meanwhile
    expect(i18n.language).toBe('en');
    expect(i18n.t('app.title')).toBe('Chronas - Interactive Historical Map');

    await changed;

    expect(i18n.language).toBe('de');
    expect(i18n.hasResourceBundle('de', 'translation')).toBe(true);
    expect(i18n.t('app.title')).toBe('Chronas - Interaktive Geschichtskarte');
    // Only the language that was asked for
    expect(i18n.hasResourceBundle('fr', 'translation')).toBe(false);
  });

  it('shows English, with <html lang="en">, for a language whose file does not load', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    await i18n.changeLanguage('xx');

    expect(consoleError).toHaveBeenCalledWith('[i18n] The language file for "xx" did not load');
    expect(i18n.t('app.title')).toBe('Chronas - Interactive Historical Map');
    expect(document.documentElement.lang).toBe('en');
    expect(document.title).toBe('Chronas - Interactive Historical Map');
    consoleError.mockRestore();
  });

  it('names the language of the texts in <html lang> for a code with a region', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    // The app passes two-letter codes only; i18next looks for `de-DE`, then `de`
    await i18n.changeLanguage('de-DE');

    expect(i18n.t('app.title')).toBe('Chronas - Interaktive Geschichtskarte');
    expect(document.documentElement.lang).toBe('de');
    consoleError.mockRestore();
  });

  it('does not take a file name from a language code', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    await i18n.changeLanguage('../locales/de');

    expect(i18n.hasResourceBundle('../locales/de', 'translation')).toBe(false);
    expect(i18n.t('app.title')).toBe('Chronas - Interactive Historical Map');
    consoleError.mockRestore();
  });
});

describe('getSubdomainLocale', () => {
  const originalLocation = window.location;

  afterEach(() => {
    Object.defineProperty(window, 'location', {
      value: originalLocation,
      writable: true,
    });
  });

  function setHostname(hostname: string) {
    Object.defineProperty(window, 'location', {
      value: { hostname },
      writable: true,
    });
  }

  it('should return the locale code for a supported subdomain', () => {
    setHostname('de.chronas.org');
    expect(getSubdomainLocale()).toBe('de');
  });

  it('should return the locale for all supported language subdomains', () => {
    const expectedCodes = SUPPORTED_LANGUAGES.map((l) => l.code);
    for (const code of expectedCodes) {
      setHostname(`${code}.chronas.org`);
      expect(getSubdomainLocale()).toBe(code);
    }
  });

  it('should return undefined for unsupported subdomains', () => {
    setHostname('xyz.chronas.org');
    expect(getSubdomainLocale()).toBeUndefined();
  });

  it('should return undefined for non-language subdomains', () => {
    setHostname('www.chronas.org');
    expect(getSubdomainLocale()).toBeUndefined();
  });

  it('should return undefined for the bare domain', () => {
    setHostname('chronas.org');
    expect(getSubdomainLocale()).toBeUndefined();
  });

  it('should return undefined for localhost', () => {
    setHostname('localhost');
    expect(getSubdomainLocale()).toBeUndefined();
  });

  it('should return undefined for special subdomains like old, play, edu', () => {
    for (const sub of ['old', 'play', 'edu', 'adtest', 'light', 'us']) {
      setHostname(`${sub}.chronas.org`);
      expect(getSubdomainLocale()).toBeUndefined();
    }
  });
});

describe('getBrowserLocale', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  function setBrowserLanguages(languages: string[]) {
    vi.spyOn(window.navigator, 'languages', 'get').mockReturnValue(languages);
  }

  it('returns the first supported language', () => {
    setBrowserLanguages(['de-DE', 'de', 'en-US', 'en']);
    expect(getBrowserLocale()).toBe('de');
  });

  it('ignores region and script', () => {
    for (const [tag, code] of [
      ['pt-BR', 'pt'],
      ['zh-CN', 'zh'],
      ['zh-Hant-TW', 'zh'],
      ['es-419', 'es'],
      ['FR-ca', 'fr'],
      ['ja', 'ja'],
    ] as const) {
      setBrowserLanguages([tag]);
      expect(getBrowserLocale(), tag).toBe(code);
    }
  });

  it('skips languages the app does not have', () => {
    setBrowserLanguages(['id-ID', 'fa', 'tr-TR', 'en']);
    expect(getBrowserLocale()).toBe('tr');
  });

  it('returns English when it comes before another supported language', () => {
    setBrowserLanguages(['en-GB', 'de']);
    expect(getBrowserLocale()).toBe('en');
  });

  // Arabic needs a right-to-left layout the app does not have: it is offered
  // in Settings, but not chosen for the visitor.
  it('does not choose Arabic', () => {
    setBrowserLanguages(['ar-EG', 'ar']);
    expect(getBrowserLocale()).toBeUndefined();

    setBrowserLanguages(['ar-SA', 'fr-FR', 'en']);
    expect(getBrowserLocale()).toBe('fr');
  });

  it('returns undefined when no language is supported', () => {
    setBrowserLanguages(['id-ID', 'fa-IR']);
    expect(getBrowserLocale()).toBeUndefined();
  });

  it('falls back to navigator.language when the list is empty', () => {
    setBrowserLanguages([]);
    vi.spyOn(window.navigator, 'language', 'get').mockReturnValue('sv-SE');
    expect(getBrowserLocale()).toBe('sv');
  });
});

describe('getInitialLocale', () => {
  const STORAGE_KEY = 'chs_ui_preferences';
  const originalLocation = window.location;

  afterEach(() => {
    localStorage.removeItem(STORAGE_KEY);
    Object.defineProperty(window, 'location', { value: originalLocation, writable: true });
    window.history.replaceState({}, '', '/');
    vi.restoreAllMocks();
  });

  function storeLocale(locale: string) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ state: { locale }, version: 2 }));
  }

  function setBrowserLanguages(languages: string[]) {
    vi.spyOn(window.navigator, 'languages', 'get').mockReturnValue(languages);
  }

  it('starts in English with an English browser and nothing else to go by', () => {
    expect(getInitialLocale()).toBe('en');
  });

  it('starts in the browser language on a first visit', () => {
    setBrowserLanguages(['zh-CN', 'zh', 'en']);
    expect(getInitialLocale()).toBe('zh');
  });

  it('starts in English when the browser has no language the app supports', () => {
    setBrowserLanguages(['id-ID', 'id']);
    expect(getInitialLocale()).toBe('en');
  });

  it('starts in English with an Arabic browser, and in Arabic once it was chosen', () => {
    setBrowserLanguages(['ar-EG', 'ar']);
    expect(getInitialLocale()).toBe('en');

    storeLocale('ar');
    expect(getInitialLocale()).toBe('ar');
  });

  it('does not use a stored code the app does not have', () => {
    storeLocale('xx');
    setBrowserLanguages(['de-DE', 'de']);
    expect(getInitialLocale()).toBe('de');
  });

  it('keeps the stored choice over the browser language', () => {
    storeLocale('fr');
    setBrowserLanguages(['de-DE', 'de']);
    expect(getInitialLocale()).toBe('fr');
  });

  it('keeps a stored choice of English over the browser language', () => {
    storeLocale('en');
    setBrowserLanguages(['de-DE', 'de']);
    expect(getInitialLocale()).toBe('en');
  });

  it('uses the browser language when the stored preferences have no locale', () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ state: { theme: 'dark' }, version: 2 }));
    setBrowserLanguages(['es-ES']);
    expect(getInitialLocale()).toBe('es');
  });

  it('lets the language subdomain win over everything else', () => {
    storeLocale('fr');
    setBrowserLanguages(['es-ES']);
    Object.defineProperty(window, 'location', {
      value: { hostname: 'de.chronas.org', search: '?locale=it', hash: '' },
      writable: true,
    });
    expect(getInitialLocale()).toBe('de');
  });

  it('uses the locale of a legacy link over the browser language', () => {
    setBrowserLanguages(['es-ES']);
    window.history.replaceState({}, '', '/?year=1789&locale=de#/article');
    expect(getInitialLocale()).toBe('de');
  });

  it('accepts the locale of a legacy link in upper case', () => {
    window.history.replaceState({}, '', '/?locale=DE#/');
    expect(getInitialLocale()).toBe('de');
  });

  it('does not take locale=en of a legacy link as a choice', () => {
    // The legacy app wrote locale=en into every link by default
    setBrowserLanguages(['de-DE', 'de']);
    window.history.replaceState({}, '', '/?year=1789&locale=en#/article');
    expect(getInitialLocale()).toBe('de');
  });

  it('ignores a legacy locale that is not a supported language', () => {
    for (const locale of ['xx', 'id', 'de-DE', '', '__proto__']) {
      window.history.replaceState({}, '', `/?locale=${locale}#/article`);
      expect(getInitialLocale(), locale).toBe('en');
    }
  });

  it('keeps the stored choice when a legacy link names another language', () => {
    storeLocale('fr');
    window.history.replaceState({}, '', '/?locale=de#/article');
    expect(getInitialLocale()).toBe('fr');
  });
});

describe('document language and title', () => {
  afterEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('sets <html lang> and a translated title when the language changes', async () => {
    await i18n.changeLanguage('de');

    expect(document.documentElement.lang).toBe('de');
    expect(document.title).toBe('Chronas - Interaktive Geschichtskarte');

    await i18n.changeLanguage('en');

    expect(document.documentElement.lang).toBe('en');
    expect(document.title).toBe('Chronas - Interactive Historical Map');
  });

  it('has a title in every language', async () => {
    const titles = new Set<string>();
    for (const { code } of SUPPORTED_LANGUAGES) {
      await i18n.changeLanguage(code);
      expect(document.documentElement.lang).toBe(code);
      expect(document.title, code).toMatch(/^Chronas - \S/);
      titles.add(document.title);
    }
    // Every language has its own title: none falls back to the English one
    expect(titles.has('Chronas - Interactive Historical Map')).toBe(true);
    expect(titles.size).toBe(SUPPORTED_LANGUAGES.length);
  });
});

describe('SUPPORTED_LANGUAGES', () => {
  it('should have a translation file for every supported locale', async () => {
    for (const lang of SUPPORTED_LANGUAGES) {
      const file = await import(`./locales/${lang.code}.json`);
      expect(file).toBeDefined();
      expect(file.default ?? file).toHaveProperty('nav');
    }
  });
});
