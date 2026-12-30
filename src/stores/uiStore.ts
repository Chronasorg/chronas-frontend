/**
 * UI Preferences Store
 *
 * Manages UI preferences state with localStorage persistence.
 * Uses Zustand for state management with persist middleware.
 *
 * Requirements: 1.6, 4.2, 4.3
 */

import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import i18n, { getSubdomainLocale, initialLocale, isSupportedLocale } from '@/i18n/i18n';
import type { Marker } from '@/api/types';

/**
 * Right drawer content types
 * Requirements: 2.1, 3.1, 4.8, 6.3
 */
export type DrawerContent =
  | {
      type: 'area';
      provinceId: string;
      provinceName: string;
      wikiUrl?: string;
      /** The ruler whose story the drawer keeps, from a shared story link (`story`) */
      storyRulerId?: string;
    }
  | { type: 'marker'; marker: Marker }
  | { type: 'epic'; epicId: string; epicName: string; wikiUrl: string };

/**
 * Tabs of the info dialog (Welcome/How To/Contact)
 */
export type InfoDialogTab = 'welcome' | 'howto' | 'contact';

/**
 * Applies the theme to the document element by setting the data-theme attribute.
 * This enables CSS custom properties to be applied based on the active theme.
 *
 * @param theme - The theme to apply ('light', 'dark', or 'luther')
 */
function applyThemeToDocument(theme: Theme): void {
  if (typeof document !== 'undefined') {
    document.documentElement.setAttribute('data-theme', theme);
  }
}

// localStorage key for UI preferences
const UI_STORAGE_KEY = 'chs_ui_preferences';

// Capture this before main.tsx rewrites legacy links and stores the detail level.
// That first preference write also makes the next visit a returning one.
export function isPlainFirstVisit(): boolean {
  try {
    const { pathname, search, hash } = window.location;
    return (
      pathname === '/' &&
      search === '' &&
      (hash === '' || hash === '#/') &&
      localStorage.getItem(UI_STORAGE_KEY) === null
    );
  } catch {
    return false;
  }
}

/**
 * The announcement the banner shows. A dismissal is stored with this id and
 * holds for this announcement only: a new announcement gets a new id and shows
 * again to everyone, also to visitors who dismissed the one before.
 */
export const ANNOUNCEMENT_ID = 'empire-stories-2026-12';

/** What localStorage holds: the persisted preferences and the announcement id. */
interface PersistedUIState extends Partial<UIState> {
  /** The announcement the stored `bannerVisible` refers to */
  bannerAnnouncement?: unknown;
}

/**
 * Available theme options
 */
export type Theme = 'light' | 'dark' | 'luther';

/**
 * Rendering detail level preset — scales rendering for different hardware (Issue #8, Feature 3).
 * `undefined` means "not yet chosen" — auto-detection runs on first load.
 */
export type DetailLevel = 'low' | 'medium' | 'high';

/**
 * UI state interface
 */
export interface UIState {
  theme: Theme;
  locale: string;
  /**
   * Whether the visitor picked `locale` in Settings. Only then is it stored;
   * a language taken from the browser, a language subdomain or a legacy link
   * is worked out again on the next visit.
   */
  localeChosen: boolean;
  sidebarOpen: boolean;
  isFullscreen: boolean;
  /** Whether the right drawer is open - Requirement 2.1, 3.1 */
  rightDrawerOpen: boolean;
  /** Content displayed in the right drawer - Requirement 4.8 */
  rightDrawerContent: DrawerContent | null;
  /**
   * Counts the calls of openRightDrawer: each one is a new selection (a click
   * on the map, a deep link, back/forward), also with the same content. The
   * ruler tab takes the ruler of that moment on a new one (issue #17).
   */
  rightDrawerSelection: number;
  /**
   * Counts the calls of collapseSheet: on phones each one shrinks an expanded
   * bottom sheet to its half height (RightDrawer keeps whether it is expanded).
   */
  sheetCollapseRequest: number;
  /** Whether the announcement banner is visible */
  bannerVisible: boolean;
  /** Only for the original page load. Never persisted. */
  firstVisitHint: boolean;
  /** Whether the info dialog (Welcome/How To/Contact) is open */
  infoDialogOpen: boolean;
  /** Tab the info dialog opens on */
  infoDialogTab: InfoDialogTab;
  /** Whether the Support Chronas (Patreon) dialog is open (Issue #53) */
  supportDialogOpen: boolean;
  /** Rendering detail level — null until first chosen/auto-detected (Issue #8) */
  detailLevel: DetailLevel | null;
}

/**
 * UI actions interface
 */
