/**
 * URL State Utilities
 *
 * Utility functions for parsing and updating URL state parameters.
 * The app uses HashRouter, so URL parameters are in the hash portion.
 *
 * Requirements: 9.1, 9.2, 9.3, 9.5
 */

import { replaceUrl } from './historyUrl';

/**
 * URL state interface representing the parameters stored in the URL.
 */
export interface URLState {
  /** Current year being displayed */
  year?: number;
  /** Type of content in the right drawer */
  type?: 'area' | 'marker';
  /** Value/ID of the selected entity */
  value?: string;
  /** Marker limit setting */
  limit?: number;
  /** Map position as "lat,lng,zoom" */
  pos?: string;
  /** Active area color dimension (ruler|culture|religion|religionGeneral|population) */
  color?: string;
  /** Comma-separated list of enabled epic filter keys (war,empire,religion,culture,person,other) */
  epics?: string;
  /** Comma-separated list of marker filter keys that are OFF (opt-out, keeps URL short) */
  markersOff?: string;
  /**
   * The ruler whose story a shared link opens (issue #116): the province
   * drawer of `value` keeps this ruler, also when the province had another one
   * that year. It stays in the URL while the drawer shows that story (a reload
   * or a copy of the address opens it again) and goes when the drawer closes
   * or shows something else (see syncStoryParam in drawerDeepLink.ts).
   */
  story?: string;
}

/**
 * The query parameters this app keeps its state in, and the ones the legacy app
 * used. With a hash route they belong behind the hash (`/#/?year=1000`).
 *
 * Anything else in front of the hash belongs to whoever wrote the link:
 * campaign tags (`utm_source`), click IDs (`gclid`, `fbclid`). Google Analytics
 * reads those from the query string, so the app leaves them where they are.
 */
/** The longest `story` value read from a URL (dataset ids are far shorter). */
const MAX_STORY_PARAM_LENGTH = 200;

/**
 * Whether `value` can be the `story` of a link: parseURLState reads only such
 * a value, so the story's share button and the drawer write only such one.
 */
export function isValidStoryParam(value: string): boolean {
  return value !== '' && value.length <= MAX_STORY_PARAM_LENGTH;
}

const APP_PARAMS: ReadonlySet<string> = new Set([
  // This app (see URLState)
  'year',
  'type',
  'value',
  'limit',
  'pos',
  'color',
  'epics',
  'markersOff',
  'story',
  // The legacy app only (see legacyUrl.ts)
  'position',
  'fill',
  'label',
  'markers',
  'locale',
  'wiki',
]);

/** Whether a query parameter belongs to this app or to the legacy app. */
export function isAppParam(name: string): boolean {
  return APP_PARAMS.has(name);
}

/**
 * The query string in front of the hash without the app's own parameters:
 * `?utm_source=mail&year=1000` → `?utm_source=mail`, `?year=1000` → ''.
 *
 * The functions that write the hash keep this part of the URL. They drop the
 * app's parameters from it, because a `year` left in front of the hash would be
 * read before the one behind it.
 */
export function getForeignSearch(search: string = window.location.search): string {
  const params = new URLSearchParams(search);
  const appKeys = [...new Set(params.keys())].filter(isAppParam);

  if (appKeys.length === 0) {
    // Returned as it is, so that a click ID keeps its exact encoding
    return params.toString() === '' ? '' : search;
  }

  for (const key of appKeys) {
    params.delete(key);
  }
  const query = params.toString();
  return query ? `?${query}` : '';
}

/**
 * Parses the current URL hash to extract state parameters.
 *
 * The app uses HashRouter, so the URL format is:
 * - `/#/?year=1000&type=area&value=Athens`
 *
 * Requirement 9.4: THE application SHALL restore drawer state from URL on page load.
 *
 * @returns The parsed URL state
 *
 * @example
 * // URL: /#/?year=1000&type=area&value=Athens
 * parseURLState() // { year: 1000, type: 'area', value: 'Athens' }
 */
export function parseURLState(): URLState {
  const params = currentQueryParams();
  if (!params) return {};

  const state: URLState = {};

  // Parse year
  const yearParam = params.get('year');
  if (yearParam !== null) {
    const year = parseInt(yearParam, 10);
    if (!isNaN(year)) {
      state.year = year;
    }
  }

  // Parse type
  const typeParam = params.get('type');
  if (typeParam === 'area' || typeParam === 'marker') {
    state.type = typeParam;
  }

  // Parse value
  const valueParam = params.get('value');
  if (valueParam !== null && valueParam !== '') {
    state.value = valueParam;
  }

  // Parse limit
  const limitParam = params.get('limit');
  if (limitParam !== null) {
    const limit = parseInt(limitParam, 10);
    if (!isNaN(limit) && limit >= 0) {
      state.limit = limit;
    }
  }

  // Parse pos (lat,lng,zoom)
  const posParam = params.get('pos');
  if (posParam !== null && posParam !== '') {
    state.pos = posParam;
  }

  // Parse color dimension
  const colorParam = params.get('color');
  if (colorParam !== null && colorParam !== '') {
    state.color = colorParam;
  }

  // Parse epics (enabled filter keys, comma-separated)
  const epicsParam = params.get('epics');
  if (epicsParam !== null) {
    state.epics = epicsParam;
  }

  // Parse markersOff (disabled marker filter keys, comma-separated)
  const markersOffParam = params.get('markersOff');
  if (markersOffParam !== null) {
    state.markersOff = markersOffParam;
  }

  // Parse story (a ruler id; checked against the metadata where it is used)
  const storyParam = params.get('story');
  if (storyParam !== null && isValidStoryParam(storyParam)) {
    state.story = storyParam;
  }

  return state;
}

