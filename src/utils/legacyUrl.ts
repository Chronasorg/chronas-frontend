/**
 * Links written by the legacy app (old.chronas.org, retired 2026-12-07).
 *
 * The legacy app kept its state in the query string in front of the hash and
 * named some parameters differently:
 *
 *   /?year=1789&type=area&fill=ruler&value=France&locale=en&position=37,37,2.5#/article
 *
 * This app keeps its state behind the hash (`/#/?year=1789&…`), calls the
 * parameters `pos` and `color`, and has no language parameter. Such links are
 * still on other sites, so they are translated once on startup (issue #83).
 *
 * Only the parameters of the two apps are translated. Others in front of the
 * hash (`utm_source`, `gclid`) stay there: Google Analytics reads them from the
 * query string, and it starts after this translation.
 */

import { getForeignSearch, isAppParam, mapHash } from './urlStateUtils';

/** Legacy parameter name → the name this app reads. The values have the same format. */
const RENAMED_PARAMS: Record<string, string> = {
  position: 'pos',
  fill: 'color',
};

/** Language of the legacy app's UI. i18n.ts reads it; it is not kept in the URL. */
const LOCALE_PARAM = 'locale';

/** The parts of `window.location` a link is translated from. */
export interface UrlParts {
  pathname: string;
  search: string;
  hash: string;
}

/** Splits `#/article?year=1` into the route (`#/article`) and its query parameters. */
function splitHash(hash: string): { route: string; params: URLSearchParams } {
  const queryIndex = hash.indexOf('?');
  return queryIndex === -1
    ? { route: hash, params: new URLSearchParams() }
    : {
        route: hash.slice(0, queryIndex),
        params: new URLSearchParams(hash.slice(queryIndex + 1)),
      };
}

/**
 * Renames the legacy parameters in place and removes `locale`.
 * A parameter that already has its current name wins over the legacy one.
 *
 * @returns true if `params` changed
 */
function renameLegacyParams(params: URLSearchParams): boolean {
  let changed = false;

  for (const [legacyName, name] of Object.entries(RENAMED_PARAMS)) {
    const value = params.get(legacyName);
    if (value === null) continue;
    if (value !== '' && !params.has(name)) {
      params.set(name, value);
    }
    params.delete(legacyName);
    changed = true;
  }

  if (params.has(LOCALE_PARAM)) {
    params.delete(LOCALE_PARAM);
    changed = true;
  }

  return changed;
}

/**
 * Translates a link from the legacy app into the URL this app works with.
 *
 * - `position` becomes `pos`, `fill` becomes `color`, and `locale` is removed
 *   (see `getLegacyLocaleParam`).
 * - With a hash route, the app's parameters in front of the hash move behind
 *   it: the app reads and writes its state there. Parameters of others stay in
 *   front of the hash. The route itself is left to the router.
 * - Without a hash the parameters stay where they are (`/?year=1000`).
 *
 * @returns the new path, query and hash, or null if the URL needs no change
 */
export function translateLegacyUrl({ pathname, search, hash }: UrlParts): string | null {
  const searchParams = new URLSearchParams(search);

  if (hash === '') {
    if (!renameLegacyParams(searchParams)) return null;
    const query = searchParams.toString();
    return `${pathname}${query ? `?${query}` : ''}`;
  }

  const { route, params } = splitHash(hash);
  const appKeys = [...new Set(searchParams.keys())].filter(isAppParam);

  // The initial year is read from the query in front of the hash first
  // (timelineStore), so those parameters win over the ones behind it.
  for (const key of appKeys) {
    params.delete(key);
    for (const value of searchParams.getAll(key)) {
      params.append(key, value);
    }
  }

  const renamed = renameLegacyParams(params);
  if (appKeys.length === 0 && !renamed) return null;

  const query = params.toString();
  return `${pathname}${getForeignSearch(search)}${route}${query ? `?${query}` : ''}`;
}

/**
 * The `locale` parameter of a legacy link, from in front of or behind the hash.
 * The caller decides whether it is a supported language.
 */
export function getLegacyLocaleParam(
  location: Pick<UrlParts, 'search' | 'hash'> = window.location
): string | null {
  return (
    new URLSearchParams(location.search).get(LOCALE_PARAM) ??
    splitHash(location.hash).params.get(LOCALE_PARAM)
  );
}

/**
 * Rewrites the address bar if the page was opened with a legacy link.
 *
 * Call it before the app renders and after the modules that read the URL when
 * they load (i18n.ts reads `locale`, timelineStore reads `year`).
 */
export function migrateLegacyUrl(): void {
  const url = translateLegacyUrl(window.location) ?? window.location.href;
  try {
    // Written as an absolute URL, like replaceUrl in historyUrl.ts. main.tsx has
    // given a path that starts with `//` a single slash before (collapseLeadingSlashes).
    const target = new URL(url, window.location.href);
    target.hash = mapHash(target.hash);
    const absolute = target.href;
    if (absolute === window.location.href) return;
    window.history.replaceState(window.history.state, '', absolute);
  } catch (error) {
    // The app still starts: it reads the year and the language before this runs
    console.warn('[URL] Could not translate the legacy link:', error);
  }
}
