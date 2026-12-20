/**
 * "Play its history" tests (issue #116): the steps of a play, where it starts
 * and ends, what stops it, that it leaves the timeline's autoplay settings
 * alone, its analytics and the map view on start (with reduced motion).
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { FeatureCollection, MultiPolygon, Polygon } from 'geojson';
import { flushBundledEvents } from '@/analytics/trackEvent';
import type { InfluencePoint } from '@/api/types';
import { MOBILE_MEDIA_QUERY } from '@/hooks/useIsMobile';
import { useMapStore, type AreaData } from '@/stores/mapStore';
import { useTimelineStore } from '@/stores/timelineStore';
import { useUIStore } from '@/stores/uiStore';
import { StoryHeader } from './StoryHeader';
import {
  FIT_MAX_ZOOM,
  FIT_MIN_ZOOM,
  PLAY_MAX_TOTAL_WAIT_MS,
  PLAY_MAX_WAIT_MS,
  PLAY_STEP_MS,
  PLAY_TARGET_STEPS,
  entityBox,
  nextPlayYear,
  playStartYear,
  playStep,
  playMaxDuration,
  playStepCount,
  viewOfBox,
} from './storyPlay.utils';
import { PLAY_FIT_DURATION_MS } from './useStoryPlay';

/** The shape of the API's Byzantine points: 395 to 1454 (1059 years, steps of 18). */
const BYZANTIUM: InfluencePoint[] = [
  { year: 395, provinces: 0 },
  { year: 396, provinces: 89 },
  { year: 1025, provinces: 150 },
  { year: 1454, provinces: 0 },
];

/** A short realm: 30 years, steps of one year. */
const SHORT: InfluencePoint[] = [
  { year: 1200, provinces: 4 },
  { year: 1230, provinces: 0 },
];

const ENTITY = { name: 'Byzantine Empire', color: 'rgba(146,19,66,1)' };

function renderHeader(
  props: Partial<Parameters<typeof StoryHeader>[0]> = {}
): ReturnType<typeof render> {
  return render(
    <StoryHeader
      entity={ENTITY}
      dimension="ruler"
      entityId="BYZ"
      influence={BYZANTIUM}
      {...props}
    />
  );
}

function year(): number {
  return useTimelineStore.getState().selectedYear;
}

function playButton(): HTMLElement {
  return screen.getByTestId('story-play');
}

/** Advances the play by `steps` steps. */
function advance(steps: number): void {
  act(() => {
    vi.advanceTimersByTime(steps * PLAY_STEP_MS);
  });
}

/** Stubs matchMedia: a phone viewport and/or reduced motion. */
function stubMedia({
  phone = false,
  reduced = false,
}: {
  phone?: boolean;
  reduced?: boolean;
}): void {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches:
      (phone && query === MOBILE_MEDIA_QUERY) ||
      (reduced && query === '(prefers-reduced-motion: reduce)'),
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
}

/**
 * The area data cache of a map that has every year: a step waits for the area
 * data of its year, which MapView (not rendered here) would read.
 */
class EveryYear extends Map<number, AreaData> {
  override has(): boolean {
    return true;
  }
  override get(): AreaData {
    return {};
  }
}

const { setYear: originalSetYear, autoplayConfig: originalAutoplayConfig } =
  useTimelineStore.getState();
const initialMap = useMapStore.getState();
const initialUi = useUIStore.getState();

beforeEach(() => {
  vi.useFakeTimers();
  useTimelineStore.setState({
    selectedYear: 1025,
    setYear: originalSetYear,
    isAutoplayActive: false,
    isStoryPlayActive: false,
    autoplayConfig: { ...originalAutoplayConfig },
  });
  useUIStore.setState({ rightDrawerOpen: true, rightDrawerSelection: 1 });
  useMapStore.setState({ areaDataCache: new EveryYear() });
});