/**
 * The query params of the current URL: HashRouter's (`/#/?year=1000`), else
 * those of `window.location.search`; null without any. This mirrors
 * getQueryStringParameter in mapUtils.ts, which writes into whichever shape
 * the current URL uses.
 */
function currentQueryParams(): URLSearchParams | null {
  const hash = window.location.hash;
  const hashQueryIndex = hash.indexOf('?');
  if (hashQueryIndex !== -1) return new URLSearchParams(hash.slice(hashQueryIndex + 1));
  const search = window.location.search;
  if (!search) return null;
  return new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
}

/**
 * The value of `key` in the URL as it is, also one parseURLState leaves out
 * (an empty or overlong `story`); null if the URL has no such parameter.
 */
export function getRawURLParam(key: keyof URLState): string | null {
  return currentQueryParams()?.get(key) ?? null;
}

/**
 * The URL parts (`search`, `hash`) of the current URL with `mutate` applied to
 * its query params, in the shape the URL has (see replaceQueryParams).
 */
function mutatedQueryParts(mutate: (params: URLSearchParams) => void): {
  search: string;
  hash?: string;
} {
  const { hash, search } = window.location;

  if (hash.startsWith('#/')) {
    const queryIndex = hash.indexOf('?');
    const path = queryIndex === -1 ? hash : hash.slice(0, queryIndex);
    const params = new URLSearchParams(queryIndex === -1 ? '' : hash.slice(queryIndex + 1));
    mutate(params);
    const query = params.toString();
    return { search: getForeignSearch(search), hash: query ? `${path}?${query}` : path };
  }

  const params = new URLSearchParams(search);
  mutate(params);
  const query = params.toString();
  return { search: query ? `?${query}` : '' };
}

/**
 * Applies `mutate` to the current query params and writes the URL back with
 * `replaceState`.
 *
 * Handles both URL shapes the app can be in, like `updateQueryStringParameter`
 * in mapUtils.ts (which writes `year` and `pos`): HashRouter's `/#/?year=1000`,
 * and plain `/?year=1000` on a visit to `chronas.org/` with no hash. Writing
 * the hash in the second case would replace the query string and drop `year`
 * and `pos` from a shared link.
 *
 * In the first case, parameters of others in front of the hash (`utm_source`,
 * `gclid`) stay where they are, see `getForeignSearch`.
 */
function replaceQueryParams(mutate: (params: URLSearchParams) => void): void {
  replaceUrl(mutatedQueryParts(mutate));
}

/** Sets each of `values` in `params`; an `undefined` value removes its parameter. */
function setParams(
  params: URLSearchParams,
  values: { [K in keyof URLState]?: URLState[K] | undefined }
): void {
  Object.entries<string | number | undefined>(values).forEach(([key, value]) => {
    if (value !== undefined) {
      params.set(key, String(value));
    } else {
      params.delete(key);
    }
  });
}

/**
 * Updates the URL with new state parameters.
 *
 * Uses `replaceState` to avoid polluting browser history.
 *
 * Requirement 9.5: THE URL update SHALL use replaceState to avoid history pollution.
 *
 * @param params - Partial URL state to update. Pass `undefined` or `null` to remove a parameter.
 *
 * @example
 * // Current URL: /#/?year=1000
 * updateURLState({ type: 'area', value: 'Athens' })
 * // New URL: /#/?year=1000&type=area&value=Athens
 *
 * @example
 * // Current URL: /#/?year=1000&type=area&value=Athens
 * updateURLState({ type: undefined, value: undefined })
 * // New URL: /#/?year=1000
 */
export function updateURLState(params: Partial<URLState>): void {
  replaceQueryParams((searchParams) => {
    setParams(searchParams, params);
  });
}

/**
 * Clears specific parameters from the URL.
 *
 * Convenience function for removing drawer-related params when closing.
 *
 * @param keys - Array of parameter keys to remove
 *
 * @example
 * // Current URL: /#/?year=1000&type=area&value=Athens
 * clearURLParams(['type', 'value'])
 * // New URL: /#/?year=1000
 */
export function clearURLParams(keys: (keyof URLState)[]): void {
  replaceQueryParams((searchParams) => {
    keys.forEach((key) => {
      searchParams.delete(key);
    });
  });
}

/**
 * Checks if the URL has drawer content parameters.
 *
 * @returns True if both type and value are present in the URL
 */
export function hasDrawerParams(): boolean {
  const state = parseURLState();
  return state.type !== undefined && state.value !== undefined;
}

/**
 * Returns the current full shareable URL (includes hash + all state params).
 *
 * `overrides` replace parameters of the current URL in the returned link only,
 * not in the address bar: the story's share button passes the year the app
 * shows, which the map writes into the URL only after a pause (MapView), and
 * the ruler of the story (`story`). An `undefined` override leaves that
 * parameter out of the link.
 */
export function getShareableURL(overrides?: {
  [K in keyof URLState]?: URLState[K] | undefined;
}): string {
  if (typeof window === 'undefined') {
    return '';
  }
  if (!overrides) return window.location.href;
  try {
    const url = new URL(window.location.href);
    const parts = mutatedQueryParts((params) => {
      setParams(params, overrides);
    });
    url.search = parts.search;
    if (parts.hash !== undefined) url.hash = parts.hash;
    return url.href;
  } catch {
    return window.location.href;
  }
}

/** Only the map is routed. Leave query bytes (including story IDs) untouched. */
export function mapHash(hash: string): string {
  const query = hash.indexOf('?');
  const route = query < 0 ? hash : hash.slice(0, query);
  if (!route || route === '#/' || route === '#') return hash;
  return '#/' + (query < 0 ? '' : hash.slice(query));
}
