/**
 * App: which store changes re-render the root (and with it the router and the
 * whole page), and that a drawer link still opens once its data has loaded.
 */

import { Profiler } from 'react';
import { act, render } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { FeatureCollection, MultiPolygon, Polygon } from 'geojson';
import App from './App';
import type { Marker } from './api/types';
import { useMapStore, type AreaData, type EntityMetadata } from './stores/mapStore';
import { useTimelineStore } from './stores/timelineStore';
import { useUIStore } from './stores/uiStore';
import { resetDeepLinkMarkers } from './utils/drawerDeepLink';

// The page itself is not part of these tests
vi.mock('./routes', () => ({ default: () => null }));

const areaData: AreaData = { Athens: ['BYZ', 'greek', 'orthodox', 'Athens', 1000] };
const metadata: EntityMetadata = {
  ruler: { BYZ: { name: 'Byzantine Empire', color: 'rgb(1,2,3)', wiki: 'Byzantine_Empire' } },
  culture: {},
  religion: {},
  religionGeneral: {},
};
const marker: Marker = {
  _id: 'Battle_of_Hastings',
  name: 'Battle of Hastings',
  type: 'b',
  year: 1000,
  coo: [0.5, 50.9],
};
const provinces: FeatureCollection<Polygon | MultiPolygon> = {
  type: 'FeatureCollection',
  features: [],
};

function goTo(hash: string): void {
  window.history.replaceState({}, '', `${window.location.origin}/${hash}`);
}

/** Renders App and counts the commits of its tree (one per render of App). */
function renderApp(): { commits: () => number } {
  let count = 0;
  render(
    <Profiler id="app" onRender={() => (count += 1)}>
      <App />
    </Profiler>
  );
  return { commits: () => count };
}

describe('App', () => {
  beforeEach(() => {
    useMapStore.setState({
      metadata: null,
      areaDataCache: new Map(),
      currentAreaData: null,
      markers: [],
      markersYear: null,
      isLoadingMarkers: false,
      provincesGeoJSON: null,
      markerLimit: 5000,
      // No requests
      loadMetadata: vi.fn(() => Promise.resolve(null)),
    });
    useTimelineStore.setState({
      selectedYear: 1000,
      loadEpicItems: vi.fn(() => Promise.resolve()),
    });
    useUIStore.setState({ rightDrawerOpen: false, rightDrawerContent: null });
    resetDeepLinkMarkers();
    goTo('#/?year=1000');
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('does not re-render when markers, cached area data or province shapes load', () => {
    const app = renderApp();
    const afterMount = app.commits();

    act(() => {
      useMapStore.setState({ markers: [marker], markersYear: 1000 });
    });
    act(() => {
      useMapStore.setState({ areaDataCache: new Map([[1200, areaData]]) });
    });
    act(() => {
      useMapStore.setState({ provincesGeoJSON: provinces });
    });
    expect(app.commits()).toBe(afterMount);

    // What it follows: the metadata (drawer links resolve against it)
    act(() => {
      useMapStore.setState({ metadata });
    });
    expect(app.commits()).toBe(afterMount + 1);
  });

  it('opens a marker link once the markers of the year have loaded', () => {
    goTo('#/?year=1000&type=marker&value=Battle_of_Hastings');
    renderApp();
    expect(useUIStore.getState().rightDrawerOpen).toBe(false);

    act(() => {
      useMapStore.setState({ markers: [marker], markersYear: 1000 });
    });
    expect(useUIStore.getState().rightDrawerContent).toEqual({ type: 'marker', marker });
  });

  it('opens an area link once the metadata and the area data have loaded', () => {
    goTo('#/?year=1000&type=area&value=Athens');
    renderApp();
    act(() => {
      useMapStore.setState({ metadata });
    });
    expect(useUIStore.getState().rightDrawerOpen).toBe(false);

    act(() => {
      useMapStore.setState({
        areaDataCache: new Map([[1000, areaData]]),
        currentAreaData: areaData,
      });
    });
    expect(useUIStore.getState().rightDrawerContent).toMatchObject({
      type: 'area',
      provinceId: 'Athens',
      wikiUrl: 'https://en.wikipedia.org/wiki/Byzantine_Empire',
    });
  });
});
