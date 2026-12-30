import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import * as turf from '@turf/turf';
import type { Feature, MultiPolygon, Polygon } from 'geojson';
import { useMapStore, getOwnProvinceData, DIMENSION_INDEX } from '../../../stores/mapStore';
import { useTimelineStore } from '../../../stores/timelineStore';
import type { Marker } from '../../../api/types';
import { isValidYear, MIN_YEAR, MAX_YEAR } from '../../../utils/yearUtils';
import { useIsMobile } from '../../../hooks/useIsMobile';
import { cancelBundledEvent, trackEvent, trackEventBundled } from '../../../analytics/trackEvent';
import {
  normalizeForSearch,
  searchableMarkers,
  searchProvinces,
  searchMarkers,
  type ProvinceMatch,
} from '../../../utils/placeSearch';
import { cards, type StoryCard } from '../../../utils/storyPreview';
import { storyLink } from '../StoriesContent/storyLink';
import styles from './SearchContent.module.css';

export interface SearchContentProps {
  onClose?: () => void;
  className?: string;
  testId?: string;
}

const PROVINCE_FLY_ZOOM = 5;
const MARKER_FLY_ZOOM = 6;
const FLY_DURATION_MS = 1500;
/** Shorter queries are a search still being typed; they are not reported to analytics. */
const MIN_TRACKED_QUERY_LENGTH = 2;

function getProvinceCentroid(
  feature: Feature<Polygon | MultiPolygon>
): [number, number] | null {
  try {
    const c = turf.centroid(feature);
    const lng = c.geometry.coordinates[0];
    const lat = c.geometry.coordinates[1];
    if (
      typeof lng === 'number' &&
      typeof lat === 'number' &&
      Number.isFinite(lng) &&
      Number.isFinite(lat)
    ) {
      return [lng, lat];
    }
  } catch {
    return null;
  }
  return null;
}

