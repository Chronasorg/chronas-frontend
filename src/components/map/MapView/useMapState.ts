/**
 * Computes `data-map-state` for MapView; see `mapState.ts` for the contract.
 *
 * Pass `handleRender` to `<Map onRender>` and `handleMapError` to
 * `<Map onError>`. The province check runs after a render, at most once per
 * READY_CHECK_INTERVAL_MS and always once after the last render, until a
 * province has been drawn; after that, `ready` stays until an error.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  deriveMapState,
  hasRenderedProvinces,
  isOwnMapError,
  type MapErrorLike,
  type MapState,
  type RenderedFeatureSource,
} from './mapState';

export const READY_CHECK_INTERVAL_MS = 200;

export interface MapStateHandlers {
  mapState: MapState;
  startupError: 'graphics' | 'map' | null;
  handleRender: (event: { target: RenderedFeatureSource }) => void;
  handleMapError: (event: MapErrorLike) => void;
}

/**
 * @param styleLoaded - the stylesheet is parsed (MapView's `isLoaded`)
 * @param dataError - the area data or the metadata failed to load (the store's `error`)
 */
export function useMapState(styleLoaded: boolean, dataError: boolean): MapStateHandlers {
  const [provincesRendered, setProvincesRendered] = useState(false);
  const [startupError, setStartupError] = useState<MapStateHandlers['startupError']>(null);
  const [ownMapError, setOwnMapError] = useState(false);
  const renderedRef = useRef(false);
  const mapRef = useRef<RenderedFeatureSource | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timerRef.current !== null) clearTimeout(timerRef.current);
    },
    []
  );

  const handleRender = useCallback((event: { target: RenderedFeatureSource }) => {
    if (renderedRef.current) return;
    mapRef.current = event.target;
    if (timerRef.current !== null) return;
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      const map = mapRef.current;
      if (map === null || renderedRef.current) return;
      if (hasRenderedProvinces(map)) {
        renderedRef.current = true;
        setProvincesRendered(true);
      }
    }, READY_CHECK_INTERVAL_MS);
  }, []);

  const handleMapError = useCallback((event: MapErrorLike) => {
    // react-map-gl logs an error event itself only when no onError is given.
    console.error(event.error);
    if (event.target === null) {
      const graphics = event.error instanceof Error && event.error.name === 'GPUInitializationError';
      setStartupError(graphics ? 'graphics' : 'map');
      return;
    }
    if (isOwnMapError(event, window.location.origin)) setOwnMapError(true);
  }, []);

  return {
    startupError,
    mapState: startupError ? 'error' : deriveMapState({ styleLoaded, provincesRendered, dataError, ownMapError }),
    handleRender,
    handleMapError,
  };
}
