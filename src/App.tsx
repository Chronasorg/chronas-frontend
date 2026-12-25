import { useEffect, useRef } from 'react';
import { HashRouter } from 'react-router';
import AppRoutes from './routes';
import { applyMarkersOffFromURL, useMapStore, isValidColorDimension } from './stores/mapStore';
import { applyEpicsFromURL, useTimelineStore } from './stores/timelineStore';
import { useUIStore } from './stores/uiStore';
import { getYearFromURL } from './utils/mapUtils';
import { parseURLState } from './utils/urlStateUtils';
import {
  cancelDeepLink,
  createPendingDeepLink,
  followStoryParam,
  processDeepLink,
  type PendingDeepLink,
} from './utils/drawerDeepLink';
import { DETAIL_LEVEL_PRESETS } from './utils/detailLevelUtils';

/**
 * chronas.org had a login until 2026-11; its token (chs_token) never expired.
 * The site no longer logs anyone in, so remove a token left in the browser.
 */
function clearLegacyLogin() {
  try {
    localStorage.removeItem('chs_token');
  } catch {
    // Storage can be unavailable (private mode, blocked cookies); nothing to clear then.
  }
}

function App() {
  const loadMetadata = useMapStore((state) => state.loadMetadata);
  const currentAreaData = useMapStore((state) => state.currentAreaData);
  const activeColor = useMapStore((state) => state.activeColor);
  const getEntityWiki = useMapStore((state) => state.getEntityWiki);
  const metadata = useMapStore((state) => state.metadata);
  const selectedYear = useTimelineStore((state) => state.selectedYear);
  const setYear = useTimelineStore((state) => state.setYear);
  const loadEpicItems = useTimelineStore((state) => state.loadEpicItems);
  const locale = useUIStore((state) => state.locale);
  const openRightDrawer = useUIStore((state) => state.openRightDrawer);
  const closeRightDrawer = useUIStore((state) => state.closeRightDrawer);

  // A `?type=…&value=…` deep link waiting for the data it names (see
  // drawerDeepLink.ts). Until then no drawer opens: its heading and article
  // come from that data, never from the URL. Checked again here when the
  // metadata, the area data, the color or the year change; a marker link
  // follows the year's markers itself, so App doesn't re-render when they load.
  const pendingDeepLinkRef = useRef<PendingDeepLink | null>(null);

  useEffect(() => {
    if (pendingDeepLinkRef.current) {
      processDeepLink(pendingDeepLinkRef, pendingDeepLinkRef.current, openRightDrawer);
    }
  }, [metadata, currentAreaData, activeColor, getEntityWiki, selectedYear, openRightDrawer]);

  // Re-fetch metadata when locale changes to get localized entity names
  const localeRef = useRef(locale);
  useEffect(() => {
    if (localeRef.current !== locale) {
      localeRef.current = locale;
      void loadMetadata(locale);
    }
  }, [locale, loadMetadata]);

  // Detail-level preset (Issue #8 Feature 3): initial application happens in
  // main.tsx before React mounts; here we just react to runtime changes.
  // MapView reads the markers again when the limit changes (once, after its
  // debounce, and not while a story plays), so no read of its own here.
  useEffect(() => {
    const unsubscribe = useUIStore.subscribe((state, prev) => {
      if (state.detailLevel === prev.detailLevel || state.detailLevel === null) return;
      const preset = DETAIL_LEVEL_PRESETS[state.detailLevel];
      const map = useMapStore.getState();
      map.setMarkerLimit(preset.markerLimit);
      map.setClusterMarkers(preset.clusterMarkers);
    });
    return unsubscribe;
  }, []);

  // Initialize stores on mount
  // Requirement 2.1: WHEN the application initializes, THE Map_Store SHALL fetch metadata
  // Requirement 9.4: THE application SHALL restore drawer state from URL on page load
  useEffect(() => {
    clearLegacyLogin();
    // Load metadata for entity colors on app startup (with current locale)
    void loadMetadata(locale);
    // Load epic items for timeline display
    void loadEpicItems();

    // Note: Year is now initialized synchronously from URL in timelineStore's initial state
    // This prevents race conditions where MapView loads data for wrong year
    // We no longer need to call setYear here as it's already set

    // Restore additional deep-link state from URL (Issue #21):
    // - pos=lat,lng,zoom (map viewport) is applied in main.tsx, before the map mounts
    // - color=ruler|culture|religion|religionGeneral|population
    // - epics=war,empire,... (enabled epic categories)
    // - markersOff=battle,city,... (disabled marker filter keys)
    const urlStateFull = parseURLState();
    if (urlStateFull.color && isValidColorDimension(urlStateFull.color)) {
      useMapStore.getState().setActiveColor(urlStateFull.color);
    }
    if (urlStateFull.epics !== undefined) {
      useTimelineStore.setState({ epicFilters: applyEpicsFromURL(urlStateFull.epics) });
    }
    if (urlStateFull.markersOff !== undefined) {
      useMapStore.setState((state) => ({
        markerFilters: applyMarkersOffFromURL(state.markerFilters, urlStateFull.markersOff),
      }));
    }

    // The URL names the story the drawer shows (`story`, issue #116)
    const stopFollowingStory = followStoryParam();

    // Restore drawer state from URL if present: it opens once the province,
    // entity or marker the link names has loaded (see the effect above).
    // Requirement 9.4: THE application SHALL restore drawer state from URL on page load
    processDeepLink(
      pendingDeepLinkRef,
      createPendingDeepLink(parseURLState(), selectedYear),
      openRightDrawer
    );

    /**
     * Handle URL state changes from browser navigation (back/forward).
     * Requirement 9.6: THE application SHALL update drawer state on browser navigation.
     */
    const handleURLStateChange = () => {
      // A shared destination opened in this tab also ends the initial visit.
      if (useUIStore.getState().firstVisitHint) useUIStore.setState({ firstVisitHint: false });
      const newYearFromURL = getYearFromURL();
      if (newYearFromURL !== null) {
        setYear(newYearFromURL);
      }

      // Update drawer state based on URL. The drawer shows only what the new
      // link names, so it closes first and opens again once that has loaded.
      // The URL is read before: closing a story's drawer removes `story` from it.
      // Read the stores directly: this listener's closure is from the first render.
      const urlState = parseURLState();
      closeRightDrawer();
      processDeepLink(
        pendingDeepLinkRef,
        createPendingDeepLink(urlState, useTimelineStore.getState().selectedYear),
        openRightDrawer
      );
    };

    // Listen for hash changes (includes both hashchange and popstate for browser navigation)
    window.addEventListener('hashchange', handleURLStateChange);
    window.addEventListener('popstate', handleURLStateChange);

    return () => {
      window.removeEventListener('hashchange', handleURLStateChange);
      window.removeEventListener('popstate', handleURLStateChange);
      cancelDeepLink(pendingDeepLinkRef);
      stopFollowingStory();
    };
    // Note: locale and selectedYear are intentionally excluded from deps: this effect
    // reads them once, on mount. The handleURLStateChange callback reads the stores
    // when it is called.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadMetadata, loadEpicItems, setYear, openRightDrawer, closeRightDrawer]);

  return (
    <HashRouter>
      <AppRoutes />
    </HashRouter>
  );
}

export default App;
