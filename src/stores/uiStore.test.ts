/**
 * UI Store Tests
 *
 * Unit tests for the UI preferences store with localStorage persistence.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import i18n from '@/i18n/i18n';
import { useUIStore, UI_STORAGE_KEY, ANNOUNCEMENT_ID, isValidTheme, isValidLocale, isValidDetailLevel, defaultState, applyThemeToDocument, type Theme } from './uiStore';

describe('uiStore', () => {
  beforeEach(() => {
    // Clear localStorage before each test
    localStorage.clear();
    vi.clearAllMocks();
    
    // Reset the document data-theme attribute
    document.documentElement.removeAttribute('data-theme');
    
    // Reset the store to default state
    useUIStore.setState({
      ...defaultState,
    });
  });

  describe('initial state', () => {
    it('should have correct default values', () => {
      const state = useUIStore.getState();
      
      expect(state.theme).toBe('light');
      expect(state.locale).toBe('en');
      expect(state.sidebarOpen).toBe(true);
      expect(state.isFullscreen).toBe(false);
    });
  });

  describe('setTheme', () => {
    it('should set theme to light', () => {
      const { setTheme } = useUIStore.getState();
      
      setTheme('light');
      
      expect(useUIStore.getState().theme).toBe('light');
    });

    it('should set theme to dark', () => {
      const { setTheme } = useUIStore.getState();
      
      setTheme('dark');
      
      expect(useUIStore.getState().theme).toBe('dark');
    });

    it('should set theme to luther', () => {
      const { setTheme } = useUIStore.getState();
      
      setTheme('luther');
      
      expect(useUIStore.getState().theme).toBe('luther');
    });

    it('should ignore invalid theme values', () => {
      const { setTheme } = useUIStore.getState();
      const consoleSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      
      // Set a valid theme first
      setTheme('dark');
      expect(useUIStore.getState().theme).toBe('dark');
      
      // Try to set an invalid theme
      setTheme('invalid' as Theme);
      
      // Theme should remain unchanged
      expect(useUIStore.getState().theme).toBe('dark');
      expect(consoleSpy).toHaveBeenCalledWith('Invalid theme value: invalid, ignoring');
      
      consoleSpy.mockRestore();
    });

    it('should apply theme to document element via data-theme attribute', () => {
      const { setTheme } = useUIStore.getState();
      
      setTheme('dark');
      expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
      
      setTheme('luther');
      expect(document.documentElement.getAttribute('data-theme')).toBe('luther');
      
      setTheme('light');
      expect(document.documentElement.getAttribute('data-theme')).toBe('light');
    });
  });

  describe('setLocale', () => {
    it('should set locale to a valid value', () => {
      const { setLocale } = useUIStore.getState();
      
      setLocale('de');
      
      expect(useUIStore.getState().locale).toBe('de');
    });

    it('should set locale to various language codes', () => {
      const { setLocale } = useUIStore.getState();
      const locales = ['en', 'de', 'fr', 'es', 'ru', 'zh', 'ar'];
      
      for (const locale of locales) {
        setLocale(locale);
        expect(useUIStore.getState().locale).toBe(locale);
      }
    });

    it('should ignore empty locale values', () => {
      const { setLocale } = useUIStore.getState();
      const consoleSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      
      // Set a valid locale first
      setLocale('de');
      expect(useUIStore.getState().locale).toBe('de');
      
      // Try to set an empty locale
      setLocale('');
      
      // Locale should remain unchanged
      expect(useUIStore.getState().locale).toBe('de');
      expect(consoleSpy).toHaveBeenCalledWith('Invalid locale value: , ignoring');
      
      consoleSpy.mockRestore();
    });

    it('should sync locale to i18next when setLocale is called', async () => {
      const { setLocale } = useUIStore.getState();
      const changeLanguageSpy = vi.spyOn(i18n, 'changeLanguage');

      setLocale('es');

      expect(changeLanguageSpy).toHaveBeenCalledWith('es');
      // i18next changes once the language's file is loaded (see i18n.ts)
      await vi.waitFor(() => {
        expect(i18n.language).toBe('es');
      });

      changeLanguageSpy.mockRestore();
    });

    it('should not call i18n.changeLanguage for invalid locale', () => {
      const { setLocale } = useUIStore.getState();
      const changeLanguageSpy = vi.spyOn(i18n, 'changeLanguage');
      const consoleSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

      setLocale('');

      expect(changeLanguageSpy).not.toHaveBeenCalled();

      changeLanguageSpy.mockRestore();
      consoleSpy.mockRestore();
    });

    it('should persist locale change across i18n and store', async () => {
      const { setLocale } = useUIStore.getState();

      setLocale('fr');

      expect(useUIStore.getState().locale).toBe('fr');
      await vi.waitFor(() => {
        expect(i18n.language).toBe('fr');
      });

      setLocale('de');

      expect(useUIStore.getState().locale).toBe('de');
      await vi.waitFor(() => {
        expect(i18n.language).toBe('de');
      });
    });

    it('keeps the existing choice on unrelated writes under a language subdomain', async () => {
      const location = window.location;
      localStorage.setItem(UI_STORAGE_KEY, JSON.stringify({ state: { locale: 'zh' }, version: 3 }));
      try {
        Object.defineProperty(window, 'location', { value: { hostname: 'de.chronas.org' }, writable: true });
        await useUIStore.persist.rehydrate();
        expect(useUIStore.getState().locale).toBe('de');
        useUIStore.getState().setTheme('dark');
        expect(JSON.parse(localStorage.getItem(UI_STORAGE_KEY)!).state.locale).toBe('zh');
        useUIStore.getState().setLocale('en');
        expect(JSON.parse(localStorage.getItem(UI_STORAGE_KEY)!).state.locale).toBe('en');
      } finally {
        Object.defineProperty(window, 'location', { value: location, writable: true });
      }
    });

    it('ends in the language picked last when the file of an earlier choice arrives after it', async () => {
      const { setLocale } = useUIStore.getState();
      // Polish is there already, Japanese is not
      await i18n.loadLanguages(['pl']);

      setLocale('en');
      setLocale('ja'); // waits for its file
      expect(useUIStore.getState().fallbackLocale).toBe('en');
      setLocale('pl'); // changes at once

      expect(useUIStore.getState().locale).toBe('pl');
      expect(useUIStore.getState().fallbackLocale).toBeUndefined();
      expect(i18n.language).toBe('pl');

      // The Japanese file arrives after the later choice and must not replace it
      await i18n.loadLanguages(['ja']);
      expect(i18n.hasResourceBundle('ja', 'translation')).toBe(true);
      expect(i18n.language).toBe('pl');
      expect(i18n.t('app.title')).toBe(i18n.getFixedT('pl')('app.title'));
    });
  });

  describe('toggleSidebar', () => {
    it('should toggle sidebar from open to closed', () => {
      const { toggleSidebar } = useUIStore.getState();
      
      // Default is open
      expect(useUIStore.getState().sidebarOpen).toBe(true);
      
      toggleSidebar();
      
      expect(useUIStore.getState().sidebarOpen).toBe(false);
    });

    it('should toggle sidebar from closed to open', () => {
      const { toggleSidebar, setSidebarOpen } = useUIStore.getState();
      
      // Set to closed first
      setSidebarOpen(false);
      expect(useUIStore.getState().sidebarOpen).toBe(false);
      
      toggleSidebar();
      
      expect(useUIStore.getState().sidebarOpen).toBe(true);
    });

    it('should toggle multiple times correctly', () => {
      const { toggleSidebar } = useUIStore.getState();
      
      expect(useUIStore.getState().sidebarOpen).toBe(true);
      
      toggleSidebar();
      expect(useUIStore.getState().sidebarOpen).toBe(false);
      
      toggleSidebar();
      expect(useUIStore.getState().sidebarOpen).toBe(true);
      
      toggleSidebar();
      expect(useUIStore.getState().sidebarOpen).toBe(false);
    });
  });

  describe('setSidebarOpen', () => {
    it('should set sidebar to open', () => {
      const { setSidebarOpen } = useUIStore.getState();
      
      setSidebarOpen(false);
      expect(useUIStore.getState().sidebarOpen).toBe(false);
      
      setSidebarOpen(true);
      expect(useUIStore.getState().sidebarOpen).toBe(true);
    });

    it('should set sidebar to closed', () => {
      const { setSidebarOpen } = useUIStore.getState();
      
      setSidebarOpen(false);
      
      expect(useUIStore.getState().sidebarOpen).toBe(false);
    });
  });

  describe('setFullscreen', () => {
    it('should set fullscreen to true', () => {
      const { setFullscreen } = useUIStore.getState();
      
      setFullscreen(true);
      
      expect(useUIStore.getState().isFullscreen).toBe(true);
    });

    it('should set fullscreen to false', () => {
      const { setFullscreen } = useUIStore.getState();
      
      setFullscreen(true);
      expect(useUIStore.getState().isFullscreen).toBe(true);
      
      setFullscreen(false);
      expect(useUIStore.getState().isFullscreen).toBe(false);
    });
  });

  describe('resetToDefaults', () => {
    it('should reset all values to defaults', () => {
      const { setTheme, setLocale, setSidebarOpen, setFullscreen, resetToDefaults } = useUIStore.getState();
      
      // Change all values
      setTheme('dark');
      setLocale('de');
      setSidebarOpen(false);
      setFullscreen(true);
      
      // Verify changes
      let state = useUIStore.getState();
      expect(state.theme).toBe('dark');
      expect(state.locale).toBe('de');
      expect(state.sidebarOpen).toBe(false);
      expect(state.isFullscreen).toBe(true);
      
      // Reset to defaults
      resetToDefaults();
      
      // Verify defaults
      state = useUIStore.getState();
      expect(state.theme).toBe('light');
      expect(state.locale).toBe('en');
      expect(state.sidebarOpen).toBe(true);
      expect(state.isFullscreen).toBe(false);
    });

    it('should apply default theme to document element', () => {
      const { setTheme, resetToDefaults } = useUIStore.getState();
      
      // Set a non-default theme
      setTheme('dark');
      expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
      
      // Reset to defaults
      resetToDefaults();
      
      // Verify default theme is applied to document
      expect(document.documentElement.getAttribute('data-theme')).toBe('light');
    });
  });

  describe('localStorage persistence', () => {
    it('should have persist middleware configured', () => {
      // Verify the store has persist API
      const store = useUIStore;
      expect(store.persist).toBeDefined();
      expect(store.persist.getOptions).toBeDefined();
    });

    it('should use the correct storage key', () => {
      const options = useUIStore.persist.getOptions();
      expect(options.name).toBe(UI_STORAGE_KEY);
    });

    it('should only persist state properties, not actions', () => {
      const options = useUIStore.persist.getOptions();
      const partialize = options.partialize;
      
      if (partialize) {
        const state = useUIStore.getState();
        const persisted = partialize(state);
        
        // Should include state properties
        expect(persisted).toHaveProperty('theme');
        expect(persisted).toHaveProperty('sidebarOpen');
        expect(persisted).toHaveProperty('isFullscreen');
        expect(persisted).toHaveProperty('bannerVisible');

        // Should not include action functions
        expect(persisted).not.toHaveProperty('setTheme');
        expect(persisted).not.toHaveProperty('setLocale');
        expect(persisted).not.toHaveProperty('toggleSidebar');
        expect(persisted).not.toHaveProperty('setFullscreen');
      }
    });
  });

  describe('language persistence', () => {
    /** The preferences as the persist middleware wrote them to localStorage. */
    function storedState(): Record<string, unknown> {
      const raw = localStorage.getItem(UI_STORAGE_KEY);
      return raw ? (JSON.parse(raw) as { state: Record<string, unknown> }).state : {};
    }

    it('does not store a language the visitor did not pick', () => {
      // A detected language (browser, legacy link): in the store, but not a choice
      useUIStore.setState({ locale: 'de', localeChosen: false });
      useUIStore.getState().setTheme('dark');

      expect(storedState()).toHaveProperty('theme', 'dark');
      expect(storedState()).not.toHaveProperty('locale');
    });

    it('stores the language picked in Settings', () => {
      useUIStore.getState().setLocale('fr');

      expect(useUIStore.getState().localeChosen).toBe(true);
      expect(storedState()).toHaveProperty('locale', 'fr');
    });

    it('keeps storing the picked language when other preferences change', () => {
      useUIStore.getState().setLocale('fr');
      useUIStore.getState().setTheme('dark');
      useUIStore.getState().toggleBanner();

      expect(storedState()).toHaveProperty('locale', 'fr');
    });

    it('restores a stored language as the visitor\'s choice', async () => {
      localStorage.setItem(
        UI_STORAGE_KEY,
        JSON.stringify({ state: { theme: 'light', locale: 'es' }, version: 2 })
      );

      await useUIStore.persist.rehydrate();

      expect(useUIStore.getState().locale).toBe('es');
      expect(useUIStore.getState().localeChosen).toBe(true);
    });

    it('keeps a language stored by an older version, also the default English', async () => {
      // Until 2026-12 every visit stored a locale; it cannot be told from a choice
      useUIStore.setState({ locale: 'de', localeChosen: false });
      localStorage.setItem(
        UI_STORAGE_KEY,
        JSON.stringify({
          state: { theme: 'light', locale: 'en', sidebarOpen: true, detailLevel: 'high' },
          version: 2,
        })
      );

      await useUIStore.persist.rehydrate();

      expect(useUIStore.getState().locale).toBe('en');
      expect(useUIStore.getState().localeChosen).toBe(true);
      useUIStore.getState().setTheme('dark');
      expect(storedState()).toHaveProperty('locale', 'en');
    });

    it('keeps the detected language when the stored preferences have no locale', async () => {
      useUIStore.setState({ locale: 'de', localeChosen: false });
      localStorage.setItem(
        UI_STORAGE_KEY,
        JSON.stringify({ state: { theme: 'dark', detailLevel: 'low' }, version: 2 })
      );

      await useUIStore.persist.rehydrate();

      expect(useUIStore.getState().theme).toBe('dark');
      expect(useUIStore.getState().locale).toBe('de');
      expect(useUIStore.getState().localeChosen).toBe(false);
    });

    it('falls back to the detected language when the stored locale is invalid', async () => {
      localStorage.setItem(
        UI_STORAGE_KEY,
        JSON.stringify({ state: { theme: 'light', locale: '' }, version: 2 })
      );

      await useUIStore.persist.rehydrate();

      // jsdom and tests/setup.ts: an English browser
      expect(useUIStore.getState().locale).toBe('en');
      expect(useUIStore.getState().localeChosen).toBe(false);
    });

    it('does not take a stored code the app does not have as a choice', async () => {
      useUIStore.setState({ locale: 'de', localeChosen: false });
      localStorage.setItem(
        UI_STORAGE_KEY,
        JSON.stringify({ state: { theme: 'dark', locale: 'xx' }, version: 2 })
      );

      await useUIStore.persist.rehydrate();

      // The rest of the stored preferences is used, the language is not
      expect(useUIStore.getState().theme).toBe('dark');
      expect(useUIStore.getState().locale).toBe('de');
      expect(useUIStore.getState().localeChosen).toBe(false);

      // ...and it is not written back as a choice
      useUIStore.getState().toggleSidebar();
      const stored = JSON.parse(localStorage.getItem(UI_STORAGE_KEY) ?? '{}') as {
        state?: { locale?: string };
      };
      expect(stored.state?.locale).toBeUndefined();
    });

    it('ignores setLocale with a code the app does not have', () => {
      useUIStore.setState({ locale: 'de', localeChosen: false });

      useUIStore.getState().setLocale('xx');

      expect(useUIStore.getState().locale).toBe('de');
      expect(useUIStore.getState().localeChosen).toBe(false);
    });
  });

  describe('announcement banner persistence', () => {
    /** The preferences as the persist middleware wrote them to localStorage. */
    function storedState(): Record<string, unknown> {
      const raw = localStorage.getItem(UI_STORAGE_KEY);
      return raw ? (JSON.parse(raw) as { state: Record<string, unknown> }).state : {};
    }

    it('shows the new announcement to a visitor who dismissed the old banner', async () => {
      // Stored by the version before announcement ids: a dismissal for ever
      // (setState stores the state, so it comes first)
      useUIStore.setState({ bannerVisible: false });
      localStorage.setItem(
        UI_STORAGE_KEY,
        JSON.stringify({
          state: { theme: 'dark', locale: 'fr', detailLevel: 'low', bannerVisible: false },
          version: 2,
        })
      );

      await useUIStore.persist.rehydrate();

      const state = useUIStore.getState();
      expect(state.bannerVisible).toBe(true);
      // The other preferences stay
      expect(state.theme).toBe('dark');
      expect(state.locale).toBe('fr');
      expect(state.detailLevel).toBe('low');
      expect(storedState()).toMatchObject({
        bannerVisible: true,
        bannerAnnouncement: ANNOUNCEMENT_ID,
        theme: 'dark',
      });
    });

    it('keeps the new announcement hidden after a reload once it was dismissed', async () => {
      useUIStore.getState().toggleBanner();
      expect(storedState()).toMatchObject({
        bannerVisible: false,
        bannerAnnouncement: ANNOUNCEMENT_ID,
      });

      // A reload: the store starts visible and reads localStorage (setState
      // stores the state, so the stored dismissal is put back)
      const stored = localStorage.getItem(UI_STORAGE_KEY) ?? '';
      useUIStore.setState({ bannerVisible: true });
      localStorage.setItem(UI_STORAGE_KEY, stored);
      await useUIStore.persist.rehydrate();

      expect(useUIStore.getState().bannerVisible).toBe(false);
    });

    it('shows the banner again for an announcement after the dismissed one', async () => {
      useUIStore.setState({ bannerVisible: false });
      localStorage.setItem(
        UI_STORAGE_KEY,
        JSON.stringify({
          state: { theme: 'light', bannerVisible: false, bannerAnnouncement: 'an-older-one' },
          version: 3,
        })
      );

      await useUIStore.persist.rehydrate();

      expect(useUIStore.getState().bannerVisible).toBe(true);
      expect(useUIStore.getState()).not.toHaveProperty('bannerAnnouncement');
    });

    it('shows the banner again with the help button after a dismissal', () => {
      useUIStore.getState().toggleBanner();
      useUIStore.getState().toggleBanner();

      expect(useUIStore.getState().bannerVisible).toBe(true);
      expect(storedState()).toHaveProperty('bannerVisible', true);
    });
  });

  describe('validation helpers', () => {
    describe('isValidTheme', () => {
      it('should return true for valid themes', () => {
        expect(isValidTheme('light')).toBe(true);
        expect(isValidTheme('dark')).toBe(true);
        expect(isValidTheme('luther')).toBe(true);
      });

      it('should return false for invalid themes', () => {
        expect(isValidTheme('invalid')).toBe(false);
        expect(isValidTheme('')).toBe(false);
        expect(isValidTheme(null)).toBe(false);
        expect(isValidTheme(undefined)).toBe(false);
        expect(isValidTheme(123)).toBe(false);
        expect(isValidTheme({})).toBe(false);
      });
    });

    describe('isValidLocale', () => {
      it('should return true for the languages the app has', () => {
        expect(isValidLocale('en')).toBe(true);
        expect(isValidLocale('de')).toBe(true);
        expect(isValidLocale('zh')).toBe(true);
        expect(isValidLocale('ar')).toBe(true);
      });

      it('should return false for codes the app does not have', () => {
        expect(isValidLocale('xx')).toBe(false);
        expect(isValidLocale('fr-FR')).toBe(false);
        expect(isValidLocale('zh-Hans')).toBe(false);
        expect(isValidLocale('id')).toBe(false);
      });

      it('should return false for invalid locales', () => {
        expect(isValidLocale('')).toBe(false);
        expect(isValidLocale(null)).toBe(false);
        expect(isValidLocale(undefined)).toBe(false);
        expect(isValidLocale(123)).toBe(false);
        expect(isValidLocale({})).toBe(false);
      });
    });
  });

  describe('setDetailLevel', () => {
    it('starts as null by default', () => {
      expect(useUIStore.getState().detailLevel).toBeNull();
    });

    it('sets each valid detail level', () => {
      const { setDetailLevel } = useUIStore.getState();
      setDetailLevel('low');
      expect(useUIStore.getState().detailLevel).toBe('low');
      setDetailLevel('medium');
      expect(useUIStore.getState().detailLevel).toBe('medium');
      setDetailLevel('high');
      expect(useUIStore.getState().detailLevel).toBe('high');
    });

    it('ignores invalid values', () => {
      const { setDetailLevel } = useUIStore.getState();
      setDetailLevel('medium');
      setDetailLevel('bogus' as unknown as 'low');
      expect(useUIStore.getState().detailLevel).toBe('medium');
    });

    it('is included in persisted state', () => {
      const options = useUIStore.persist.getOptions();
      const partialize = options.partialize;
      if (partialize) {
        const persisted = partialize(useUIStore.getState()) as Record<string, unknown>;
        expect(persisted).toHaveProperty('detailLevel');
      }
    });
  });

  describe('isValidDetailLevel', () => {
    it('returns true for valid levels', () => {
      expect(isValidDetailLevel('low')).toBe(true);
      expect(isValidDetailLevel('medium')).toBe(true);
      expect(isValidDetailLevel('high')).toBe(true);
    });

    it('returns false for invalid values', () => {
      expect(isValidDetailLevel('ultra')).toBe(false);
      expect(isValidDetailLevel(null)).toBe(false);
      expect(isValidDetailLevel(undefined)).toBe(false);
      expect(isValidDetailLevel(1)).toBe(false);
    });
  });

  describe('UI_STORAGE_KEY', () => {
    it('should be the expected value', () => {
      expect(UI_STORAGE_KEY).toBe('chs_ui_preferences');
    });
  });

  describe('applyThemeToDocument', () => {
    it('should set data-theme attribute on document element', () => {
      applyThemeToDocument('dark');
      expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
      
      applyThemeToDocument('luther');
      expect(document.documentElement.getAttribute('data-theme')).toBe('luther');
      
      applyThemeToDocument('light');
      expect(document.documentElement.getAttribute('data-theme')).toBe('light');
    });
  });
});
