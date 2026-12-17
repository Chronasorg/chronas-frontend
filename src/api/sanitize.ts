/**
 * Checks for the data the public API returns: area data, metadata, markers.
 *
 * The stores take a response as `unknown` and keep only what has the shape the
 * map and the panels rely on. One record of the wrong type costs that record
 * (or one field of it), not the page: a marker type that is not a string, a
 * province without geometry or a color MapLibre can't parse used to stop the
 * map or the whole app. For the data the API returns today these functions
 * change nothing. Until 2026-12-16 they changed one thing: a marker name the
 * API stored URL-encoded was decoded (see decodeMarkerName).
 *
 * The story of an entity (issue #17) has its own checks at the end: the
 * provinces per year (sanitizeInfluence) and the linked people, events,
 * pictures and videos (sanitizeLinkedItems).
 *
 * Dictionaries keyed by API values are built without a prototype (see
 * createDictionary), so `__proto__` or `constructor` are ordinary keys.
 */

import type { Feature, FeatureCollection, MultiPolygon, Polygon } from 'geojson';
import type {
  InfluencePoint,
  LinkedItem,
  LinkedItemKind,
  LinkedPicture,
  LinkedPictureKind,
  LinkedRecordBase,
  LinkedStoryItems,
  LinkedVideo,
  LocalizedNames,
  MapAreaData,
  Marker,
  MetadataEntry,
  ProvinceData,
} from './types';
import { createDictionary, getOwn, hasOwnKey } from '../utils/ownProperty';
import { SUPPORTED_LANGUAGES } from '../i18n/languages';
import { MAX_YEAR, MIN_YEAR } from '../config/yearRange';
import {
  WIKIMEDIA_THUMBNAIL_WIDTHS,
  isWikimediaImage,
  wikimediaOriginal,
  wikimediaThumbnail,
} from '../utils/wikimediaImage';

/** A non-null object that is not an array, such as a parsed JSON object. */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/** Whether `value` is a longitude/latitude pair a map can show. */
export function isLngLat(value: unknown): value is [number, number] {
  if (!Array.isArray(value) || value.length < 2) return false;
  const [lng, lat] = value as unknown[];
  return (
    isFiniteNumber(lng) &&
    isFiniteNumber(lat) &&
    lng >= -180 &&
    lng <= 180 &&
    lat >= -90 &&
    lat <= 90
  );
}

/** The longitude/latitude pair of `value`, or undefined (see isLngLat). */
export function toLngLat(value: unknown): [number, number] | undefined {
  return isLngLat(value) ? [value[0], value[1]] : undefined;
}

const HEX_COLOR = /^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i;
const RGB_COLOR =
  /^rgba?\(\s*(\d{1,3}(?:\.\d+)?)\s*,\s*(\d{1,3}(?:\.\d+)?)\s*,\s*(\d{1,3}(?:\.\d+)?)\s*(?:,\s*(\d*\.?\d+)\s*)?\)$/i;
const HSL_COLOR =
  /^hsla?\(\s*(\d{1,3}(?:\.\d+)?)(?:deg)?\s*,\s*(\d{1,3}(?:\.\d+)?)%\s*,\s*(\d{1,3}(?:\.\d+)?)%\s*(?:,\s*(\d*\.?\d+)\s*)?\)$/i;

function inRange(text: string | undefined, max: number): boolean {
  return text === undefined || Number(text) <= max;
}

/**
 * Whether `value` is a color of one of these forms, which MapLibre accepts in
 * a paint property: hex, `rgb()`/`rgba()` or `hsl()`/`hsla()` with
 * comma-separated values in range. MapLibre accepts more (named colors,
 * space-separated values), which this refuses. A single color MapLibre can't
 * parse makes it refuse the whole `fill-color` expression, which left every
 * province of that layer without color.
 */
