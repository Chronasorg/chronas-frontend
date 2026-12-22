/**
 * The map-ready signal: `data-map-state` on the map container (issue #95).
 *
 * - `loading`: the stylesheet is not parsed yet, or no province is drawn yet.
 * - `ready`: the stylesheet is parsed **and** a layer of the `provinces`
 *   source has rendered features. Basemap tiles are not waited for: they come
 *   from OpenFreeMap, which can take minutes (ADR 0001), and our own data is
 *   what the post-deploy check and the canary (#96) are about.
 * - `error`: the area data or the metadata failed to load (the error overlay
 *   shows), or MapLibre reported an error of our own: one of our sources, a file
 *   of our origin, or an error without a source or URL (a style or expression
 *   error). Errors of the basemap providers (their sources, tiles, sprites and
 *   stylesheets) don't count: the checks report those as provider warnings.
 *
 * `tests/monitoring/mapHealth.ts` (checkMapHealth) reads this attribute.
 */

import { BASEMAP_ORIGINS } from '../../../config/basemapGuard';
import { OWN_SOURCE_IDS } from './MapView.constants';

export type MapState = 'loading' | 'ready' | 'error';

/**
 * Every layer drawn from the `provinces` source. Only one fill layer is visible
 * at a time (the active color dimension); `provinces-outline` always is.
 */
export const PROVINCE_LAYER_IDS: readonly string[] = [
  'ruler-fill',
  'culture-fill',
  'religion-fill',
  'religionGeneral-fill',
  'population-fill',
  'province-borders',
  'provinces-outline',
];

/** The part of a MapLibre map the ready check reads. */
export interface RenderedFeatureSource {
  getLayer: (id: string) => unknown;
  queryRenderedFeatures: (options: { layers: string[] }) => readonly unknown[];
}

/**
 * True when at least one province layer has drawn a feature in the current
 * view. Only layers present in the style are queried: MapLibre reports an
 * error event for a query naming a layer it doesn't have.
 */
export function hasRenderedProvinces(map: RenderedFeatureSource): boolean {
  const layers = PROVINCE_LAYER_IDS.filter((id) => map.getLayer(id) !== undefined);
  if (layers.length === 0) return false;
  try {
    return map.queryRenderedFeatures({ layers }).length > 0;
  } catch {
    // The style is being replaced (basemap swap): not ready yet.
    return false;
  }
}

/** A MapLibre `error` event, as far as the classification reads it. */
export interface MapErrorLike {
  // react-map-gl reports constructor failures with target: null, even though
  // the normal MapLibre event type only models an existing map.
  target?: unknown;
  sourceId?: string | undefined;
  error?: unknown;
}

const URL_PATTERN = /https?:\/\/[^\s"'<>)]+/g;

function originOf(url: string): string | null {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

/**
 * True for an error the app is responsible for, false for one of a basemap
 * provider. See the module comment for the rule.
 */
export function isOwnMapError(
  event: MapErrorLike,
  ownOrigin: string,
  providerOrigins: readonly string[] = BASEMAP_ORIGINS,
  ownSourceIds: ReadonlySet<string> = OWN_SOURCE_IDS
): boolean {
  // Tile and source errors name their source: ours or the basemap's.
  if (event.sourceId !== undefined) return ownSourceIds.has(event.sourceId);

  const error = event.error as { url?: unknown; message?: unknown } | undefined;
  const urls: string[] = [];
  // MapLibre's AJAXError (sprites, glyphs, stylesheets) carries the URL.
  if (typeof error?.url === 'string') urls.push(error.url);
  if (typeof error?.message === 'string') urls.push(...(error.message.match(URL_PATTERN) ?? []));

  const origins = urls.map(originOf);
  if (origins.some((origin) => origin !== null && providerOrigins.includes(origin))) return false;
  if (origins.some((origin) => origin === ownOrigin)) return true;
  // Another site's URL: not ours. No URL at all: a style or expression error.
  return urls.length === 0;
}

export interface MapStateInputs {
  /** The stylesheet is parsed. The first province render can still be pending. */
  styleLoaded: boolean;
  /** A province layer has rendered features. */
  provincesRendered: boolean;
  /** The area data or the metadata failed to load. */
  dataError: boolean;
  /** MapLibre reported an error of our own. */
  ownMapError: boolean;
}

export function deriveMapState(inputs: MapStateInputs): MapState {
  if (inputs.dataError || inputs.ownMapError) return 'error';
  if (inputs.styleLoaded && inputs.provincesRendered) return 'ready';
  return 'loading';
}
