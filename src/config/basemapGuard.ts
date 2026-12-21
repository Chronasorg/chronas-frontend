/**
 * Checks for the basemap content the tile providers send at runtime.
 *
 * Three requests of the map return JSON from a provider: the `light`
 * stylesheet (OpenFreeMap's `positron`), the TileJSON of a vector source
 * (`https://tiles.openfreemap.org/planet`, used by `topographic` and `light`)
 * and the sprite JSON (names and positions of the basemap icons). MapLibre
 * takes the stylesheet and the TileJSON as they come: their attribution goes
 * into the page as HTML, their numbers (zoom levels, tile size, how many
 * sources and layers) decide how much work the map does, and their URLs where
 * the browser connects. MapView's `transformRequest` sends these two requests
 * through the two protocols registered here (see guardBasemapRequest), which
 * fetch the JSON themselves and hand MapLibre only what passes these checks:
 *
 * - URLs (sources, tiles, sprites, glyphs) only on the basemap hosts the
 *   Content-Security-Policy allows: BASEMAP_ORIGINS, the same list as
 *   `connect-src` in `infra/edge/security-headers-config.mjs`; the stylesheet
 *   and the TileJSON must come from these hosts after any redirect, too;
 * - attribution reduced to text and links to the credited projects
 *   (sanitizeAttribution): the credits read and link as before;
 * - zoom levels within 0-24, tile sizes within 128-1024, transitions of at
 *   most 5 s, at most 32 sources, 8 tile URLs per source and 1000 layers;
 * - no id or property named like an Object.prototype member (`__proto__`,
 *   `constructor`): MapLibre keeps sources, layers and images in objects
 *   keyed by id.
 *
 * The sprite JSON is used as served; only its URL is restricted: a provider
 * stylesheet must name it on the basemap hosts, like its other URLs, and our
 * own stylesheets name it there too.
 *
 * A stylesheet that fails a check is replaced with FALLBACK_STYLE (what the
 * `none` basemap shows: a plain background under Chronas's own layers). A
 * TileJSON that fails is not loaded: its source stays empty and the rest of
 * the map works. The stylesheets in `public/styles/` are ours and come from
 * our own origin, so they load unchanged; the provider URLs they name (the
 * TileJSON of `topographic`) are checked like any other.
 *
 * For the content the providers send today these checks change nothing.
 */

import type { AddProtocolAction, GetResourceResponse, RequestParameters } from 'maplibre-gl';
import { OWN_SOURCE_IDS, PROVINCE_LAYERS } from '../components/map/MapView/MapView.constants';
import { escapeHtml } from '../utils/escapeHtml';

/** Hosts the map may load basemap content from (CSP `connect-src`, see above). */
export const BASEMAP_ORIGINS: readonly string[] = [
  'https://tiles.openfreemap.org',
  'https://tiles.maps.eox.at',
];

/** Sites an attribution may link to (and their subdomains): the credited projects. */
export const CREDIT_LINK_HOSTS: readonly string[] = [
  'openfreemap.org',
  'openmaptiles.org',
  'openstreetmap.org',
  'naturalearthdata.com',
  's2maps.eu',
  'eox.at',
  'creativecommons.org',
];

/** Protocol of the provider stylesheet requests (see guardBasemapRequest). */
export const STYLE_PROTOCOL = 'chronas-style';
/** Protocol of the provider TileJSON requests (see guardBasemapRequest). */
export const TILEJSON_PROTOCOL = 'chronas-tilejson';

export const BASEMAP_LIMITS = {
  maxZoom: 24,
  minTileSize: 128,
  maxTileSize: 1024,
  maxSources: 32,
  maxTileUrls: 8,
  maxLayers: 1000,
  maxTransitionMs: 5000,
  maxAttributionLength: 2000,
  maxStyleBytes: 1_000_000,
  maxTileJSONBytes: 256_000,
} as const;

/**
 * The stylesheet a provider stylesheet that fails the checks is replaced with:
 * `public/styles/empty.json` without its notes. It keeps the globe and the
 * glyphs Chronas's own labels need.
 */
export const FALLBACK_STYLE = {
  version: 8,
  name: 'Empty',
  glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
  projection: { type: 'globe' },
  sources: {},
  layers: [{ id: 'background', type: 'background', paint: { 'background-color': '#f8f4f0' } }],
} as const;

/** A fresh copy of FALLBACK_STYLE: MapLibre keeps the objects it is given. */
export function createFallbackStyle(): Record<string, unknown> {
  return structuredClone(FALLBACK_STYLE);
}