export function isSafeColor(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 64) return false;
  if (HEX_COLOR.test(value)) return true;
  const rgb = RGB_COLOR.exec(value);
  if (rgb) {
    return (
      inRange(rgb[1], 255) && inRange(rgb[2], 255) && inRange(rgb[3], 255) && inRange(rgb[4], 1)
    );
  }
  const hsl = HSL_COLOR.exec(value);
  if (hsl) {
    return (
      inRange(hsl[1], 360) && inRange(hsl[2], 100) && inRange(hsl[3], 100) && inRange(hsl[4], 1)
    );
  }
  return false;
}

/** A non-empty string, or undefined. */
function nonEmptyString(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined;
}

// ---------------------------------------------------------------------------
// Area data: /v1/areas/:year
// ---------------------------------------------------------------------------

/**
 * One province of the area data: `[ruler, culture, religion, capital, population]`.
 * Entity ids that are not strings become '' (no entity, as the API sends for
 * an empty field), a capital that is not a string becomes null. Population is
 * a number; a string is kept as it is (the map and the panels treat it as no
 * population, as they did before), anything else becomes 0.
 */
function sanitizeProvinceData(value: unknown): ProvinceData | null {
  if (!Array.isArray(value)) return null;
  const fields = value as unknown[];
  const text = (field: unknown): string => (typeof field === 'string' ? field : '');
  const population = fields[4];
  return [
    text(fields[0]),
    text(fields[1]),
    text(fields[2]),
    typeof fields[3] === 'string' ? fields[3] : null,
    isFiniteNumber(population) || typeof population === 'string' ? (population as number) : 0,
  ];
}

/**
 * The area data of a year, keyed by province id, or null if the response is
 * not an object. Provinces whose value is not an array are left out.
 */
export function sanitizeAreaData(data: unknown): MapAreaData | null {
  if (!isRecord(data)) return null;
  const result = createDictionary<ProvinceData>();
  for (const [provinceId, value] of Object.entries(data)) {
    const province = sanitizeProvinceData(value);
    if (province) result[provinceId] = province;
  }
  return result;
}

// ---------------------------------------------------------------------------
// Metadata: /v1/metadata?type=g
// ---------------------------------------------------------------------------

export interface MetadataDimensionOptions {
  /** Whether index 3 of an entry is its parent (religions: their religionGeneral) */
  hasParent?: boolean;
  /** Names in the UI language, by entity id (see sanitizeLocalizedNames) */
  localizedNames?: Readonly<Record<string, string>> | undefined;
  /** Color for an entry whose color isSafeColor refuses */
  fallbackColor: string;
}

