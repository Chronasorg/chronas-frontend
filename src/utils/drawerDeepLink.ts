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
import {
  clearURLParams,
  getRawURLParam,
  isValidStoryParam,
  parseURLState,
  updateURLState,
  type URLState,
} from './urlStateUtils';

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
  /** The ruler of a shared story link (`story`), checked against the metadata when resolved */
  story?: string;
}

/** The drawer link of `urlState`, for `year`; null if the URL has none. */
export function createPendingDeepLink(urlState: URLState, year: number): PendingDeepLink | null {
  if (!urlState.type || !urlState.value) return null;
  return {
    type: urlState.type,
    value: urlState.value,
    year,
    drawerContent: useUIStore.getState().rightDrawerContent,
    ...(urlState.type === 'area' && urlState.story !== undefined ? { story: urlState.story } : {}),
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
      map.provincesGeoJSON?.features,
      pending.story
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
 * Removes a link that no longer applies from the URL if the visitor only moved
 * to another year: the drawer and the URL are as they were when it was read,
 * so the URL (and a copied link) would name a drawer that is not open. A
 * selection writes its own link and closing the drawer removes it, so then the
 * URL stays as it is.
 */
function clearLinkLeftForAnotherYear(pending: PendingDeepLink): void {
  const urlState = parseURLState();
  if (
    pending.year !== useTimelineStore.getState().selectedYear &&
    pending.drawerContent === useUIStore.getState().rightDrawerContent &&
    urlState.type === pending.type &&
    urlState.value === pending.value
  ) {
    clearURLParams(['type', 'value']);
  }
}

/**
 * Whether the loaded markers may lack some of the year's: the API sent as many
 * records as the visitor's marker limit allows (the markers kept and those
 * sanitizeMarkers left out), and that limit is below the `high` one.
 */
function markersMayBeTruncated(): boolean {
  const { markers, markersDropped, markerLimit } = useMapStore.getState();
  return markerLimit < FULL_MARKER_LIMIT && markers.length + markersDropped >= markerLimit;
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

/**
 * The marker link that waits for its year's markers, and how to stop following
 * them. App re-renders, and checks a waiting link again, when the metadata, the
 * area data, the color or the year change, but not when markers load (they do
 * with every year step), so the map store is followed here while such a link waits.
 */
let markerWatch: { pending: PendingDeepLink; unsubscribe: () => void } | null = null;

function stopWatchingMarkers(): void {
  markerWatch?.unsubscribe();
  markerWatch = null;
}

/** Checks `pending` again whenever the markers change, until it is handled or replaced. */
function watchMarkers(
  ref: { current: PendingDeepLink | null },
  pending: PendingDeepLink,
  openRightDrawer: (content: DrawerContent) => void
): void {
  if (markerWatch?.pending === pending) return;
  stopWatchingMarkers();
  const unsubscribe = useMapStore.subscribe((state, previous) => {
    if (
      state.markers === previous.markers &&
      state.markersYear === previous.markersYear &&
      state.isLoadingMarkers === previous.isLoadingMarkers
    ) {
      return;
    }
    if (ref.current === pending) processDeepLink(ref, pending, openRightDrawer);
    else stopWatchingMarkers();
  });
  markerWatch = { pending, unsubscribe };
}

/** For tests: forgets the marker list loaded for a link and stops following the markers. */
export function resetDeepLinkMarkers(): void {
  fullMarkerList = null;
  stopWatchingMarkers();
}

/** Drops the link that waits in `ref`, if any (App unmounts). */
export function cancelDeepLink(ref: { current: PendingDeepLink | null }): void {
  ref.current = null;
  stopWatchingMarkers();
}

/**
 * Opens the drawer for `pending` if its data is there, else keeps it in `ref`
 * until it is: call again when the metadata, the area data, the color or the
 * year change (a marker link follows the markers itself, see watchMarkers). A
 * link that no longer applies is dropped, and removed from the URL if the
 * visitor only moved to another year; one that matches nothing opens nothing
 * and is removed from the URL. A marker beyond the visitor's marker limit is
 * looked up in the year's full marker list first; if that can't be loaded,
 * the link stays in the URL and opens nothing.
 */
export function processDeepLink(
  ref: { current: PendingDeepLink | null },
  pending: PendingDeepLink | null,
  openRightDrawer: (content: DrawerContent) => void
): void {
  handleDeepLink(ref, pending, openRightDrawer);
  // The URL keeps the `story` of a waiting area link, so a reload (or React's
  // second mount in development) reads it again, and else that of the story
  // the drawer shows: none once a link opened another drawer, was dropped or
  // named a ruler the metadata lacks, and never a malformed one.
  const waiting = ref.current;
  syncStoryParam(
    waiting?.type === 'area' ? waiting.story : storyOf(useUIStore.getState().rightDrawerContent)
  );
}

/** The ruler of the story `content` keeps (a shared story link), if any. */
function storyOf(content: DrawerContent | null): string | undefined {
  return content?.type === 'area' ? content.storyRulerId : undefined;
}

/**
 * Writes `story` into the URL, or removes the parameter (also an empty or
 * overlong one parseURLState leaves out) when there is none to keep.
 */
function syncStoryParam(story: string | undefined): void {
  const raw = getRawURLParam('story');
  if (story === undefined || !isValidStoryParam(story)) {
    if (raw !== null) clearURLParams(['story']);
  } else if (raw !== story) {
    updateURLState({ story });
  }
}

/**
 * Keeps the URL's `story` in step with the drawer (issue #116): while it shows
 * the story of a shared link the URL names its ruler, so a reload, a copy of
 * the address or a return to this history entry opens that story again;
 * closing the drawer or another selection removes it, so Settings never
 * shares a story that is not shown. Returns the unsubscribe.
 */
export function followStoryParam(): () => void {
  return useUIStore.subscribe((state, previous) => {
    if (state.rightDrawerContent !== previous.rightDrawerContent) {
      syncStoryParam(storyOf(state.rightDrawerContent));
    }
  });
}

/** processDeepLink without its `story` cleanup. */
function handleDeepLink(
  ref: { current: PendingDeepLink | null },
  pending: PendingDeepLink | null,
  openRightDrawer: (content: DrawerContent) => void
): void {
  ref.current = null;
  if (!pending || !isDeepLinkCurrent(pending)) {
    stopWatchingMarkers();
    if (pending) clearLinkLeftForAnotherYear(pending);
    return;
  }
  const resolved = resolveDeepLink(pending);
  if (resolved === undefined && pending.type === 'marker') {
    watchMarkers(ref, pending, openRightDrawer);
  } else {
    stopWatchingMarkers();
  }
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
      if (!markers || !isDeepLinkCurrent(pending)) {
        clearLinkLeftForAnotherYear(pending);
        return;
      }
      const content = resolveMarkerDeepLink(pending.value, markers);
      if (content) openRightDrawer(content);
      else clearURLParams(['type', 'value']);
    });
  } else {
    clearURLParams(['type', 'value']);
  }
}
