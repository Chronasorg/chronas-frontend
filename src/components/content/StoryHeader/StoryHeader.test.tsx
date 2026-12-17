/**
 * StoryHeader tests (issue #17): the numbers it shows, the chart as a slider
 * of the app's year (keyboard and pointer), the text tone chosen by contrast,
 * and the header without a chart when there are no provinces per year.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { BUNDLE_DELAY_MS, flushBundledEvents } from '@/analytics/trackEvent';
import type { InfluencePoint } from '@/api/types';
import i18n from '@/i18n/i18n';
import { MOBILE_MEDIA_QUERY } from '@/hooks/useIsMobile';
import { useTimelineStore } from '@/stores/timelineStore';
import { rgbTriplet, textInkFor } from '@/utils/colorContrast';
import { FALLBACK_STORY_COLOR, StoryHeader } from './StoryHeader';
import {
  CHART_HEIGHT,
  CHART_WIDTH,
  buildChart,
  clampToChart,
  lifetimeOf,
  lifetimePhase,
  phaseTextKeys,
  provincesAt,
} from './StoryHeader.utils';

const FLAG = 'https://upload.wikimedia.org/wikipedia/commons/2/27/Byzantine_flag.png';

/** Byzantium in short: 330 to 1453, at most 300 provinces. */
const BYZANTIUM: InfluencePoint[] = [
  { year: 330, provinces: 120 },
  { year: 600, provinces: 300 },
  { year: 1000, provinces: 180 },
  { year: 1204, provinces: 1 },
  { year: 1261, provinces: 40 },
  { year: 1453, provinces: 0 },
];

/** The shape of the API's Byzantine points: the founding year at 0 provinces, the end at 0. */
const BYZANTIUM_API: InfluencePoint[] = [
  { year: 395, provinces: 0 },
  { year: 396, provinces: 89 },
  { year: 409, provinces: 91 },
  { year: 1453, provinces: 3 },
  { year: 1454, provinces: 0 },
];

const ENTITY = { name: 'Byzantine Empire', color: 'rgba(146,19,66,1)', icon: FLAG };

function renderHeader(
  props: Partial<Parameters<typeof StoryHeader>[0]> = {}
): ReturnType<typeof render> {
  return render(
    <StoryHeader
      entity={ENTITY}
      dimension="ruler"
      entityId="byz"
      influence={BYZANTIUM}
      {...props}
    />
  );
}

function year(): number {
  return useTimelineStore.getState().selectedYear;
}

const { setYear: originalSetYear, autoplayConfig: originalAutoplayConfig } =
  useTimelineStore.getState();

beforeEach(() => {
  useTimelineStore.setState({
    selectedYear: 1000,
    setYear: originalSetYear,
    autoplayConfig: { ...originalAutoplayConfig },
  });
});