/** The folders and the file of a picture on Wikimedia Commons, as the metadata writes it. */
const COMMONS_PATH = /^[0-9a-f]\/[0-9a-f]{2}\/[^/?#\s]{1,400}$/;

/**
 * The icon of a metadata entry (a ruler's flag, a picture of a culture or a
 * religion): the API writes the path of a file on Wikimedia Commons
 * (`5/58/Byzantine_imperial_flag%2C_14th_century%2C_square.svg`). It becomes
 * the HTTPS address of the original file when wikimediaOriginal accepts it.
 */
function metadataIcon(value: unknown): string | undefined {
  if (typeof value !== 'string' || !COMMONS_PATH.test(value)) return undefined;
  return wikimediaOriginal(`https://upload.wikimedia.org/wikipedia/commons/${value}`) ?? undefined;
}

/**
 * One dimension of the metadata (ruler, culture, religion, religionGeneral):
 * `{ id: [name, color, wiki?, parent|icon?, icon?] }` becomes
 * `{ id: { name, color, wiki?, parent?, icon? } }`.
 * Entries that are not arrays of at least two values are left out. A name that
 * is not a string falls back to the id, a color that is not safe to draw to
 * `fallbackColor`, a wiki or parent that is not a non-empty string is dropped,
 * and so is an icon that is no picture on Wikimedia Commons (see metadataIcon).
 * A localized name replaces the API's name, which is then kept as `baseName`.
 */
export function sanitizeMetadataDimension(
  record: unknown,
  { hasParent = false, localizedNames, fallbackColor }: MetadataDimensionOptions
): Record<string, MetadataEntry> {
  const result = createDictionary<MetadataEntry>();
  if (!isRecord(record)) return result;
  for (const [key, value] of Object.entries(record)) {
    if (!Array.isArray(value) || value.length < 2) continue;
    const fields = value as unknown[];
    const localName = hasOwnKey(localizedNames, key)
      ? nonEmptyString(localizedNames?.[key])
      : undefined;
    const apiName = nonEmptyString(fields[0]);
    const wiki = nonEmptyString(fields[2]);
    const parent = hasParent ? nonEmptyString(fields[3]) : undefined;
    const icon = metadataIcon(fields[hasParent ? 4 : 3]);
    result[key] = {
      name: localName ?? apiName ?? key,
      ...(localName && apiName && apiName !== localName ? { baseName: apiName } : {}),
      color: isSafeColor(fields[1]) ? fields[1] : fallbackColor,
      ...(wiki ? { wiki } : {}),
      ...(parent ? { parent } : {}),
      ...(icon ? { icon } : {}),
    };
  }
  return result;
}

/** Localized entity names, `{ id: name }`: string values only. */
export function sanitizeLocalizedNames(record: unknown): Record<string, string> {
  const result = createDictionary<string>();
  if (!isRecord(record)) return result;
  for (const [key, value] of Object.entries(record)) {
    if (typeof value === 'string' && value !== '') result[key] = value;
  }
  return result;
}

/** A linear ring: at least four positions of two or more finite numbers, latitude within ±90. */
function isLinearRing(ring: unknown): boolean {
  if (!Array.isArray(ring) || ring.length < 4) return false;
  for (const position of ring as unknown[]) {
    if (!Array.isArray(position) || position.length < 2) return false;
    const [x, y] = position as unknown[];
    if (!isFiniteNumber(x) || !isFiniteNumber(y) || y < -90 || y > 90 || x < -540 || x > 540)
      return false;
  }
  return true;
}

function isPolygonCoordinates(coordinates: unknown): boolean {
  return Array.isArray(coordinates) && coordinates.length > 0 && coordinates.every(isLinearRing);
}

/** A province: a Feature with a non-empty string `name` and a valid Polygon or MultiPolygon. */
function isProvinceFeature(value: unknown): value is Feature<Polygon | MultiPolygon> {
  if (!isRecord(value) || value['type'] !== 'Feature') return false;
  const properties = value['properties'];
  const geometry = value['geometry'];
  if (!isRecord(properties) || !nonEmptyString(properties['name']) || !isRecord(geometry))
    return false;
  const coordinates = geometry['coordinates'];
  if (geometry['type'] === 'Polygon') return isPolygonCoordinates(coordinates);
  if (geometry['type'] === 'MultiPolygon') {
    return (
      Array.isArray(coordinates) &&
      coordinates.length > 0 &&
      coordinates.every(isPolygonCoordinates)
    );
  }
  return false;
}

/**
 * The province shapes of the metadata, without features the map or the label
 * and outline computations can't use (no name, no or malformed geometry).
 * Null if there is no feature list at all.
 */
export function sanitizeProvincesGeoJSON(
  data: unknown
): FeatureCollection<Polygon | MultiPolygon> | null {
  if (!isRecord(data) || !Array.isArray(data['features'])) return null;
  const features = (data['features'] as unknown[]).filter(isProvinceFeature);
  return { type: 'FeatureCollection', features };
}

// ---------------------------------------------------------------------------
// Markers: /v1/markers
// ---------------------------------------------------------------------------

function isOptionalYear(value: unknown): boolean {
  return value === null || isFiniteNumber(value);
}

/** A percent escape ("%C3"), in upper or lower case. */
const PERCENT_ESCAPE = /%[0-9A-Fa-f]{2}/;

/** A control character (a NUL, a tab, a line feed). */
const CONTROL_CHARACTER = /\p{Cc}/u;

/**
 * A marker name as it is written. Until 2026-12-16 the API had names of
 * persons that were stored URL-encoded: "%C3%8D%C3%B1igo of O%C3%B1a" for
 * "Íñigo of Oña" (7,181 names, 10.5 % of the persons). The drawer title, the
 * search result and the label on the map showed the escapes, and a search for
 * the name did not find the marker. The API's database was corrected on that
 * day (chronas-api #260); this stays for a name that is stored encoded again.
 *
 * The name is decoded once, as a whole. It stays as the API sent it when it
 * is not URL-encoded text: it has no escape, it has a percent sign that starts
 * no escape next to one ("50% of %C3%96l"), or its escapes are not UTF-8
 * ("Caf%E9"). It also stays when the text would have a control character
 * once decoded. This is no filter for names: one the API sends unencoded is
 * kept as before, whatever characters it has.
 */
function decodeMarkerName(name: string): string {
  if (!PERCENT_ESCAPE.test(name)) return name;
  let decoded: string;
  try {
    decoded = decodeURIComponent(name);
  } catch {
    return name;
  }
  return CONTROL_CHARACTER.test(decoded) ? name : decoded;
}

/**
 * A marker, or null if it lacks what every marker has: a non-empty string
 * `_id`, a string `name` and `type`, and a finite `year`. A URL-encoded name
 * is decoded (see decodeMarkerName). Optional fields with the wrong shape are
 * removed (coordinates outside the map, an `end` that is not a year,
 * non-string `wiki` or description, `names` or `capital` that are not lists);
 * other fields are kept as they are.
 */
export function sanitizeMarker(value: unknown): Marker | null {
  if (!isRecord(value)) return null;
  const { _id: id, name, type, year } = value;
  if (
    typeof id !== 'string' ||
    id === '' ||
    typeof name !== 'string' ||
    typeof type !== 'string' ||
    !isFiniteNumber(year)
  ) {
    return null;
  }

  const marker: Record<string, unknown> = { ...value, name: decodeMarkerName(name) };

  const coo = toLngLat(marker['coo']);
  if (coo) marker['coo'] = coo;
  else delete marker['coo'];
  const coo2 = toLngLat(marker['coo2']);
  if (coo2) marker['coo2'] = coo2;
  else delete marker['coo2'];
  if ('end' in marker && !isOptionalYear(marker['end'])) delete marker['end'];
  if ('wiki' in marker && typeof marker['wiki'] !== 'string') delete marker['wiki'];

  if ('data' in marker) {
    const data = marker['data'];
    if (isRecord(data)) {
      const cleanData: Record<string, unknown> = { ...data };
      if ('description' in cleanData && typeof cleanData['description'] !== 'string')
        delete cleanData['description'];
      if ('image' in cleanData && typeof cleanData['image'] !== 'string') delete cleanData['image'];
      marker['data'] = cleanData;
    } else {
      delete marker['data'];
    }
  }

  // A name history and capital years are read entry by entry, and entries of
  // the wrong shape are skipped there (see utils/cityNames.ts); only a value
  // that is not a list at all is removed.
  if ('names' in marker && !Array.isArray(marker['names'])) delete marker['names'];
  if ('capital' in marker && !Array.isArray(marker['capital'])) delete marker['capital'];

  return marker as unknown as Marker;
}

/**
 * The markers of a response, or null if it is not an array. Entries that are
 * not markers are left out, and so is a second marker with the same `_id`.
 */
export function sanitizeMarkers(data: unknown): Marker[] | null {
  if (!Array.isArray(data)) return null;
  const seen = new Set<string>();
  const markers: Marker[] = [];
  for (const value of data as unknown[]) {
    const marker = sanitizeMarker(value);
    if (!marker || seen.has(marker._id)) continue;
    seen.add(marker._id);
    markers.push(marker);
  }
  return markers;
}

// ---------------------------------------------------------------------------
// Story of an entity: /v1/metadata/a_<dimension>_<id> and getLinked (#17)
// ---------------------------------------------------------------------------

/**
 * A finite number as a whole year, or undefined when it lies outside the
 * years the timeline can show (MIN_YEAR to MAX_YEAR, `config/yearRange.ts`):
 * the chart's slider and the items set the app's year, and `setYear` would
 * clamp such a year without a word. Such a year is not clamped here either: a
 * point at the limit would stretch the chart and the lifetime of the empire.
 */
function storyYear(value: unknown): number | undefined {
  if (!isFiniteNumber(value)) return undefined;
  const year = Math.round(value);
  return year < MIN_YEAR || year > MAX_YEAR ? undefined : year;
}

/**
 * The most provinces an entity can have in a year. The map has about 2,400
 * provinces (2,429 in the year 1000); a larger count is no count the chart can
 * show, and one such value would flatten every other point of it.
 */
export const STORY_PROVINCE_LIMIT = 10000;

/** An integer year as the API writes it in a key ("-771", "1453"). */
const YEAR_KEY = /^-?\d{1,6}$/;

/**
 * The provinces per year of an entity, sorted by year, from the response of
 * `/metadata/a_<dimension>_<id>`, or null if it has no `data.influence` list.
 * Each entry is `{ "<year>": [provinces, population, share] }`; only the
 * provinces are kept (the population numbers are not trustworthy). An entry
 * whose year is not an integer from MIN_YEAR to MAX_YEAR or whose provinces
 * are not an integer from 0 to STORY_PROVINCE_LIMIT is left out, and so is a
 * second entry for the same year.
 */
export function sanitizeInfluence(data: unknown): InfluencePoint[] | null {
  const inner = isRecord(data) ? data['data'] : undefined;
  const influence = isRecord(inner) ? inner['influence'] : undefined;
  if (!Array.isArray(influence)) return null;

  const seen = new Set<number>();
  const points: InfluencePoint[] = [];
  for (const entry of influence as unknown[]) {
    if (!isRecord(entry)) continue;
    for (const key of Object.keys(entry)) {
      if (!YEAR_KEY.test(key)) continue;
      const year = storyYear(Number(key));
      const values = entry[key];
      const provinces: unknown = Array.isArray(values) ? (values as unknown[])[0] : undefined;
      if (
        year === undefined ||
        seen.has(year) ||
        !isFiniteNumber(provinces) ||
        !Number.isSafeInteger(provinces) ||
        provinces < 0 ||
        provinces > STORY_PROVINCE_LIMIT
      ) {
        continue;
      }
      seen.add(year);
      points.push({ year, provinces });
    }
  }
  return points.sort((a, b) => a.year - b.year);
}

/**
 * The most records of each list of a getLinked response (people and events,
 * pictures, videos). Byzantium, the entity with the most links, has 377 people
 * and events and 301 media records, and the Wikidata import adds at most 60;
 * the records behind the limit are not read.
 */
export const STORY_RECORD_LIMIT = 2000;

/**
 * The most records of each list of a getLinked response that are looked at,
 * kept or not: STORY_RECORD_LIMIT bounds what is kept, this the work on a
 * response full of records of the wrong shape or of a full category.
 */
export const STORY_INSPECT_LIMIT = 5 * STORY_RECORD_LIMIT;

/**
 * An address in `w` instead of a Wikipedia title: the API sends a picture's
 * address there when it has no article. A Wikipedia title never starts so.
 */
const ADDRESS_LIKE = /^(?:https?:)?\/\//i;

/**
 * The longest name, title or id of a linked record, in UTF-16 code units once
 * decoded; a longer name drops the record, a longer optional field is left out.
 */
export const STORY_TEXT_LIMIT = 300;

/** A letter, digit, punctuation mark or symbol: something a reader sees. */
const VISIBLE_CHARACTER = /[\p{L}\p{N}\p{P}\p{S}]/u;

/**
 * A text of a linked record a reader sees or hears as a name: trimmed, at most
 * STORY_TEXT_LIMIT long, without a control character and with at least one
 * visible character; otherwise undefined. `decode` decodes a URL-encoded name
 * first (see decodeMarkerName).
 */
function storyText(value: unknown, decode = false): string | undefined {
  // An encoded character takes up to nine characters (%E2%80%94).
  if (typeof value !== 'string' || value.length > STORY_TEXT_LIMIT * 9) return undefined;
  const text = (decode ? decodeMarkerName(value) : value).trim();
  if (
    text.length > STORY_TEXT_LIMIT ||
    CONTROL_CHARACTER.test(text) ||
    !VISIBLE_CHARACTER.test(text)
  ) {
    return undefined;
  }
  return text;
}

/** The API's codes of linked people and events (`t` in `map`). */
const ITEM_KINDS: Readonly<Record<string, LinkedItemKind>> = {
  p: 'people',
  wp: 'people',
  r: 'religious',
  s: 'scholars',
  a: 'artists',
  m: 'military',
  e: 'explorers',
  b: 'battles',
  wb: 'battles',
  si: 'sieges',
  ew: 'wars',
  ei: 'events',
  ps: 'sources',
};

/** The API's kinds of linked pictures (`t` in `media`); `v` is a video. */
const PICTURE_KINDS: Readonly<Record<string, LinkedPictureKind>> = {
  people: 'people',
  battles: 'battles',
  battle: 'battles',
  artefacts: 'artefacts',
  cities: 'cities',
  misc: 'misc',
  ps: 'sources',
};

const VIDEO_KIND = 'v';

/** The language codes of the app (`de`, `zh`): the keys `ln` may have. */
const STORY_LANGUAGES: ReadonlySet<string> = new Set(SUPPORTED_LANGUAGES.map((l) => l.code));

/** A Wikidata id (`Q12345`). */
const WIKIDATA_ID = /^Q[1-9]\d{0,11}$/;

/** The only `origin` the app knows: a record of the Wikidata import. */
const WIKIDATA_ORIGIN = 'wikidata';

/** The picture kind of a marker's picture (`img`) by the kind of the marker. */
const ITEM_PICTURE_KINDS: Readonly<Partial<Record<LinkedItemKind, LinkedPictureKind>>> = {
  battles: 'battles',
  sieges: 'battles',
  wars: 'battles',
  events: 'misc',
  sources: 'sources',
};

/** An 11-character YouTube video id. */
const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;

const YOUTUBE_HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com']);

/**
 * The video id of a YouTube address (`https://www.youtube.com/watch?v=<id>`,
 * `https://youtu.be/<id>`, `https://www.youtube.com/embed/<id>`), or undefined.
 */
export function youtubeVideoId(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length > 2048) return undefined;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return undefined;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return undefined;
  if (url.username !== '' || url.password !== '' || url.port !== '') return undefined;
  const host = url.hostname.toLowerCase();
  let id: string | null | undefined;
  if (host === 'youtu.be') {
    id = /^\/([^/]+)$/.exec(url.pathname)?.[1];
  } else if (YOUTUBE_HOSTS.has(host)) {
    id =
      url.pathname === '/watch'
        ? url.searchParams.get('v')
        : /^\/(?:embed|shorts)\/([^/]+)$/.exec(url.pathname)?.[1];
  }
  return id && YOUTUBE_ID.test(id) ? id : undefined;
}

