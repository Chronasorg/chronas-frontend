/**
 * API Types Module
 *
 * Provides TypeScript type definitions for API responses and data models
 * used when communicating with the chronas-api backend.
 *
 * Requirements: 5.5
 */

// ============================================================================
// Generic API Response Types
// ============================================================================

/**
 * Standard API response wrapper
 */
export interface ApiResponse<T> {
  data: T;
  status: number;
  message?: string;
}

/**
 * API error response
 */
export interface ApiError {
  status: number;
  message: string;
  code?: string;
}

/**
 * Paginated response wrapper
 */
export interface PaginatedResponse<T> {
  data: T[];
  total: number;
  page: number;
  limit: number;
  hasMore: boolean;
}

// ============================================================================
// Marker Types
// ============================================================================

/**
 * Marker type enumeration for historical events.
 * Requirements: 9.4
 * Note: API uses single-letter codes: p=person, s=scholar, a=artist, ar=artwork,
 * o=organization, ai=architecture, b=battle, e=event, etc.
 * The filter state uses long-form names, so a mapping is needed.
 */
export type MarkerType = string;

/**
 * Map marker data
 */
export interface Marker {
  _id: string;
  name: string;
  type: MarkerType;
  year: number;
  coo: [number, number];
  /** Secondary coordinates (e.g., death location for persons) */
  coo2?: [number, number];
  /** End year (e.g., death year for persons) */
  end?: number;
  wiki?: string;
  data?: MarkerData;
  /**
   * Name history of a city: [fromYear | null, untilYear | null, name]; the
   * name applies from fromYear (inclusive) until untilYear (exclusive), null
   * is open. Outside every entry the city keeps `name`. Optional: only some
   * city markers (type `c`) carry one.
   */
  names?: CityNamePeriod[];
  /** Years a city was a capital: [fromYear, untilYear, rulerId]. */
  capital?: [number, number, string][];
}

/** One period of a city's name history. */
export type CityNamePeriod = [number | null, number | null, string];

/**
 * Additional marker data
 */
export interface MarkerData {
  description?: string;
  image?: string;
  [key: string]: unknown;
}

/**
 * Marker filter state for toggling marker visibility by type.
 * Requirements: 9.4
 */
export interface MarkerFilterState {
  battle: boolean;
  city: boolean;
  capital: boolean;
  person: boolean;
  event: boolean;
  other: boolean;
  /** Index signature to allow any marker type string */
  [key: string]: boolean;
}

// ============================================================================
// Metadata Types
// ============================================================================

/**
 * Metadata entry with name and color for entity display.
 * Requirements: 9.4
 */
export interface MetadataEntry {
  /** Display name */
  name: string;
  /**
   * The API's own (English) name, when `name` is the one of the UI language.
   * Links of the legacy app name entities by it (see areaDeepLink.ts).
   */
  baseName?: string;
  /** Color value (rgba string) */
  color: string;
  /** Optional: Wikipedia URL for the entity */
  wiki?: string;
  /** Optional: parent category for religionGeneral mapping */
  parent?: string;
  /**
   * Optional: a ruler's flag, a picture of a culture or a religion: the HTTPS
   * address of the original file on Wikimedia Commons. Show it through
   * `wikimediaThumbnail()`/`wikimediaSources()` (utils/wikimediaImage), not as it is.
   */
  icon?: string;
}

/**
 * Entity metadata containing color and label information for rulers, cultures, religions.
 * Requirements: 9.4
 */
export interface EntityMetadata {
  ruler: Record<string, MetadataEntry>;
  culture: Record<string, MetadataEntry>;
  religion: Record<string, MetadataEntry>;
  religionGeneral: Record<string, MetadataEntry>;
}

/**
 * API response type for metadata endpoint.
 * Requirements: 9.4
 */
export type MetadataResponse = EntityMetadata;

/**
 * Metadata entry
 */
export interface Metadata {
  _id: string;
  type: string;
  data: MetadataData;
  subtype?: string;
  wiki?: string;
  score?: number;
}

/**
 * Metadata data properties
 */
export interface MetadataData {
  name?: string;
  description?: string;
  color?: string;
  [key: string]: unknown;
}

// ============================================================================
// Area Types
// ============================================================================

/**
 * Geographic area data
 */
export interface Area {
  _id: string;
  year: number;
  data: AreaDataLegacy;
}

/**
 * Area data properties (legacy format)
 */
export interface AreaDataLegacy {
  ruler?: string;
  religion?: string;
  culture?: string;
  capital?: string;
  population?: number;
}

