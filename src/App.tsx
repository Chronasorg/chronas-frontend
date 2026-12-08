import { useEffect, useRef } from 'react';
import { HashRouter } from 'react-router';
import AppRoutes from './routes';
import {
  applyMarkersOffFromURL,
  useMapStore,
  isValidColorDimension,
  getOwnProvinceData,
  type AreaColorDimension,
  type AreaData,
  type EntityMetadata,
} from './stores/mapStore';
import { applyEpicsFromURL, useTimelineStore } from './stores/timelineStore';
import { useUIStore, type DrawerContent } from './stores/uiStore';
import { getPositionFromURL, getYearFromURL } from './utils/mapUtils';
import { parseURLState } from './utils/urlStateUtils';
import { DETAIL_LEVEL_PRESETS } from './utils/detailLevelUtils';

/**
 * Builds a wiki URL for a province based on metadata.
 * Uses the entity's wiki URL from metadata if available, otherwise falls back to province name.
 *
 * @param provinceId - The province ID
 * @param activeColor - The active color dimension
 * @param currentAreaData - The current area data
 * @param getEntityWiki - Function to get wiki URL from metadata
 * @returns The wiki URL
 */
function buildWikiUrl(
  provinceId: string,
  activeColor: string,
  currentAreaData: Record<string, [string, string, string, string | null, number]> | null,
  getEntityWiki: (value: string, dimension: 'ruler' | 'culture' | 'religion' | 'religionGeneral' | 'population') => string | undefined
): string {
  const provinceData = getOwnProvinceData(currentAreaData, provinceId);
  if (!provinceData) {
    return `https://en.wikipedia.org/wiki/${encodeURIComponent(provinceId.replace(/ /g, '_'))}`;
  }

  // Get the entity value based on active color dimension
  // For religionGeneral, we use index 2 (religion) because we need the religion ID
  // to look up its parent (religionGeneral ID) in the metadata
  const dimension = activeColor as 'ruler' | 'culture' | 'religion' | 'religionGeneral' | 'population';
  const entityValue = provinceData[dimension === 'ruler' ? 0 : 
                                   dimension === 'culture' ? 1 : 
                                   dimension === 'religion' ? 2 :
                                   dimension === 'religionGeneral' ? 2 : 0];

  // Get wiki URL from metadata for the active entity
  const metadataWiki = dimension !== 'population' && entityValue 
    ? getEntityWiki(entityValue, dimension)
    : undefined;

  // Build wiki URL: prefer metadata wiki, fallback to province name
  return metadataWiki 
    ? `https://en.wikipedia.org/wiki/${encodeURIComponent(metadataWiki.replace(/ /g, '_'))}`
    : `https://en.wikipedia.org/wiki/${encodeURIComponent(provinceId.replace(/ /g, '_'))}`;
}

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

type EntityDimension = 'ruler' | 'culture' | 'religion' | 'religionGeneral';
const ENTITY_DIMENSIONS: EntityDimension[] = ['ruler', 'culture', 'religion', 'religionGeneral'];

/**
 * Resolves the drawer content for a `?type=area&value=…` deep link once metadata and
 * area data have loaded. Map clicks put a province ID in `value`; label clicks put
 * the entity ID (ruler, culture, religion) there, so a value that is not a province
 * is looked up as an entity, starting with the active color dimension.
 *
 * `value` comes from the URL, so both lookups are own-property lookups
 * (`__proto__`, `constructor`; see getOwnProvinceData).
 */
function resolveAreaDeepLink(
  value: string,
  activeColor: AreaColorDimension,
  currentAreaData: AreaData,
  metadata: EntityMetadata,
  getEntityWiki: (value: string, dimension: AreaColorDimension) => string | undefined
): DrawerContent | null {
  if (getOwnProvinceData(currentAreaData, value)) {
    return {
      type: 'area',
      provinceId: value,
      provinceName: value,
      wikiUrl: buildWikiUrl(value, activeColor, currentAreaData, getEntityWiki),
    };
  }

  const dimensions =
    activeColor === 'population'
      ? ENTITY_DIMENSIONS
      : [activeColor, ...ENTITY_DIMENSIONS.filter((d) => d !== activeColor)];
  for (const dimension of dimensions) {
    const entries = metadata[dimension];
    const entry = Object.prototype.hasOwnProperty.call(entries, value) ? entries[value] : undefined;
    if (entry && typeof entry.name === 'string') {
      const article = entry.wiki ?? entry.name;
      return {
        type: 'epic',
        epicId: value,
        epicName: entry.name,
        wikiUrl: `https://en.wikipedia.org/wiki/${encodeURIComponent(article.replace(/ /g, '_'))}`,
      };
    }
  }
  return null;
}

