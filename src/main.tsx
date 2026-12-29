import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { AppErrorBoundary } from './components/global/ErrorBoundary';
import { collapseLeadingSlashes } from './utils/historyUrl';
import './styles/global.css';
// MapLibre GL CSS for map rendering (required by react-map-gl)
import 'maplibre-gl/dist/maplibre-gl.css';
// i18n initialization (must be imported before App)
import { i18nReady } from './i18n/i18n';
import { useUIStore } from './stores/uiStore';
import { useMapStore } from './stores/mapStore';
import { DETAIL_LEVEL_PRESETS, detectDetailLevel } from './utils/detailLevelUtils';
import { registerMapWorker } from './config/mapWorker';
import { initGoogleAnalytics } from './analytics/googleAnalytics';
import { migrateLegacyUrl } from './utils/legacyUrl';
import { getPositionFromURL, getYearFromURL } from './utils/mapUtils';
import { useTimelineStore } from './stores/timelineStore';

// A path that starts with `//` names another host when the address is written
// relative to it: give it a single slash before anything writes the address.
collapseLeadingSlashes();

// Must run before any Map is constructed: MapLibre caches its worker pool globally.
// No RTL text plugin is registered — MapLibre >= 6.9 shapes Arabic and Hebrew
// natively, and a plugin set via setRTLTextPlugin would replace that built-in code.
// Caveat: styles using `font-faces` still need the plugin to shape across cluster
// boundaries; none of our basemap styles (liberty, positron, satellite) use it.
registerMapWorker();

// Links from the legacy app (`/?year=1789&position=…#/article`): rewrite the URL
// before anything renders. The imports above have already read what they need
// from the original URL (i18n.ts the `locale`, timelineStore the `year`).
migrateLegacyUrl();
// Run before HashRouter on history traversal and fragment navigation. Otherwise
// the redirect remounts MapView and writes the previous year into the new entry.
window.addEventListener('popstate', () => {
  migrateLegacyUrl();
  // HashRouter may flush pending effects before App's navigation listener.
  // Publish the destination first so MapView can reject an outdated timer.
  const year = getYearFromURL();
  const timeline = useTimelineStore.getState();
  if (year !== null && year !== timeline.selectedYear) timeline.setYear(year);
}, true);

// Map position of a shared link (`pos=lat,lng,zoom`). The map reads its start
// position once, when it mounts, so the store must have it before React renders:
// restored in an effect, it came too late and the map wrote its default back.
useMapStore.getState().setViewport(getPositionFromURL());

// Google Analytics, only when VITE_GA_MEASUREMENT_ID is set (production).
initGoogleAnalytics();

declare const __BUILD_TIMESTAMP__: string;
console.log(`%cChronas build: ${__BUILD_TIMESTAMP__}`, 'color: #888; font-size: 10px;');

// Apply the persisted detail-level preset synchronously before React mounts
// so MapView's initial marker fetch honors the user's chosen tier (Issue #8).
(() => {
  const ui = useUIStore.getState();
  const level = ui.detailLevel ?? detectDetailLevel();
  if (ui.detailLevel === null) ui.setDetailLevel(level);
  const preset = DETAIL_LEVEL_PRESETS[level];
  const map = useMapStore.getState();
  map.setMarkerLimit(preset.markerLimit);
  map.setClusterMarkers(preset.clusterMarkers);
})();

const rootElement = document.getElementById('root');

if (!rootElement) {
  throw new Error(
    'Root element not found. Make sure there is a <div id="root"></div> in your HTML.'
  );
}

/** How long the first render waits for the file of the start language */
const LANGUAGE_WAIT_MS = 3000;

const root = createRoot(rootElement);
let rendered = false;

// AppErrorBoundary: an error no other boundary catches shows a reload page, not a blank one
function renderApp(): void {
  if (rendered) return;
  rendered = true;
  root.render(
    <StrictMode>
      <AppErrorBoundary>
        <App />
      </AppErrorBoundary>
    </StrictMode>
  );
}

// English is in the bundle and ready at once. Another start language is a file
// of its own (see i18n.ts): render when it is there, so the page does not show
// English first. On a slow connection the page starts in English after
// LANGUAGE_WAIT_MS and changes when the file arrives.
void i18nReady.then(renderApp, renderApp);
window.setTimeout(renderApp, LANGUAGE_WAIT_MS);
