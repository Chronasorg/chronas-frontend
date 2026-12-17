import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { apiClient } from '../api/client';
import { useMapStore, type AreaData, type EntityMetadata } from '../stores/mapStore';
import { useTimelineStore } from '../stores/timelineStore';
import { useUIStore, type DrawerContent } from '../stores/uiStore';
import type { Marker } from '../api/types';
import {
  cancelDeepLink,
  createPendingDeepLink,
  followStoryParam,
  processDeepLink,
  resetDeepLinkMarkers,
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

const otherMarker: Marker = {
  _id: 'Battle_of_Stamford_Bridge',
  name: 'Battle of Stamford Bridge',
  type: 'b',
  year: 1066,
  coo: [-0.9, 54],
};

/** Lets the promises of a lookup settle. */
function settle(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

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
      markerLimit: 5000,
    });
    resetDeepLinkMarkers();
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

  it('removes a waiting link from the URL when the user moves to another year before its data loads', () => {
    goTo('#/?year=1000&type=area&value=Athens');
    processDeepLink(ref, pendingFor(), openRightDrawer);
    useTimelineStore.setState({ selectedYear: 1200 });
    processDeepLink(ref, ref.current, openRightDrawer);
    expect(openRightDrawer).not.toHaveBeenCalled();
    const urlState = parseURLState();
    expect(urlState).not.toHaveProperty('type');
    expect(urlState).not.toHaveProperty('value');
  });

  it('keeps the link in the URL when the user has selected the same province, then moves to another year', () => {
    goTo('#/?year=1000&type=area&value=Athens');
    processDeepLink(ref, pendingFor(), openRightDrawer);
    // The user opens the province before its data loads: the drawer shows it,
    // and the URL names it, as the map click writes it
    useUIStore.setState({
      rightDrawerOpen: true,
      rightDrawerContent: { type: 'area', provinceId: 'Athens', provinceName: 'Athens' },
    });
    useTimelineStore.setState({ selectedYear: 1200 });
    processDeepLink(ref, ref.current, openRightDrawer);
    expect(openRightDrawer).not.toHaveBeenCalled();
    expect(ref.current).toBeNull();
    expect(parseURLState()).toMatchObject({ type: 'area', value: 'Athens' });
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

  it('keeps the ruler of a shared story link, and story in the URL while it is shown', () => {
    openRightDrawer.mockImplementation((content) => {
      useUIStore.getState().openRightDrawer(content);
    });
    const stopFollowing = followStoryParam();
    goTo('#/?year=1000&type=area&value=Athens&story=BYZ');
    processDeepLink(ref, pendingFor(), openRightDrawer);
    expect(ref.current).toMatchObject({ value: 'Athens', story: 'BYZ' });
    // Still in the URL while the link waits (a reload, React's second mount in development)
    expect(window.location.hash).toBe('#/?year=1000&type=area&value=Athens&story=BYZ');

    loadAreaData();
    processDeepLink(ref, ref.current, openRightDrawer);
    expect(openRightDrawer).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'area', provinceId: 'Athens', storyRulerId: 'BYZ' })
    );
    // Kept while the story is shown: a reload or a copy of the address opens it again
    expect(window.location.hash).toBe('#/?year=1000&type=area&value=Athens&story=BYZ');
    expect(pendingFor()).toMatchObject({ story: 'BYZ' });

    // Another selection removes it, so Settings shares no story that is not shown
    useUIStore
      .getState()
      .openRightDrawer({ type: 'area', provinceId: 'Athens', provinceName: 'Athens' });
    expect(window.location.hash).toBe('#/?year=1000&type=area&value=Athens');

    // The story again (back/forward to its entry), then the drawer closes,
    // as App handles it: the URL read before the drawer closes
    goTo('#/?year=1000&type=area&value=Athens&story=BYZ');
    const urlState = parseURLState();
    useUIStore.getState().closeRightDrawer();
    processDeepLink(ref, createPendingDeepLink(urlState, 1000), openRightDrawer);
    expect(useUIStore.getState().rightDrawerContent).toMatchObject({ storyRulerId: 'BYZ' });
    expect(window.location.hash).toBe('#/?year=1000&type=area&value=Athens&story=BYZ');
    useUIStore.getState().closeRightDrawer();
    expect(window.location.hash).toBe('#/?year=1000&type=area&value=Athens');
    stopFollowing();
  });

  it('removes a story the metadata lacks once the link opened', () => {
    openRightDrawer.mockImplementation((content) => {
      useUIStore.getState().openRightDrawer(content);
    });
    goTo('#/?year=1000&type=area&value=Athens&story=XYZ');
    loadAreaData();
    processDeepLink(ref, pendingFor(), openRightDrawer);
    expect(openRightDrawer).toHaveBeenCalledWith(
      expect.not.objectContaining({ storyRulerId: expect.anything() })
    );
    expect(window.location.hash).toBe('#/?year=1000&type=area&value=Athens');
  });

  it('removes an empty or overlong story parseURLState leaves out', () => {
    for (const story of ['', 'B'.repeat(201)]) {
      goTo(`#/?year=1000&type=area&value=Athens&story=${story}`);
      expect(parseURLState()).not.toHaveProperty('story');
      processDeepLink(ref, pendingFor(), openRightDrawer);
      expect(ref.current).not.toBeNull();
      expect(window.location.hash).toBe('#/?year=1000&type=area&value=Athens');
    }
  });

  it('removes story from the URL when the link is dropped', () => {
    goTo('#/?year=1000&type=area&value=Athens&story=BYZ');
    processDeepLink(ref, pendingFor(), openRightDrawer);
    useTimelineStore.setState({ selectedYear: 1001 });
    processDeepLink(ref, ref.current, openRightDrawer);
    expect(window.location.hash).toBe('#/?year=1000');
  });

  it('removes story from a URL without a drawer link, and reads it for area links only', () => {
    goTo('#/?year=1000&story=BYZ');
    processDeepLink(ref, pendingFor(), openRightDrawer);
    expect(window.location.hash).toBe('#/?year=1000');

    goTo('#/?year=1000&type=marker&value=Battle_of_Hastings&story=BYZ');
    expect(pendingFor()).not.toHaveProperty('story');
  });
});

