/**
 * Timeline Store
 *
 * Manages timeline state for year navigation, autoplay, and epic items.
 * Uses Zustand for state management.
 *
 * Requirements: 13.1, 13.2, 13.3, 13.4, 2.7, 7.3, 7.4, 6.1
 */

import { create } from 'zustand';
import { isRecord, toLngLat } from '../api/sanitize';
import { apiClient } from '../api/client';
import { EPICS } from '../api/endpoints';
import { MIN_YEAR, MAX_YEAR } from '../config/yearRange';
import { updateQueryStringParameter } from '../utils/mapUtils';
import {
  cancelBundledEvent,
  hasBundledEvent,
  trackEvent,
  trackEventBundled,
} from '../analytics/trackEvent';

/**
 * Epic linked content response from API
 */
export interface EpicLinkedResponse {
  map: EpicLinkedFeature[];
  media?: unknown[];
}

/**
 * Feature from epic linked content
 */
export interface EpicLinkedFeature {
  type: 'Feature';
  properties: {
    n?: string;  // name
    w?: string;  // wiki
    y?: number;  // year
    t?: string;  // type
    ct?: string; // content type
  };
  geometry: {
    type?: 'Point';
    coordinates?: [number, number]; // [longitude, latitude]
  };
}

/**
 * Year range constants (defined in `config/yearRange.ts`, see there)
 */
export { MIN_YEAR, MAX_YEAR };
export const DEFAULT_YEAR = 1000;

/**
 * Epic type categories for filtering
 * Requirements: 7.3, 7.4
 */
export type EpicType = 'war' | 'empire' | 'religion' | 'culture' | 'person' | 'other';

/**
 * All epic types as an array for iteration
 */
export const EPIC_TYPES: EpicType[] = ['war', 'empire', 'religion', 'culture', 'person', 'other'];

/**
 * Default epic filter state - all types disabled
 */
export const defaultEpicFilters: Record<EpicType, boolean> = {
  war: false,
  empire: false,
  religion: false,
  culture: false,
  person: false,
  other: false,
};

/**
 * Playback direction for autoplay.
 * 'forward' advances year by +stepSize; 'reverse' decreases by stepSize.
 */
export type AutoplayDirection = 'forward' | 'reverse';

/**
 * Autoplay configuration interface
 */
export interface AutoplayConfig {
  /** Start year for autoplay */
  startYear: number;
  /** End year for autoplay */
  endYear: number;
  /** Number of years to advance per step */
  stepSize: number;
  /** Delay between steps in milliseconds */
  delay: number;
  /** Whether to repeat when reaching end year */
  repeat: boolean;
  /** Playback direction: 'forward' (default) or 'reverse' */
  direction: AutoplayDirection;
}

/**
 * Battles-by-wars mapping from API
 * Key: war epic ID (e.g., "e_Bosnian_War")
 * Value: Array of [battleName, battleYear] tuples
 */
export type BattlesMapping = Record<string, [string, number][]>;

/**
 * Epic item interface for timeline display
 */
export interface EpicItem {
  /** Unique identifier */
  id: string;
  /** Display content/title */
  content: string;
  /** Wikipedia article reference */
  wiki: string;
  /** Start date */
  start: Date;
  /** End date */
  end: Date;
  /** Group ID for categorization */
  group: number;
  /** Subtype (e.g., 'ei' for epic item, 'ps' for person) */
  subtype: string;
  /** CSS class name for styling */
  className?: string;
}

/**
 * Epic item API response interface
 * Represents the raw data returned from the /metadata?type=e endpoint
 * Requirements: 6.1
 */
export interface EpicApiResponse {
  /** Unique identifier */
  _id: string;
  /** Display name */
  name?: string;
  /** Wikipedia article URL */
  wiki?: string;
  /** Year of the epic item */
  year?: number;
  /** Subtype (e.g., 'ew' for war, 'ei' for discovery, 'ps' for person) */
  subtype: string;
  /** Additional data */
  data: {
    /** Title of the epic item */
    title?: string;
    /** Start year */
    start?: number;
    /** End year */
    end?: number;
    /** Wikipedia URL */
    wiki?: string;
    /** Source URL */
    source?: string;
  };
}

