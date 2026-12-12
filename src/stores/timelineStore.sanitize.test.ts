/**
 * Epic data the API sends in a shape the timeline can't use: unknown
 * subtypes, repeated ids, years far out of range, coordinates off the
 * map. One such record must cost that record (or its styling), not the timeline.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';

const mockGet = vi.hoisted(() => vi.fn());

vi.mock('../api/client', () => ({
  apiClient: { get: mockGet },
}));

import {
  EPIC_YEAR_LIMIT,
  NEUTRAL_EPIC_ITEM_CLASS,
  STYLED_EPIC_SUBTYPES,
  clearEpicCoordinatesCache,
  fetchEpicCoordinates,
  getEpicItemClassName,
  initialState,
  transformApiResponseToEpicItem,
  useTimelineStore,
  type EpicApiResponse,
} from './timelineStore';

const war: EpicApiResponse = {
  _id: 'e_American_Civil_War',
  name: 'American Civil War',
  subtype: 'ew',
  data: { start: 1861, end: 1865 },
};

describe('getEpicItemClassName', () => {
  it('gives every styled subtype its own class', () => {
    for (const subtype of STYLED_EPIC_SUBTYPES) {
      expect(getEpicItemClassName(subtype)).toBe(`timelineItem_${subtype}`);
    }
  });

  it('gives every other value the neutral class, never the value itself', () => {
    for (const subtype of [
      'ew vis-selected',
      'ew"><b',
      'xx',
      '',
      '__proto__',
      5,
      null,
      undefined,
    ]) {
      expect(getEpicItemClassName(subtype), String(subtype)).toBe(NEUTRAL_EPIC_ITEM_CLASS);
    }
  });

  it('is what transformApiResponseToEpicItem uses', () => {
    expect(transformApiResponseToEpicItem(war).className).toBe('timelineItem_ew');
    expect(transformApiResponseToEpicItem({ ...war, subtype: 'ew extra' }).className).toBe(
      NEUTRAL_EPIC_ITEM_CLASS
    );
  });
});

describe('transformApiResponseToEpicItem: years', () => {
  it('keeps the years of real epics', () => {
    const item = transformApiResponseToEpicItem(war);
    expect(item.start.getUTCFullYear()).toBe(1861);
    expect(item.end.getUTCFullYear()).toBe(1865);
  });

  it('clamps years the timeline cannot place and never ends before the start', () => {
    const far = transformApiResponseToEpicItem({ ...war, data: { start: 1e300, end: -1e300 } });
    expect(Number.isNaN(far.start.getTime())).toBe(false);
    expect(Number.isNaN(far.end.getTime())).toBe(false);
    expect(far.start.getUTCFullYear()).toBe(EPIC_YEAR_LIMIT);
    expect(far.end.getTime()).toBeGreaterThanOrEqual(far.start.getTime());

    const reversed = transformApiResponseToEpicItem({ ...war, data: { start: 1900, end: 1800 } });
    expect(reversed.end.getTime()).toBe(reversed.start.getTime());
  });
});

describe('loadEpicItems with malformed responses', () => {
  beforeEach(() => {
    mockGet.mockReset();
    useTimelineStore.setState(initialState);
  });

  it('keeps the first of two epics with the same id', async () => {
    mockGet.mockResolvedValueOnce([war, { ...war, name: 'Copy' }, { ...war, _id: 'e_Other' }]);
    await useTimelineStore.getState().loadEpicItems();
    const items = useTimelineStore.getState().epicItems;
    expect(items.map((item) => item.id)).toEqual(['e_American_Civil_War', 'e_Other']);
    expect(items[0]?.content).toBe('American Civil War');
  });

  it('skips records that are not epics', async () => {
    mockGet.mockResolvedValueOnce([null, 5, 'x', { _id: 5 }, { _id: 'e_x', subtype: 'ew' }, war]);
    await useTimelineStore.getState().loadEpicItems();
    expect(useTimelineStore.getState().epicItems.map((item) => item.id)).toEqual([
      'e_American_Civil_War',
    ]);
  });

  it('loads nothing from a response that is not a list', async () => {
    for (const response of [null, { items: [war] }, 'x']) {
      mockGet.mockResolvedValueOnce(response);
      await useTimelineStore.getState().loadEpicItems();
      expect(useTimelineStore.getState().epicItems, JSON.stringify(response)).toEqual([]);
    }
  });
});

describe('fetchEpicCoordinates with malformed responses', () => {
  beforeEach(() => {
    mockGet.mockReset();
    clearEpicCoordinatesCache();
  });

  it('keeps only positions on the map', async () => {
    mockGet.mockResolvedValueOnce({
      map: [
        { geometry: { type: 'Point', coordinates: [10, 20] } },
        { geometry: { type: 'Point', coordinates: [10, 95] } },
        { geometry: { type: 'Point', coordinates: ['a', 'b'] } },
        {
          geometry: {
            type: 'Polygon',
            coordinates: [
              [
                [0, 0],
                [1, 1],
                [0, 0],
              ],
            ],
          },
        },
        { geometry: null },
        null,
        { geometry: { type: 'Point', coordinates: [30, 40, 5] } },
      ],
    });
    expect(await fetchEpicCoordinates('e_mixed')).toEqual([
      [10, 20],
      [30, 40],
    ]);
  });

  it('gives no positions for a response without a feature list', async () => {
    for (const [i, response] of [null, 'x', { map: 'x' }, { map: null }].entries()) {
      mockGet.mockResolvedValueOnce(response);
      expect(await fetchEpicCoordinates(`e_bad_${String(i)}`)).toEqual([]);
    }
  });
});