export const SearchContent: React.FC<SearchContentProps> = ({
  onClose,
  className,
  testId = 'search-content',
}) => {
  const { t } = useTranslation();
  const yearRef = useRef<HTMLInputElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');

  const provincesGeoJSON = useMapStore((s) => s.provincesGeoJSON);
  const currentAreaData = useMapStore((s) => s.currentAreaData);
  const markers = useMapStore((s) => s.markers);
  const markersYear = useMapStore((s) => s.markersYear);
  const cities = useMapStore((s) => s.cities);
  const citiesLoading = useMapStore((s) => s.citiesStatus === 'loading');
  const modernLabels = useMapStore((s) => s.labelNameMode === 'modern');
  const selectedYear = useTimelineStore((s) => s.selectedYear);
  const isMobile = useIsMobile();

  // Phones: the drawer overlays the map instead of pushing it aside, so it
  // closes after a selection to show where the map went. On desktop it stays
  // open, so the user can keep searching.
  const closeOnPhone = useCallback(() => {
    if (isMobile) onClose?.();
  }, [isMobile, onClose]);

  // Focus the input when the drawer opens. The drawer slides in with a
  // `visibility` transition and is still hidden in its first frame, where the
  // browser refuses the focus, so try again on the following frames.
  useEffect(() => {
    let frame = 0;
    let attempts = 0;
    const focusInput = () => {
      const input = inputRef.current;
      if (!input) return;
      input.focus({ preventScroll: true });
      if (document.activeElement !== input && attempts < 30) {
        attempts += 1;
        frame = requestAnimationFrame(focusInput);
      }
    };
    focusInput();
    return () => {
      cancelAnimationFrame(frame);
    };
  }, []);

  const features = useMemo<readonly Feature<Polygon | MultiPolygon>[]>(
    () => provincesGeoJSON?.features ?? [],
    [provincesGeoJSON]
  );

  const provinceMatches = useMemo(
    () => searchProvinces(query, features, currentAreaData),
    [query, features, currentAreaData]
  );
  const destinations = useMemo(
    () => searchableMarkers(
      markersYear === selectedYear ? markers : [],
      modernLabels ? [] : cities,
      selectedYear
    ),
    [markers, markersYear, cities, modernLabels, selectedYear]
  );
  const markerMatches = useMemo(() => searchMarkers(query, destinations), [query, destinations]);

  // One explicit destination per empire. Prefer the selected year if curated.
  const storyQuery = normalizeForSearch(query);
  const stories = new Map<string, { card: StoryCard; name: string }>();
  if (storyQuery.length >= 2) {
    for (const card of cards) {
      const key = `nav.empires.${card.ruler}`;
      const name = t(key);
      const labels = [name, t(key, { lng: 'en' })];
      if (!labels.some((label) => normalizeForSearch(label).includes(storyQuery))) continue;
      if (!stories.has(card.ruler) || card.year === selectedYear) {
        stories.set(card.ruler, { card, name });
      }
    }
  }

  // `search` event: one per query the visitor paused on. It carries the length
  // of the query and the number of results, not the text, which can be anything.
  const resultCount = provinceMatches.length + markerMatches.length + stories.size;
  // The count can still change during the pause (markers of the year arrive
  // late), so the event reads it when it is sent.
  const resultCountRef = useRef(resultCount);
  useEffect(() => {
    resultCountRef.current = resultCount;
  }, [resultCount]);
  const reportedQueryRef = useRef('');
  useEffect(() => {
    const term = query.trim();
    if (term.length < MIN_TRACKED_QUERY_LENGTH) {
      cancelBundledEvent('search');
      reportedQueryRef.current = '';
      return;
    }
    // Same query, other results (the year changed): not a new search
    if (reportedQueryRef.current === term) return;
    reportedQueryRef.current = term;
    trackEventBundled('search', () => ({
      query_length: term.length,
      result_count: resultCountRef.current,
    }));
  }, [query]);

  const inViewProvinces = provinceMatches.filter((p) => p.inCurrentYear);
  const acrossTimeProvinces = provinceMatches.filter((p) => !p.inCurrentYear);

  const featureById = useMemo(() => {
    const map = new Map<string, Feature<Polygon | MultiPolygon>>();
    for (const feature of features) {
      const props = feature.properties;
      const id =
        (props?.['name'] as string | undefined) ?? (props?.['id'] as string | undefined);
      if (id && !map.has(id)) {
        map.set(id, feature);
      }
    }
    return map;
  }, [features]);

  const handleProvinceSelect = useCallback(
    (match: ProvinceMatch) => {
      const feature = featureById.get(match.id);
      if (!feature) return;
      const centroid = getProvinceCentroid(feature);

      // We deliberately do NOT update URL state with type/value here, since that
      // would trigger the right drawer to open — searching is a "fly to + select" flow.
      const map = useMapStore.getState();
      map.selectProvince(match.id);
      trackEvent('select_area', {
        area_id: match.id,
        area_type: 'province',
        dimension: map.activeColor,
        year: useTimelineStore.getState().selectedYear,
        method: 'search',
      });

      // Outline the province's entity (ruler, culture or religion of the active
      // area colour), as a click on the province does in MapView; selectProvince
      // alone draws nothing. A province without an entity (not in this year's
      // data, population colouring) gets no outline, and the one an earlier
      // selection left is removed so it does not point at another place.
      const provinceData = getOwnProvinceData(map.currentAreaData, match.id);
      const entityValue =
        map.activeColor === 'population'
          ? undefined
          : provinceData?.[DIMENSION_INDEX[map.activeColor]];
      if (typeof entityValue === 'string' && entityValue !== '') {
        map.calculateEntityOutline(entityValue, map.activeColor);
      } else {
        map.clearEntityOutline();
      }

      if (centroid) {
        map.flyTo({
          longitude: centroid[0],
          latitude: centroid[1],
          zoom: PROVINCE_FLY_ZOOM,
          duration: FLY_DURATION_MS,
        });
      }
      closeOnPhone();
    },
    [featureById, closeOnPhone]
  );

  const handleMarkerSelect = useCallback(
    (marker: Marker) => {
      // Marker.coo is typed as a fixed-length tuple, but real responses sometimes
      // omit it. Validate at runtime through unknown to bypass the static type.
      const rawCoo = (marker as unknown as { coo?: unknown }).coo;
      if (!Array.isArray(rawCoo) || rawCoo.length < 2) return;
      const lng = Number(rawCoo[0]);
      const lat = Number(rawCoo[1]);
      if (!Number.isFinite(lng) || !Number.isFinite(lat)) return;
      trackEvent('select_marker', {
        marker_id: marker._id,
        marker_type: marker.type,
        year: useTimelineStore.getState().selectedYear,
        method: 'search',
      });
      // Same as province selection: fly to without auto-opening the right drawer.
      useMapStore.getState().flyTo({
        longitude: lng,
        latitude: lat,
        zoom: MARKER_FLY_ZOOM,
        duration: FLY_DURATION_MS,
      });
      closeOnPhone();
    },
    [closeOnPhone]
  );

  // Keep the search and its text in place. Only an explicit submission may
  // move the timeline, and a year change must not count as another query.
  const submitYear = (event: React.SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const year = yearRef.current?.valueAsNumber;
    if (year === undefined || !Number.isInteger(year) || !isValidYear(year)) return;
    const timeline = useTimelineStore.getState();
    if (timeline.selectedYear !== year) {
      timeline.stopAutoplay();
      timeline.stopStoryPlay();
      timeline.setYear(year);
    }
    inputRef.current?.focus();
  };

  const handleClear = useCallback(() => {
    setQuery('');
    inputRef.current?.focus();
  }, []);

  const placeholder = t('search.placeholder', 'Search places, cities, regions…');
  const trimmedQuery = query.trim();
  const hasQuery = trimmedQuery.length > 0;
  const hasAnyMatch = resultCount > 0;

  return (
    <div
      className={[styles['searchContent'], className].filter(Boolean).join(' ')}
      data-testid={testId}
    >
      <div className={styles['banner']}>
        <div className={styles['bannerTitle']}>
          <span>{t('nav.search', 'Search')}</span>
        </div>
        {onClose && (
          <div className={styles['bannerClose']}>
            <button
              type="button"
              onClick={onClose}
              aria-label={t('search.close', 'Close search')}
              data-testid="search-close-button"
            >
              <svg
                viewBox="0 0 24 24"
                className={styles['chevronLeft']}
                aria-hidden="true"
              >
                <path
                  d="M15.41 7.41L14 6l-6 6 6 6 1.41-1.41L10.83 12z"
                  fill="currentColor"
                />
              </svg>
            </button>
          </div>
        )}
      </div>

      <div className={styles['inputWrapper']}>
        <svg
          viewBox="0 0 24 24"
          className={styles['inputIcon']}
          aria-hidden="true"
          fill="currentColor"
        >
          <path d="M15.5 14h-.79l-.28-.27C15.41 12.59 16 11.11 16 9.5 16 5.91 13.09 3 9.5 3S3 5.91 3 9.5 5.91 16 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z" />
        </svg>
        <input
          ref={inputRef}
          type="search"
          className={styles['input']}
          placeholder={placeholder}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label={placeholder}
          data-testid="search-input"
          autoComplete="off"
          spellCheck={false}
        />
        {hasQuery && (
          <button
            type="button"
            className={styles['clearButton']}
            onClick={handleClear}
            aria-label={t('search.clear', 'Clear search')}
            data-testid="search-clear-button"
          >
            ×
          </button>
        )}
      </div>

      <div className={styles['results']} data-testid="search-results">
        {!hasQuery && (
          <p className={styles['hint']}>
            {t(
              'search.hint',
              'Type a placename to find provinces, cities, and historical landmarks. Selecting a result moves the map there.'
            )}
          </p>
        )}

        {hasQuery && citiesLoading && !modernLabels && (
          <p role="status" className={styles['hint']}>{t('common.loading')}</p>
        )}
        {hasQuery && !hasAnyMatch && (!citiesLoading || modernLabels) && (
          <div className={styles['empty']} data-testid="search-empty">
            <p role="status">
              {t('search.empty')} {t('search.yearScope', {
                year: selectedYear < 0
                  ? t('common.yearBce', { year: Math.abs(selectedYear) })
                  : String(selectedYear),
              })}
            </p>
            <form className={styles['yearForm']} onSubmit={submitYear}>
              <input
                key={selectedYear}
                ref={yearRef}
                type="number"
                required
                min={MIN_YEAR}
                max={MAX_YEAR}
                step={1}
                defaultValue={selectedYear}
                aria-label={t('timeline.yearDialog.enterYear')}
                onFocus={(event) => { event.currentTarget.select(); }}
                onKeyDown={(event) => {
                  if (event.key !== 'Escape') return;
                  event.preventDefault();
                  event.stopPropagation();
                  event.currentTarget.value = String(selectedYear);
                  inputRef.current?.focus();
                }}
              />
              <button type="submit">{t('timeline.yearDialog.submit')}</button>
            </form>
          </div>
        )}

        {hasQuery && !hasAnyMatch && modernLabels && (
          <button
            type="button"
            className={styles['resultItem']}
            onClick={() => useMapStore.getState().setLabelNameMode('historical')}
          >
            {t('layers.mapLabels')} → {t('layers.labelModes.historical')}
          </button>
        )}

        {stories.size > 0 && (
          <>
            <div className={styles['groupTitle']}>{t('nav.storiesTitle')}</div>
            <ul className={styles['groupList']}>
              {Array.from(stories.values(), ({ card, name }) => (
                <li key={card.ruler}>
                  <a
                    className={styles['resultItem']}
                    data-testid={`search-story-${card.ruler}`}
                    {...storyLink(card, isMobile, () => onClose?.())}
                  >
                    <span className={styles['resultName']}>{name}</span>
                    <span className={styles['resultMeta']}>{card.year} →</span>
                  </a>
                </li>
              ))}
            </ul>
          </>
        )}

        {inViewProvinces.length + markerMatches.length > 0 && (
          <>
            <div className={styles['groupTitle']}>
              {t('search.inView', 'In view')} · {String(selectedYear)}
            </div>
            <ul className={styles['groupList']}>
              {inViewProvinces.map((match) => (
                <li key={`p-${match.id}`}>
                  <button
                    type="button"
                    className={styles['resultItem']}
                    onClick={() => handleProvinceSelect(match)}
                    data-testid={`search-province-${match.id}`}
                  >
                    <svg
                      viewBox="0 0 24 24"
                      className={styles['resultIcon']}
                      aria-hidden="true"
                      fill="currentColor"
                    >
                      <path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5a2.5 2.5 0 010-5 2.5 2.5 0 010 5z" />
                    </svg>
                    <span className={styles['resultName']}>{match.name}</span>
                    <span className={styles['resultMeta']}>
                      {t('search.province', 'Province')}
                    </span>
                  </button>
                </li>
              ))}
              {markerMatches.map(({ marker }) => (
                <li key={`m-${marker._id}`}>
                  <button
                    type="button"
                    className={styles['resultItem']}
                    onClick={() => handleMarkerSelect(marker)}
                    data-testid={`search-marker-${marker._id}`}
                  >
                    <svg
                      viewBox="0 0 24 24"
                      className={styles['resultIcon']}
                      aria-hidden="true"
                      fill="currentColor"
                    >
                      <path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5a2.5 2.5 0 010-5 2.5 2.5 0 010 5z" />
                    </svg>
                    <span className={styles['resultName']}>{marker.name}</span>
                    <span className={styles['resultMeta']}>
                      {marker.type === 'c'
                        ? t('layers.markerTypes.city')
                        : marker.year ? String(marker.year) : t('search.marker', 'Marker')}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}

        {acrossTimeProvinces.length > 0 && (
          <>
            <div className={styles['groupTitle']}>
              {t('search.acrossHistory', 'Across history')}
            </div>
            <ul className={styles['groupList']}>
              {acrossTimeProvinces.map((match) => (
                <li key={`pa-${match.id}`}>
                  <button
                    type="button"
                    className={styles['resultItem']}
                    onClick={() => handleProvinceSelect(match)}
                    data-testid={`search-province-other-${match.id}`}
                  >
                    <svg
                      viewBox="0 0 24 24"
                      className={styles['resultIcon']}
                      aria-hidden="true"
                      fill="currentColor"
                    >
                      <path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5a2.5 2.5 0 010-5 2.5 2.5 0 010 5z" />
                    </svg>
                    <span className={styles['resultName']}>{match.name}</span>
                    <span className={styles['resultMeta']}>
                      {t('search.otherYear', 'Other year')}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </div>
  );
};

export default SearchContent;