describe('a marker link that waits for the markers of its year', () => {
  let openRightDrawer: ReturnType<typeof vi.fn<(content: DrawerContent) => void>>;
  let ref: { current: PendingDeepLink | null };
  /** One entry per subscription to the map store: whether it has ended */
  let subscriptions: { ended: boolean }[];

  beforeEach(() => {
    useMapStore.setState({
      metadata: null,
      areaDataCache: new Map(),
      currentAreaData: null,
      markers: [],
      markersYear: null,
      isLoadingMarkers: false,
      markerLimit: 5000,
    });
    resetDeepLinkMarkers();
    useTimelineStore.setState({ selectedYear: 1000 });
    useUIStore.setState({ rightDrawerOpen: false, rightDrawerContent: null });
    openRightDrawer = vi.fn<(content: DrawerContent) => void>();
    ref = { current: null };
    subscriptions = [];
    const subscribe = useMapStore.subscribe;
    vi.spyOn(useMapStore, 'subscribe').mockImplementation((listener) => {
      const entry = { ended: false };
      subscriptions.push(entry);
      const unsubscribe = subscribe(listener);
      return () => {
        entry.ended = true;
        unsubscribe();
      };
    });
    goTo('#/?year=1000&type=marker&value=Battle_of_Hastings');
  });

  afterEach(() => {
    resetDeepLinkMarkers();
    vi.restoreAllMocks();
  });

  it('opens when they load, without being checked again, and then stops following them', () => {
    processDeepLink(ref, pendingFor(), openRightDrawer);
    expect(subscriptions).toHaveLength(1);

    // Other changes of the map store are not marker loads
    useMapStore.setState({ metadata });
    useMapStore.setState({ isLoadingMarkers: true });
    expect(openRightDrawer).not.toHaveBeenCalled();

    useMapStore.setState({ markers: [marker], markersYear: 1000, isLoadingMarkers: false });
    expect(openRightDrawer).toHaveBeenCalledWith({ type: 'marker', marker });
    expect(ref.current).toBeNull();
    expect(subscriptions[0]?.ended).toBe(true);

    // Handled: the next marker load (the visitor may have closed it) opens nothing
    useMapStore.setState({ markers: [marker, otherMarker] });
    expect(openRightDrawer).toHaveBeenCalledTimes(1);
  });

  it('follows them with one subscription however often it is checked', () => {
    processDeepLink(ref, pendingFor(), openRightDrawer);
    processDeepLink(ref, ref.current, openRightDrawer);
    processDeepLink(ref, ref.current, openRightDrawer);
    expect(subscriptions).toHaveLength(1);
    expect(subscriptions[0]?.ended).toBe(false);
  });

  it('stops following them when the link is dropped, replaced or cancelled', () => {
    processDeepLink(ref, pendingFor(), openRightDrawer);
    useTimelineStore.setState({ selectedYear: 1200 });
    processDeepLink(ref, ref.current, openRightDrawer);
    expect(subscriptions[0]?.ended).toBe(true);

    useTimelineStore.setState({ selectedYear: 1000 });
    // Dropped for another year, the link has left the URL: open it again
    goTo('#/?year=1000&type=marker&value=Battle_of_Hastings');
    processDeepLink(ref, pendingFor(), openRightDrawer);
    goTo('#/?year=1000&type=marker&value=Battle_of_Stamford_Bridge');
    processDeepLink(ref, pendingFor(), openRightDrawer);
    expect(subscriptions.map((entry) => entry.ended)).toEqual([true, true, false]);

    cancelDeepLink(ref);
    expect(subscriptions[2]?.ended).toBe(true);
    useMapStore.setState({ markers: [marker, otherMarker], markersYear: 1000 });
    expect(openRightDrawer).not.toHaveBeenCalled();
    expect(ref.current).toBeNull();
  });

  it('is not needed for an area link, which App checks again itself', () => {
    goTo('#/?year=1000&type=area&value=Athens');
    processDeepLink(ref, pendingFor(), openRightDrawer);
    expect(ref.current).not.toBeNull();
    expect(subscriptions).toHaveLength(0);
  });
});