afterEach(() => {
  useTimelineStore.getState().stopAutoplay();
  flushBundledEvents();
  useMapStore.setState({
    viewport: initialMap.viewport,
    provincesGeoJSON: initialMap.provincesGeoJSON,
    areaDataCache: new Map(),
    currentAreaData: null,
    flyToTarget: null,
    isFlying: false,
    error: null,
  });
  useUIStore.setState({
    rightDrawerOpen: initialUi.rightDrawerOpen,
    rightDrawerSelection: initialUi.rightDrawerSelection,
  });
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('storyPlay.utils', () => {
  it('takes about 30 seconds for a long lifetime: steps of lifetime / 60, rounded up', () => {
    const long = { first: 395, last: 1454 };
    expect(playStep(long)).toBe(18);
    expect(playStepCount(long, long.first)).toBe(59);
    expect(playStepCount(long, long.first) * PLAY_STEP_MS).toBeLessThanOrEqual(
      PLAY_TARGET_STEPS * PLAY_STEP_MS
    );
    expect(playStep({ first: -3000, last: 2000 })).toBe(84);
    expect(playStepCount({ first: -3000, last: 2000 }, -3000)).toBe(60);
  });

  it('takes steps of one year for a short lifetime, so it is shorter', () => {
    const short = { first: 1200, last: 1230 };
    expect(playStep(short)).toBe(1);
    expect(playStepCount(short, short.first)).toBe(30);
    expect(playStepCount(short, short.first) * PLAY_STEP_MS).toBe(15_000);
    expect(playStep({ first: 1200, last: 1260 })).toBe(1);
    expect(playStep({ first: 1200, last: 1261 })).toBe(2);
  });

  it('starts from the year within the lifetime, else from the first year', () => {
    const life = { first: 395, last: 1454 };
    expect(playStartYear(life, 1025)).toBe(1025);
    expect(playStartYear(life, 395)).toBe(395);
    expect(playStartYear(life, 1453)).toBe(1453);
    expect(playStartYear(life, 1454)).toBe(395);
    expect(playStartYear(life, 1600)).toBe(395);
    expect(playStartYear(life, 100)).toBe(395);
  });

  it('lands the last step on the last year', () => {
    expect(nextPlayYear(1440, 18, 1454)).toBe(1454);
    expect(nextPlayYear(1400, 18, 1454)).toBe(1418);
  });

  it('fits a box into the map with its padding, within the zoom range', () => {
    const view = viewOfBox([20, 35, 40, 45], 800, 600);
    expect(view).not.toBeNull();
    expect(view?.longitude).toBe(30);
    expect(view?.latitude).toBeGreaterThan(35);
    expect(view?.latitude).toBeLessThan(45);
    expect(view?.zoom).toBeGreaterThanOrEqual(FIT_MIN_ZOOM);
    expect(view?.zoom).toBeLessThanOrEqual(FIT_MAX_ZOOM);
    // A smaller map shows the same box at a lower zoom
    expect(viewOfBox([20, 35, 40, 45], 400, 300)?.zoom ?? 0).toBeLessThan(view?.zoom ?? 0);
    expect(viewOfBox([20, 35, 40, 45], 60, 600)).toBeNull();
    expect(viewOfBox([Number.NaN, 35, 40, 45], 800, 600)).toBeNull();
  });

  it("keeps the zoom at the map's minimum, and wraps the centre of a box across 180", () => {
    // A realm wider than the map at the minimum zoom, as on a phone above the sheet
    expect(viewOfBox([-20, 30, 150, 70], 375, 300, 2)?.zoom).toBe(2);
    expect(viewOfBox([-20, 30, 150, 70], 375, 300)?.zoom).toBeLessThan(1);
    expect(viewOfBox([20, 35, 40, 45], 800, 600, 2)?.zoom).toBeGreaterThan(2);
    // [170, 190]: across the antimeridian, centred on it
    expect(Math.abs(viewOfBox([170, 50, 190, 70], 800, 600)?.longitude ?? 0)).toBe(180);
    expect(viewOfBox([160, 50, 190, 70], 800, 600)?.longitude).toBe(175);
    expect(viewOfBox([170, 50, 200, 70], 800, 600)?.longitude).toBe(-175);
  });

  it('boxes a realm on both sides of the antimeridian across it', () => {
    const provinces: FeatureCollection<Polygon | MultiPolygon> = {
      type: 'FeatureCollection',
      features: [
        square('Chukotka', 165, 60, 180, 70),
        square('Alaska', -180, 55, -140, 70),
        square('Kamchatka', 155, 50, 165, 62),
      ],
    };
    const areaData: AreaData = {
      Chukotka: ['RUS', 'russian', 'orthodox', null, 1],
      Alaska: ['RUS', 'russian', 'orthodox', null, 1],
      Kamchatka: ['RUS', 'russian', 'orthodox', null, 1],
    };
    expect(entityBox(provinces, areaData, 0, 'RUS')).toEqual([155, 50, 220, 70]);
    const view = viewOfBox([155, 50, 220, 70], 800, 600);
    expect(view?.longitude).toBe(-172.5);
    // Narrower than the world box from -180 to 180
    expect(view?.zoom ?? 0).toBeGreaterThan(viewOfBox([-180, 50, 180, 70], 800, 600)?.zoom ?? 0);
    // Without a province across it, the ordinary box
    const kamchatka: AreaData = { Kamchatka: ['RUS', 'russian', 'orthodox', null, 1] };
    expect(entityBox(provinces, kamchatka, 0, 'RUS')).toEqual([155, 50, 165, 62]);
  });

  it("boxes only the entity's provinces, by own keys of the area data", () => {
    // A plain object: its inherited `constructor` is not a province of the area data
    const areaData: AreaData = {
      Thrace: ['BYZ', 'greek', 'orthodox', null, 1],
      Kiev: ['KRU', 'russian', 'orthodox', null, 1],
    };
    expect(entityBox(PROVINCES, areaData, 0, 'BYZ')).toEqual([20, 40, 30, 45]);
    expect(entityBox(PROVINCES, areaData, 0, 'KRU')).toEqual([30, 50, 32, 51]);
    expect(entityBox(PROVINCES, areaData, 0, 'nobody')).toBeNull();
  });
});

/** Thrace (20..30, 40..45), Kiev (30..32, 50..51) and a feature named like a prototype member. */
const PROVINCES: FeatureCollection<Polygon | MultiPolygon> = {
  type: 'FeatureCollection',
  features: [
    square('Thrace', 20, 40, 30, 45),
    square('Kiev', 30, 50, 32, 51),
    square('constructor', 0, 0, 1, 1),
  ],
};

function square(
  name: string,
  west: number,
  south: number,
  east: number,
  north: number
): FeatureCollection<Polygon>['features'][number] {
  return {
    type: 'Feature',
    properties: { name },
    geometry: {
      type: 'Polygon',
      coordinates: [
        [
          [west, south],
          [east, south],
          [east, north],
          [west, north],
          [west, south],
        ],
      ],
    },
  };
}

describe('StoryHeader: Play its history', () => {
  it('is a button named with the entity, which turns into Pause', () => {
    renderHeader();
    expect(
      screen.getByRole('button', { name: 'Play its history: Byzantine Empire' })
    ).toHaveTextContent('Play its history');
    fireEvent.click(playButton());
    expect(
      screen.getByRole('button', { name: 'Pause the history of Byzantine Empire' })
    ).toHaveTextContent('Pause');
  });

  it('has no button without a chart', () => {
    renderHeader({ influence: null });
    expect(screen.queryByTestId('story-play')).toBeNull();
  });

  it('runs from the current year in steps to exactly the last year and stays there', () => {
    renderHeader();
    fireEvent.click(playButton());
    expect(year()).toBe(1025);
    advance(1);
    expect(year()).toBe(1043);
    expect(screen.getByRole('slider')).toHaveAttribute('aria-valuenow', '1043');
    advance(1);
    expect(year()).toBe(1061);
    // (1454 - 1025) / 18 = 23.8: 24 steps, the last one shorter
    advance(22);
    expect(year()).toBe(1454);
    expect(playButton()).toHaveAccessibleName('Play its history: Byzantine Empire');
    advance(10);
    expect(year()).toBe(1454);
    expect(screen.getByTestId('story-caption')).toHaveTextContent('1454');
  });

  it('starts from the first year at the end of the lifetime and outside it', () => {
    useTimelineStore.setState({ selectedYear: 1454 });
    const { unmount } = renderHeader();
    fireEvent.click(playButton());
    expect(year()).toBe(395);
    advance(1);
    expect(year()).toBe(413);
    unmount();

    useTimelineStore.setState({ selectedYear: 1800 });
    renderHeader();
    fireEvent.click(playButton());
    expect(year()).toBe(395);
  });

  it('plays a short lifetime year by year', () => {
    useTimelineStore.setState({ selectedYear: 1200 });
    renderHeader({ influence: SHORT });
    fireEvent.click(playButton());
    advance(1);
    expect(year()).toBe(1201);
    advance(29);
    expect(year()).toBe(1230);
    expect(playButton()).toHaveAccessibleName('Play its history: Byzantine Empire');
  });

  it('pauses on a second press and plays on from there', () => {
    renderHeader();
    fireEvent.click(playButton());
    advance(2);
    fireEvent.click(playButton());
    expect(year()).toBe(1061);
    advance(5);
    expect(year()).toBe(1061);
    fireEvent.click(playButton());
    advance(1);
    expect(year()).toBe(1079);
  });

  it('stops when the visitor changes the year', () => {
    renderHeader();
    fireEvent.click(playButton());
    advance(1);
    act(() => {
      useTimelineStore.getState().setYear(1300);
    });
    advance(5);
    expect(year()).toBe(1300);
    expect(playButton()).toHaveAccessibleName('Play its history: Byzantine Empire');
  });

  it('stops on a key of the chart, also one that keeps the year', () => {
    renderHeader();
    fireEvent.click(playButton());
    advance(1);
    fireEvent.keyDown(screen.getByRole('slider'), { key: 'ArrowRight' });
    expect(year()).toBe(1048);
    advance(3);
    expect(year()).toBe(1048);

    useTimelineStore.setState({ selectedYear: 1454 });
    fireEvent.click(playButton());
    advance(1);
    fireEvent.keyDown(screen.getByRole('slider'), { key: 'ArrowLeft' });
    expect(playButton()).toHaveAccessibleName('Play its history: Byzantine Empire');
  });

  it('stops when the drawer closes or shows another selection', () => {
    renderHeader();
    fireEvent.click(playButton());
    advance(1);
    act(() => {
      useUIStore.setState({ rightDrawerSelection: 2 });
    });
    advance(3);
    expect(year()).toBe(1043);

    fireEvent.click(playButton());
    advance(1);
    act(() => {
      useUIStore.getState().closeRightDrawer();
    });
    advance(3);
    expect(year()).toBe(1061);
  });

  it('stops for another entity and when the header is gone', () => {
    const { rerender, unmount } = renderHeader();
    fireEvent.click(playButton());
    advance(1);
    rerender(
      <StoryHeader entity={ENTITY} dimension="ruler" entityId="KRU" influence={BYZANTIUM} />
    );
    advance(3);
    expect(year()).toBe(1043);

    fireEvent.click(playButton());
    advance(1);
    unmount();
    advance(3);
    expect(year()).toBe(1061);
  });

  it("stops the timeline's autoplay, and the timeline's autoplay stops it", () => {
    renderHeader();
    act(() => {
      useTimelineStore.getState().startAutoplay();
    });
    expect(useTimelineStore.getState().isAutoplayActive).toBe(true);
    act(() => {
      useTimelineStore.setState({ selectedYear: 1025 });
    });
    fireEvent.click(playButton());
    expect(useTimelineStore.getState().isAutoplayActive).toBe(false);
    advance(1);
    expect(year()).toBe(1043);

    act(() => {
      useTimelineStore.getState().startAutoplay();
    });
    expect(playButton()).toHaveAccessibleName('Play its history: Byzantine Empire');
  });

  it('sets isStoryPlayActive while it runs; stopStoryPlay() (a picture opens) ends it', () => {
    renderHeader();
    fireEvent.click(playButton());
    expect(useTimelineStore.getState().isStoryPlayActive).toBe(true);
    advance(1);
    act(() => {
      useTimelineStore.getState().stopStoryPlay();
    });
    expect(playButton()).toHaveAccessibleName('Play its history: Byzantine Empire');
    advance(3);
    expect(year()).toBe(1043);

    fireEvent.click(playButton());
    expect(useTimelineStore.getState().isStoryPlayActive).toBe(true);
    fireEvent.click(playButton());
    expect(useTimelineStore.getState().isStoryPlayActive).toBe(false);
  });

  describe('a step waits for the area data of its year', () => {
    const data = (): AreaData => ({ Thrace: ['BYZ', 'greek', 'orthodox', null, 1] });

    beforeEach(() => {
      useMapStore.setState({ areaDataCache: new Map([[1025, data()]]) });
    });

    /** What MapView does once the area data of `year` arrives. */
    function arrive(year: number): void {
      act(() => {
        const cache = new Map(useMapStore.getState().areaDataCache);
        useMapStore.setState({ areaDataCache: cache.set(year, data()) });
      });
    }

    it('goes on once it is there, not before PLAY_STEP_MS', () => {
      renderHeader();
      fireEvent.click(playButton());
      advance(1);
      expect(year()).toBe(1043);
      // 1043 is not there yet: the play waits
      advance(2);
      expect(year()).toBe(1043);
      arrive(1043);
      expect(year()).toBe(1061);
      // Already there: the next step takes PLAY_STEP_MS
      arrive(1061);
      advance(1);
      expect(year()).toBe(1079);
      expect(playButton()).toHaveAccessibleName('Pause the history of Byzantine Empire');
    });

    it('goes on after a failed read, and after PLAY_MAX_WAIT_MS without an answer', () => {
      renderHeader();
      fireEvent.click(playButton());
      advance(1);
      // The read of 1043 fails within its step
      act(() => {
        useMapStore.setState({ error: new Error('Network Error') });
      });
      expect(year()).toBe(1043);
      advance(1);
      expect(year()).toBe(1061);
      act(() => {
        vi.advanceTimersByTime(PLAY_STEP_MS + PLAY_MAX_WAIT_MS - 1);
      });
      expect(year()).toBe(1061);
      act(() => {
        vi.advanceTimersByTime(1);
      });
      expect(year()).toBe(1079);
    });

    it('waits at most PLAY_MAX_TOTAL_WAIT_MS over the whole play', () => {
      expect(PLAY_MAX_TOTAL_WAIT_MS).toBe(10_000);
      // 60 steps take at most 40 seconds, however slow the API is
      expect(playMaxDuration(PLAY_TARGET_STEPS)).toBe(40_000);
      const wait = (ms: number): void => {
        act(() => {
          vi.advanceTimersByTime(ms);
        });
      };
      renderHeader();
      fireEvent.click(playButton());
      advance(1);
      expect(year()).toBe(1043);
      // No area data ever arrives: two full waits, then the 2 s left
      wait(PLAY_STEP_MS + PLAY_MAX_WAIT_MS);
      expect(year()).toBe(1061);
      wait(PLAY_STEP_MS + PLAY_MAX_WAIT_MS);
      expect(year()).toBe(1079);
      wait(PLAY_STEP_MS + 2_000 - 1);
      expect(year()).toBe(1079);
      wait(1);
      expect(year()).toBe(1097);
      // Used up: a step is PLAY_STEP_MS again
      advance(1);
      expect(year()).toBe(1115);
      advance(1);
      expect(year()).toBe(1133);
    });

    it('waits no more once the play is paused', () => {
      renderHeader();
      fireEvent.click(playButton());
      advance(1);
      fireEvent.click(playButton());
      arrive(1043);
      advance(20);
      expect(year()).toBe(1043);
    });
  });

  it("leaves the visitor's autoplay settings as they were", () => {
    const custom = { startYear: 500, endYear: 900, stepSize: 7, delay: 2500, repeat: false };
    useTimelineStore.getState().setAutoplayConfig(custom);
    const before = { ...useTimelineStore.getState().autoplayConfig };
    renderHeader();
    fireEvent.click(playButton());
    advance(30);
    expect(year()).toBe(1454);
    expect(useTimelineStore.getState().autoplayConfig).toEqual(before);
    expect(useTimelineStore.getState().isAutoplayActive).toBe(false);
  });

  describe('analytics', () => {
    const gtag = vi.fn<(...args: unknown[]) => void>();
    const events = (name: string): unknown[] =>
      gtag.mock.calls.filter((call) => call[1] === name).map((call) => call[2]);

    beforeEach(() => {
      gtag.mockClear();
      window.gtag = gtag;
    });

    afterEach(() => {
      flushBundledEvents();
      delete window.gtag;
    });

    it('reports completion exactly once, clears the suggestion on replay and on leaving the year', () => {
      renderHeader();
      fireEvent.click(playButton());
      advance(25);
      expect(events('story_complete')).toEqual([
        { entity_type: 'ruler', entity_id: 'BYZ', from_year: 1025, to_year: 1454 },
      ]);
      const next = screen.getByTestId('story-next');
      expect(next).toHaveTextContent('Ottoman Empire');
      expect(next.getAttribute('href')).toContain('year=1520&type=area&value=Thrace&story=TUR');
      expect(events('story_next_click')).toEqual([]);
      fireEvent.click(playButton());
      expect(screen.queryByTestId('story-next')).toBeNull();
      advance(65);
      expect(events('story_complete')).toHaveLength(2);
      expect(screen.getByTestId('story-next')).toBeVisible();
      act(() => {
        useTimelineStore.setState({ selectedYear: 1430 });
      });
      act(() => {
        useTimelineStore.setState({ selectedYear: 1454 });
      });
      expect(screen.queryByTestId('story-next')).toBeNull();
    });

    it('does not count a pause or manual jump to the final year', () => {
      renderHeader();
      fireEvent.click(playButton());
      advance(2);
      fireEvent.click(playButton());
      act(() => {
        useTimelineStore.setState({ selectedYear: 1454 });
      });
      advance(80);
      expect(events('story_complete')).toEqual([]);
      expect(screen.queryByTestId('story-next')).toBeNull();
    });

    it.each([
      ['KHA', 'GLH', 1300],
      ['ROM', 'BYZ', 1000],
      ['GLH', 'TUR', 1520],
      ['TUR', 'BYZ', 1025],
    ] as const)('offers a curated link after %s', (entityId, target, year) => {
      renderHeader({ entityId, influence: SHORT });
      fireEvent.click(playButton());
      advance(31);
      const href = screen.getByTestId('story-next').getAttribute('href');
      expect(href).toContain('story=' + target);
      expect(href).toContain('year=' + String(year));
    });

    it('never invents a target for an unmapped ruler', () => {
      renderHeader({ entityId: 'constructor' });
      fireEvent.click(playButton());
      advance(30);
      expect(events('story_complete')).toHaveLength(1);
      expect(screen.queryByTestId('story-next')).toBeNull();
    });

    it('sends one story_play on start and no year_change per step', () => {
      renderHeader();
      fireEvent.click(playButton());
      advance(30);
      flushBundledEvents();
      expect(events('story_play')).toEqual([
        { entity_type: 'ruler', entity_id: 'BYZ', from_year: 1025, to_year: 1454 },
      ]);
      expect(events('year_change')).toEqual([]);
      expect(events('autoplay_start')).toEqual([]);
    });
  });

  describe('the map on start', () => {
    const areaData = Object.assign(Object.create(null) as AreaData, {
      Thrace: ['BYZ', 'greek', 'orthodox', null, 1],
      Kiev: ['KRU', 'russian', 'orthodox', null, 1],
    });

    beforeEach(() => {
      useMapStore.setState({
        provincesGeoJSON: PROVINCES,
        areaDataCache: new Map([[1025, areaData]]),
        flyToTarget: null,
      });
    });

    it("flies to the entity's provinces of the start year", () => {
      stubMedia({});
      renderHeader();
      fireEvent.click(playButton());
      const target = useMapStore.getState().flyToTarget;
      expect(target?.duration).toBe(PLAY_FIT_DURATION_MS);
      expect(target?.longitude).toBe(25);
      expect(target?.offset).toBeUndefined();
    });

    it('keeps the timeline over the map free on a wider screen', () => {
      stubMedia({});
      document.documentElement.style.setProperty('--timeline-height', '120px');
      try {
        renderHeader();
        fireEvent.click(playButton());
        expect(useMapStore.getState().flyToTarget?.offset).toEqual([0, -60]);
      } finally {
        document.documentElement.style.removeProperty('--timeline-height');
      }
    });

    it('jumps there with reduced motion', () => {
      stubMedia({ reduced: true });
      renderHeader();
      fireEvent.click(playButton());
      expect(useMapStore.getState().flyToTarget?.duration).toBe(0);
    });

    it('keeps the half-open sheet free on a phone', () => {
      stubMedia({ phone: true });
      renderHeader();
      fireEvent.click(playButton());
      expect(useMapStore.getState().flyToTarget?.offset).toBeUndefined();
    });

    it('waits for the area data of the start year, not of the year before it', () => {
      stubMedia({});
      useMapStore.setState({ areaDataCache: new Map([[1000, areaData]]) });
      renderHeader();
      fireEvent.click(playButton());
      expect(useMapStore.getState().flyToTarget).toBeNull();
      // The area data of the year before the play arrives: not the start year
      act(() => {
        useMapStore.setState({ currentAreaData: areaData });
      });
      expect(useMapStore.getState().flyToTarget).toBeNull();
      act(() => {
        useMapStore.setState({
          areaDataCache: new Map([
            [1000, areaData],
            [1025, areaData],
          ]),
          currentAreaData: areaData,
        });
      });
      expect(useMapStore.getState().flyToTarget?.longitude).toBe(25);
    });

    it('tries the next year of the play when the start year has no provinces of it', () => {
      stubMedia({});
      const none = Object.assign(Object.create(null) as AreaData, {
        Thrace: ['KRU', 'greek', 'orthodox', null, 1],
      });
      useMapStore.setState({ areaDataCache: new Map([[1025, none]]) });
      renderHeader();
      fireEvent.click(playButton());
      expect(useMapStore.getState().flyToTarget).toBeNull();
      advance(1);
      expect(year()).toBe(1043);
      act(() => {
        useMapStore.setState({
          areaDataCache: new Map([
            [1025, none],
            [1043, areaData],
          ]),
        });
      });
      expect(useMapStore.getState().flyToTarget?.longitude).toBe(25);
    });

    it("fits within the map's own minimum zoom", () => {
      stubMedia({});
      useMapStore.setState({ viewport: { ...useMapStore.getState().viewport, minZoom: 2 } });
      const world = Object.assign(Object.create(null) as AreaData, {
        Thrace: ['BYZ', 'greek', 'orthodox', null, 1],
        Wide: ['BYZ', 'greek', 'orthodox', null, 1],
      });
      useMapStore.setState({
        provincesGeoJSON: {
          type: 'FeatureCollection',
          features: [...PROVINCES.features, square('Wide', -170, -50, 170, 70)],
        },
        areaDataCache: new Map([[1025, world]]),
      });
      renderHeader();
      fireEvent.click(playButton());
      expect(useMapStore.getState().flyToTarget?.zoom).toBe(2);
    });

    it('leaves the map when the entity has no provinces there', () => {
      stubMedia({});
      renderHeader({ entityId: 'nobody' });
      fireEvent.click(playButton());
      expect(useMapStore.getState().flyToTarget).toBeNull();
    });
  });
});