/**
 * Timeline state interface
 */
export interface TimelineState {
  /** Currently selected year */
  selectedYear: number;
  /** Suggested year from hover (null when not hovering) */
  suggestedYear: number | null;
  /** Whether the timeline is expanded */
  isExpanded: boolean;
  /** Whether the timeline is at default view */
  isDefaultView: boolean;
  /** Whether autoplay is currently active */
  isAutoplayActive: boolean;
  /**
   * Whether a story's "Play its history" runs (issue #116, `useStoryPlay`,
   * which sets it). MapView loads no markers for the years of a play, only for
   * the year it ends on; `stopStoryPlay()` ends the play.
   */
  isStoryPlayActive: boolean;
  /** Autoplay configuration */
  autoplayConfig: AutoplayConfig;
  /** Epic items loaded from API */
  epicItems: EpicItem[];
  /** Battles-by-wars mapping from API */
  battlesMapping: BattlesMapping;
  /** Filter state for epic types - Requirements: 7.3, 7.4 */
  epicFilters: Record<EpicType, boolean>;
  /** Whether epic search is open */
  isSearchOpen: boolean;
  /** Whether autoplay menu is open */
  isAutoplayMenuOpen: boolean;
  /** Whether year dialog is open */
  isYearDialogOpen: boolean;
}

/**
 * Timeline actions interface
 */
export interface TimelineActions {
  /** Set the selected year */
  setYear: (year: number) => void;
  /** Set the suggested year */
  setSuggestedYear: (year: number | null) => void;
  /** Toggle expanded state */
  toggleExpanded: () => void;
  /** Set expanded state directly */
  setExpanded: (expanded: boolean) => void;
  /** Mark timeline as not at default view */
  setNotDefaultView: () => void;
  /** Reset to default view */
  resetView: () => void;
  /** Start autoplay */
  startAutoplay: () => void;
  /** Stop autoplay */
  stopAutoplay: () => void;
  /** Ends a running "Play its history" of the story (a picture or the gallery opens) */
  stopStoryPlay: () => void;
  /** Update autoplay configuration */
  setAutoplayConfig: (config: Partial<AutoplayConfig>) => void;
  /** Set epic items */
  setEpicItems: (items: EpicItem[]) => void;
  /** Load epic items from API - Requirements: 6.1 */
  loadEpicItems: () => Promise<void>;
  /** Set filter for a specific epic type - Requirements: 7.3, 7.4 */
  setEpicFilter: (type: EpicType, enabled: boolean) => void;
  /** Set all epic filters to the same value - Requirements: 7.3, 7.4 */
  setAllEpicFilters: (enabled: boolean) => void;
  /** Get filtered epic items based on current filter state - Requirements: 7.3 */
  getFilteredEpicItems: () => EpicItem[];
  /** Toggle search open state */
  toggleSearch: () => void;
  /** Toggle autoplay menu open state */
  toggleAutoplayMenu: () => void;
  /** Toggle year dialog open state */
  toggleYearDialog: () => void;
  /** Close all menus */
  closeAllMenus: () => void;
}

/**
 * Combined timeline store type
 */
export type TimelineStore = TimelineState & TimelineActions;

/**
 * Default autoplay configuration
 */
export const defaultAutoplayConfig: AutoplayConfig = {
  startYear: 1,
  endYear: 2000,
  stepSize: 25,
  delay: 1000, // 1 second in milliseconds
  repeat: true,
  direction: 'forward',
};

/**
 * Parses year from a query string.
 * Exported for testing purposes.
 * 
 * @param queryString - The query string (with or without leading ?)
 * @returns The year value or null if not found/invalid
 */
export function parseYearFromQueryString(queryString: string | null | undefined): number | null {
  if (!queryString) {
    return null;
  }
  
  // Ensure we have a proper query string format
  const normalizedQuery = queryString.startsWith('?') ? queryString : `?${queryString}`;
  const params = new URLSearchParams(normalizedQuery);
  const yearParam = params.get('year');
  
  if (!yearParam) {
    return null;
  }
  
  const year = parseInt(yearParam, 10);
  if (!Number.isFinite(year)) {
    return null;
  }
  
  return year;
}

