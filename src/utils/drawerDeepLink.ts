/**
 * Opening the right drawer from a `?type=area|marker&value=…` link.
 *
 * The drawer opens only for a province, entity or marker the data loaded for
 * the link's year has, and shows that data's name and article: nothing of the
 * drawer comes from the URL itself. Until the data is there the link waits
 * (`PendingDeepLink`); a link that matches nothing opens nothing and is
 * removed from the URL, while the map loads as usual.
 *
 * A marker link can name a marker beyond the visitor's marker limit (shared
 * from the `high` detail level, opened on a phone): then the year's markers
 * are looked up as the `high` level loads them, with the same request.
 */

import { apiClient } from '../api/client';
import { MARKERS } from '../api/endpoints';
import { sanitizeMarkers } from '../api/sanitize';
import type { Marker } from '../api/types';
import { useMapStore } from '../stores/mapStore';
import { useTimelineStore } from '../stores/timelineStore';
import { useUIStore, type DrawerContent } from '../stores/uiStore';
import { resolveAreaDeepLink, resolveMarkerDeepLink } from './areaDeepLink';
import { DETAIL_LEVEL_PRESETS } from './detailLevelUtils';
import { clearURLParams, parseURLState, type URLState } from './urlStateUtils';

/** The marker limit of the `high` detail level, the most markers a year is loaded with. */
const FULL_MARKER_LIMIT = DETAIL_LEVEL_PRESETS.high.markerLimit;

/** A drawer link from the URL, waiting for its data. */
export interface PendingDeepLink {
  type: 'area' | 'marker';
  value: string;
  /** Year the link is for: its province, entity or marker is looked up in that year's data */
  year: number;
  /** Drawer content when the link was read; a different one means the user selected something */
  drawerContent: DrawerContent | null;
}

/** The drawer link of `urlState`, for `year`; null if the URL has none. */
export function createPendingDeepLink(urlState: URLState, year: number): PendingDeepLink | null {
  if (!urlState.type || !urlState.value) return null;
  return {
    type: urlState.type,
    value: urlState.value,
    year,
    drawerContent: useUIStore.getState().rightDrawerContent,
  };
}

/**
 * The drawer content for a link, from the data loaded for its year: null if
 * that data has no such province, entity or marker, undefined while it is
 * still loading.
 */
export function resolveDeepLink(pending: PendingDeepLink): DrawerContent | null | undefined {
  const map = useMapStore.getState();
  if (pending.type === 'area') {
    const areaData = map.areaDataCache.get(pending.year);
    if (!map.metadata || !areaData) return undefined;
    return resolveAreaDeepLink(
      pending.value,
      map.activeColor,
      areaData,
      map.metadata,
      map.getEntityWiki,
      map.provincesGeoJSON?.features
    );
  }
  if (map.markersYear !== pending.year || map.isLoadingMarkers) return undefined;
  return resolveMarkerDeepLink(pending.value, map.markers);
}

/**
 * Whether a waiting link still applies: the user has not moved to another
 * year, selected something else, or closed it (which removes it from the URL).
 */
function isDeepLinkCurrent(pending: PendingDeepLink): boolean {
  const urlState = parseURLState();
  return (
    pending.year === useTimelineStore.getState().selectedYear &&
    pending.drawerContent === useUIStore.getState().rightDrawerContent &&
    urlState.type === pending.type &&
    urlState.value === pending.value
  );
}

/**
 * Whether the loaded markers may lack some of the year's: the API sent as many
 * as the visitor's marker limit allows, and that limit is below the `high` one.
 */
function markersMayBeTruncated(): boolean {
  const { markers, markerLimit } = useMapStore.getState();
  return markerLimit < FULL_MARKER_LIMIT && markers.length >= markerLimit;
}

/** The markers of one year as the `high` detail level loads them (the last year asked for). */
let fullMarkerList: { year: number; request: Promise<Marker[] | null> } | null = null;

function loadFullMarkerList(year: number): Promise<Marker[] | null> {
  if (fullMarkerList?.year !== year) {
    const request = apiClient
      .get<unknown>(MARKERS.GET_BY_YEAR_WITH_LIMIT(year, FULL_MARKER_LIMIT))
      .then((data) => sanitizeMarkers(data))
      .catch((error: unknown) => {
        console.warn('[Drawer link] Could not load the markers of the year:', error);
        if (fullMarkerList?.request === request) fullMarkerList = null;
        return null;
      });
    fullMarkerList = { year, request };
  }
  return fullMarkerList.request;
}

/** For tests: forgets the marker list loaded for a link. */
export function resetDeepLinkMarkers(): void {
  fullMarkerList = null;
}

/**
 * Opens the drawer for `pending` if its data is there, else keeps it in `ref`
 * until it is (call again when the data changes). A link that no longer
 * applies is dropped; one that matches nothing opens nothing and is removed
 * from the URL. A marker beyond the visitor's marker limit is looked up in
 * the year's full marker list first; if that can't be loaded, the link stays
 * in the URL and opens nothing.
 */
export function processDeepLink(
  ref: { current: PendingDeepLink | null },
  pending: PendingDeepLink | null,
  openRightDrawer: (content: DrawerContent) => void
): void {
  ref.current = null;
  if (!pending || !isDeepLinkCurrent(pending)) return;
  const resolved = resolveDeepLink(pending);
  if (resolved === undefined) {
    ref.current = pending;
  } else if (resolved) {
    openRightDrawer(resolved);
  } else if (pending.type === 'marker' && markersMayBeTruncated()) {
    ref.current = pending;
    void loadFullMarkerList(pending.year).then((markers) => {
      // Handled meanwhile, or replaced by another link
      if (ref.current !== pending) return;
      ref.current = null;
      if (!markers || !isDeepLinkCurrent(pending)) return;
      const content = resolveMarkerDeepLink(pending.value, markers);
      if (content) openRightDrawer(content);
      else clearURLParams(['type', 'value']);
    });
  } else {
    clearURLParams(['type', 'value']);
  }
}