export interface UIActions {
  setTheme: (theme: Theme) => void;
  setLocale: (locale: string) => void;
  toggleSidebar: () => void;
  setSidebarOpen: (open: boolean) => void;
  setFullscreen: (isFullscreen: boolean) => void;
  resetToDefaults: () => void;
  /** Opens the right drawer with content - Requirement 2.1, 3.1 */
  openRightDrawer: (content: DrawerContent) => void;
  /** Closes the right drawer - Requirement 2.7 */
  closeRightDrawer: () => void;
  /**
   * Shrinks the phone bottom sheet to its half height, so a map action of the
   * drawer shows the map above it (issue #17).
   */
  collapseSheet: () => void;
  /** Toggles the announcement banner */
  toggleBanner: () => void;
  /** Opens the info dialog (Welcome/How To/Contact) */
  openInfoDialog: (tab?: InfoDialogTab) => void;
  /** Closes the info dialog */
  closeInfoDialog: () => void;
  /** Opens the Support Chronas (Patreon) dialog */
  openSupportDialog: () => void;
  /** Closes the Support Chronas (Patreon) dialog */
  closeSupportDialog: () => void;
  /** Sets the rendering detail level preset (Issue #8) */
  setDetailLevel: (level: DetailLevel) => void;
}

/**
 * Combined UI store type
 */
export type UIStore = UIState & UIActions;

/**
 * Default UI state values
 */
const defaultState: UIState = {
  theme: 'light',
  locale: 'en',
  localeChosen: false,
  sidebarOpen: true,
  isFullscreen: false,
  rightDrawerOpen: false,
  rightDrawerContent: null,
  rightDrawerSelection: 0,
  sheetCollapseRequest: 0,
  bannerVisible: true,
  firstVisitHint: isPlainFirstVisit(),
  infoDialogOpen: false,
  infoDialogTab: 'welcome',
  supportDialogOpen: false,
  detailLevel: null,
};

export function isValidDetailLevel(level: unknown): level is DetailLevel {
  return level === 'low' || level === 'medium' || level === 'high';
}

/**
 * Validates a theme value
 *
 * @param theme - The theme value to validate
 * @returns true if the theme is valid
 */
export function isValidTheme(theme: unknown): theme is Theme {
  return theme === 'light' || theme === 'dark' || theme === 'luther';
}

/**
 * Validates a locale: one of the languages the app has texts for.
 *
 * A stored or passed code such as `xx` or `fr-FR` is not one of them; used as it
 * is, the UI would show English texts under a language nobody can select.
 *
 * @param locale - The locale value to validate
 * @returns true if the locale is a code from SUPPORTED_LANGUAGES
 */
export function isValidLocale(locale: unknown): locale is string {
  return isSupportedLocale(locale);
}

/**
 * Zustand UI store with localStorage persistence
 *
 * Uses the persist middleware to automatically save and restore
 * UI preferences to/from localStorage.
 */