/**
 * Gets the initial year from URL or returns default.
 * This is called synchronously during store initialization to prevent race conditions.
 * 
 * Supports multiple URL formats:
 * 1. Regular query params: https://example.com/?year=683
 * 2. HashRouter with query after hash: https://example.com/#/?year=683
 * 3. Query params before hash (legacy): https://example.com/?year=683#/
 * 
 * @returns The year from URL or DEFAULT_YEAR
 */
function getInitialYearFromURL(): number {
  if (typeof window === 'undefined') {
    return DEFAULT_YEAR;
  }
  
  let yearParam: number | null = null;
  
  try {
    const fullUrl = window.location.href;
    const hash = window.location.hash;
    const search = window.location.search;
    
    // Debug logging for troubleshooting
    console.log('[TimelineStore] URL parsing:', { fullUrl, hash, search });
    
    // Strategy 1: Check regular URL search params (before hash)
    // This handles: https://example.com/?year=683 or https://example.com/?year=683#/
    if (search) {
      yearParam = parseYearFromQueryString(search);
      if (yearParam !== null) {
        console.log('[TimelineStore] Found year in search params:', yearParam);
      }
    }
    
    // Strategy 2: Check HashRouter format (query params after hash)
    // This handles: https://example.com/#/?year=683
    if (yearParam === null && hash) {
      const hashContent = hash.slice(1); // Remove leading #
      const queryIndex = hashContent.indexOf('?');
      if (queryIndex !== -1) {
        const hashQueryString = hashContent.slice(queryIndex);
        yearParam = parseYearFromQueryString(hashQueryString);
        if (yearParam !== null) {
          console.log('[TimelineStore] Found year in hash params:', yearParam);
        }
      }
    }
    
    // Strategy 3: Parse the full URL as a fallback
    // This handles edge cases where URL parsing might differ
    if (yearParam === null) {
      const url = new URL(fullUrl);
      const urlYearParam = url.searchParams.get('year');
      if (urlYearParam) {
        const parsed = parseInt(urlYearParam, 10);
        if (Number.isFinite(parsed)) {
          yearParam = parsed;
          console.log('[TimelineStore] Found year via URL object:', yearParam);
        }
      }
    }
  } catch (error) {
    console.error('[TimelineStore] Error parsing URL for year:', error);
  }
  
  // Validate and clamp the year
  if (yearParam === null) {
    console.log('[TimelineStore] No year found in URL, using default:', DEFAULT_YEAR);
    return DEFAULT_YEAR;
  }
  
  // Clamp to valid range
  const clampedYear = Math.max(MIN_YEAR, Math.min(MAX_YEAR, yearParam));
  if (clampedYear !== yearParam) {
    console.log('[TimelineStore] Year clamped from', yearParam, 'to', clampedYear);
  }
  
  console.log('[TimelineStore] Initial year from URL:', clampedYear);
  return clampedYear;
}

/**
 * Initial timeline state
 * Note: selectedYear is initialized from URL synchronously to prevent race conditions
 */
export const initialState: TimelineState = {
  selectedYear: getInitialYearFromURL(),
  suggestedYear: null,
  isExpanded: false,
  isDefaultView: true,
  isAutoplayActive: false,
  isStoryPlayActive: false,
  autoplayConfig: { ...defaultAutoplayConfig },
  epicItems: [],
  battlesMapping: {},
  epicFilters: { ...defaultEpicFilters },
  isSearchOpen: false,
  isAutoplayMenuOpen: false,
  isYearDialogOpen: false,
};

/**
 * Clamps a year value to the valid range [-2000, 2000]
 *
 * @param year - The year value to clamp
 * @returns The clamped year value
 */
export function clampYear(year: number): number {
  if (!Number.isFinite(year)) {
    return DEFAULT_YEAR;
  }
  return Math.max(MIN_YEAR, Math.min(MAX_YEAR, Math.round(year)));
}

/**
 * Validates if a year is within the valid range
 *
 * @param year - The year value to validate
 * @returns true if the year is valid
 */
export function isValidYear(year: number): boolean {
  return Number.isFinite(year) && year >= MIN_YEAR && year <= MAX_YEAR;
}

