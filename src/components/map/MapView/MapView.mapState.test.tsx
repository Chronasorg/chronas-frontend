/**
 * MapView sets `data-map-state` on the map container (issue #95), and reads
 * no markers for the steps of a story's "Play its history" (issue #116).
 *
 * react-map-gl is replaced by a stub that keeps the props MapView passes to
 * `<Map>`, so the test can fire the map's events itself.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import type { FeatureCollection } from 'geojson';
import type * as MapViewUtils from './MapView.utils';

const mapStub = vi.hoisted(() => {
  const state = {
    props: {} as Record<string, unknown>,
    features: 0,
    layers: [] as { id: string; type: string; source?: string }[],
  };
  const map = {
    getStyle: () => ({ layers: state.layers }),
    getLayer: (id: string) => state.layers.find((layer) => layer.id === id),
    queryRenderedFeatures: () => Array.from({ length: state.features }, () => ({})),
    getSource: () => undefined,
    getProjection: () => ({ type: 'globe' }),
    setProjection: () => undefined,
    setLayoutProperty: () => undefined,
    setMissingStyleImageResolver: () => undefined,
    hasImage: () => false,
    // MapView listens for a lost WebGL context on the map itself.
    on: () => undefined,
  };
  return { state, map };
});

vi.mock('react-map-gl/maplibre', async () => {
  const { forwardRef, useImperativeHandle } = await import('react');
  const Map = forwardRef<unknown, { children?: ReactNode }>(function StubMap(props, ref) {
    mapStub.state.props = props;
    useImperativeHandle(ref, () => ({
      getMap: () => mapStub.map,
      flyTo: () => undefined,
      resize: () => undefined,
    }));
    return <div data-testid="stub-map">{props.children}</div>;
  });
  return {
    default: Map,
    Map,
    Source: ({ id, data, children }: { id: string; data: FeatureCollection; children?: ReactNode }) => (
      <>
        {id === 'markers' && <output data-testid="marker-count">{data.features.length}</output>}
        {children}
      </>
    ),
    Layer: () => null,
  };
});

vi.mock('./MapView.utils', async (importOriginal) => {
  const actual = await importOriginal<typeof MapViewUtils>();
  // jsdom has no WebGL; MapView would render its fallback instead of the map.
  return { ...actual, checkWebGLSupport: () => true };
});

import { MapView } from './MapView';
import { useMapStore, initialState as mapInitialState } from '../../../stores/mapStore';
import { useTimelineStore } from '../../../stores/timelineStore';
import { READY_CHECK_INTERVAL_MS } from './useMapState';

function fire(name: 'onStyleData' | 'onRender' | 'onError', event: object = {}): void {
  const handler = mapStub.state.props[name] as ((event: object) => void) | undefined;
  if (!handler) throw new Error(`MapView passed no ${name} to <Map>`);
  act(() => {
    handler({ target: mapStub.map, ...event });
  });
}

describe('MapView data-map-state', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mapStub.state.features = 0;
    mapStub.state.layers = [];
    // No network: the loads MapView starts on mount do nothing.
    useMapStore.setState({
      ...mapInitialState,
      loadAreaData: vi.fn(() => Promise.resolve(null)),
      loadMarkers: vi.fn(() => Promise.resolve([])),
      loadCities: vi.fn(() => Promise.resolve()),
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('goes from loading to ready once the style is parsed and provinces are drawn', () => {
    render(<MapView />);
    const container = screen.getByTestId('map-container');
    expect(container).toHaveAttribute('data-map-state', 'loading');

    act(() => useMapStore.setState({ isLoadingAreaData: true }));
    // The style is parsed before the first province can be selected.
    mapStub.state.layers = [
      { id: 'background', type: 'background' },
      { id: 'ruler-fill', type: 'fill', source: 'provinces' },
      { id: 'provinces-outline', type: 'line', source: 'provinces' },
    ];
    fire('onStyleData');
    expect(screen.getByText('Loading map...')).toBeVisible();
    // ...but no province is drawn yet.
    fire('onRender');
    act(() => {
      vi.advanceTimersByTime(READY_CHECK_INTERVAL_MS);
    });
    expect(container).toHaveAttribute('data-map-state', 'loading');

    mapStub.state.features = 40;
    fire('onRender');
    act(() => {
      vi.advanceTimersByTime(READY_CHECK_INTERVAL_MS);
    });
    expect(container).toHaveAttribute('data-map-state', 'ready');
    expect(screen.queryByText('Loading map...')).toBeNull();
  });

  it('replaces loading with a retry action when map canvas creation fails', () => {
    render(<MapView />);
    const error = new Error('Failed to create a WebGL 2 context');
    error.name = 'GPUInitializationError';
    fire('onError', { target: null, error });
    expect(screen.getByTestId('map-container')).toHaveAttribute('data-map-state', 'error');
    expect(screen.getByRole('alert')).toHaveTextContent('WebGL 2');
    expect(screen.getByRole('button', { name: /retry/i })).toBeVisible();
    expect(screen.queryByText('Loading map...')).toBeNull();
  });

  it('shows error when the area data failed to load', () => {
    render(<MapView />);
    act(() => {
      useMapStore.setState({ error: new Error('Network Error') });
    });
    expect(screen.getByTestId('map-container')).toHaveAttribute('data-map-state', 'error');
    expect(screen.getByText('Error Loading Data')).toBeInTheDocument();
  });

  it('shows error for a map error of our own, not for a provider tile error', () => {
    render(<MapView />);
    const container = screen.getByTestId('map-container');
    fire('onError', { sourceId: 'openmaptiles', error: new Error('AJAXError: Failed to fetch') });
    expect(container).toHaveAttribute('data-map-state', 'loading');
    fire('onError', { sourceId: 'provinces', error: new Error('worker failed') });
    expect(container).toHaveAttribute('data-map-state', 'error');
  });
});

describe('MapView during a story play (issue #116)', () => {
  const loadAreaData = vi.fn(() => Promise.resolve(null));
  const loadMarkers = vi.fn(() => Promise.resolve([]));
  const { selectedYear: initialYear } = useTimelineStore.getState();

  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    loadAreaData.mockClear();
    loadMarkers.mockClear();
    useMapStore.setState({
      ...mapInitialState,
      loadAreaData,
      loadMarkers,
      loadCities: vi.fn(() => Promise.resolve()),
    });
    useTimelineStore.setState({ selectedYear: 1000, isStoryPlayActive: false });
  });

  afterEach(() => {
    useTimelineStore.setState({ selectedYear: initialYear, isStoryPlayActive: false });
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  /** Sets the timeline store and lets the 300 ms debounce of the year pass. */
  function step(state: { selectedYear?: number; isStoryPlayActive?: boolean }, wait = 300): void {
    act(() => {
      useTimelineStore.setState(state);
    });
    act(() => {
      vi.advanceTimersByTime(wait);
    });
  }

  const markerYears = (): unknown[] => loadMarkers.mock.calls.map((call: unknown[]) => call[0]);
  const areaYears = (): unknown[] => loadAreaData.mock.calls.map((call: unknown[]) => call[0]);

  it('preserves the history destination when Back overtakes a queued year update', () => {
    const original = window.location.href;
    try {
      render(<MapView />);
      step({ selectedYear: 1789 }, 0);
      act(() => {
        vi.advanceTimersByTime(300);
        window.history.replaceState({}, '', '/#/?year=1000&pos=37,37,2');
        useTimelineStore.setState({ selectedYear: 1000 });
      });
      expect(window.location.hash).toBe('#/?year=1000&pos=37,37,2');
      expect(areaYears()).toEqual([1000]);
      expect(markerYears()).toEqual([1000]);
      step({}, 300);
      expect(window.location.hash).toContain('year=1000');
      step({ selectedYear: 1800 });
      expect(window.location.hash).toContain('year=1800');
    } finally {
      window.history.replaceState({}, '', original);
    }
  });

  it('reads the area data of each step, the markers only of the year the play ends on', () => {
    render(<MapView />);
    expect(markerYears()).toEqual([1000]);

    step({ selectedYear: 1018, isStoryPlayActive: true });
    step({ selectedYear: 1036 });
    expect(areaYears()).toEqual([1000, 1018, 1036]);
    expect(markerYears()).toEqual([1000]);

    // The last step ends the play: one read of its markers, after the debounce
    step({ selectedYear: 1054, isStoryPlayActive: false }, 0);
    expect(markerYears()).toEqual([1000]);
    step({}, 300);
    expect(markerYears()).toEqual([1000, 1054]);
    expect(areaYears()).toEqual([1000, 1018, 1036, 1054]);
  });

  it('hides old markers through playback and pause until the matching data arrives', () => {
    useMapStore.setState({
      markersYear: 1000,
      markers: [{ _id: 'start', name: 'Start', type: 'c', year: 1000, coo: [20, 40] }],
    });
    render(<MapView />);
    const count = screen.getByTestId('marker-count');
    expect(count).toHaveTextContent('1');
    step({ selectedYear: 1018, isStoryPlayActive: true });
    expect(count).toHaveTextContent('0');
    step({ isStoryPlayActive: false });
    expect(count).toHaveTextContent('0');
    act(() => {
      useMapStore.setState({
        markersYear: 1018,
        markers: [{ _id: 'paused', name: 'Paused', type: 'c', year: 1018, coo: [30, 45] }],
      });
    });
    expect(count).toHaveTextContent('1');
  });

  it('reads the markers of the year a paused play stays on', () => {
    render(<MapView />);
    step({ selectedYear: 1018, isStoryPlayActive: true });
    expect(markerYears()).toEqual([1000]);
    step({ isStoryPlayActive: false }, 0);
    expect(markerYears()).toEqual([1000, 1018]);
    // Started and paused again on the same year: nothing to read
    step({ isStoryPlayActive: true });
    step({ isStoryPlayActive: false });
    expect(markerYears()).toEqual([1000, 1018]);
  });

  it('reads no markers for a new marker limit while a play runs, once at its end', () => {
    render(<MapView />);
    step({ selectedYear: 1018, isStoryPlayActive: true });
    act(() => {
      useMapStore.setState({ markerLimit: 200 });
    });
    step({ selectedYear: 1036 });
    step({}, 300);
    expect(markerYears()).toEqual([1000]);
    // Paused on the year the markers were last read for: read again with the new limit
    step({ isStoryPlayActive: false }, 0);
    expect(markerYears()).toEqual([1000, 1036]);
    // Without a play a new limit reads them at once (after its debounce)
    act(() => {
      useMapStore.setState({ markerLimit: 300 });
    });
    step({}, 300);
    expect(markerYears()).toEqual([1000, 1036, 1036]);
  });

  it('a stopped play on the year of the last marker read reads them again after a limit change', () => {
    render(<MapView />);
    step({ isStoryPlayActive: true });
    act(() => {
      useMapStore.setState({ markerLimit: 200 });
    });
    step({}, 300);
    expect(markerYears()).toEqual([1000]);
    step({ isStoryPlayActive: false }, 0);
    expect(markerYears()).toEqual([1000, 1000]);
  });
});