function App() {
  const loadMetadata = useMapStore((state) => state.loadMetadata);
  const currentAreaData = useMapStore((state) => state.currentAreaData);
  const activeColor = useMapStore((state) => state.activeColor);
  const getEntityWiki = useMapStore((state) => state.getEntityWiki);
  const metadata = useMapStore((state) => state.metadata);
  const setViewport = useMapStore((state) => state.setViewport);
  const selectedYear = useTimelineStore((state) => state.selectedYear);
  const setYear = useTimelineStore((state) => state.setYear);
  const loadEpicItems = useTimelineStore((state) => state.loadEpicItems);
  const locale = useUIStore((state) => state.locale);
  const openRightDrawer = useUIStore((state) => state.openRightDrawer);
  const closeRightDrawer = useUIStore((state) => state.closeRightDrawer);

  // ID from a `?type=area&value=…` deep link whose article still has to be resolved
  // (see resolveAreaDeepLink). The drawer opens straight away with a guess.
  const pendingAreaDeepLinkRef = useRef<string | null>(null);

  useEffect(() => {
    const value = pendingAreaDeepLinkRef.current;
    if (!value || !metadata || !currentAreaData) return;
    pendingAreaDeepLinkRef.current = null;

    // Leave the drawer alone if the user has already selected something else
    const content = useUIStore.getState().rightDrawerContent;
    if (content?.type !== 'area' || content.provinceId !== value) return;

    const resolved = resolveAreaDeepLink(value, activeColor, currentAreaData, metadata, getEntityWiki);
    if (resolved) openRightDrawer(resolved);
  }, [metadata, currentAreaData, activeColor, getEntityWiki, openRightDrawer]);

  // Re-fetch metadata when locale changes to get localized entity names
  const localeRef = useRef(locale);
  useEffect(() => {
    if (localeRef.current !== locale) {
      localeRef.current = locale;
      void loadMetadata(locale);
    }
  }, [locale, loadMetadata]);

  // Detail-level preset (Issue #8 Feature 3): initial application happens in
  // main.tsx before React mounts; here we just react to runtime changes so
  // switching Low/Medium/High immediately re-fetches markers at the new limit.
  useEffect(() => {
    const unsubscribe = useUIStore.subscribe((state, prev) => {
      if (state.detailLevel === prev.detailLevel || state.detailLevel === null) return;
      const preset = DETAIL_LEVEL_PRESETS[state.detailLevel];
      const map = useMapStore.getState();
      map.setMarkerLimit(preset.markerLimit);
      map.setClusterMarkers(preset.clusterMarkers);
      void map.loadMarkers(useTimelineStore.getState().selectedYear);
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
    // - pos=lat,lng,zoom (map viewport)
    // - color=ruler|culture|religion|religionGeneral|population
    // - epics=war,empire,... (enabled epic categories)
    // - markersOff=battle,city,... (disabled marker filter keys)
    const urlStateFull = parseURLState();
    const posFromURL = getPositionFromURL();
    if (posFromURL.latitude !== undefined || posFromURL.longitude !== undefined || posFromURL.zoom !== undefined) {
      setViewport(posFromURL);
    }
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

    // Restore drawer state from URL if present
    // Requirement 9.4: THE application SHALL restore drawer state from URL on page load
    const urlState = parseURLState();
    if (urlState.type && urlState.value) {
      if (urlState.type === 'area') {
        // Open right drawer with province content
        // Wiki URL will be updated when area data loads
        pendingAreaDeepLinkRef.current = urlState.value;
        const wikiUrl = buildWikiUrl(urlState.value, activeColor, currentAreaData, getEntityWiki);
        openRightDrawer({
          type: 'area',
          provinceId: urlState.value,
          provinceName: urlState.value,
          wikiUrl,
        });
      } else {
        // Open right drawer with marker content (type === 'marker')
        // Note: We don't have the full marker data here, so we create a minimal marker object
        // The actual marker data will be loaded when the map loads
        openRightDrawer({
          type: 'marker',
          marker: {
            _id: urlState.value,
            name: urlState.value,
            type: 'other',
            year: selectedYear,
            coo: [0, 0],
          },
        });
      }
    }
    
    /**
     * Handle URL state changes from browser navigation (back/forward).
     * Requirement 9.6: THE application SHALL update drawer state on browser navigation.
     */
    const handleURLStateChange = () => {
      const newYearFromURL = getYearFromURL();
      if (newYearFromURL !== null) {
        setYear(newYearFromURL);
      }
      
      // Update drawer state based on URL
      const newUrlState = parseURLState();
      if (newUrlState.type && newUrlState.value) {
        if (newUrlState.type === 'area') {
          // Read the stores directly: this listener's closure is from the first render
          const map = useMapStore.getState();
          const resolved =
            map.metadata && map.currentAreaData
              ? resolveAreaDeepLink(newUrlState.value, map.activeColor, map.currentAreaData, map.metadata, map.getEntityWiki)
              : null;
          if (resolved) {
            openRightDrawer(resolved);
          } else {
            pendingAreaDeepLinkRef.current = newUrlState.value;
            openRightDrawer({
              type: 'area',
              provinceId: newUrlState.value,
              provinceName: newUrlState.value,
              wikiUrl: buildWikiUrl(newUrlState.value, map.activeColor, map.currentAreaData, map.getEntityWiki),
            });
          }
        } else {
          // type === 'marker'
          openRightDrawer({
            type: 'marker',
            marker: {
              _id: newUrlState.value,
              name: newUrlState.value,
              type: 'other',
              year: newYearFromURL ?? selectedYear,
              coo: [0, 0],
            },
          });
        }
      } else {
        // No drawer params in URL, close the drawer
        closeRightDrawer();
      }
    };
    
    // Listen for hash changes (includes both hashchange and popstate for browser navigation)
    window.addEventListener('hashchange', handleURLStateChange);
    window.addEventListener('popstate', handleURLStateChange);
    
    return () => {
      window.removeEventListener('hashchange', handleURLStateChange);
      window.removeEventListener('popstate', handleURLStateChange);
    };
    // Note: activeColor, currentAreaData, and getEntityWiki are intentionally excluded from deps
    // to avoid re-running the effect when they change. The handleURLStateChange callback
    // will use the latest values when called.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadMetadata, loadEpicItems, setYear, setViewport, openRightDrawer, closeRightDrawer]);

  return (
    <HashRouter>
      <AppRoutes />
    </HashRouter>
  );
}

export default App;