/**
 * Names per language (`ln`): own entries with a language code of the app and
 * a name storyText accepts; a code the app does not have is left out.
 */
function sanitizeLocalizedStoryNames(value: unknown): LocalizedNames | undefined {
  if (!isRecord(value)) return undefined;
  const names = createDictionary<string>();
  let count = 0;
  for (const code of STORY_LANGUAGES) {
    const name = hasOwnKey(value, code) ? storyText(value[code], true) : undefined;
    if (name === undefined) continue;
    names[code] = name;
    count += 1;
  }
  return count > 0 ? names : undefined;
}

/**
 * The address of a picture on Wikimedia as the app shows it: the HTTPS address
 * of the original file, or for a scan a browser does not show the widest
 * thumbnail; never the stored address, which may be HTTP or a width Wikimedia
 * refuses. Undefined for an address not on Wikimedia.
 */
function storyPicture(address: unknown): { image: string; file: string } | undefined {
  if (!isWikimediaImage(address)) return undefined;
  const image = wikimediaOriginal(address) ?? wikimediaThumbnail(address, Infinity);
  if (image === null) return undefined;
  // One key for the original and every thumbnail of the same file.
  const file = wikimediaThumbnail(address, WIKIMEDIA_THUMBNAIL_WIDTHS[0]) ?? address;
  return { image, file };
}

