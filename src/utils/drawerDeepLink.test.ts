import { describe, it, expect, beforeEach, vi } from 'vitest';
import { useMapStore, type AreaData, type EntityMetadata } from '../stores/mapStore';
import { useTimelineStore } from '../stores/timelineStore';
import { useUIStore, type DrawerContent } from '../stores/uiStore';
import type { Marker } from '../api/types';
import {
  createPendingDeepLink,
  processDeepLink,
  resolveDeepLink,
  type PendingDeepLink,
} from './drawerDeepLink';
import { parseURLState } from './urlStateUtils';

const areaData: AreaData = { Athens: ['BYZ', 'greek', 'orthodox', 'Athens', 1000] };
const metadata: EntityMetadata = {
  ruler: { BYZ: { name: 'Byzantine Empire', color: 'rgb(1,2,3)', wiki: 'Byzantine_Empire' } },
  culture: { greek: { name: 'Greek', color: 'rgb(1,2,3)', wiki: 'Greeks' } },
  religion: {},
  religionGeneral: {},
};
const marker: Marker = {
  _id: 'Battle_of_Hastings',
  name: 'Battle of Hastings',
  type: 'b',
  year: 1066,
  coo: [0.5, 50.9],
};

function goTo(hash: string): void {
  window.history.replaceState({}, '', `${window.location.origin}/${hash}`);
}

/** The pending link for the current URL, as App creates it. */
function pendingFor(year = 1000): PendingDeepLink | null {
  return createPendingDeepLink(parseURLState(), year);
}

function loadAreaData(year = 1000): void {
  useMapStore.setState({
    metadata,
    areaDataCache: new Map([[year, areaData]]),
    currentAreaData: areaData,
    activeColor: 'ruler',
  });
}

describe('drawer deep links', () => {
  let openRightDrawer: ReturnType<typeof vi.fn<(content: DrawerContent) => void>>;
  let ref: { current: PendingDeepLink | null };

  beforeEach(() => {
    useMapStore.setState({
      metadata: null,
      areaDataCache: new Map(),
      currentAreaData: null,
      markers: [],
      markersYear: null,
      isLoadingMarkers: false,
      provincesGeoJSON: null,
    });
    useTimelineStore.setState({ selectedYear: 1000 });
    useUIStore.setState({ rightDrawerOpen: false, rightDrawerContent: null });
    openRightDrawer = vi.fn<(content: DrawerContent) => void>();
    ref = { current: null };
    goTo('#/?year=1000');
  });

  it('reads no link from a URL without type and value', () => {
    expect(pendingFor()).toBeNull();
    goTo('#/?year=1000&type=area');
    expect(pendingFor()).toBeNull();
  });

  it('waits for the data, then opens the province from it', () => {
    goTo('#/?year=1000&type=area&value=Athens');
    processDeepLink(ref, pendingFor(), openRightDrawer);
    expect(openRightDrawer).not.toHaveBeenCalled();
    expect(ref.current).toMatchObject({ type: 'area', value: 'Athens', year: 1000 });

    loadAreaData();
    processDeepLink(ref, ref.current, openRightDrawer);
    expect(openRightDrawer).toHaveBeenCalledWith({
      type: 'area',
      provinceId: 'Athens',
      provinceName: 'Athens',
      wikiUrl: 'https://en.wikipedia.org/wiki/Byzantine_Empire',
    });
    expect(ref.current).toBeNull();
    // The link stays in the URL, as a map click leaves it
    expect(parseURLState()).toMatchObject({ type: 'area', value: 'Athens' });
  });

  it('opens nothing for a value the data does not have, and removes it from the URL', () => {
    goTo('#/?year=1000&type=area&value=Unknown%20Heading');
    loadAreaData();
    processDeepLink(ref, pendingFor(), openRightDrawer);
    expect(openRightDrawer).not.toHaveBeenCalled();
    expect(ref.current).toBeNull();
    expect(window.location.hash).toBe('#/?year=1000');
  });

  it('looks up the area data of the link year, not the year on screen', () => {
    goTo('#/?year=1000&type=area&value=Athens');
    useMapStore.setState({ metadata, areaDataCache: new Map([[1200, areaData]]) });
    expect(
      resolveDeepLink({ type: 'area', value: 'Athens', year: 1000, drawerContent: null })
    ).toBe(undefined);
  });

  it('opens a marker once the markers of the link year have loaded', () => {
    goTo('#/?year=1000&type=marker&value=Battle_of_Hastings');
    processDeepLink(ref, pendingFor(), openRightDrawer);
    expect(ref.current).not.toBeNull();

    useMapStore.setState({ markers: [marker], markersYear: 1000, isLoadingMarkers: true });
    processDeepLink(ref, ref.current, openRightDrawer);
    expect(openRightDrawer).not.toHaveBeenCalled();

    useMapStore.setState({ isLoadingMarkers: false });
    processDeepLink(ref, ref.current, openRightDrawer);
    expect(openRightDrawer).toHaveBeenCalledWith({ type: 'marker', marker });
  });

  it('opens nothing for a marker id that is not loaded', () => {
    goTo('#/?year=1000&type=marker&value=https%3A%2F%2Fexample.org%2F');
    useMapStore.setState({ markers: [marker], markersYear: 1000 });
    processDeepLink(ref, pendingFor(), openRightDrawer);
    expect(openRightDrawer).not.toHaveBeenCalled();
    expect(window.location.hash).toBe('#/?year=1000');
  });

  it('drops a waiting link when the user moves to another year', () => {
    goTo('#/?year=1000&type=area&value=Athens');
    processDeepLink(ref, pendingFor(), openRightDrawer);
    useTimelineStore.setState({ selectedYear: 1200 });
    loadAreaData();
    processDeepLink(ref, ref.current, openRightDrawer);
    expect(openRightDrawer).not.toHaveBeenCalled();
    expect(ref.current).toBeNull();
  });

  it('drops a waiting link when the user selects something else', () => {
    goTo('#/?year=1000&type=area&value=Athens');
    processDeepLink(ref, pendingFor(), openRightDrawer);
    useUIStore.setState({
      rightDrawerOpen: true,
      rightDrawerContent: { type: 'marker', marker },
    });
    loadAreaData();
    processDeepLink(ref, ref.current, openRightDrawer);
    expect(openRightDrawer).not.toHaveBeenCalled();
  });

  it('drops a waiting link that was removed from the URL (drawer closed, menu opened)', () => {
    goTo('#/?year=1000&type=area&value=Athens');
    processDeepLink(ref, pendingFor(), openRightDrawer);
    goTo('#/?year=1000');
    loadAreaData();
    processDeepLink(ref, ref.current, openRightDrawer);
    expect(openRightDrawer).not.toHaveBeenCalled();
  });
});