/**
 * Province data tuple for map rendering.
 * Index 0: ruler ID
 * Index 1: culture ID
 * Index 2: religion ID
 * Index 3: capital ID (optional)
 * Index 4: population value
 *
 * Requirements: 3.3
 */
export type ProvinceData = [string, string, string, string | null, number];

/**
 * Area data dictionary keyed by province ID.
 * Used for map rendering with province boundaries.
 *
 * Requirements: 3.3
 */
export type MapAreaData = Record<string, ProvinceData>;

// ============================================================================
// Story of an entity (issue #17)
// ============================================================================

/**
 * The map dimensions an entity's story can be read for. Only rulers have a
 * story panel today; cultures and religions have the same two API reads.
 */
export type StoryDimension = 'ruler' | 'culture' | 'religion';

/**
 * The number of provinces of an entity from `year` on, until the next point
 * (from `/metadata/a_<dimension>_<id>`). A point with 0 provinces ends a
 * stretch of the entity's lifetime.
 */
export interface InfluencePoint {
  year: number;
  provinces: number;
}

/**
 * The kind of a linked person or event. The API's codes are normalized:
 * `p` and `wp` people, `r` religious, `s` scholars, `a` artists, `m` military,
 * `e` explorers, `b` and `wb` battles, `si` sieges, `ew` wars, `ei` events,
 * `ps` sources. `wp` and `wb` are the markers of the Wikidata import, which
 * the map's default request does not load.
 */
export type LinkedItemKind =
  | 'people'
  | 'religious'
  | 'scholars'
  | 'artists'
  | 'military'
  | 'explorers'
  | 'battles'
  | 'sieges'
  | 'wars'
  | 'events'
  | 'sources';

/**
 * The kind of a linked picture: `people`, `battles` (also `battle`),
 * `artefacts`, `cities`, `misc`, `sources` (`ps`).
 */
export type LinkedPictureKind = 'people' | 'battles' | 'artefacts' | 'cities' | 'misc' | 'sources';

/**
 * Names of a linked record per language code of the app (`de`, `fr`), without
 * a prototype (`ln` of getLinked).
 */
export type LocalizedNames = Record<string, string>;

/** What every linked record of a story has. */
export interface LinkedRecordBase {
  /** The name as it is written (a URL-encoded name is decoded). */
  name: string;
  /** Names in the app's languages (`ln` of getLinked), when the API sends them. */
  localizedNames?: LocalizedNames;
  /** The Wikipedia article title (`w`). */
  wiki?: string;
  /** Longitude and latitude, when the record has a place on the map. */
  coordinates?: [number, number];
  /** The Wikidata id (`wd` of getLinked, `Q12345`), when the API sends it. */
  wikidataId?: string;
  /** `wikidata` for a record of the Wikidata import (`origin`); absent otherwise. */
  origin?: 'wikidata';
}

/**
 * A person or an event linked to an entity (`map` of getLinked).
 * `content` says what the record is in the API: a marker (its id is `wiki`)
 * or a metadata entry such as an epic (its id is `id`).
 */
export interface LinkedItem extends LinkedRecordBase {
  kind: LinkedItemKind;
  year: number;
  /**
   * The end year (`end` of getLinked), as Marker.end: the year of death of a
   * person, the last year of a war; never before `year`.
   */
  end?: number;
  content?: 'marker' | 'metadata';
  /** The id of a metadata entry (`e_Vandalic_War`). */
  id?: string;
  /**
   * The picture of a marker (`img`), checked and normalized as
   * LinkedPicture.image; the same picture is also in `pictures`.
   */
  image?: string;
}

/** A picture on Wikimedia linked to an entity (`media` of getLinked). */
export interface LinkedPicture extends LinkedRecordBase {
  kind: LinkedPictureKind;
  /**
   * The picture's address on upload.wikimedia.org, always over HTTPS: the
   * original file, or for a scan a browser does not show (TIFF, PDF) the
   * widest thumbnail Wikimedia renders of it; never the stored address. Show
   * it in a width Wikimedia delivers through `wikimediaSources()` (utils/wikimediaImage).
   */
  image: string;
  year?: number;
}

/** A YouTube video linked to an entity (`media` of getLinked with type `v`). */
export interface LinkedVideo extends LinkedRecordBase {
  /** The 11-character YouTube video id. */
  youtubeId: string;
  year?: number;
}

/** The linked records of an entity, each list checked record by record. */
export interface LinkedStoryItems {
  items: LinkedItem[];
  pictures: LinkedPicture[];
  videos: LinkedVideo[];
}

// ============================================================================
// Health Check Types
// ============================================================================

/**
 * Health check response
 */
export interface HealthResponse {
  status: 'healthy' | 'unhealthy';
  timestamp: string;
  version?: string;
}