/**
 * What every linked record has: a name (`n`), decoded like a marker name, that
 * storyText accepts. Optional fields of the wrong shape are left out: the
 * Wikipedia title (`w`, also checked with storyText; an address there is no
 * title and is left out too), the place
 * (`geometry.coordinates`), the names per language (`ln`, kept as
 * `localizedNames`), the Wikidata id (`wd`, kept as `wikidataId`) and the
 * origin (`origin`, only `wikidata`).
 */
function linkedRecordBase(
  properties: Record<string, unknown>,
  geometry: unknown
): LinkedRecordBase | null {
  const name = storyText(properties['n'], true);
  if (name === undefined) return null;
  const base: LinkedRecordBase = { name };
  const ln = sanitizeLocalizedStoryNames(properties['ln']);
  if (ln) base.localizedNames = ln;
  const wiki = storyText(properties['w']);
  if (wiki !== undefined && !ADDRESS_LIKE.test(wiki)) base.wiki = wiki;
  const coordinates = isRecord(geometry) ? toLngLat(geometry['coordinates']) : undefined;
  if (coordinates) base.coordinates = coordinates;
  const wd = properties['wd'];
  if (typeof wd === 'string' && WIKIDATA_ID.test(wd)) base.wikidataId = wd;
  if (properties['origin'] === WIKIDATA_ORIGIN) base.origin = WIKIDATA_ORIGIN;
  return base;
}