type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isShortString(value: unknown, maxLength = 256): value is string {
  return typeof value === 'string' && value !== '' && value.length <= maxLength;
}

/** Own entries of a parsed JSON object (`__proto__` is an ordinary key there). */
function ownEntries(record: JsonRecord): [string, unknown][] {
  return Object.keys(record).map((key) => [key, record[key]]);
}

/**
 * Whether `key` names an Object.prototype member (`__proto__`, `constructor`,
 * `toString`, …). In an object keyed by ids or property names, such a key
 * reads or sets that member instead of an entry.
 */
function isPrototypeKey(key: string): boolean {
  return key in Object.prototype;
}

/** An id of a source, layer, source layer or sprite: a short string not named like a prototype member. */
function isId(value: unknown, maxLength = 256): value is string {
  return isShortString(value, maxLength) && !isPrototypeKey(value);
}

/** An object none of whose own keys is named like a prototype member. */
function isPlainRecord(value: unknown): value is JsonRecord {
  return isRecord(value) && !Object.keys(value).some(isPrototypeKey);
}

// ---------------------------------------------------------------------------
// URLs
// ---------------------------------------------------------------------------

/** Whether `url` is an https URL on one of BASEMAP_ORIGINS. Template URLs (`{z}`) count. */
export function isBasemapUrl(url: unknown): url is string {
  if (typeof url !== 'string' || url.length > 2048 || /\s/.test(url)) return false;
  try {
    const parsed = new URL(url);
    return (
      parsed.username === '' && parsed.password === '' && BASEMAP_ORIGINS.includes(parsed.origin)
    );
  } catch {
    return false;
  }
}

