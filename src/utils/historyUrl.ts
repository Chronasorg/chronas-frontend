/**
 * Writes the address bar without a reload or a new history entry.
 */

export interface UrlParts {
  /** New query string (`?year=1000`, or '' for none); unchanged when omitted */
  search?: string;
  /** New fragment (`#/?year=1000`, or '' for none); unchanged when omitted */
  hash?: string;
}

/**
 * Replaces the current URL with one that differs only in `search` and/or `hash`.
 *
 * The URL is built from `window.location.href`, never from the path alone:
 * read as a relative URL, some paths name another origin, which the browser
 * refuses with a SecurityError. Should the browser still refuse (it limits how
 * often a page may call replaceState), the address keeps its previous value
 * and the caller carries on.
 */
export function replaceUrl(parts: UrlParts): void {
  if (typeof window === 'undefined') return;
  try {
    // `href` is absolute in a browser; the base only matters where it is not
    const url = new URL(window.location.href, window.location.origin);
    if (parts.search !== undefined) url.search = parts.search;
    if (parts.hash !== undefined) url.hash = parts.hash;
    window.history.replaceState({}, '', url.href);
  } catch (error) {
    console.warn('[URL] Could not update the address bar:', error);
  }
}