afterEach(() => {
  useTimelineStore.getState().stopAutoplay();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('StoryHeader.utils', () => {
  it('provincesAt takes the last point at or before the year, 0 before the first', () => {
    expect(provincesAt(BYZANTIUM, 200)).toBe(0);
    expect(provincesAt(BYZANTIUM, 330)).toBe(120);
    expect(provincesAt(BYZANTIUM, 599)).toBe(120);
    expect(provincesAt(BYZANTIUM, 1210)).toBe(1);
    expect(provincesAt(BYZANTIUM, 1453)).toBe(0);
    expect(provincesAt([], 1000)).toBe(0);
  });

  it('lifetimePhase places a year before, within or after the lifetime', () => {
    const lifetime = { first: 330, last: 1453, founded: true, fell: true };
    expect(lifetimePhase(lifetime, 329)).toBe('before');
    expect(lifetimePhase(lifetime, 330)).toBe('during');
    expect(lifetimePhase(lifetime, 1453)).toBe('during');
    expect(lifetimePhase(lifetime, 1454)).toBe('after');
    expect(lifetimePhase(lifetime, -2000)).toBe('before');
    // Without a lifetime the year is never outside it
    expect(lifetimePhase(null, -2000)).toBe('during');
  });

  it('lifetimeOf spans the years of the chart, from the first to the last point', () => {
    // The first point has provinces: the data does not show the founding
    expect(lifetimeOf(BYZANTIUM)).toEqual({ first: 330, last: 1453, founded: false, fell: true });
    expect(lifetimeOf(BYZANTIUM_API)).toEqual({
      first: 395,
      last: 1454,
      founded: true,
      fell: true,
    });
    expect(
      lifetimeOf([
        { year: -27, provinces: 30 },
        { year: 100, provinces: 60 },
      ])
    ).toEqual({ first: -27, last: 100, founded: false, fell: false });
    const chart = buildChart(BYZANTIUM_API);
    const lifetime = lifetimeOf(BYZANTIUM_API);
    expect(chart && { first: chart.start, last: chart.end }).toEqual(
      lifetime && { first: lifetime.first, last: lifetime.last }
    );
    expect(lifetimeOf([{ year: 100, provinces: 0 }])).toBeNull();
    expect(
      lifetimeOf([
        { year: 100, provinces: 0 },
        { year: 150, provinces: 0 },
      ])
    ).toBeNull();
    expect(lifetimeOf([{ year: 100, provinces: 4 }])).toBeNull();
    expect(lifetimeOf([])).toBeNull();
  });

  it('buildChart scales the years to the width and the most provinces to the top', () => {
    const chart = buildChart(BYZANTIUM);
    expect(chart).not.toBeNull();
    if (!chart) return;
    expect(chart.start).toBe(330);
    expect(chart.end).toBe(1453);
    expect(chart.x(330)).toBe(0);
    expect(chart.x(1453)).toBe(CHART_WIDTH);
    expect(chart.y(0)).toBe(CHART_HEIGHT - 2);
    expect(chart.y(300)).toBe(12);
    // A step line: a horizontal then a vertical segment at each change
    expect(chart.linePath.startsWith('M0.0 ')).toBe(true);
    expect(chart.linePath.match(/L/g)).toHaveLength((BYZANTIUM.length - 1) * 2);
    expect(chart.areaPath.endsWith('Z')).toBe(true);
  });

  it('buildChart draws nothing without two points or without provinces', () => {
    expect(buildChart([])).toBeNull();
    expect(buildChart([{ year: 330, provinces: 120 }])).toBeNull();
    expect(
      buildChart([
        { year: 330, provinces: 0 },
        { year: 400, provinces: 0 },
      ])
    ).toBeNull();
  });

  it('clampToChart rounds and keeps the year in the chart', () => {
    const chart = { start: 330, end: 1453 };
    expect(clampToChart(chart, 100)).toBe(330);
    expect(clampToChart(chart, 2000)).toBe(1453);
    expect(clampToChart(chart, 1000.4)).toBe(1000);
  });
});

describe('StoryHeader', () => {
  it('shows the name, the flag, the lifetime and the provinces of the selected year', () => {
    renderHeader();
    expect(screen.getByRole('heading', { name: 'Byzantine Empire' })).toBeInTheDocument();
    expect(screen.getByTestId('story-lifetime')).toHaveTextContent('330 to 1453');
    expect(screen.getByTestId('story-caption')).toHaveTextContent('1000·180 provinces');
    const flag = screen.getByTestId('story-flag');
    expect(flag).toHaveAttribute(
      'src',
      'https://upload.wikimedia.org/wikipedia/commons/thumb/2/27/Byzantine_flag.png/120px-Byzantine_flag.png'
    );
    expect(flag).toHaveAttribute('alt', '');
  });

  it('says "1 province" for one and "no territory" for none', () => {
    useTimelineStore.setState({ selectedYear: 1210 });
    const { unmount } = renderHeader();
    expect(screen.getByTestId('story-caption')).toHaveTextContent('1210·1 province');
    unmount();

    useTimelineStore.setState({ selectedYear: 1453 });
    renderHeader();
    expect(screen.getByTestId('story-caption')).toHaveTextContent('1453·no territory');
  });

  it('phaseTextKeys names the founding and the fall only where the points show them', () => {
    const open = { first: -27, last: 100, founded: false, fell: false };
    const closed = { ...open, founded: true, fell: true };
    expect(phaseTextKeys(closed, 'before')).toEqual({
      caption: 'story.phase.before',
      line: 'story.phase.beforeLine',
    });
    expect(phaseTextKeys(closed, 'after')).toEqual({
      caption: 'story.phase.after',
      line: 'story.phase.afterLine',
    });
    expect(phaseTextKeys(open, 'before')).toEqual({
      caption: 'story.phase.beforeRecord',
      line: 'story.phase.beforeRecordLine',
    });
    expect(phaseTextKeys(open, 'after')).toEqual({
      caption: 'story.phase.afterRecord',
      line: 'story.phase.afterRecordLine',
    });
  });

  it('says "Before its time" and "After its fall" outside the lifetime', () => {
    useTimelineStore.setState({ selectedYear: 394 });
    renderHeader({ influence: BYZANTIUM_API });
    expect(screen.getByTestId('story-caption')).toHaveTextContent('394·Before its time');
  });

  it('says "After its fall", and only that the record begins where the data does not show it', () => {
    useTimelineStore.setState({ selectedYear: 329 });
    renderHeader();
    const header = screen.getByTestId('story-header');
    // BYZANTIUM begins with 120 provinces: not its founding
    expect(screen.getByTestId('story-caption')).toHaveTextContent('329·Before the recorded years');
    expect(header).toHaveAttribute('data-phase', 'before');
    // The chart's marker stays at the edge of the lifetime
    expect(screen.getByRole('slider')).toHaveAttribute('aria-valuenow', '330');

    act(() => {
      useTimelineStore.setState({ selectedYear: 1454 });
    });
    expect(screen.getByTestId('story-caption')).toHaveTextContent('1454·After its fall');
    expect(header).toHaveAttribute('data-phase', 'after');

    act(() => {
      useTimelineStore.setState({ selectedYear: 330 });
    });
    expect(screen.getByTestId('story-caption')).toHaveTextContent('330·120 provinces');
    expect(header).toHaveAttribute('data-phase', 'during');
  });

  it('says the phase in the UI language', async () => {
    useTimelineStore.setState({ selectedYear: 1500 });
    renderHeader();
    await act(async () => {
      await i18n.changeLanguage('de');
    });
    try {
      await vi.waitFor(() => {
        expect(screen.getByTestId('story-provinces')).toHaveTextContent('Nach seinem Untergang');
      });
    } finally {
      await act(async () => {
        await i18n.changeLanguage('en');
      });
    }
  });

  it('has no phase without a lifetime', () => {
    useTimelineStore.setState({ selectedYear: 5 });
    renderHeader({ influence: null });
    expect(screen.getByTestId('story-header')).toHaveAttribute('data-phase', 'during');
    expect(screen.getByTestId('story-caption')).toHaveTextContent(/^5$/);
  });

  it('follows the selected year', () => {
    renderHeader();
    fireEvent.keyDown(screen.getByRole('slider'), { key: 'ArrowRight' });
    expect(screen.getByTestId('story-caption')).toHaveTextContent('1005·180 provinces');
  });

  it('tries the original when the thumbnail fails, and hides the flag when nothing loads', () => {
    renderHeader();
    const flag = screen.getByTestId('story-flag');
    fireEvent.error(flag);
    expect(screen.getByTestId('story-flag')).toHaveAttribute('src', FLAG);
    fireEvent.error(screen.getByTestId('story-flag'));
    expect(screen.queryByTestId('story-flag')).not.toBeInTheDocument();
  });

  it('shows no flag for an icon that is not a Wikimedia picture', () => {
    renderHeader({ entity: { ...ENTITY, icon: 'https://example.org/flag.png' } });
    expect(screen.queryByTestId('story-flag')).not.toBeInTheDocument();
  });

  describe('the chart as a slider', () => {
    it('is a slider with the lifetime as range, the year as value and a translated label', () => {
      renderHeader();
      const slider = screen.getByRole('slider', {
        name: 'Year in the history of Byzantine Empire',
      });
      expect(slider).toHaveAttribute('aria-valuemin', '330');
      expect(slider).toHaveAttribute('aria-valuemax', '1453');
      expect(slider).toHaveAttribute('aria-valuenow', '1000');
      expect(slider).toHaveAttribute('aria-valuetext', '1000, 180 provinces');
      expect(slider).toHaveAttribute('tabindex', '0');
    });

    it('moves the year 5 years per arrow key and 50 with Shift', () => {
      renderHeader();
      const slider = screen.getByRole('slider');
      fireEvent.keyDown(slider, { key: 'ArrowRight' });
      expect(year()).toBe(1005);
      fireEvent.keyDown(slider, { key: 'ArrowLeft' });
      fireEvent.keyDown(slider, { key: 'ArrowLeft' });
      expect(year()).toBe(995);
      fireEvent.keyDown(slider, { key: 'ArrowRight', shiftKey: true });
      expect(year()).toBe(1045);
      fireEvent.keyDown(slider, { key: 'ArrowLeft', shiftKey: true });
      expect(year()).toBe(995);
      fireEvent.keyDown(slider, { key: 'ArrowUp' });
      expect(year()).toBe(1000);
      fireEvent.keyDown(slider, { key: 'ArrowDown' });
      expect(year()).toBe(995);
    });

    it('jumps to the first and the last year with Home and End, and stays in the lifetime', () => {
      renderHeader();
      const slider = screen.getByRole('slider');
      fireEvent.keyDown(slider, { key: 'Home' });
      expect(year()).toBe(330);
      fireEvent.keyDown(slider, { key: 'ArrowLeft', shiftKey: true });
      expect(year()).toBe(330);
      fireEvent.keyDown(slider, { key: 'End' });
      expect(year()).toBe(1453);
      fireEvent.keyDown(slider, { key: 'ArrowRight' });
      expect(year()).toBe(1453);
    });

    it('leaves other keys alone', () => {
      renderHeader();
      fireEvent.keyDown(screen.getByRole('slider'), { key: 'a' });
      fireEvent.keyDown(screen.getByRole('slider'), { key: 'Enter' });
      expect(year()).toBe(1000);
    });

    it('sets the year through the timeline store', () => {
      const setYear = vi.fn();
      useTimelineStore.setState({ setYear });
      renderHeader();
      fireEvent.keyDown(screen.getByRole('slider'), { key: 'ArrowRight' });
      expect(setYear).toHaveBeenCalledWith(1005);
    });

    it('shows a year outside the lifetime at the nearest end', () => {
      useTimelineStore.setState({ selectedYear: 1700 });
      renderHeader();
      const slider = screen.getByRole('slider');
      expect(slider).toHaveAttribute('aria-valuenow', '1453');
      expect(screen.getByTestId('story-chart-knob').style.left).toBe('100%');
      fireEvent.keyDown(slider, { key: 'ArrowLeft' });
      expect(year()).toBe(1448);
    });

    it('sets the year where the pointer is while it is dragged', () => {
      renderHeader();
      const slider = screen.getByRole('slider');
      vi.spyOn(slider, 'getBoundingClientRect').mockReturnValue({
        left: 100,
        width: 1123,
        top: 0,
        height: CHART_HEIGHT,
        right: 1223,
        bottom: CHART_HEIGHT,
        x: 100,
        y: 0,
        toJSON: () => ({}),
      });
      fireEvent.pointerDown(slider, { clientX: 100, button: 0, pointerId: 1 });
      expect(year()).toBe(330);
      fireEvent.pointerMove(slider, { clientX: 100 + 670, pointerId: 1 });
      expect(year()).toBe(1000);
      fireEvent.pointerMove(slider, { clientX: 5000, pointerId: 1 });
      expect(year()).toBe(1453);
      fireEvent.pointerUp(slider, { pointerId: 1 });
      fireEvent.pointerMove(slider, { clientX: 100, pointerId: 1 });
      expect(year()).toBe(1453);
    });

    it.each([
      ['an arrow key', (slider: HTMLElement) => fireEvent.keyDown(slider, { key: 'ArrowRight' })],
      [
        'the pointer',
        (slider: HTMLElement) => fireEvent.pointerDown(slider, { button: 0, pointerId: 1 }),
      ],
    ])('stops a running autoplay when the year is picked with %s', (_label, pick) => {
      vi.useFakeTimers();
      useTimelineStore.getState().setAutoplayConfig({
        startYear: 900,
        endYear: 1400,
        stepSize: 10,
        delay: 1000,
        repeat: false,
      });
      useTimelineStore.getState().startAutoplay();
      expect(useTimelineStore.getState().isAutoplayActive).toBe(true);
      renderHeader();
      const slider = screen.getByRole('slider');
      vi.spyOn(slider, 'getBoundingClientRect').mockReturnValue({
        left: 0,
        width: 0,
        top: 0,
        height: CHART_HEIGHT,
        right: 0,
        bottom: CHART_HEIGHT,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      });
      pick(slider);
      expect(useTimelineStore.getState().isAutoplayActive).toBe(false);
      const picked = year();
      vi.advanceTimersByTime(5000);
      expect(year()).toBe(picked);
    });

    it('leaves autoplay running for keys it does not use', () => {
      vi.useFakeTimers();
      useTimelineStore.getState().startAutoplay();
      renderHeader();
      fireEvent.keyDown(screen.getByRole('slider'), { key: 'Tab' });
      expect(useTimelineStore.getState().isAutoplayActive).toBe(true);
    });

    it('places the marker at the selected year and its provinces', () => {
      renderHeader();
      const knob = screen.getByTestId('story-chart-knob');
      const chart = buildChart(BYZANTIUM);
      if (!chart) throw new Error('no chart');
      expect(knob.style.left).toBe(`${String((chart.x(1000) / CHART_WIDTH) * 100)}%`);
      // In percent of the chart's height, so a lower chart on phones keeps it on the line
      expect(knob.style.top).toBe(`${String((chart.y(180) / CHART_HEIGHT) * 100)}%`);
    });

    it('has a label in German', async () => {
      await i18n.changeLanguage('de');
      try {
        renderHeader();
        expect(
          screen.getByRole('slider', { name: 'Jahr in der Geschichte von Byzantine Empire' })
        ).toHaveAttribute('aria-valuetext', '1000, 180 Provinzen');
        expect(screen.getByTestId('story-lifetime')).toHaveTextContent('330 bis 1453');
      } finally {
        await i18n.changeLanguage('en');
      }
    });
  });

  describe('text tone by contrast', () => {
    const cssVar = (name: string): string =>
      screen.getByTestId('story-header').style.getPropertyValue(name);

    it.each([
      ['rgba(146,19,66,1)', 'light', '146 19 66', '255 255 255'],
      ['#000080', 'light', '0 0 128', '255 255 255'],
      ['rgb(255, 230, 120)', 'dark', '255 230 120', '33 33 33'],
      ['#c8e6c9', 'dark', '200 230 201', '33 33 33'],
      ['hsl(60, 100%, 50%)', 'dark', '255 255 0', '33 33 33'],
      ['rgba(20, 20, 20, 0.1)', 'dark', '232 232 232', '33 33 33'],
      // Neither white (4.12:1) nor #212121 (3.91:1) reaches 4.5:1 here
      ['#7d7d7d', 'dark', '125 125 125', '0 0 0'],
    ])('uses %s with %s text', (color, tone, surface, ink) => {
      renderHeader({ entity: { ...ENTITY, color } });
      expect(screen.getByTestId('story-header')).toHaveAttribute('data-tone', tone);
      expect(cssVar('--story-surface')).toBe(surface);
      expect(cssVar('--story-ink')).toBe(ink);
    });

    it('fades the secondary texts only as far as they keep 4.5:1', () => {
      // White at 65 % on #921342 would be about 4.4:1
      renderHeader();
      const ends = Number(cssVar('--story-ends-alpha'));
      expect(ends).toBeGreaterThan(0.65);
      expect(ends).toBeLessThan(0.75);
      expect(cssVar('--story-lifetime-alpha')).toBe('0.75');
      expect(cssVar('--story-caption-alpha')).toBe('0.85');
    });

    it.each(['light', 'dark', 'luther'])(
      'draws a translucent colour over white in the %s theme',
      (theme) => {
        document.documentElement.setAttribute('data-theme', theme);
        try {
          renderHeader({ entity: { ...ENTITY, color: 'rgba(20, 20, 20, 0.1)' } });
          expect(screen.getByTestId('story-header')).toHaveAttribute('data-tone', 'dark');
          expect(cssVar('--story-surface')).toBe('232 232 232');
        } finally {
          document.documentElement.removeAttribute('data-theme');
        }
      }
    );

    it.each(['red', 'url(x)', 'rgb(300, 0, 0)', '', 'expression(alert(1))'])(
      'falls back to the neutral colour for %j',
      (color) => {
        renderHeader({ entity: { ...ENTITY, color } });
        const fallback = textInkFor(FALLBACK_STORY_COLOR);
        expect(fallback?.tone).toBe('light');
        expect(cssVar('--story-surface')).toBe(fallback && rgbTriplet(fallback.surface));
        expect(cssVar('--story-ink')).toBe('255 255 255');
        expect(screen.getByTestId('story-header')).toHaveAttribute('data-tone', 'light');
      }
    );
  });

  describe('lifetime', () => {
    it('shows the years of the chart as the lifetime, also when the first point has 0 provinces', () => {
      renderHeader({ influence: BYZANTIUM_API });
      expect(screen.getByTestId('story-lifetime')).toHaveTextContent('395 to 1454');
      expect(screen.getByRole('slider')).toHaveAttribute('aria-valuemin', '395');
    });
  });

  describe('without provinces per year', () => {
    it.each([
      ['null', null],
      ['an empty list', []],
      ['a single point', [{ year: 800, provinces: 20 }]],
      [
        'no provinces',
        [
          { year: 800, provinces: 0 },
          { year: 900, provinces: 0 },
        ],
      ],
    ])('shows no chart, no lifetime and no provinces for %s', (_label, influence) => {
      renderHeader({ influence });
      expect(screen.queryByRole('slider')).not.toBeInTheDocument();
      expect(screen.queryByTestId('story-lifetime')).not.toBeInTheDocument();
      expect(screen.getByRole('heading', { name: 'Byzantine Empire' })).toBeInTheDocument();
      expect(screen.getByTestId('story-caption')).toHaveTextContent(/^1000$/);
    });
  });
});

describe('StoryHeader on phones', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  /** jsdom has no matchMedia; reports a phone-sized viewport to useIsMobile() or none. */
  function stubViewport(phone: boolean): void {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: phone && query === MOBILE_MEDIA_QUERY,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
  }

  it('is compact on a phone, so it fits in the half-open bottom sheet', () => {
    stubViewport(true);
    renderHeader();
    expect(screen.getByTestId('story-header')).toHaveAttribute('data-compact', 'true');
  });

  it('is not compact on a wider screen', () => {
    stubViewport(false);
    renderHeader();
    expect(screen.getByTestId('story-header')).not.toHaveAttribute('data-compact');
  });

  it('keeps the slider working with touch on a phone', () => {
    stubViewport(true);
    renderHeader();
    const slider = screen.getByRole('slider');
    vi.spyOn(slider, 'getBoundingClientRect').mockReturnValue(
      DOMRect.fromRect({ x: 0, y: 0, width: 300, height: 56 })
    );
    fireEvent.pointerDown(slider, { button: 0, pointerId: 1, pointerType: 'touch', clientX: 0 });
    fireEvent.pointerMove(slider, { pointerId: 1, pointerType: 'touch', clientX: 300 });
    fireEvent.pointerUp(slider, { pointerId: 1, pointerType: 'touch', clientX: 300 });
    const chart = buildChart(BYZANTIUM);
    if (!chart) throw new Error('no chart');
    expect(year()).toBe(chart.end);
  });
});

describe('StoryHeader analytics (story_chart_drag)', () => {
  const gtag = vi.fn<(...args: unknown[]) => void>();

  /** The parameters of the story_chart_drag events sent so far. */
  const drags = (): unknown[] =>
    gtag.mock.calls.filter((call) => call[1] === 'story_chart_drag').map((call) => call[2]);

  /** A chart 1123 px wide from x = 100, as in the pointer test above. */
  const mockBox = (slider: HTMLElement): void => {
    vi.spyOn(slider, 'getBoundingClientRect').mockReturnValue({
      left: 100,
      width: 1123,
      top: 0,
      height: CHART_HEIGHT,
      right: 1223,
      bottom: CHART_HEIGHT,
      x: 100,
      y: 0,
      toJSON: () => ({}),
    });
  };

  beforeEach(() => {
    vi.useFakeTimers();
    gtag.mockClear();
    window.gtag = gtag;
  });

  afterEach(() => {
    // Each chart has a key of its own: send what is left before gtag goes
    flushBundledEvents();
    delete window.gtag;
  });

  it('sends one event for a pointer drag, after the pause, with the first and the last year', () => {
    renderHeader();
    const slider = screen.getByRole('slider');
    mockBox(slider);
    fireEvent.pointerDown(slider, { clientX: 100, button: 0, pointerId: 1 });
    fireEvent.pointerMove(slider, { clientX: 100 + 670, pointerId: 1 });
    fireEvent.pointerMove(slider, { clientX: 5000, pointerId: 1 });
    fireEvent.pointerUp(slider, { pointerId: 1 });
    expect(drags()).toEqual([]);

    act(() => {
      vi.advanceTimersByTime(BUNDLE_DELAY_MS);
    });
    expect(drags()).toEqual([
      { entity_type: 'ruler', entity_id: 'byz', from_year: 1000, to_year: 1453 },
    ]);
  });

  it('bundles arrow keys into one event', () => {
    renderHeader();
    const slider = screen.getByRole('slider');
    fireEvent.keyDown(slider, { key: 'ArrowRight' });
    fireEvent.keyDown(slider, { key: 'ArrowRight' });
    fireEvent.keyDown(slider, { key: 'ArrowRight', shiftKey: true });
    act(() => {
      vi.advanceTimersByTime(BUNDLE_DELAY_MS);
    });
    expect(drags()).toEqual([
      { entity_type: 'ruler', entity_id: 'byz', from_year: 1000, to_year: 1060 },
    ]);

    // The next burst starts from where the last one ended
    fireEvent.keyDown(slider, { key: 'Home' });
    act(() => {
      vi.advanceTimersByTime(BUNDLE_DELAY_MS);
    });
    expect(drags()).toHaveLength(2);
    expect(drags()[1]).toEqual({
      entity_type: 'ruler',
      entity_id: 'byz',
      from_year: 1060,
      to_year: 330,
    });
  });

  it('sends nothing for a burst that ends on the year it started from', () => {
    renderHeader();
    const slider = screen.getByRole('slider');
    fireEvent.keyDown(slider, { key: 'ArrowRight' });
    fireEvent.keyDown(slider, { key: 'ArrowLeft' });
    act(() => {
      vi.advanceTimersByTime(BUNDLE_DELAY_MS);
    });
    expect(drags()).toEqual([]);
  });

  it('keeps the pending event of a ruler whose story was replaced by another', () => {
    const first = renderHeader();
    fireEvent.keyDown(screen.getByRole('slider'), { key: 'ArrowRight' });
    // Another ruler within the pause: RulerStory remounts for the new entity
    first.unmount();
    renderHeader({ entityId: 'ott' });
    // A move on the new chart that ends where it started cancels only its own burst
    fireEvent.keyDown(screen.getByRole('slider'), { key: 'ArrowRight' });
    fireEvent.keyDown(screen.getByRole('slider'), { key: 'ArrowLeft' });
    fireEvent.keyDown(screen.getByRole('slider'), { key: 'End' });
    act(() => {
      vi.advanceTimersByTime(BUNDLE_DELAY_MS);
    });
    expect(drags()).toEqual([
      { entity_type: 'ruler', entity_id: 'byz', from_year: 1000, to_year: 1005 },
      { entity_type: 'ruler', entity_id: 'ott', from_year: 1005, to_year: 1453 },
    ]);
  });

  it('starts a new burst when the same header shows another entity', () => {
    const { rerender } = renderHeader();
    fireEvent.keyDown(screen.getByRole('slider'), { key: 'ArrowRight' });
    rerender(
      <StoryHeader entity={ENTITY} dimension="ruler" entityId="ott" influence={BYZANTIUM} />
    );
    fireEvent.keyDown(screen.getByRole('slider'), { key: 'ArrowRight' });
    act(() => {
      vi.advanceTimersByTime(BUNDLE_DELAY_MS);
    });
    expect(drags()).toEqual([
      { entity_type: 'ruler', entity_id: 'byz', from_year: 1000, to_year: 1005 },
      { entity_type: 'ruler', entity_id: 'ott', from_year: 1005, to_year: 1010 },
    ]);
  });

  it('sends nothing for keys that do not move the year', () => {
    renderHeader();
    fireEvent.keyDown(screen.getByRole('slider'), { key: 'Enter' });
    act(() => {
      vi.advanceTimersByTime(BUNDLE_DELAY_MS);
    });
    expect(drags()).toEqual([]);
  });
});