/** Whether `href` is a plain https link to one of CREDIT_LINK_HOSTS. */
function isCreditLink(href: string): boolean {
  if (href.length > 512 || !/^https:\/\/\S+$/i.test(href)) return false;
  try {
    const url = new URL(href);
    if (
      url.protocol !== 'https:' ||
      url.username !== '' ||
      url.password !== '' ||
      url.port !== ''
    ) {
      return false;
    }
    const host = url.hostname.toLowerCase();
    return CREDIT_LINK_HOSTS.some((credit) => host === credit || host.endsWith(`.${credit}`));
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Attribution
// ---------------------------------------------------------------------------

/** Elements whose text (and credit links) an attribution keeps; the element itself goes. */
const TEXT_ELEMENTS = new Set([
  'abbr',
  'b',
  'bdi',
  'bdo',
  'cite',
  'code',
  'del',
  'div',
  'em',
  'i',
  'ins',
  'kbd',
  'li',
  'mark',
  'ol',
  'p',
  'q',
  's',
  'samp',
  'small',
  'span',
  'strong',
  'sub',
  'sup',
  'time',
  'u',
  'ul',
]);

const SAFE_REL =
  /^(?:noopener|noreferrer|nofollow|license|external)(?: (?:noopener|noreferrer|nofollow|license|external))*$/;

const HTML_NAMESPACE = 'http://www.w3.org/1999/xhtml';

function serializeLink(link: Element): string {
  const text = serializeCredits(link, false);
  const href = link.getAttribute('href');
  if (href === null || !isCreditLink(href)) return text;
  let attributes = ` href="${escapeHtml(href)}"`;
  if (link.getAttribute('target') === '_blank') attributes += ' target="_blank"';
  const rel = link.getAttribute('rel');
  if (rel !== null && SAFE_REL.test(rel)) attributes += ` rel="${rel}"`;
  return `<a${attributes}>${text}</a>`;
}

/**
 * The credits in `parent` as HTML: its text, escaped, and its links
 * (serializeLink). With `links` false, for the text of a link, a link inside
 * gives its text only.
 */
function serializeCredits(parent: Node, links = true): string {
  let html = '';
  for (const node of Array.from(parent.childNodes)) {
    if (node.nodeType === Node.TEXT_NODE) {
      html += escapeHtml(node.textContent);
    } else if (node instanceof Element && node.namespaceURI === HTML_NAMESPACE) {
      const tag = node.localName;
      if (tag === 'a' && links) html += serializeLink(node);
      else if (tag === 'a' || TEXT_ELEMENTS.has(tag)) html += serializeCredits(node, links);
      // Anything else (images, media, forms, scripts, styles) is dropped with its content
    }
  }
  return html;
}

/**
 * An attribution as text plus links to the credited projects (CREDIT_LINK_HOSTS),
 * with `target="_blank"` and `rel` kept where the provider set them. Other
 * links become their text; other markup, classes and images are dropped.
 * '' for anything that is not a string of at most 2000 characters.
 */
export function sanitizeAttribution(html: unknown): string {
  if (typeof html !== 'string' || html.length > BASEMAP_LIMITS.maxAttributionLength) return '';
  const doc = new DOMParser().parseFromString(html, 'text/html');
  return serializeCredits(doc.body);
}

// ---------------------------------------------------------------------------
// TileJSON and sources
// ---------------------------------------------------------------------------

function isZoom(value: unknown): value is number {
  return isFiniteNumber(value) && value >= 0 && value <= BASEMAP_LIMITS.maxZoom;
}

function isBounds(value: unknown): value is [number, number, number, number] {
  if (!Array.isArray(value) || value.length !== 4 || !value.every(isFiniteNumber)) return false;
  const [west, south, east, north] = value as [number, number, number, number];
  return west >= -180 && east <= 180 && west < east && south >= -90 && north <= 90 && south < north;
}

function sanitizeTileUrls(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > BASEMAP_LIMITS.maxTileUrls) {
    return null;
  }
  return value.every(isBasemapUrl) ? [...value] : null;
}

const ENCODINGS = new Set(['mvt', 'mlt', 'terrarium', 'mapbox', 'custom']);

/**
 * The tile fields of a TileJSON or a source (zoom range, bounds, scheme, tile
 * size, encoding, attribution), or null if one of them is out of range.
 */
function sanitizeTileFields(source: JsonRecord): JsonRecord | null {
  const result: JsonRecord = {};
  const { minzoom, maxzoom, bounds, scheme, tileSize, encoding, attribution } = source;

  if (minzoom !== undefined) {
    if (!isZoom(minzoom)) return null;
    result['minzoom'] = minzoom;
  }
  if (maxzoom !== undefined) {
    if (!isZoom(maxzoom) || (isFiniteNumber(minzoom) && minzoom > maxzoom)) return null;
    result['maxzoom'] = maxzoom;
  }
  if (bounds !== undefined) {
    if (!isBounds(bounds)) return null;
    result['bounds'] = [...bounds];
  }
  if (scheme !== undefined) {
    if (scheme !== 'xyz' && scheme !== 'tms') return null;
    result['scheme'] = scheme;
  }
  if (tileSize !== undefined) {
    if (
      !isFiniteNumber(tileSize) ||
      tileSize < BASEMAP_LIMITS.minTileSize ||
      tileSize > BASEMAP_LIMITS.maxTileSize
    ) {
      return null;
    }
    result['tileSize'] = tileSize;
  }
  if (encoding !== undefined) {
    if (typeof encoding !== 'string' || !ENCODINGS.has(encoding)) return null;
    result['encoding'] = encoding;
  }
  const credits = sanitizeAttribution(attribution);
  if (credits !== '') result['attribution'] = credits;
  return result;
}

/**
 * A provider TileJSON with only what MapLibre reads from it (tiles, zoom
 * range, bounds, scheme, tile size, encoding, attribution, vector layer ids),
 * or null if it fails a check: no tiles, tiles off the basemap hosts, numbers
 * out of range.
 */
export function sanitizeTileJSON(value: unknown): JsonRecord | null {
  if (!isRecord(value)) return null;
  const tiles = sanitizeTileUrls(value['tiles']);
  const fields = sanitizeTileFields(value);
  if (!tiles || !fields) return null;

  const result: JsonRecord = { tiles, ...fields };
  if (isShortString(value['tilejson'], 16)) result['tilejson'] = value['tilejson'];
  const vectorLayers = value['vector_layers'];
  if (Array.isArray(vectorLayers)) {
    if (vectorLayers.length > BASEMAP_LIMITS.maxLayers) return null;
    result['vector_layers'] = vectorLayers
      .filter(isRecord)
      .map((layer) => layer['id'])
      .filter((id) => isId(id))
      .map((id) => ({ id }));
  }
  return result;
}

const SOURCE_TYPES = new Set(['vector', 'raster', 'raster-dem']);
const DEM_FACTORS = ['redFactor', 'greenFactor', 'blueFactor', 'baseShift'] as const;

function sanitizeSource(value: unknown): JsonRecord | null {
  if (!isRecord(value) || typeof value['type'] !== 'string' || !SOURCE_TYPES.has(value['type'])) {
    return null;
  }
  const fields = sanitizeTileFields(value);
  if (!fields) return null;
  const result: JsonRecord = { type: value['type'], ...fields };

  const { url, tiles, promoteId, volatile } = value;
  if (url === undefined && tiles === undefined) return null;
  if (url !== undefined) {
    if (!isBasemapUrl(url)) return null;
    result['url'] = url;
  }
  if (tiles !== undefined) {
    const checked = sanitizeTileUrls(tiles);
    if (!checked) return null;
    result['tiles'] = checked;
  }
  if (typeof promoteId === 'string') {
    result['promoteId'] = promoteId;
  } else if (
    isPlainRecord(promoteId) &&
    Object.values(promoteId).every((v) => typeof v === 'string')
  ) {
    result['promoteId'] = { ...promoteId };
  }
  if (typeof volatile === 'boolean') result['volatile'] = volatile;
  for (const factor of DEM_FACTORS) {
    if (isFiniteNumber(value[factor])) result[factor] = value[factor];
  }
  return result;
}

// ---------------------------------------------------------------------------
// Stylesheet
// ---------------------------------------------------------------------------

export const interactiveSources = new Map<string, string>([
  ...PROVINCE_LAYERS.map(({ id }): [string, string] => [id, 'provinces']),
  ['markers-layer', 'markers'],
  ['clusters', 'markers'],
  ['area-labels-layer', 'area-label-lines'],
  ['area-labels-points', 'area-labels'],
]);

const reservedLayers = new Set([
  ...interactiveSources.keys(),
  'province-borders', 'provinces-outline', 'area-hover-highlight',
  'cluster-count', 'markers-label', 'historical-cities-dot',
  'historical-cities-capital-label', 'historical-cities-label', 'entity-outline-layer',
]);

const LAYER_TYPES = new Set([
  'background',
  'fill',
  'line',
  'symbol',
  'raster',
  'fill-extrusion',
  'circle',
  'heatmap',
  'hillshade',
]);

/** A transition of at most BASEMAP_LIMITS.maxTransitionMs, or undefined. */
function sanitizeTransition(value: unknown): JsonRecord | undefined {
  if (!isRecord(value)) return undefined;
  const result: JsonRecord = {};
  for (const key of ['duration', 'delay'] as const) {
    const ms = value[key];
    if (isFiniteNumber(ms)) result[key] = Math.min(Math.max(ms, 0), BASEMAP_LIMITS.maxTransitionMs);
  }
  return result;
}

/**
 * Paint properties, with their `*-transition` values bounded like the style's
 * own; null if a property is named like a prototype member.
 */
function sanitizePaint(paint: JsonRecord): JsonRecord | null {
  const result: JsonRecord = {};
  for (const [key, value] of ownEntries(paint)) {
    if (isPrototypeKey(key)) return null;
    if (key.endsWith('-transition')) {
      const transition = sanitizeTransition(value);
      if (transition) result[key] = transition;
    } else {
      result[key] = value;
    }
  }
  return result;
}

function sanitizeLayer(value: unknown, sourceIds: ReadonlySet<string>): JsonRecord | null {
  if (!isRecord(value)) return null;
  const { id, type, source, minzoom, maxzoom, filter, layout, paint } = value;
  const sourceLayer = value['source-layer'];
  if (!isId(id) || reservedLayers.has(id) || typeof type !== 'string' || !LAYER_TYPES.has(type)) return null;

  const layer: JsonRecord = { id, type };
  if (type !== 'background') {
    if (typeof source !== 'string' || !sourceIds.has(source)) return null;
    layer['source'] = source;
  }
  if (sourceLayer !== undefined) {
    if (!isId(sourceLayer)) return null;
    layer['source-layer'] = sourceLayer;
  }
  if (minzoom !== undefined) {
    if (!isZoom(minzoom)) return null;
    layer['minzoom'] = minzoom;
  }
  if (maxzoom !== undefined) {
    if (!isZoom(maxzoom)) return null;
    layer['maxzoom'] = maxzoom;
  }
  if (filter !== undefined) {
    if (!Array.isArray(filter) && typeof filter !== 'boolean') return null;
    layer['filter'] = filter;
  }
  if (layout !== undefined) {
    if (!isPlainRecord(layout)) return null;
    layer['layout'] = layout;
  }
  if (paint !== undefined) {
    const cleanPaint = isRecord(paint) ? sanitizePaint(paint) : null;
    if (!cleanPaint) return null;
    layer['paint'] = cleanPaint;
  }
  return layer;
}

function sanitizeSprite(value: unknown): unknown {
  if (isBasemapUrl(value)) return value;
  if (!Array.isArray(value) || value.length === 0 || value.length > BASEMAP_LIMITS.maxTileUrls) {
    return null;
  }
  const sprites = value.map((entry) =>
    isRecord(entry) && isId(entry['id']) && isBasemapUrl(entry['url'])
      ? { id: entry['id'], url: entry['url'] }
      : null
  );
  return sprites.every((entry) => entry !== null) ? sprites : null;
}

function isLngLat(value: unknown): boolean {
  if (!Array.isArray(value) || value.length !== 2 || !value.every(isFiniteNumber)) return false;
  const [lng, lat] = value as [number, number];
  return lng >= -180 && lng <= 180 && lat >= -90 && lat <= 90;
}

/**
 * A provider stylesheet with only what passes the checks above, or null if it
 * fails one: version 8, sources of type vector, raster or raster-dem on the
 * basemap hosts, sprite and glyphs there too, layers of the known types on
 * those sources, zoom levels within 0-24, counts within BASEMAP_LIMITS, ids
 * and layer properties not named like Object.prototype members.
 * Out-of-range camera and transition values are dropped or bounded, as are a
 * light, sky or projection with such a property; terrain, font faces and
 * metadata are dropped.
 */
export function sanitizeStyle(value: unknown): JsonRecord | null {
  if (!isRecord(value) || value['version'] !== 8) return null;

  const sources = value['sources'];
  if (!isRecord(sources)) return null;
  const sourceEntries = ownEntries(sources);
  if (sourceEntries.length > BASEMAP_LIMITS.maxSources) return null;
  const cleanSources: JsonRecord = {};
  for (const [id, source] of sourceEntries) {
    const clean = sanitizeSource(source);
    if (!isId(id, 128) || OWN_SOURCE_IDS.has(id) || !clean) return null;
    cleanSources[id] = clean;
  }

  const layers = value['layers'];
  if (!Array.isArray(layers) || layers.length > BASEMAP_LIMITS.maxLayers) return null;
  const sourceIds = new Set(Object.keys(cleanSources));
  const layerIds = new Set<string>();
  const cleanLayers: JsonRecord[] = [];
  for (const layer of layers as unknown[]) {
    const clean = sanitizeLayer(layer, sourceIds);
    if (!clean || layerIds.has(clean['id'] as string)) return null;
    layerIds.add(clean['id'] as string);
    cleanLayers.push(clean);
  }

  const style: JsonRecord = { version: 8, sources: cleanSources, layers: cleanLayers };

  const { name, sprite, glyphs, center, zoom, bearing, pitch, transition, light, sky, projection } =
    value;
  if (sprite !== undefined) {
    const cleanSprite = sanitizeSprite(sprite);
    if (cleanSprite === null) return null;
    style['sprite'] = cleanSprite;
  }
  if (glyphs !== undefined) {
    if (!isBasemapUrl(glyphs) || !glyphs.includes('{fontstack}') || !glyphs.includes('{range}')) {
      return null;
    }
    style['glyphs'] = glyphs;
  }
  if (isShortString(name)) style['name'] = name;
  if (isLngLat(center)) style['center'] = center;
  if (isZoom(zoom)) style['zoom'] = zoom;
  if (isFiniteNumber(bearing) && Math.abs(bearing) <= 360) style['bearing'] = bearing;
  if (isFiniteNumber(pitch) && pitch >= 0 && pitch <= 85) style['pitch'] = pitch;
  const cleanTransition = sanitizeTransition(transition);
  if (cleanTransition) style['transition'] = cleanTransition;
  if (isPlainRecord(light)) style['light'] = light;
  if (isPlainRecord(sky)) style['sky'] = sky;
  if (isPlainRecord(projection)) style['projection'] = projection;
  return style;
}

// ---------------------------------------------------------------------------
// Requests
// ---------------------------------------------------------------------------

/**
 * For MapView's `transformRequest`: the URL a provider stylesheet or TileJSON
 * request is sent to instead (`chronas-style://…`, `chronas-tilejson://…`), or
 * null to leave the request as it is. Requests to our own origin (the
 * stylesheets in `public/styles/`) and of other resource types (tiles,
 * sprites, glyphs) are left alone. Other `Source` requests to another origin
 * go to the TileJSON protocol as well and are not loaded: a GeoJSON source
 * whose data is a URL fails the TileJSON check. A provider stylesheet with
 * such a source fails the checks (sanitizeStyle allows vector, raster and
 * raster-dem sources), and Chronas's own GeoJSON sources have their data
 * inline.
 */
export function guardBasemapRequest(url: string, resourceType: string | undefined): string | null {
  if (resourceType !== 'Style' && resourceType !== 'Source') return null;
  let parsed: URL;
  try {
    parsed = new URL(url, window.location.href);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
  if (parsed.origin === window.location.origin) return null;
  const protocol = resourceType === 'Style' ? STYLE_PROTOCOL : TILEJSON_PROTOCOL;
  return `${protocol}://${encodeURIComponent(parsed.href)}`;
}

/** The provider URL of a guarded request, or null if `url` is not one of `protocol`. */
function providerUrl(url: string, protocol: string): string | null {
  const prefix = `${protocol}://`;
  if (!url.startsWith(prefix)) return null;
  try {
    return decodeURIComponent(url.slice(prefix.length));
  } catch {
    return null;
  }
}

/** The body as text, or null if it is longer than `maxBytes`. */
async function readText(response: Response, maxBytes: number): Promise<string | null> {
  const declared = Number(response.headers.get('Content-Length'));
  if (Number.isFinite(declared) && declared > maxBytes) {
    await response.body?.cancel();
    return null;
  }
  if (!response.body) {
    const text = await response.text();
    return text.length > maxBytes ? null : text;
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

/**
 * The JSON at `url`, or undefined if it comes from a host off BASEMAP_ORIGINS
 * (fetch follows redirects), the body is too large or not JSON. A failed
 * request throws, as MapLibre's own request would.
 */
async function fetchJson(url: string, signal: AbortSignal, maxBytes: number): Promise<unknown> {
  const response = await fetch(url, { signal, headers: { Accept: 'application/json' } });
  // `response.url` is the address after any redirect ('' if the response has none)
  if (response.url !== '' && !isBasemapUrl(response.url)) {
    await response.body?.cancel();
    return undefined;
  }
  if (!response.ok) {
    throw new Error(`Basemap request failed: ${String(response.status)} ${url}`);
  }
  const text = await readText(response, maxBytes);
  if (text === null) return undefined;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

/** Loads a provider stylesheet; one that fails the checks becomes FALLBACK_STYLE. */
export async function loadGuardedStyle(
  params: RequestParameters,
  abortController: AbortController
): Promise<GetResourceResponse<JsonRecord>> {
  const url = providerUrl(params.url, STYLE_PROTOCOL);
  if (url === null || !isBasemapUrl(url)) {
    console.warn('[Basemap] Stylesheet not on a basemap host; using the fallback style');
    return { data: createFallbackStyle() };
  }
  const style = sanitizeStyle(
    await fetchJson(url, abortController.signal, BASEMAP_LIMITS.maxStyleBytes)
  );
  if (!style) {
    console.warn(`[Basemap] Stylesheet failed the checks; using the fallback style: ${url}`);
    return { data: createFallbackStyle() };
  }
  return { data: style };
}

/** Loads a provider TileJSON; one that fails the checks is not loaded (the request fails). */
export async function loadGuardedTileJSON(
  params: RequestParameters,
  abortController: AbortController
): Promise<GetResourceResponse<JsonRecord>> {
  const url = providerUrl(params.url, TILEJSON_PROTOCOL);
  if (url === null || !isBasemapUrl(url)) {
    throw new Error('[Basemap] TileJSON not on a basemap host; source not loaded');
  }
  const tileJSON = sanitizeTileJSON(
    await fetchJson(url, abortController.signal, BASEMAP_LIMITS.maxTileJSONBytes)
  );
  if (!tileJSON) {
    throw new Error(`[Basemap] TileJSON failed the checks; source not loaded: ${url}`);
  }
  return { data: tileJSON };
}

/**
 * Registers the two protocols with MapLibre (pass its `addProtocol`). Must run
 * before the first map is created; see registerMapWorker.
 */
export function registerBasemapProtocols(
  addProtocol: (customProtocol: string, loadFn: AddProtocolAction) => void
): void {
  addProtocol(STYLE_PROTOCOL, loadGuardedStyle);
  addProtocol(TILEJSON_PROTOCOL, loadGuardedTileJSON);
}