/** The properties and geometry of a GeoJSON feature, or null. */
function featureParts(
  value: unknown
): { properties: Record<string, unknown>; geometry: unknown } | null {
  if (!isRecord(value) || !isRecord(value['properties'])) return null;
  return { properties: value['properties'], geometry: value['geometry'] };
}

/**
 * A linked person or event (`map`), or null without a name, a known kind
 * (`t`) or a year (`y`). A year of death (`end`) before the year is left out,
 * and so is a picture (`img`) of a record that is no marker or not on Wikimedia.
 * `file` is the key of the picture for finding a second one of the same file.
 */
function sanitizeLinkedItem(value: unknown): { item: LinkedItem; file?: string } | null {
  const parts = featureParts(value);
  if (!parts) return null;
  const { properties } = parts;
  const code = properties['t'];
  const kind = typeof code === 'string' ? getOwn(ITEM_KINDS, code) : undefined;
  const year = storyYear(properties['y']);
  const base = linkedRecordBase(properties, parts.geometry);
  if (!base || kind === undefined || year === undefined) return null;

  const item: LinkedItem = { ...base, kind, year };
  const end = storyYear(properties['end']);
  if (end !== undefined && end >= year) item.end = end;
  const content = properties['ct'];
  if (content === 'marker' || content === 'metadata') item.content = content;
  const id = storyText(properties['id']);
  if (id !== undefined && content === 'metadata') item.id = id;
  const picture = content === 'marker' ? storyPicture(properties['img']) : undefined;
  if (!picture) return { item };
  item.image = picture.image;
  return { item, file: picture.file };
}

