/**
 * API responses in a shape the map can't use. One malformed field must cost
 * that record (or that field), not the metadata, the markers or the map.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';

const mockGet = vi.hoisted(() => vi.fn());

vi.mock('../api/client', () => ({
  apiClient: { get: mockGet },
}));

import { FALLBACK_COLOR, initialState, useMapStore } from './mapStore';

const ring = [
  [10, 10],
  [11, 10],
  [11, 11],
  [10, 10],
];
const province = (name: string): unknown => ({
  type: 'Feature',
  properties: { name },
  geometry: { type: 'Polygon', coordinates: [ring] },
});

function metadataResponse(changes: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    provinces: { type: 'FeatureCollection', features: [province('Athens')] },
    ruler: { BYZ: ['Byzantine Empire', 'rgb(110,20,150)', 'Byzantine_Empire'] },
    culture: { greek: ['Greek', 'rgb(1,2,3)', 'Greeks'] },
    religion: { orthodox: ['Orthodox', 'rgb(4,5,6)', 'Eastern_Orthodox_Church', 'christian'] },
    religionGeneral: { christian: ['Christianity', 'rgb(7,8,9)', 'Christianity'] },
    ...changes,
  };
}

describe('mapStore with malformed API data', () => {
  beforeEach(() => {
    mockGet.mockReset();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    useMapStore.setState({
      ...initialState,
      areaDataCache: new Map(),
      markerLimit: 100,
    });
  });

  describe('loadAreaData', () => {
    it('keeps the well-formed provinces of a response with broken ones', async () => {
      mockGet.mockResolvedValueOnce({
        Athens: ['BYZ', 'greek', 'orthodox', 'Athens', 13000],
        Broken: null,
        Number: 5,
      });
      const data = await useMapStore.getState().loadAreaData(1000);
      expect(data && Object.keys(data)).toEqual(['Athens']);
      expect(useMapStore.getState().areaDataCache.get(1000)).toBe(data);
    });

    it('loads nothing from a response that is not an object', async () => {
      for (const response of [null, 'x', [1, 2]]) {
        useMapStore.setState({ areaDataCache: new Map() });
        mockGet.mockResolvedValueOnce(response);
        expect(await useMapStore.getState().loadAreaData(1000)).toBeNull();
      }
    });
  });

  describe('loadMetadata', () => {
    it('drops provinces without geometry and keeps the rest of the metadata', async () => {
      mockGet.mockResolvedValueOnce(
        metadataResponse({
          provinces: {
            type: 'FeatureCollection',
            features: [
              province('Athens'),
              { type: 'Feature', properties: { name: 'Bad' }, geometry: null },
            ],
          },
        })
      );
      const metadata = await useMapStore.getState().loadMetadata();
      expect(metadata?.ruler['BYZ']?.name).toBe('Byzantine Empire');
      expect(useMapStore.getState().provincesGeoJSON?.features).toHaveLength(1);
    });

    it('draws an entity whose color MapLibre cannot parse in the fallback color', async () => {
      mockGet.mockResolvedValueOnce(
        metadataResponse({ ruler: { BYZ: ['Byzantine Empire', 'not-a-color'], NUL: null } })
      );
      const metadata = await useMapStore.getState().loadMetadata();
      expect(metadata?.ruler['BYZ']?.color).toBe(FALLBACK_COLOR);
      expect(metadata?.ruler).not.toHaveProperty('NUL');
    });

    it('fails without throwing for a response that is not an object', async () => {
      mockGet.mockResolvedValueOnce('not json');
      await expect(useMapStore.getState().loadMetadata()).resolves.toBeNull();
      expect(useMapStore.getState().metadata).toBeNull();
    });

    it('finds no entity for prototype names', async () => {
      mockGet.mockResolvedValueOnce(metadataResponse());
      await useMapStore.getState().loadMetadata();
      const { getEntityColor, getEntityWiki, getReligionGeneral } = useMapStore.getState();
      for (const name of ['__proto__', 'constructor', 'toString']) {
        expect(getEntityColor(name, 'ruler'), name).toBe(FALLBACK_COLOR);
        expect(getEntityWiki(name, 'culture'), name).toBeUndefined();
        expect(typeof getReligionGeneral(name), name).toBe('string');
      }
    });
  });

  describe('loadMarkers', () => {
    const good = { _id: 'Hastings', name: 'Hastings', type: 'b', year: 1066, coo: [0.5, 50.9] };

    it('drops markers of the wrong shape and remembers the year', async () => {
      mockGet.mockResolvedValueOnce([
        good,
        null,
        { _id: 'bad', name: 'Bad', type: 5, year: 1000, coo: [10, 10] },
        { ...good, name: 'Duplicate' },
      ]);
      const markers = await useMapStore.getState().loadMarkers(1066);
      expect(markers.map((m) => m._id)).toEqual(['Hastings']);
      expect(useMapStore.getState().markersYear).toBe(1066);
      expect(() => useMapStore.getState().getFilteredMarkers()).not.toThrow();
    });

    it('treats a marker type named like a prototype member as an unknown type', async () => {
      mockGet.mockResolvedValueOnce([
        { ...good, _id: 'p1', type: 'constructor' },
        { ...good, _id: 'p2', type: 'toString' },
      ]);
      await useMapStore.getState().loadMarkers(1066);
      useMapStore.setState((state) => ({
        markerFilters: { ...state.markerFilters, other: false },
      }));
      expect(useMapStore.getState().getFilteredMarkers()).toEqual([]);
    });

    it('keeps the markers it has for a response that is not a list', async () => {
      useMapStore.setState({ markers: [good] as never, markersYear: 1066 });
      mockGet.mockResolvedValueOnce({ markers: [] });
      expect(await useMapStore.getState().loadMarkers(1067)).toEqual([]);
      expect(useMapStore.getState().markersYear).toBe(1066);
    });
  });
});
