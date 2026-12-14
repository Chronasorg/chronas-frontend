import { describe, it, expect, afterEach } from 'vitest';
import { getInitialLocale, getSubdomainLocale, SUPPORTED_LANGUAGES } from './i18n';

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

describe('getInitialLocale', () => {
  const STORAGE_KEY = 'chs_ui_preferences';

  afterEach(() => {
    localStorage.removeItem(STORAGE_KEY);
    window.history.replaceState({}, '', '/');
  });

  function storeLocale(locale: string) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ state: { locale }, version: 2 }));
  }

  it('starts in English without a stored preference or a legacy link', () => {
    expect(getInitialLocale()).toBe('en');
  });

  it('uses the stored preference', () => {
    storeLocale('fr');
    expect(getInitialLocale()).toBe('fr');
  });

  it('uses the locale of a legacy link when nothing is stored', () => {
    window.history.replaceState({}, '', '/?year=1789&locale=de#/article');
    expect(getInitialLocale()).toBe('de');
  });

  it('accepts the locale of a legacy link in upper case', () => {
    window.history.replaceState({}, '', '/?locale=DE#/');
    expect(getInitialLocale()).toBe('de');
  });

  it('ignores a legacy locale that is not a supported language', () => {
    for (const locale of ['xx', 'id', 'de-DE', '', '__proto__']) {
      window.history.replaceState({}, '', `/?locale=${locale}#/article`);
      expect(getInitialLocale(), locale).toBe('en');
    }
  });

  it('keeps the stored preference when a legacy link names another language', () => {
    storeLocale('fr');
    window.history.replaceState({}, '', '/?locale=de#/article');
    expect(getInitialLocale()).toBe('fr');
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
