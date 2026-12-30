import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen, fireEvent } from '@testing-library/react';
import type { Feature, MultiPolygon, Polygon } from 'geojson';
import { SearchContent } from './SearchContent';
import { useMapStore } from '@/stores/mapStore';
import { useTimelineStore } from '@/stores/timelineStore';
import { useUIStore } from '@/stores/uiStore';
import { MOBILE_MEDIA_QUERY } from '@/hooks/useIsMobile';
import { BUNDLE_DELAY_MS, cancelBundledEvent } from '@/analytics/trackEvent';

/** jsdom has no matchMedia; this makes useIsMobile() report a phone-sized viewport. */
function stubPhoneViewport(): void {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query === MOBILE_MEDIA_QUERY,
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
}

function provinceFeature(name: string, lng = 10, lat = 20): Feature<Polygon | MultiPolygon> {
  return {
    type: 'Feature',
    properties: { name },
    geometry: {
      type: 'Polygon',
      coordinates: [
        [
          [lng, lat],
          [lng + 1, lat],
          [lng + 1, lat + 1],
          [lng, lat + 1],
          [lng, lat],
        ],
      ],
    },
  };
}

describe('SearchContent', () => {
  const flyTo = vi.fn();
  const selectProvince = vi.fn();
  const calculateEntityOutline = vi.fn();
  const clearEntityOutline = vi.fn();
  const openRightDrawer = vi.fn();

  beforeEach(() => {
    flyTo.mockClear();
    selectProvince.mockClear();
    calculateEntityOutline.mockClear();
    clearEntityOutline.mockClear();
    openRightDrawer.mockClear();

    useMapStore.setState({
      provincesGeoJSON: {
        type: 'FeatureCollection',
        features: [
          provinceFeature('Rome', 12, 41),
          provinceFeature('Roman Empire', 14, 42),
          provinceFeature('Athens', 23, 37),
        ],
      },
      currentAreaData: {
        Rome: ['r1', 'c1', 'rel1', null, 100],
        Athens: ['r2', 'c2', 'rel2', null, 50],
      },
      markersYear: 1453,
      cities: [],
      citiesStatus: 'idle',
      labelNameMode: 'historical',
      markers: [
        {
          _id: 'm1',
          name: 'Sack of Rome',
          type: 'b',
          year: 1452,
          coo: [12.5, 41.9],
        },
      ],
      activeColor: 'ruler',
      flyTo,
      selectProvince,
      calculateEntityOutline,
      clearEntityOutline,
    });

    useUIStore.setState({ openRightDrawer });

    useTimelineStore.setState({ selectedYear: 1453 });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('renders the input with placeholder and a hint', () => {
    render(<SearchContent />);
    expect(screen.getByTestId('search-input')).toBeInTheDocument();
    expect(screen.getByText(/Type a placename/i)).toBeInTheDocument();
  });

  it('focuses the input when it opens', () => {
    render(<SearchContent />);
    expect(screen.getByTestId('search-input')).toHaveFocus();
  });

  it('shows in-view province matches when typing', () => {
    render(<SearchContent />);
    fireEvent.change(screen.getByTestId('search-input'), { target: { value: 'rom' } });
    expect(screen.getByTestId('search-province-Rome')).toBeInTheDocument();
    expect(screen.queryByTestId('search-province-Roman Empire')).not.toBeInTheDocument();
    expect(screen.getByTestId('search-province-other-Roman Empire')).toBeInTheDocument();
  });

  it('shows marker matches in the in-view group', () => {
    render(<SearchContent />);
    fireEvent.change(screen.getByTestId('search-input'), { target: { value: 'sack' } });
    expect(screen.getByTestId('search-marker-m1')).toBeInTheDocument();
  });

  it('finds a city after it loads and flies there without changing the year', () => {
    useMapStore.setState({ citiesStatus: 'loading' });
    render(<SearchContent />);
    fireEvent.change(screen.getByTestId('search-input'), { target: { value: 'Paris' } });
    expect(screen.getByRole('status')).toBeVisible();
    expect(screen.queryByTestId('search-empty')).toBeNull();
    act(() => {
      useMapStore.setState({
        citiesStatus: 'loaded',
        cities: [{ _id: 'p', type: 'c', name: 'Paris', year: -200, coo: [2.35, 48.86] }],
      });
    });
    fireEvent.click(screen.getByTestId('search-marker-p'));
    expect(flyTo).toHaveBeenCalledWith(expect.objectContaining({ longitude: 2.35, latitude: 48.86 }));
    expect(useTimelineStore.getState().selectedYear).toBe(1453);
  });

  it('uses historical names once per city and removes stale results on year change', () => {
    const city = {
      _id: 'city', type: 'c' as const, name: 'New Town', year: 1300,
      coo: [1, 2] as [number, number],
    };
    useMapStore.setState({
      cities: [{ ...city, names: [[null, 1500, 'Old Town']] }],
      markers: [city, ...useMapStore.getState().markers],
    });
    render(<SearchContent />);
    const input = screen.getByTestId('search-input');
    fireEvent.change(input, { target: { value: 'town' } });
    expect(screen.getByTestId('search-marker-city')).toHaveTextContent('Old Town');
    act(() => useTimelineStore.setState({ selectedYear: 1500 }));
    expect(screen.getByTestId('search-marker-city')).toHaveTextContent('New Town');
    act(() => useTimelineStore.setState({ selectedYear: 1200 }));
    expect(screen.getByTestId('search-empty')).toBeVisible();
    fireEvent.change(input, { target: { value: 'sack' } });
    expect(screen.getByTestId('search-empty')).toBeVisible();
  });

  it('offers historical labels in modern mode without requesting cities as the user types', () => {
    const loadCities = vi.spyOn(useMapStore.getState(), 'loadCities');
    try {
      useMapStore.setState({ labelNameMode: 'modern' });
      render(<SearchContent />);
      fireEvent.change(screen.getByTestId('search-input'), { target: { value: 'Paris' } });
      expect(loadCities).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole('button', { name: /Historical Names/ }));
      expect(useMapStore.getState().labelNameMode).toBe('historical');
    } finally {
      loadCities.mockRestore();
    }
  });

  it('offers one story per matching empire without navigating until activation', () => {
    render(<SearchContent />);
    const input = screen.getByTestId('search-input');
    fireEvent.change(input, { target: { value: 'Mongol Empire' } });
    expect(screen.getByTestId('search-story-KHA')).toHaveAttribute('href', expect.stringContaining('year=1263'));
    expect(useTimelineStore.getState().selectedYear).toBe(1453);
    act(() => useTimelineStore.setState({ selectedYear: 1259 }));
    expect(screen.getByTestId('search-story-KHA')).toHaveTextContent('1259');
    expect(flyTo).not.toHaveBeenCalled();
  });

  it('flies to a province and selects it WITHOUT opening the right drawer', () => {
    render(<SearchContent />);
    fireEvent.change(screen.getByTestId('search-input'), { target: { value: 'rome' } });
    fireEvent.click(screen.getByTestId('search-province-Rome'));
    expect(selectProvince).toHaveBeenCalledWith('Rome');
    expect(flyTo).toHaveBeenCalled();
    expect(openRightDrawer).not.toHaveBeenCalled();
  });

  describe('entity outline of a selected province', () => {
    const select = (query: string, testId: string): void => {
      render(<SearchContent />);
      fireEvent.change(screen.getByTestId('search-input'), { target: { value: query } });
      fireEvent.click(screen.getByTestId(testId));
    };

    it('outlines the ruler of the province, as a click on the map does', () => {
      select('rome', 'search-province-Rome');
      expect(calculateEntityOutline).toHaveBeenCalledTimes(1);
      expect(calculateEntityOutline).toHaveBeenCalledWith('r1', 'ruler');
      expect(clearEntityOutline).not.toHaveBeenCalled();
    });

    it.each([
      ['culture', 'c1'],
      ['religion', 'rel1'],
      ['religionGeneral', 'rel1'],
    ] as const)('uses the active area colour (%s)', (activeColor, entity) => {
      useMapStore.setState({ activeColor });
      select('rome', 'search-province-Rome');
      expect(calculateEntityOutline).toHaveBeenCalledWith(entity, activeColor);
    });

    it('removes an older outline when the province is not in this year', () => {
      select('roman', 'search-province-other-Roman Empire');
      expect(flyTo).toHaveBeenCalledTimes(1);
      expect(calculateEntityOutline).not.toHaveBeenCalled();
      expect(clearEntityOutline).toHaveBeenCalledTimes(1);
    });

    it('removes an older outline when the province has no ruler', () => {
      useMapStore.setState({
        currentAreaData: { Rome: ['', 'c1', 'rel1', null, 100] },
      });
      select('rome', 'search-province-Rome');
      expect(calculateEntityOutline).not.toHaveBeenCalled();
      expect(clearEntityOutline).toHaveBeenCalledTimes(1);
    });

    it('draws no outline while the map is coloured by population', () => {
      useMapStore.setState({ activeColor: 'population' });
      select('rome', 'search-province-Rome');
      expect(calculateEntityOutline).not.toHaveBeenCalled();
      expect(clearEntityOutline).toHaveBeenCalledTimes(1);
    });

    it('leaves the outline alone when a marker is selected', () => {
      select('sack', 'search-marker-m1');
      expect(calculateEntityOutline).not.toHaveBeenCalled();
      expect(clearEntityOutline).not.toHaveBeenCalled();
    });
  });

  it('flies to a marker without opening the right drawer', () => {
    render(<SearchContent />);
    fireEvent.change(screen.getByTestId('search-input'), { target: { value: 'sack' } });
    fireEvent.click(screen.getByTestId('search-marker-m1'));
    expect(flyTo).toHaveBeenCalledWith(
      expect.objectContaining({ longitude: 12.5, latitude: 41.9 })
    );
    expect(openRightDrawer).not.toHaveBeenCalled();
  });

  it('shows an empty state when nothing matches', () => {
    render(<SearchContent />);
    fireEvent.change(screen.getByTestId('search-input'), { target: { value: 'zzzzzz' } });
    expect(screen.getByTestId('search-empty')).toBeInTheDocument();
  });

  it('keeps the query and finds the period name after an explicit year change', () => {
    useMapStore.setState({
      citiesStatus: 'loaded',
      cities: [{
        _id: 'p', type: 'c', name: 'New Town', year: 1300,
        coo: [1, 2], names: [[null, 1500, 'Old Town']],
      }],
    });
    render(<SearchContent />);
    const query = screen.getByTestId('search-input');
    fireEvent.change(query, { target: { value: 'New Town' } });
    expect(screen.getByTestId('search-empty')).toHaveTextContent('1453');
    const year = screen.getByRole('spinbutton');
    fireEvent.change(year, { target: { value: '1500' } });
    expect(useTimelineStore.getState().selectedYear).toBe(1453);
    fireEvent.click(screen.getByRole('button', { name: 'Go to year' }));
    expect(useTimelineStore.getState().selectedYear).toBe(1500);
    expect(query).toHaveValue('New Town');
    expect(query).toHaveFocus();
    expect(screen.getByTestId('search-marker-p')).toHaveTextContent('New Town');
    expect(screen.queryByTestId('search-empty')).toBeNull();
  });

  it('rejects invalid years and lets Escape cancel without changing the map', () => {
    useTimelineStore.setState({ selectedYear: -44 });
    render(<SearchContent />);
    const query = screen.getByTestId('search-input');
    fireEvent.change(query, { target: { value: 'zzzzzz' } });
    expect(screen.getByTestId('search-empty')).toHaveTextContent('44 BCE');
    const year = screen.getByRole('spinbutton');
    for (const value of ['', '22.5', '99999']) {
      fireEvent.change(year, { target: { value } });
      fireEvent.click(screen.getByRole('button', { name: 'Go to year' }));
      expect(useTimelineStore.getState().selectedYear).toBe(-44);
    }
    fireEvent.keyDown(year, { key: 'Escape' });
    expect(year).toHaveValue(-44);
    expect(query).toHaveFocus();
  });

  it('clears input when clear button is clicked', () => {
    render(<SearchContent />);
    fireEvent.change(screen.getByTestId('search-input'), { target: { value: 'rome' } });
    fireEvent.click(screen.getByTestId('search-clear-button'));
    const input = screen.getByTestId('search-input');
    expect(input).toHaveProperty('value', '');
  });

  it('calls onClose when close button is clicked', () => {
    const onClose = vi.fn();
    render(<SearchContent onClose={onClose} />);
    fireEvent.click(screen.getByTestId('search-close-button'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  describe('desktop: the drawer stays open after a selection', () => {
    it('does not call onClose when a province or a marker is selected', () => {
      const onClose = vi.fn();
      render(<SearchContent onClose={onClose} />);
      fireEvent.change(screen.getByTestId('search-input'), { target: { value: 'rome' } });
      fireEvent.click(screen.getByTestId('search-province-Rome'));
      fireEvent.change(screen.getByTestId('search-input'), { target: { value: 'sack' } });
      fireEvent.click(screen.getByTestId('search-marker-m1'));
      expect(flyTo).toHaveBeenCalledTimes(2);
      expect(onClose).not.toHaveBeenCalled();
    });
  });

  describe('phones: the drawer covers the map, so it closes after a selection', () => {
    beforeEach(() => {
      stubPhoneViewport();
    });

    it('closes after flying to a province', () => {
      const onClose = vi.fn();
      render(<SearchContent onClose={onClose} />);
      fireEvent.change(screen.getByTestId('search-input'), { target: { value: 'rome' } });
      fireEvent.click(screen.getByTestId('search-province-Rome'));
      expect(selectProvince).toHaveBeenCalledWith('Rome');
      expect(flyTo).toHaveBeenCalledTimes(1);
      expect(onClose).toHaveBeenCalledTimes(1);
      expect(openRightDrawer).not.toHaveBeenCalled();
    });

    it('closes after flying to a marker', () => {
      const onClose = vi.fn();
      render(<SearchContent onClose={onClose} />);
      fireEvent.change(screen.getByTestId('search-input'), { target: { value: 'sack' } });
      fireEvent.click(screen.getByTestId('search-marker-m1'));
      expect(flyTo).toHaveBeenCalledTimes(1);
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('works without an onClose handler', () => {
      render(<SearchContent />);
      fireEvent.change(screen.getByTestId('search-input'), { target: { value: 'rome' } });
      fireEvent.click(screen.getByTestId('search-province-Rome'));
      expect(flyTo).toHaveBeenCalledTimes(1);
    });
  });

  describe('analytics', () => {
    const gtag = vi.fn<(...args: unknown[]) => void>();

    /** The events sent so far, as [name, parameters]. */
    const events = (): [unknown, unknown][] => gtag.mock.calls.map((call) => [call[1], call[2]]);
    const type = (value: string): void => {
      fireEvent.change(screen.getByTestId('search-input'), { target: { value } });
    };

    beforeEach(() => {
      vi.useFakeTimers();
      gtag.mockClear();
      window.gtag = gtag;
    });

    afterEach(() => {
      cancelBundledEvent('search');
      vi.useRealTimers();
      delete window.gtag;
    });

    it('sends one search event for a query typed letter by letter', () => {
      render(<SearchContent />);

      for (const value of ['r', 'ro', 'rom']) {
        type(value);
        act(() => {
          vi.advanceTimersByTime(BUNDLE_DELAY_MS / 4);
        });
      }
      expect(gtag).not.toHaveBeenCalled();

      act(() => {
        vi.advanceTimersByTime(BUNDLE_DELAY_MS);
      });

      // The provinces Rome and Roman Empire and the marker "Sack of Rome" plus the Roman story
      expect(events()).toEqual([['search', { query_length: 3, result_count: 4 }]]);
    });

    it('never sends the text of the query', () => {
      render(<SearchContent />);

      type('someone@example.org');
      act(() => {
        vi.advanceTimersByTime(BUNDLE_DELAY_MS);
      });

      expect(events()).toEqual([['search', { query_length: 19, result_count: 0 }]]);
      expect(JSON.stringify(gtag.mock.calls)).not.toContain('someone');
    });

    it('sends nothing for a single letter or a cleared input', () => {
      render(<SearchContent />);

      type('r');
      type('ro');
      type('');
      act(() => {
        vi.advanceTimersByTime(BUNDLE_DELAY_MS * 2);
      });

      expect(gtag).not.toHaveBeenCalled();
    });

    it('sends the result count shown when the pause ends', () => {
      render(<SearchContent />);
      type('rome');
      act(() => {
        vi.advanceTimersByTime(BUNDLE_DELAY_MS / 4);
      });

      // The markers change while the event is still waiting (they load late)
      act(() => {
        useMapStore.setState({ markers: [] });
      });
      act(() => {
        vi.advanceTimersByTime(BUNDLE_DELAY_MS);
      });

      // Only the province Rome is left; the marker "Sack of Rome" is gone
      expect(events()).toEqual([['search', { query_length: 4, result_count: 1 }]]);
    });

    it('does not send the same query again when its results change', () => {
      render(<SearchContent />);
      type('rome');
      act(() => {
        vi.advanceTimersByTime(BUNDLE_DELAY_MS);
      });
      expect(gtag).toHaveBeenCalledTimes(1);

      // Another year: other markers, so another result count for the same query
      act(() => {
        useMapStore.setState({ markers: [] });
      });
      act(() => {
        vi.advanceTimersByTime(BUNDLE_DELAY_MS);
      });

      expect(gtag).toHaveBeenCalledTimes(1);
    });

    it('sends select_area when a province result is picked', () => {
      render(<SearchContent />);
      type('rome');
      fireEvent.click(screen.getByTestId('search-province-Rome'));

      expect(events()).toContainEqual([
        'select_area',
        { area_id: 'Rome', area_type: 'province', dimension: 'ruler', year: 1453, method: 'search' },
      ]);
    });

    it('sends select_marker when a marker result is picked', () => {
      render(<SearchContent />);
      type('sack');
      fireEvent.click(screen.getByTestId('search-marker-m1'));

      expect(events()).toContainEqual([
        'select_marker',
        { marker_id: 'm1', marker_type: 'b', year: 1453, method: 'search' },
      ]);
    });
  });
});
