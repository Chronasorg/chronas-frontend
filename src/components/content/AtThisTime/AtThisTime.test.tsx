/**
 * AtThisTime tests (issue #17): the rows of the selected year, "Show more" and
 * "Show fewer", the name in the UI language, the empty line, and the click
 * actions (an event sets the year, a row with a place flies the map there).
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import type { LinkedItem } from '@/api/types';
import i18n from '@/i18n/i18n';
import { useMapStore } from '@/stores/mapStore';
import { useTimelineStore } from '@/stores/timelineStore';
import { useUIStore } from '@/stores/uiStore';
import { AtThisTime, ROW_FLY_DURATION_MS, ROW_FLY_ZOOM } from './AtThisTime';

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
  });

  it('shows 2 events and 2 people of the year under its heading', () => {
    render(<AtThisTime items={ITEMS} />);

    const section = screen.getByRole('region', { name: 'At this time' });
    expect(within(section).getAllByRole('listitem')).toHaveLength(4);
    // The war lasted through 1010 (distance 0), Kleidion is 4 years away, Pliska 9
    expect(rowTexts()).toEqual([
      '986Byzantine-Bulgarian war',
      '1014Battle of Kleidion',
      '958Basil II',
      '985John the Orphanotrophosgeneral',
    ]);
  });

  it('shows more rows up to 12 and fewer again', () => {
    render(<AtThisTime items={ITEMS} />);
    const more = screen.getByRole('button', { name: 'Show more' });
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
    render(<AtThisTime items={many} />);
    fireEvent.click(screen.getByRole('button', { name: 'Show more' }));
    expect(rowTexts()).toHaveLength(12);
  });

  it('has no "Show more" when all rows are shown', () => {
    render(<AtThisTime items={[BATTLE, BASIL]} />);
    expect(rowTexts()).toHaveLength(2);
    expect(screen.queryByTestId('at-this-time-more')).not.toBeInTheDocument();
  });

  it('shows one line when nothing belongs to the year', () => {
    useTimelineStore.setState({ selectedYear: 1500 });
    render(<AtThisTime items={ITEMS} />);
    expect(screen.getByTestId('at-this-time-empty')).toHaveTextContent(
      'Nothing is linked to these years.'
    );
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
    expect(screen.queryByTestId('at-this-time-more')).not.toBeInTheDocument();
  });

  it('follows the year', () => {
    render(<AtThisTime items={ITEMS} />);
    act(() => {
      useTimelineStore.setState({ selectedYear: 1042 });
    });
    expect(rowTexts()).toEqual(['990Michael Psellosscholar']);
  });

  it('shows the names and roles in the UI language', async () => {
    await i18n.changeLanguage('de');
    try {
      useUIStore.setState({ locale: 'de' });
      render(<AtThisTime items={ITEMS} />);
      expect(screen.getByRole('region', { name: 'Zu dieser Zeit' })).toBeInTheDocument();
      expect(rowTexts()).toContain('958Basileios II.');
      expect(rowTexts()).toContain('985John the OrphanotrophosMilitär');
      expect(screen.getByRole('button', { name: 'Mehr zeigen' })).toBeInTheDocument();
    } finally {
      await i18n.changeLanguage('en');
    }
  });

  it('sets the year to an event and flies the map to its place', () => {
    render(<AtThisTime items={ITEMS} />);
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
    render(<AtThisTime items={ITEMS} />);
    fireEvent.click(screen.getByRole('button', { name: /Byzantine-Bulgarian war/ }));
    expect(setYear).toHaveBeenCalledWith(986);
    expect(flyTo).not.toHaveBeenCalled();
  });

  it('flies to a person with a place and keeps the year', () => {
    render(<AtThisTime items={ITEMS} />);
    fireEvent.click(screen.getByRole('button', { name: /Basil II/ }));
    expect(flyTo).toHaveBeenCalledWith(
      expect.objectContaining({ longitude: 28.97, latitude: 41.01 })
    );
    expect(setYear).not.toHaveBeenCalled();
    expect(stopAutoplay).not.toHaveBeenCalled();
  });

  it('shows a person without a place as a row that is not a button', () => {
    render(<AtThisTime items={ITEMS} />);
    expect(
      screen.queryByRole('button', { name: /John the Orphanotrophos/ })
    ).not.toBeInTheDocument();
    expect(screen.getByText('John the Orphanotrophos')).toBeInTheDocument();
  });
});
