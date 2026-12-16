/**
 * StoryHeader tests (issue #17): the numbers it shows, the chart as a slider
 * of the app's year (keyboard and pointer), the text tone chosen by contrast,
 * and the header without a chart when there are no provinces per year.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { InfluencePoint } from '@/api/types';
import i18n from '@/i18n/i18n';
import { useTimelineStore } from '@/stores/timelineStore';
import { FALLBACK_STORY_COLOR, StoryHeader } from './StoryHeader';
import {
  CHART_HEIGHT,
  CHART_WIDTH,
  buildChart,
  clampToChart,
  lifetimeOf,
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

const ENTITY = { name: 'Byzantine Empire', color: 'rgba(146,19,66,1)', icon: FLAG };

function renderHeader(
  props: Partial<Parameters<typeof StoryHeader>[0]> = {}
): ReturnType<typeof render> {
  return render(<StoryHeader entity={ENTITY} influence={BYZANTIUM} {...props} />);
}

function year(): number {
  return useTimelineStore.getState().selectedYear;
}

const { setYear: originalSetYear } = useTimelineStore.getState();

beforeEach(() => {
  useTimelineStore.setState({ selectedYear: 1000, setYear: originalSetYear });
});

afterEach(() => {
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

  it('lifetimeOf starts at the first point with provinces and ends at the last point', () => {
    expect(lifetimeOf(BYZANTIUM)).toEqual({ first: 330, last: 1453 });
    expect(
      lifetimeOf([
        { year: 100, provinces: 0 },
        { year: 150, provinces: 3 },
        { year: 180, provinces: 0 },
      ])
    ).toEqual({ first: 150, last: 180 });
    expect(lifetimeOf([{ year: 100, provinces: 0 }])).toBeNull();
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

    useTimelineStore.setState({ selectedYear: 1500 });
    renderHeader();
    expect(screen.getByTestId('story-caption')).toHaveTextContent('1500·no territory');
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

    it('places the marker at the selected year and its provinces', () => {
      renderHeader();
      const knob = screen.getByTestId('story-chart-knob');
      const chart = buildChart(BYZANTIUM);
      if (!chart) throw new Error('no chart');
      expect(knob.style.left).toBe(`${String((chart.x(1000) / CHART_WIDTH) * 100)}%`);
      expect(knob.style.top).toBe(`${String(chart.y(180))}px`);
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
    it.each([
      ['rgba(146,19,66,1)', 'light'],
      ['#000080', 'light'],
      ['rgb(255, 230, 120)', 'dark'],
      ['#c8e6c9', 'dark'],
      ['hsl(60, 100%, 50%)', 'dark'],
      ['rgba(20, 20, 20, 0.1)', 'dark'],
    ])('uses %s with %s text', (color, tone) => {
      renderHeader({ entity: { ...ENTITY, color } });
      const header = screen.getByTestId('story-header');
      expect(header).toHaveAttribute('data-tone', tone);
      expect(header.style.getPropertyValue('--story-color')).toBe(color);
    });

    it.each(['red', 'url(x)', 'rgb(300, 0, 0)', '', 'expression(alert(1))'])(
      'falls back to the neutral colour for %j',
      (color) => {
        renderHeader({ entity: { ...ENTITY, color } });
        const header = screen.getByTestId('story-header');
        expect(header.style.getPropertyValue('--story-color')).toBe(FALLBACK_STORY_COLOR);
        expect(header).toHaveAttribute('data-tone', 'light');
      }
    );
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