export const useUIStore = create<UIStore>()(
  persist(
    (set) => ({
      // Initial state
      ...defaultState,
      // The language i18next started with, so both agree when nothing is stored
      locale: initialLocale,

      /**
       * Sets the application theme and applies it to the document element.
       *
       * @param theme - The theme to set ('light', 'dark', or 'luther')
       */
      setTheme: (theme: Theme) => {
        if (!isValidTheme(theme)) {
          console.warn(`Invalid theme value: ${String(theme)}, ignoring`);
          return;
        }
        applyThemeToDocument(theme);
        set({ theme });
      },

      /**
       * Sets the application locale as the visitor's choice (Settings), which
       * is stored and wins over the browser's language on later visits.
       *
       * @param locale - The locale code to set (e.g., 'en', 'de', 'fr')
       */
      setLocale: (locale: string) => {
        if (!isValidLocale(locale)) {
          console.warn(`Invalid locale value: ${String(locale)}, ignoring`);
          return;
        }
        void i18n.changeLanguage(locale);
        set({ locale, localeChosen: true });
      },

      /**
       * Toggles the sidebar open/closed state.
       */
      toggleSidebar: () => {
        set((state) => ({ sidebarOpen: !state.sidebarOpen }));
      },

      /**
       * Sets the sidebar open state directly.
       *
       * @param open - Whether the sidebar should be open
       */
      setSidebarOpen: (open: boolean) => {
        set({ sidebarOpen: open });
      },

      /**
       * Sets the fullscreen state.
       *
       * @param isFullscreen - Whether the app is in fullscreen mode
       */
      setFullscreen: (isFullscreen: boolean) => {
        set({ isFullscreen });
      },

      /**
       * Resets all UI preferences to default values.
       */
      resetToDefaults: () => {
        applyThemeToDocument(defaultState.theme);
        set(defaultState);
      },

      /**
       * Opens the right drawer with the specified content.
       * Requirement 2.1: WHEN a province is clicked, THE RightDrawer SHALL open
       * Requirement 3.1: WHEN a marker is clicked, THE RightDrawer SHALL open
       *
       * @param content - The content to display in the drawer
       */
      openRightDrawer: (content: DrawerContent) => {
        set((state) => ({
          rightDrawerOpen: true,
          rightDrawerContent: content,
          rightDrawerSelection: state.rightDrawerSelection + 1,
        }));
      },

      /**
       * Closes the right drawer and clears its content.
       * Requirement 2.7: WHEN the close button is clicked, THE RightDrawer SHALL close
       */
      closeRightDrawer: () => {
        set({
          rightDrawerOpen: false,
          rightDrawerContent: null,
        });
      },

      collapseSheet: () => {
        set((state) => ({ sheetCollapseRequest: state.sheetCollapseRequest + 1 }));
      },

      toggleBanner: () => {
        set((state) => ({ bannerVisible: !state.bannerVisible, firstVisitHint: false }));
      },

      openInfoDialog: (tab: InfoDialogTab = 'welcome') => {
        set({ infoDialogOpen: true, infoDialogTab: tab });
      },

      closeInfoDialog: () => {
        set({ infoDialogOpen: false });
      },

      openSupportDialog: () => {
        set({ supportDialogOpen: true });
      },

      closeSupportDialog: () => {
        set({ supportDialogOpen: false });
      },

      setDetailLevel: (level: DetailLevel) => {
        if (!isValidDetailLevel(level)) {
          console.warn(`Invalid detail level: ${String(level)}, ignoring`);
          return;
        }
        set({ detailLevel: level });
      },
    }),
    {
      name: UI_STORAGE_KEY,
      storage: createJSONStorage(() => localStorage),
      // Only persist these specific state properties (not actions)
      partialize: (state) => ({
        theme: state.theme,
        // Only a language picked in Settings. Storing a detected one would turn
        // it into a "choice" that the next visit could not tell from a real one.
        ...(state.localeChosen ? { locale: state.locale } : {}),
        sidebarOpen: state.sidebarOpen,
        isFullscreen: state.isFullscreen,
        detailLevel: state.detailLevel,
        // A dismissed banner, for the announcement shown (ANNOUNCEMENT_ID)
        bannerVisible: state.bannerVisible,
        bannerAnnouncement: ANNOUNCEMENT_ID,
      }),
      // A stored `locale` is the visitor's choice. Before 2026-12 every visit
      // stored one, mostly the default 'en'; those cannot be told apart from a
      // choice any more and are kept.
      // A stored code the app does not have is no choice: the language the
      // app started with stays.
      // A stored dismissal of another announcement is not one of this one:
      // the banner shows again.
      merge: (persistedState, currentState) => {
        const { bannerAnnouncement, ...persisted } = (persistedState ?? {}) as PersistedUIState;
        const chosen = isValidLocale(persisted.locale) ? persisted.locale : undefined;
        return {
          ...currentState,
          ...persisted,
          locale: chosen ?? currentState.locale,
          localeChosen: chosen !== undefined,
          bannerVisible:
            bannerAnnouncement === ANNOUNCEMENT_ID ? persisted.bannerVisible !== false : true,
        };
      },
      version: 3,
      migrate: (persistedState: unknown, version: number) => {
        if (!persistedState || typeof persistedState !== 'object') return persistedState;
        let state = persistedState as PersistedUIState;
        if (version < 2) {
          state = { ...state, detailLevel: null };
        }
        if (version < 3) {
          // Up to version 2 a dismissal had no announcement id and held for
          // ever. It was one of the welcome banner before ANNOUNCEMENT_ID.
          state = { ...state, bannerVisible: true };
        }
        return state;
      },
      // Handle storage errors gracefully
      onRehydrateStorage: () => (state, error) => {
        if (error) {
          console.error('Failed to rehydrate UI store from localStorage:', error);
        } else if (state) {
          // Validate rehydrated state
          if (!isValidTheme(state.theme)) {
            state.theme = defaultState.theme;
          }
          if (!isValidLocale(state.locale)) {
            state.locale = initialLocale;
          }
          if (state.detailLevel !== null && !isValidDetailLevel(state.detailLevel)) {
            state.detailLevel = null;
          }
          // Apply the theme to the document element on rehydration
          applyThemeToDocument(state.theme);
          // Subdomain locale takes precedence over persisted locale
          const subdomainLocale = getSubdomainLocale();
          const effectiveLocale = subdomainLocale ?? state.locale;
          state.locale = effectiveLocale;
          void i18n.changeLanguage(effectiveLocale);
        }
      },
    }
  )
);

// Export the storage key for testing purposes
export { UI_STORAGE_KEY };

// Export default state for testing
export { defaultState };

// Export applyThemeToDocument for testing purposes
export { applyThemeToDocument };