/**
 * Maps an epic item subtype to an EpicType category.
 * Used for filtering epic items by type.
 * Requirements: 7.3
 *
 * @param subtype - The subtype string from the epic item
 * @returns The corresponding EpicType category
 */
export function mapSubtypeToEpicType(subtype: string): EpicType {
  const subtypeLower = subtype.toLowerCase();
  
  // Map known subtypes to categories
  // 'ew' is the API's subtype for wars (see EPICS.GET_ALL in api/endpoints.ts).
  if (subtypeLower === 'war' || subtypeLower === 'ew' || subtypeLower === 'battle' || subtypeLower === 'conflict') {
    return 'war';
  }
  if (subtypeLower === 'empire' || subtypeLower === 'ei' || subtypeLower === 'kingdom' || subtypeLower === 'dynasty') {
    return 'empire';
  }
  if (subtypeLower === 'religion' || subtypeLower === 'religious') {
    return 'religion';
  }
  if (subtypeLower === 'culture' || subtypeLower === 'cultural' || subtypeLower === 'art') {
    return 'culture';
  }
  if (subtypeLower === 'person' || subtypeLower === 'ps' || subtypeLower === 'people' || subtypeLower === 'leader') {
    return 'person';
  }
  
  // Default to 'other' for unknown subtypes
  return 'other';
}

/**
 * Creates a Date object from a year number.
 * Handles negative years (BCE) correctly.
 * Uses the same method as production: new Date(new Date(0, 1, 1).setFullYear(year))
 *
 * @param year - The year number (can be negative for BCE)
 * @returns A Date object set to February 1st of the given year (matches production)
 */
export function createDateFromYear(year: number): Date {
  // Match production method exactly: new Date(new Date(0, 1, 1).setFullYear(year))
  return new Date(new Date(0, 1, 1).setFullYear(year));
}

/**
 * Wikipedia base URL for constructing full article URLs
 */
const WIKIPEDIA_BASE_URL = 'https://en.wikipedia.org/wiki/';

/**
 * Converts a wiki article name to a full Wikipedia URL.
 * Handles cases where the wiki field is already a full URL.
 *
 * @param wikiArticle - The wiki article name or URL
 * @returns The full Wikipedia URL
 */