describe('marker links beyond the marker limit', () => {
  let openRightDrawer: ReturnType<typeof vi.fn<(content: DrawerContent) => void>>;
  let ref: { current: PendingDeepLink | null };
  let get: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    // The visitor's markers: as many as their limit allows, without the linked one
    useMapStore.setState({
      markers: [otherMarker],
      markersYear: 1000,
      isLoadingMarkers: false,
      markerLimit: 1,
    });
    resetDeepLinkMarkers();
    useTimelineStore.setState({ selectedYear: 1000 });
    useUIStore.setState({ rightDrawerOpen: false, rightDrawerContent: null });
    openRightDrawer = vi.fn<(content: DrawerContent) => void>();
    ref = { current: null };
    get = vi.spyOn(apiClient, 'get');
    goTo('#/?year=1000&type=marker&value=Battle_of_Hastings');
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('are looked up in the year as the high detail level loads it', async () => {
    get.mockResolvedValue([otherMarker, marker]);
    processDeepLink(ref, pendingFor(), openRightDrawer);
    expect(openRightDrawer).not.toHaveBeenCalled();
    expect(get).toHaveBeenCalledWith('/markers?year=1000&limit=10000');

    await settle();
    expect(openRightDrawer).toHaveBeenCalledWith({ type: 'marker', marker });
    expect(ref.current).toBeNull();
    expect(parseURLState()).toMatchObject({ type: 'marker', value: 'Battle_of_Hastings' });
  });

  it('open nothing if the year does not have the marker either', async () => {
    get.mockResolvedValue([otherMarker]);
    processDeepLink(ref, pendingFor(), openRightDrawer);
    await settle();
    expect(openRightDrawer).not.toHaveBeenCalled();
    expect(window.location.hash).toBe('#/?year=1000');
  });

  it('stay in the URL when the markers of the year can not be loaded', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    get.mockRejectedValue(new Error('offline'));
    processDeepLink(ref, pendingFor(), openRightDrawer);
    await settle();
    expect(openRightDrawer).not.toHaveBeenCalled();
    expect(ref.current).toBeNull();
    expect(parseURLState()).toMatchObject({ type: 'marker', value: 'Battle_of_Hastings' });
    expect(warn).toHaveBeenCalled();
  });

  it('load nothing when the loaded markers are all the year has', () => {
    useMapStore.setState({ markerLimit: 5000 });
    processDeepLink(ref, pendingFor(), openRightDrawer);
    expect(get).not.toHaveBeenCalled();
    expect(window.location.hash).toBe('#/?year=1000');
  });

  it('load nothing at the high detail level, which has loaded them all', () => {
    useMapStore.setState({
      markers: Array.from({ length: 3 }, () => otherMarker),
      markerLimit: 10000,
    });
    processDeepLink(ref, pendingFor(), openRightDrawer);
    expect(get).not.toHaveBeenCalled();
  });

  it('do not open when another link replaced them meanwhile', async () => {
    get.mockResolvedValue([otherMarker, marker]);
    processDeepLink(ref, pendingFor(), openRightDrawer);
    // Back or forward to another link before the markers arrive
    goTo('#/?year=1000&type=area&value=Athens');
    ref.current = pendingFor();
    await settle();
    expect(openRightDrawer).not.toHaveBeenCalled();
  });

  it('do not open, and are removed from the URL, when the user moves to another year before the markers arrive', async () => {
    // The year's full marker list, answered by hand below
    let answer: (markers: Marker[]) => void = () => undefined;
    get.mockReturnValue(
      new Promise<Marker[]>((resolve) => {
        answer = resolve;
      })
    );
    processDeepLink(ref, pendingFor(), openRightDrawer);
    expect(get).toHaveBeenCalledWith('/markers?year=1000&limit=10000');

    // Another year before the markers arrive, and before App checks the link again
    useTimelineStore.setState({ selectedYear: 1200 });
    expect(parseURLState()).toMatchObject({ type: 'marker', value: 'Battle_of_Hastings' });

    answer([otherMarker, marker]);
    await settle();
    expect(openRightDrawer).not.toHaveBeenCalled();
    expect(ref.current).toBeNull();
    const urlState = parseURLState();
    expect(urlState).not.toHaveProperty('type');
    expect(urlState).not.toHaveProperty('value');
  });

  it('load the markers of a year once for repeated attempts', async () => {
    get.mockResolvedValue([otherMarker, marker]);
    processDeepLink(ref, pendingFor(), openRightDrawer);
    processDeepLink(ref, ref.current, openRightDrawer);
    await settle();
    expect(get).toHaveBeenCalledTimes(1);
    expect(openRightDrawer).toHaveBeenCalledTimes(1);
  });
});