/**
 * The linked records of an entity from a getLinked response, or null if it
 * is not an object or `map` or `media` is not an array (an error payload, a
 * changed response shape): the API always sends both, and an entity without
 * links gets `{ map: [], media: [] }`. `map` gives the people and events; `media` gives
 * the pictures, kept only on Wikimedia (`id` passes isWikimediaImage), and the
 * videos (`t` `v`), kept only with a YouTube id. A marker of `map` with a
 * picture on Wikimedia (`img`) also gives a picture, after those of `media`,
 * of the kind of the marker (battles, misc, sources or people). A record of
 * the wrong shape is left out, and so is a second picture of the same file (an
 * original and a thumbnail of it count as one) or a second video of the same
 * id. Each list keeps at most STORY_RECORD_LIMIT records, the first ones that
 * pass, and only its first STORY_INSPECT_LIMIT records are looked at. A picture's `image` is
 * the HTTPS address of its original file, or of the widest thumbnail for a
 * scan a browser does not show (see LinkedPicture).
 */
export function sanitizeLinkedItems(data: unknown): LinkedStoryItems | null {
  if (!isRecord(data)) return null;
  const map: unknown = data['map'];
  const media: unknown = data['media'];
  if (!Array.isArray(map) || !Array.isArray(media)) return null;
  const result: LinkedStoryItems = { items: [], pictures: [], videos: [] };

  // The items of `map` with a picture, added to the pictures after `media`.
  const itemPictures: { item: LinkedItem; file: string }[] = [];
  for (const value of (map as unknown[]).slice(0, STORY_INSPECT_LIMIT)) {
    if (result.items.length >= STORY_RECORD_LIMIT) break;
    const checked = sanitizeLinkedItem(value);
    if (!checked) continue;
    result.items.push(checked.item);
    if (checked.file !== undefined) itemPictures.push({ item: checked.item, file: checked.file });
  }

  const seenPictures = new Set<string>();
  addMediaRecords((media as unknown[]).slice(0, STORY_INSPECT_LIMIT), result, seenPictures);

  for (const { item, file } of itemPictures) {
    if (result.pictures.length >= STORY_RECORD_LIMIT) break;
    if (item.image === undefined || seenPictures.has(file)) continue;
    seenPictures.add(file);
    const { kind, year, image, name, localizedNames, wiki, coordinates, wikidataId, origin } = item;
    const picture: LinkedPicture = {
      name,
      kind: getOwn(ITEM_PICTURE_KINDS, kind) ?? 'people',
      image,
      year,
    };
    if (localizedNames) picture.localizedNames = localizedNames;
    if (wiki !== undefined) picture.wiki = wiki;
    if (coordinates) picture.coordinates = coordinates;
    if (wikidataId !== undefined) picture.wikidataId = wikidataId;
    if (origin) picture.origin = origin;
    result.pictures.push(picture);
  }
  return result;
}