export function toWikipediaUrl(wikiArticle: string): string {
  if (!wikiArticle) {
    return '';
  }
  // If it's already a full URL, return it, upgraded to https (the article
  // iframe accepts https only)
  if (wikiArticle.startsWith('http://') || wikiArticle.startsWith('https://')) {
    return wikiArticle.replace(/^http:\/\//, 'https://');
  }
  // Otherwise, construct the full Wikipedia URL
  return `${WIKIPEDIA_BASE_URL}${wikiArticle}`;
}

/**
 * Epic subtypes the timeline has styles for (`.timelineItem_<subtype>` in
 * VisTimelineWrapper.module.css).
 */
export const STYLED_EPIC_SUBTYPES: readonly string[] = ['ew', 'ee', 'ei', 'ps', 'ebio', 'ec', 'eo', 'eb'];

/** Class of an epic whose subtype has no style of its own (it has no rules either). */
export const NEUTRAL_EPIC_ITEM_CLASS = 'timelineItem_other';

/**
 * The CSS class of an epic item on the timeline. The subtype comes from the
 * API and the class ends up in the item's `class` attribute, so only subtypes
 * from STYLED_EPIC_SUBTYPES make it into the class name.
 */
export function getEpicItemClassName(subtype: unknown): string {
  return typeof subtype === 'string' && STYLED_EPIC_SUBTYPES.includes(subtype)
    ? `timelineItem_${subtype}`
    : NEUTRAL_EPIC_ITEM_CLASS;
}

/**
 * Years an epic can start and end in. The API sends -2000 to 2003; far beyond
 * that a year makes an invalid date, which the timeline can't place.
 */
export const EPIC_YEAR_LIMIT = 10000;

function clampEpicYear(year: number): number {
  return Math.max(-EPIC_YEAR_LIMIT, Math.min(EPIC_YEAR_LIMIT, Math.round(year)));
}

/**
 * Fetches linked content for an epic item and extracts coordinates.
 * Used to fly the map to show epic-related locations.
 *
 * Cached in-memory per epicId — the same epic is often re-clicked in a
 * session and the backing call hits DynamoDB's links-store (per-entity
 * the per-entity DynamoDB links table). Cutting the request count here
 * saves 30–50% of that endpoint's traffic at near-zero effort.
 *
 * @param epicId - The epic item ID (e.g., "e_Mongol_invasion_of_Rus'")
 * @returns Promise with array of [longitude, latitude] coordinates, or empty array on error
 */
const EPIC_COORDS_CACHE_MAX = 200;
const epicCoordinatesCache = new Map<string, [number, number][]>();

export async function fetchEpicCoordinates(epicId: string): Promise<[number, number][]> {
  const cached = epicCoordinatesCache.get(epicId);
  if (cached) {
    // Refresh recency by re-inserting (Map keeps insertion order).
    epicCoordinatesCache.delete(epicId);
    epicCoordinatesCache.set(epicId, cached);
    return cached;
  }

  try {
    console.log('[Timeline] Fetching linked content for epic:', epicId);
    const response = await apiClient.get<unknown>(EPICS.GET_LINKED(epicId));
    const features: unknown[] = isRecord(response) && Array.isArray(response['map']) ? response['map'] : [];

    if (features.length === 0) {
      console.log('[Timeline] No linked content found for epic');
      rememberEpicCoordinates(epicId, []);
      return [];
    }

    // Extract coordinates from features that have them. Only positions on the
    // map count: the map flies to their center, and MapLibre throws for a
    // latitude beyond ±90 or a coordinate that is not a finite number.
    const coordinates: [number, number][] = [];
    for (const feature of features) {
      const geometry = isRecord(feature) ? feature['geometry'] : undefined;
      const coords = isRecord(geometry) ? toLngLat(geometry['coordinates']) : undefined;
      if (coords) {
        coordinates.push(coords);
      }
    }

    console.log('[Timeline] Found', String(coordinates.length), 'coordinates for epic');
    rememberEpicCoordinates(epicId, coordinates);
    return coordinates;
  } catch (error) {
    console.error('[Timeline] Failed to fetch epic coordinates:', error);
    return [];
  }
}

function rememberEpicCoordinates(epicId: string, coords: [number, number][]): void {
  if (epicCoordinatesCache.size >= EPIC_COORDS_CACHE_MAX) {
    const oldest = epicCoordinatesCache.keys().next().value;
    if (oldest !== undefined) epicCoordinatesCache.delete(oldest);
  }
  epicCoordinatesCache.set(epicId, coords);
}

export function clearEpicCoordinatesCache(): void {
  epicCoordinatesCache.clear();
}

/**
 * Whether an API list entry can be shown as an epic: a non-empty string id,
 * a string subtype and a data object. Other entries (like the battles-by-wars
 * mapping, or a malformed record) are skipped.
 */
export function isEpicApiResponse(item: unknown): item is EpicApiResponse {
  if (item === null || typeof item !== 'object') return false;
  const record = item as Record<string, unknown>;
  return (
    typeof record['_id'] === 'string' &&
    record['_id'] !== '' &&
    typeof record['subtype'] === 'string' &&
    record['data'] !== null &&
    typeof record['data'] === 'object'
  );
}

/** The first argument that is a non-empty string, if any. */
function firstNonEmptyString(...values: unknown[]): string | undefined {
  return values.find((v): v is string => typeof v === 'string' && v !== '');
}

/** The first argument that is a finite number, if any. */
function firstFiniteNumber(...values: unknown[]): number | undefined {
  return values.find((v): v is number => typeof v === 'number' && Number.isFinite(v));
}

/**
 * Transforms an API response item to an EpicItem.
 * Requirements: 6.1
 *
 * @param apiItem - The raw API response item
 * @returns The transformed EpicItem
 */
export function transformApiResponseToEpicItem(apiItem: EpicApiResponse): EpicItem {
  // The API's runtime values are not guaranteed to match EpicApiResponse:
  // take the first value of the expected type and fall back otherwise, so a
  // malformed record can't break rendering.
  const startYear = clampEpicYear(firstFiniteNumber(apiItem.data.start, apiItem.year) ?? 0);
  // An epic ends no earlier than it starts
  const endYear = Math.max(startYear, clampEpicYear(firstFiniteNumber(apiItem.data.end) ?? startYear + 1));
  const title = firstNonEmptyString(apiItem.name, apiItem.data.title) ?? apiItem._id;
  const wikiArticle = firstNonEmptyString(apiItem.data.wiki, apiItem.wiki) ?? '';
  const wiki = toWikipediaUrl(wikiArticle);

  return {
    id: apiItem._id,
    content: title,
    wiki,
    start: createDateFromYear(startYear),
    end: createDateFromYear(endYear),
    group: 1,
    subtype: apiItem.subtype,
    className: getEpicItemClassName(apiItem.subtype),
  };
}

// Store autoplay interval ID for cleanup
let autoplayIntervalId: ReturnType<typeof setInterval> | null = null;

/**
 * Syncs epic filter state to URL using opt-in encoding.
 * Default is all-disabled, so we emit the list of enabled keys. Absence of the param
 * means "none enabled" (default state).
 */
function syncEpicFiltersToURL(filters: Record<EpicType, boolean>): void {
  const on = EPIC_TYPES.filter((k) => filters[k]);
  updateQueryStringParameter('epics', on.length > 0 ? on.join(',') : null);
}

/**
 * Applies a comma-separated list of enabled epic filter keys from URL to a filters object.
 * Keys not listed default to false.
 */
export function applyEpicsFromURL(
  epicsParam: string | undefined
): Record<EpicType, boolean> {
  const result: Record<EpicType, boolean> = { ...defaultEpicFilters };
  if (!epicsParam) return result;
  const enabled = epicsParam.split(',').map((s) => s.trim()).filter(Boolean);
  for (const key of enabled) {
    if (EPIC_TYPES.includes(key as EpicType)) {
      result[key as EpicType] = true;
    }
  }
  return result;
}

/** The year the visitor was on before the current burst of year changes began. */
let yearBeforeBurst: number | null = null;

/**
 * Zustand timeline store
 *
 * Manages all timeline-related state including year selection,
 * autoplay functionality, and UI state for menus and dialogs.
 */
export const useTimelineStore = create<TimelineStore>((set, get) => ({
  // Initial state
  ...initialState,

  /**
   * Sets the selected year, clamping to valid range.
   *
   * @param year - The year to set
   */
  setYear: (year: number) => {
    const clampedYear = clampYear(year);
    // Every way of choosing a year ends here (timeline click, year dialog,
    // century buttons, epic search, browser back). Autoplay does not: it sets
    // the year directly and is reported once, as `autoplay_start`.
    const previousYear = get().selectedYear;
    if (clampedYear !== previousYear) {
      // A burst that ends on the year it started from changed nothing
      if (!hasBundledEvent('year_change')) yearBeforeBurst = previousYear;
      if (clampedYear === yearBeforeBurst) {
        cancelBundledEvent('year_change');
      } else {
        trackEventBundled('year_change', { year: clampedYear });
      }
    }
    set({ selectedYear: clampedYear });
  },

  /**
   * Sets the suggested year (from hover).
   *
   * @param year - The suggested year or null to clear
   */
  setSuggestedYear: (year: number | null) => {
    if (year === null) {
      set({ suggestedYear: null });
      return;
    }
    const clampedYear = clampYear(year);
    set({ suggestedYear: clampedYear });
  },

  /**
   * Toggles the expanded state of the timeline.
   */
  toggleExpanded: () => {
    set((state) => ({ isExpanded: !state.isExpanded }));
  },

  /**
   * Sets the expanded state directly.
   *
   * @param expanded - Whether the timeline should be expanded
   */
  setExpanded: (expanded: boolean) => {
    set({ isExpanded: expanded });
  },

  /**
   * Marks the timeline as not at default view (zoomed or panned).
   */
  setNotDefaultView: () => {
    set({ isDefaultView: false });
  },

  /**
   * Resets the timeline to default view.
   */
  resetView: () => {
    set({ isDefaultView: true });
  },

  /**
   * Starts the autoplay slideshow.
   * Advances the year by stepSize at each delay interval.
   */
  startAutoplay: () => {
    // Clear any existing interval
    if (autoplayIntervalId !== null) {
      clearInterval(autoplayIntervalId);
    }

    const { autoplayConfig } = get();
    const isReverse = autoplayConfig.direction === 'reverse';

    // A year picked just before pressing play is part of the autoplay, not a change of its own
    cancelBundledEvent('year_change');
    trackEvent('autoplay_start', {
      start_year: autoplayConfig.startYear,
      end_year: autoplayConfig.endYear,
      step_years: autoplayConfig.stepSize,
      delay_ms: autoplayConfig.delay,
      direction: autoplayConfig.direction,
      repeat: autoplayConfig.repeat,
    });

    // When reversed, startYear is treated as "higher bound" (where we begin)
    // and endYear as "lower bound" (where we stop/loop).
    const beginYear = isReverse
      ? Math.max(autoplayConfig.startYear, autoplayConfig.endYear)
      : autoplayConfig.startYear;

    // Set initial year to start year
    set({
      isAutoplayActive: true,
      selectedYear: clampYear(beginYear),
      isAutoplayMenuOpen: false, // Close menu when starting
    });

    // Start the interval
    autoplayIntervalId = setInterval(() => {
      const state = get();
      const { selectedYear, autoplayConfig: config, isAutoplayActive } = state;

      // Safety check - stop if autoplay was deactivated
      if (!isAutoplayActive) {
        if (autoplayIntervalId !== null) {
          clearInterval(autoplayIntervalId);
          autoplayIntervalId = null;
        }
        return;
      }

      const reverse = config.direction === 'reverse';
      const step = reverse ? -Math.abs(config.stepSize) : Math.abs(config.stepSize);
      const nextYear = selectedYear + step;

      // Determine the finish boundary and the loop-restart year
      const lo = Math.min(config.startYear, config.endYear);
      const hi = Math.max(config.startYear, config.endYear);
      const done = reverse ? nextYear < lo : nextYear > hi;
      const restartYear = reverse ? hi : lo;

      if (done) {
        if (config.repeat) {
          set({ selectedYear: clampYear(restartYear) });
        } else {
          if (autoplayIntervalId !== null) {
            clearInterval(autoplayIntervalId);
            autoplayIntervalId = null;
          }
          set({ isAutoplayActive: false });
        }
      } else {
        set({ selectedYear: clampYear(nextYear) });
      }
    }, autoplayConfig.delay);
  },

  /**
   * Stops the autoplay slideshow.
   */
  stopAutoplay: () => {
    if (autoplayIntervalId !== null) {
      clearInterval(autoplayIntervalId);
      autoplayIntervalId = null;
    }
    set({ isAutoplayActive: false });
  },

  /**
   * Ends a running "Play its history": `useStoryPlay` ends its play when the
   * flag goes off.
   */
  stopStoryPlay: () => {
    if (get().isStoryPlayActive) set({ isStoryPlayActive: false });
  },

  /**
   * Updates the autoplay configuration.
   *
   * @param config - Partial configuration to merge
   */
  setAutoplayConfig: (config: Partial<AutoplayConfig>) => {
    set((state) => ({
      autoplayConfig: {
        ...state.autoplayConfig,
        ...config,
        // Ensure years are clamped
        startYear: config.startYear !== undefined
          ? clampYear(config.startYear)
          : state.autoplayConfig.startYear,
        endYear: config.endYear !== undefined
          ? clampYear(config.endYear)
          : state.autoplayConfig.endYear,
      },
    }));
  },

  /**
   * Sets the epic items for display on the timeline.
   *
   * @param items - Array of epic items
   */
  setEpicItems: (items: EpicItem[]) => {
    set({ epicItems: items });
  },

  /**
   * Loads epic items from the API and stores them in state.
   * Fetches all epic types (wars, discoveries, persons) and transforms
   * the API response to EpicItem format.
   * Requirements: 6.1
   */
  loadEpicItems: async () => {
    try {
      console.log('[Timeline] Loading epic items from API...');
      
      // Fetch all epic items from the API
      // The response may include a battles-by-wars mapping object as the first element
      // when 'ew' subtype is included, so we use unknown[] and filter
      const data = await apiClient.get<unknown>(EPICS.GET_ALL);
      const response: unknown[] = Array.isArray(data) ? data : [];
      
      console.log('[Timeline] API response received, total items:', response.length);
      
      // Extract battles-by-wars mapping (first element if it's not an epic item)
      let battlesMapping: BattlesMapping = {};
      if (response.length > 0) {
        const firstItem = response[0];
        if (isRecord(firstItem) && !('_id' in firstItem)) {
          battlesMapping = firstItem as BattlesMapping;
        }
      }
      
      // Filter out any non-epic objects (like the battles-by-wars mapping)
      // and transform to EpicItem format. An id the list already has is
      // skipped: the timeline refuses a second item with the same id.
      const seenIds = new Set<string>();
      const epicItems = response
        .filter((item): item is EpicApiResponse => isEpicApiResponse(item))
        .filter((item) => {
          if (seenIds.has(item._id)) return false;
          seenIds.add(item._id);
          return true;
        })
        .map(transformApiResponseToEpicItem);
      
      console.log('[Timeline] Transformed epic items:', epicItems.length);
      if (epicItems.length > 0) {
        console.log('[Timeline] Sample epic item:', epicItems[0]);
      }
      
      set({ epicItems, battlesMapping });
    } catch (error) {
      // Log error but don't throw - set empty array on failure
      console.error('[Timeline] Failed to load epic items:', error);
      set({ epicItems: [] });
    }
  },

  /**
   * Sets the filter state for a specific epic type.
   * Requirements: 7.3, 7.4
   *
   * @param type - The epic type to filter
   * @param enabled - Whether the type should be visible
   */
  setEpicFilter: (type: EpicType, enabled: boolean) => {
    set((state) => ({
      epicFilters: {
        ...state.epicFilters,
        [type]: enabled,
      },
    }));
    syncEpicFiltersToURL(get().epicFilters);
  },

  /**
   * Sets all epic filters to the same value.
   * Requirements: 7.3, 7.4
   *
   * @param enabled - Whether all types should be visible
   */
  setAllEpicFilters: (enabled: boolean) => {
    set({
      epicFilters: {
        war: enabled,
        empire: enabled,
        religion: enabled,
        culture: enabled,
        person: enabled,
        other: enabled,
      },
    });
    syncEpicFiltersToURL(get().epicFilters);
  },

  /**
   * Returns epic items filtered by the current filter state.
   * Maps epic subtypes to EpicType categories.
   * Requirements: 7.3
   *
   * @returns Filtered array of epic items
   */
  getFilteredEpicItems: (): EpicItem[] => {
    const { epicItems, epicFilters } = get();
    
    return epicItems.filter((item) => {
      // Map subtype to EpicType category
      const epicType = mapSubtypeToEpicType(item.subtype);
      return epicFilters[epicType];
    });
  },

  /**
   * Toggles the epic search open state.
   */
  toggleSearch: () => {
    set((state) => ({
      isSearchOpen: !state.isSearchOpen,
      // Close other menus when opening search
      isAutoplayMenuOpen: state.isSearchOpen ? state.isAutoplayMenuOpen : false,
      isYearDialogOpen: state.isSearchOpen ? state.isYearDialogOpen : false,
    }));
  },

  /**
   * Toggles the autoplay menu open state.
   */
  toggleAutoplayMenu: () => {
    set((state) => ({
      isAutoplayMenuOpen: !state.isAutoplayMenuOpen,
      // Close other menus when opening autoplay menu
      isSearchOpen: state.isAutoplayMenuOpen ? state.isSearchOpen : false,
      isYearDialogOpen: state.isAutoplayMenuOpen ? state.isYearDialogOpen : false,
    }));
  },

  /**
   * Toggles the year dialog open state.
   */
  toggleYearDialog: () => {
    set((state) => ({
      isYearDialogOpen: !state.isYearDialogOpen,
      // Close other menus when opening year dialog
      isSearchOpen: state.isYearDialogOpen ? state.isSearchOpen : false,
      isAutoplayMenuOpen: state.isYearDialogOpen ? state.isAutoplayMenuOpen : false,
    }));
  },

  /**
   * Closes all menus and dialogs.
   */
  closeAllMenus: () => {
    set({
      isSearchOpen: false,
      isAutoplayMenuOpen: false,
      isYearDialogOpen: false,
    });
  },
}));

// Export for testing purposes
export { autoplayIntervalId };