describe('a marker link when records of the API response were dropped', () => {
  let openRightDrawer: ReturnType<typeof vi.fn<(content: DrawerContent) => void>>;
  let ref: { current: PendingDeepLink | null };
  let get: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    useMapStore.setState({
      markers: [],
      markersYear: null,
      markersDropped: 0,
      isLoadingMarkers: false,
      markerLimit: 3,
    });
    resetDeepLinkMarkers();
    useTimelineStore.setState({ selectedYear: 1000 });
    useUIStore.setState({ rightDrawerOpen: false, rightDrawerContent: null });
    openRightDrawer = vi.fn<(content: DrawerContent) => void>();
    ref = { current: null };
    get = vi.spyOn(apiClient, 'get');
    goTo('#/?year=1000&type=marker&value=Battle_of_Hastings');
  });

  afterEach(() => {
    resetDeepLinkMarkers();
    vi.restoreAllMocks();
    useMapStore.setState({ markers: [], markersYear: null, markersDropped: 0, markerLimit: 5000 });
  });

  it('is looked up in the full list when the API sent as many records as the limit', async () => {
    const fulford: Marker = { ...otherMarker, _id: 'Battle_of_Fulford', name: 'Battle of Fulford' };
    get.mockImplementation((url: string) =>
      Promise.resolve(
        url === '/markers?year=1000&limit=3'
          ? // As many records as the limit, one of them a repeated id
            [otherMarker, fulford, otherMarker]
          : [otherMarker, fulford, marker]
      )
    );
    await useMapStore.getState().loadMarkers(1000);
    expect(useMapStore.getState().markers).toEqual([otherMarker, fulford]);

    processDeepLink(ref, pendingFor(), openRightDrawer);
    await settle();
    expect(get).toHaveBeenCalledWith('/markers?year=1000&limit=10000');
    expect(openRightDrawer).toHaveBeenCalledWith({ type: 'marker', marker });
    expect(parseURLState()).toMatchObject({ type: 'marker', value: 'Battle_of_Hastings' });
  });
});
