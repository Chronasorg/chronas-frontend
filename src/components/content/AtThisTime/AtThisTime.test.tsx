/**
 * AtThisTime tests (issue #17): the rows of the selected year, "Show N more"
 * and "Show fewer", the name in the UI language, the empty line, and the click
 * actions (every row ends autoplay, an event sets the year, a row with a place
 * flies the map there, on phones above the bottom sheet).
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { Profiler } from 'react';
import type { LinkedItem } from '@/api/types';
import { STORY_RECORD_LIMIT } from '@/api/sanitize';
import i18n from '@/i18n/i18n';
import { useMapStore } from '@/stores/mapStore';
import { useTimelineStore } from '@/stores/timelineStore';
import { useUIStore } from '@/stores/uiStore';
import { AtThisTime, ROW_FLY_DURATION_MS, ROW_FLY_ZOOM } from './AtThisTime';
import { MOBILE_SHEET_SHARE, mobileFlyOffset } from './AtThisTime.utils';

const viewport = vi.hoisted(() => ({ mobile: false }));
vi.mock('@/hooks/useIsMobile', () => ({ useIsMobile: () => viewport.mobile }));

const BATTLE: LinkedItem = {
  name: 'Battle of Kleidion',
  kind: 'battles',
  year: 1014,
  coordinates: [23.1, 41.3],
};
const SIEGE: LinkedItem = { name: 'Siege of Pliska', kind: 'sieges', year: 1001 };
const WAR: LinkedItem = { name: 'Byzantine-Bulgarian war', kind: 'wars', year: 986, end: 1018 };
const BASIL: LinkedItem = {
  name: 'Basil II',
  kind: 'people',
  year: 958,
  end: 1025,
  coordinates: [28.97, 41.01],
  localizedNames: Object.assign(Object.create(null) as object, { de: 'Basileios II.' }),
};
const PSELLOS: LinkedItem = { name: 'Michael Psellos', kind: 'scholars', year: 990 };
const ORPHANOTROPHOS: LinkedItem = { name: 'John the Orphanotrophos', kind: 'military', year: 985 };

const ITEMS = [BATTLE, SIEGE, WAR, BASIL, PSELLOS, ORPHANOTROPHOS];

const flyTo = vi.fn();
const setYear = vi.fn();
const stopAutoplay = vi.fn();
const original = {
  map: useMapStore.getState(),
  timeline: useTimelineStore.getState(),
  locale: useUIStore.getState().locale,
};

const rowTexts = (): string[] =>
  screen.getAllByTestId('at-this-time-row').map((row) => row.textContent);

describe('AtThisTime', () => {
  beforeEach(() => {
    flyTo.mockClear();
    setYear.mockClear();
    stopAutoplay.mockClear();
    useMapStore.setState({ flyTo });
    useTimelineStore.setState({ selectedYear: 1010, setYear, stopAutoplay });
  });

  afterEach(() => {
    useMapStore.setState({ flyTo: original.map.flyTo });
    useTimelineStore.setState({
      selectedYear: original.timeline.selectedYear,
      setYear: original.timeline.setYear,
      stopAutoplay: original.timeline.stopAutoplay,
    });
    useUIStore.setState({ locale: original.locale });
    viewport.mobile = false;
  });

  it('does not follow the year while paused, also with the largest list (autoplay)', () => {
    // As many records as the API's answer may hold (STORY_RECORD_LIMIT)
    const many: LinkedItem[] = Array.from({ length: STORY_RECORD_LIMIT }, (_, index) => ({
      name: `Person ${String(index)}`,
      kind: 'people',
      year: 900 + (index % 200),
      end: 960 + (index % 200),
    }));
    let commits = 0;
    const onRender = (): void => {
      commits += 1;
    };
    const tree = (paused: boolean) => (
      <Profiler id="at-this-time" onRender={onRender}>
        <AtThisTime entityId="byz" items={many} paused={paused} />
      </Profiler>
    );
    const { rerender } = render(tree(true));
    const shown = rowTexts();
    commits = 0;

    // Autoplay steps on: the paused section neither renders nor changes its rows
    for (let year = 1011; year <= 1110; year += 1) {
      act(() => {
        useTimelineStore.setState({ selectedYear: year });
      });
    }
    expect(commits).toBe(0);
    expect(rowTexts()).toEqual(shown);

    // Shown again: the current year, and each step renders again
    rerender(tree(false));
    expect(rowTexts()).not.toEqual(shown);
    commits = 0;
    act(() => {
      useTimelineStore.setState({ selectedYear: 1111 });
    });
    expect(commits).toBe(1);
  });

  it('shows 2 events and 2 people of the year under its heading', () => {
    render(<AtThisTime entityId="byz" items={ITEMS} />);

    const section = screen.getByRole('region', { name: 'At this time' });
    expect(within(section).getAllByRole('listitem')).toHaveLength(4);
    // The war lasted through 1010 (distance 0), Kleidion is 4 years away, Pliska 9
    expect(rowTexts()).toEqual([
      '986Byzantine-Bulgarian war',
      '1014Battle of Kleidion',
      // Adult years 1003-1040 (middle 1021.5) and 976-1013 (middle 994.5)
      '985John the Orphanotrophosgeneral',
      '958Basil II',
    ]);
  });

  it('shows more rows up to 12 and fewer again', () => {
    render(<AtThisTime entityId="byz" items={ITEMS} />);
    // 6 records match 1010, 4 are shown
    const more = screen.getByRole('button', { name: 'Show 2 more' });
    expect(more).toHaveAttribute('aria-expanded', 'false');

    fireEvent.click(more);
    expect(rowTexts()).toHaveLength(6);
    expect(rowTexts()).toContain('990Michael Psellosscholar');
    const fewer = screen.getByRole('button', { name: 'Show fewer' });
    expect(fewer).toHaveAttribute('aria-expanded', 'true');

    fireEvent.click(fewer);
    expect(rowTexts()).toHaveLength(4);
  });

  it('caps the expanded list at 12 rows', () => {
    const many: LinkedItem[] = Array.from({ length: 20 }, (_, i) => ({
      name: `Battle ${String(i)}`,
      kind: 'battles',
      year: 1000 + i,
    }));
    render(<AtThisTime entityId="byz" items={many} />);
    // 20 battles lie within 15 years of 1010; expanding adds 8, not 16
    fireEvent.click(screen.getByRole('button', { name: 'Show 8 more' }));
    expect(rowTexts()).toHaveLength(12);
  });

  it('has no "Show more" when all rows are shown', () => {
    render(<AtThisTime entityId="byz" items={[BATTLE, BASIL]} />);
    expect(rowTexts()).toHaveLength(2);
    expect(screen.queryByTestId('at-this-time-more')).not.toBeInTheDocument();
  });

  it('shows one line when nothing belongs to the year', () => {
    useTimelineStore.setState({ selectedYear: 1500 });
    render(<AtThisTime entityId="byz" items={ITEMS} />);
    expect(screen.getByTestId('at-this-time-empty')).toHaveTextContent(
      'Nothing is linked to these years.'
    );
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
    expect(screen.queryByTestId('at-this-time-more')).not.toBeInTheDocument();
  });

  it('follows the year', () => {
    render(<AtThisTime entityId="byz" items={ITEMS} />);
    act(() => {
      useTimelineStore.setState({ selectedYear: 1042 });
    });
    expect(rowTexts()).toEqual(['990Michael Psellosscholar']);
  });

  it('shows the names and roles in the UI language', async () => {
    await i18n.changeLanguage('de');
    try {
      useUIStore.setState({ locale: 'de' });
      render(<AtThisTime entityId="byz" items={ITEMS} />);
      expect(screen.getByRole('region', { name: 'Zu dieser Zeit' })).toBeInTheDocument();
      expect(rowTexts()).toContain('958Basileios II.');
      expect(rowTexts()).toContain('985John the OrphanotrophosMilitär');
      expect(screen.getByRole('button', { name: '2 weitere zeigen' })).toBeInTheDocument();
    } finally {
      await i18n.changeLanguage('en');
    }
  });

  it('sets the year to an event and flies the map to its place', () => {
    render(<AtThisTime entityId="byz" items={ITEMS} />);
    fireEvent.click(screen.getByRole('button', { name: /Battle of Kleidion/ }));

    expect(stopAutoplay).toHaveBeenCalledTimes(1);
    expect(setYear).toHaveBeenCalledWith(1014);
    expect(flyTo).toHaveBeenCalledWith({
      longitude: 23.1,
      latitude: 41.3,
      zoom: ROW_FLY_ZOOM,
      duration: ROW_FLY_DURATION_MS,
    });
  });

  it('sets the year to an event without a place and does not fly', () => {
    render(<AtThisTime entityId="byz" items={ITEMS} />);
    fireEvent.click(screen.getByRole('button', { name: /Byzantine-Bulgarian war/ }));
    expect(setYear).toHaveBeenCalledWith(986);
    expect(flyTo).not.toHaveBeenCalled();
  });

  it('flies to a person with a place, ends autoplay and keeps the year', () => {
    render(<AtThisTime entityId="byz" items={ITEMS} />);
    fireEvent.click(screen.getByRole('button', { name: /Basil II/ }));
    expect(flyTo).toHaveBeenCalledWith(
      expect.objectContaining({ longitude: 28.97, latitude: 41.01 })
    );
    expect(flyTo.mock.calls[0]?.[0]).not.toHaveProperty('offset');
    expect(setYear).not.toHaveBeenCalled();
    // Autoplay would move the year on and take the person's row away
    expect(stopAutoplay).toHaveBeenCalledTimes(1);
  });

  it('on phones shrinks an expanded sheet and puts the place above it', () => {
    viewport.mobile = true;
    const requests = useUIStore.getState().sheetCollapseRequest;
    render(<AtThisTime entityId="byz" items={ITEMS} />);
    fireEvent.click(screen.getByRole('button', { name: /Battle of Kleidion/ }));
    expect(flyTo).toHaveBeenCalledWith({
      longitude: 23.1,
      latitude: 41.3,
      zoom: ROW_FLY_ZOOM,
      duration: ROW_FLY_DURATION_MS,
      offset: mobileFlyOffset(window.innerHeight),
    });
    // The offset is for the half-height sheet; an expanded one would cover the whole map
    expect(useUIStore.getState().sheetCollapseRequest).toBe(requests + 1);
  });

  it('leaves the sheet alone on desktop', () => {
    const requests = useUIStore.getState().sheetCollapseRequest;
    render(<AtThisTime entityId="byz" items={ITEMS} />);
    fireEvent.click(screen.getByRole('button', { name: /Battle of Kleidion/ }));
    expect(useUIStore.getState().sheetCollapseRequest).toBe(requests);
  });

  it('on phones leaves the sheet alone for an event without a place (no flight)', () => {
    viewport.mobile = true;
    const requests = useUIStore.getState().sheetCollapseRequest;
    render(<AtThisTime entityId="byz" items={ITEMS} />);
    fireEvent.click(screen.getByRole('button', { name: /Byzantine-Bulgarian war/ }));
    expect(setYear).toHaveBeenCalledWith(986);
    expect(flyTo).not.toHaveBeenCalled();
    expect(useUIStore.getState().sheetCollapseRequest).toBe(requests);
  });

  it('moves the target up by half the sheet: into the middle of the map strip above it', () => {
    expect(MOBILE_SHEET_SHARE).toBe(0.62);
    // 800 px: the sheet covers 496 px; the strip above it (304 px) has its middle at 152 px,
    // 248 px above the centre of the map (400 px)
    expect(mobileFlyOffset(800)).toEqual([0, -248]);
  });

  it('shows a person without a place as a row that is not a button', () => {
    render(<AtThisTime entityId="byz" items={ITEMS} />);
    expect(
      screen.queryByRole('button', { name: /John the Orphanotrophos/ })
    ).not.toBeInTheDocument();
    expect(screen.getByText('John the Orphanotrophos')).toBeInTheDocument();
  });

  describe('analytics (story_show_on_map)', () => {
    const gtag = vi.fn<(...args: unknown[]) => void>();
    const shown = (): unknown[] =>
      gtag.mock.calls.filter((call) => call[1] === 'story_show_on_map').map((call) => call[2]);

    beforeEach(() => {
      gtag.mockClear();
      window.gtag = gtag;
    });

    afterEach(() => {
      delete window.gtag;
    });

    it('sends the entity and the kind for a row that flies the map', () => {
      render(<AtThisTime entityId="byz" items={ITEMS} />);
      fireEvent.click(screen.getByRole('button', { name: /Battle of Kleidion/ }));
      fireEvent.click(screen.getByRole('button', { name: /Basil II/ }));
      expect(shown()).toEqual([
        { entity_id: 'byz', item_kind: 'battles', place: 'at_this_time' },
        { entity_id: 'byz', item_kind: 'people', place: 'at_this_time' },
      ]);
    });

    it('sends nothing for a row without a place, which does not fly', () => {
      render(<AtThisTime entityId="byz" items={ITEMS} />);
      fireEvent.click(screen.getByRole('button', { name: /Byzantine-Bulgarian war/ }));
      expect(setYear).toHaveBeenCalledWith(986);
      expect(shown()).toEqual([]);
    });
  });
});