/**
 * The pictures and videos of `media` (see sanitizeLinkedItems), added to
 * `result`; `seenPictures` gets the file of each picture kept.
 */
function addMediaRecords(
  media: unknown[],
  result: LinkedStoryItems,
  seenPictures: Set<string>
): void {
  const seenVideos = new Set<string>();
  for (const value of media) {
    if (
      result.pictures.length >= STORY_RECORD_LIMIT &&
      result.videos.length >= STORY_RECORD_LIMIT
    ) {
      break;
    }
    const parts = featureParts(value);
    if (!parts) continue;
    const { properties } = parts;
    const code = properties['t'];
    if (typeof code !== 'string') continue;
    // A record of a category that is full is not read any further.
    const isVideo = code === VIDEO_KIND;
    const kind = isVideo ? undefined : getOwn(PICTURE_KINDS, code);
    const full = isVideo
      ? result.videos.length >= STORY_RECORD_LIMIT
      : kind === undefined || result.pictures.length >= STORY_RECORD_LIMIT;
    if (full) continue;
    const base = linkedRecordBase(properties, parts.geometry);
    if (!base) continue;
    const year = storyYear(properties['y']);

    if (isVideo) {
      const youtubeId = youtubeVideoId(properties['id']) ?? youtubeVideoId(properties['w']);
      if (youtubeId === undefined || seenVideos.has(youtubeId)) continue;
      seenVideos.add(youtubeId);
      // The `w` of a video is its address, not a Wikipedia title.
      const { wiki: _address, ...rest } = base;
      const video: LinkedVideo = { ...rest, youtubeId };
      if (year !== undefined) video.year = year;
      result.videos.push(video);
      continue;
    }

    if (kind === undefined) continue;
    const checked = storyPicture(properties['id']);
    if (!checked || seenPictures.has(checked.file)) continue;
    seenPictures.add(checked.file);
    const picture: LinkedPicture = { ...base, kind, image: checked.image };
    if (year !== undefined) picture.year = year;
    result.pictures.push(picture);
  }
}
