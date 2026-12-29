/**
 * useMapState: the `data-map-state` transitions MapView shows (issue #95).
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { RECOVERY_TIMEOUT_MS, READY_CHECK_INTERVAL_MS, useMapState } from './useMapState';
import type { RenderedFeatureSource } from './mapState';

function fakeMap(featureCount: () => number): RenderedFeatureSource & {
  queryRenderedFeatures: ReturnType<typeof vi.fn>;
} {
  return {
    getLayer: (id: string) =>
      id === 'ruler-fill' || id === 'provinces-outline' ? { id } : undefined,
    queryRenderedFeatures: vi.fn(() => Array.from({ length: featureCount() }, () => ({}))),
  };
}

describe('useMapState', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('starts as loading', () => {
    const { result } = renderHook(() => useMapState(false, false));
    expect(result.current.mapState).toBe('loading');
  });

  it('becomes ready once the style is parsed and a province is drawn', () => {
    let features = 0;
    const map = fakeMap(() => features);
    const { result, rerender } = renderHook(({ styleLoaded }) => useMapState(styleLoaded, false), {
      initialProps: { styleLoaded: false },
    });

    // A render without provinces: still loading.
    act(() => {
      result.current.handleRender({ target: map });
      vi.advanceTimersByTime(READY_CHECK_INTERVAL_MS);
    });
    expect(result.current.mapState).toBe('loading');

    // Provinces drawn, but the style flag not yet set: still loading.
    features = 12;
    act(() => {
      result.current.handleRender({ target: map });
      vi.advanceTimersByTime(READY_CHECK_INTERVAL_MS);
    });
    expect(result.current.mapState).toBe('loading');

    rerender({ styleLoaded: true });
    expect(result.current.mapState).toBe('ready');
  });

  it('does not wait for basemap tiles: features of our layers are enough', () => {
    const map = fakeMap(() => 1);
    const { result } = renderHook(() => useMapState(true, false));
    act(() => {
      result.current.handleRender({ target: map });
      vi.advanceTimersByTime(READY_CHECK_INTERVAL_MS);
    });
    expect(result.current.mapState).toBe('ready');
    // Only the province layers are asked, never the basemap's.
    expect(map.queryRenderedFeatures).toHaveBeenCalledWith({
      layers: ['ruler-fill', 'provinces-outline'],
    });
  });

  it('checks at most once per interval, and once after the last render', () => {
    const map = fakeMap(() => 0);
    const { result } = renderHook(() => useMapState(true, false));
    act(() => {
      for (let i = 0; i < 30; i++) result.current.handleRender({ target: map });
    });
    expect(map.queryRenderedFeatures).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(READY_CHECK_INTERVAL_MS);
    });
    expect(map.queryRenderedFeatures).toHaveBeenCalledTimes(1);
  });

  it('stops checking once ready', () => {
    const map = fakeMap(() => 3);
    const { result } = renderHook(() => useMapState(true, false));
    act(() => {
      result.current.handleRender({ target: map });
      vi.advanceTimersByTime(READY_CHECK_INTERVAL_MS);
    });
    act(() => {
      result.current.handleRender({ target: map });
      vi.advanceTimersByTime(READY_CHECK_INTERVAL_MS * 5);
    });
    expect(map.queryRenderedFeatures).toHaveBeenCalledTimes(1);
    expect(result.current.mapState).toBe('ready');
  });

  it('is error while the data failed to load, and recovers after a retry', () => {
    const map = fakeMap(() => 3);
    const { result, rerender } = renderHook(({ dataError }) => useMapState(true, dataError), {
      initialProps: { dataError: true },
    });
    expect(result.current.mapState).toBe('error');
    act(() => {
      result.current.handleRender({ target: map });
      vi.advanceTimersByTime(READY_CHECK_INTERVAL_MS);
    });
    expect(result.current.mapState).toBe('error');
    rerender({ dataError: false });
    expect(result.current.mapState).toBe('ready');
  });

  it('is error after a map error of our own, and logs it as react-map-gl did', () => {
    const { result } = renderHook(() => useMapState(true, false));
    const error = new Error('layers.ruler-fill.paint.fill-color: bad');
    act(() => {
      result.current.handleMapError({ error });
    });
    expect(result.current.mapState).toBe('error');
    expect(console.error).toHaveBeenCalledWith(error);
  });

  it('stays ready on provider errors (OpenFreeMap tiles)', () => {
    const map = fakeMap(() => 3);
    const { result } = renderHook(() => useMapState(true, false));
    act(() => {
      result.current.handleRender({ target: map });
      vi.advanceTimersByTime(READY_CHECK_INTERVAL_MS);
      result.current.handleMapError({ sourceId: 'openmaptiles', error: new Error('AJAXError') });
    });
    expect(result.current.mapState).toBe('ready');
    expect(console.error).toHaveBeenCalledTimes(1);
  });

  it('discards stale frames and waits for provinces after restoration', () => {
    let count = 1;
    const target = fakeMap(() => count);
    const { result } = renderHook(() => useMapState(true, false));
    const frame = () => {
      result.current.handleRender({ target });
      vi.advanceTimersByTime(READY_CHECK_INTERVAL_MS);
    };
    act(() => {
      result.current.handleRender({ target });
      result.current.handleContextLost();
      frame();
    });
    expect(target.queryRenderedFeatures).not.toHaveBeenCalled();
    expect(result.current.recovery).toBe('waiting');
    count = 0;
    act(() => {
      result.current.handleContextRestored();
      frame();
      vi.advanceTimersByTime(RECOVERY_TIMEOUT_MS);
    });
    expect(result.current.mapState).toBe('loading');
    expect(result.current.recovery).toBe('retry');
    expect(result.current.mapKey).toBe(0);
    count = 1;
    act(frame);
    expect(result.current.mapState).toBe('ready');
    expect(result.current.recovery).toBeNull();
    act(result.current.handleContextLost);
    expect(result.current.mapState).toBe('loading');
    act(() => { vi.advanceTimersByTime(RECOVERY_TIMEOUT_MS); });
    act(result.current.retryMap);
    expect(result.current.mapKey).toBe(1);
    act(frame);
    act(() => { vi.advanceTimersByTime(RECOVERY_TIMEOUT_MS); });
    expect(result.current.recovery).toBeNull();
  });

  it('clears a pending check on unmount', () => {
    const map = fakeMap(() => 3);
    const { result, unmount } = renderHook(() => useMapState(true, false));
    act(() => {
      result.current.handleRender({ target: map });
    });
    unmount();
    vi.advanceTimersByTime(READY_CHECK_INTERVAL_MS);
    expect(map.queryRenderedFeatures).not.toHaveBeenCalled();
  });
});
