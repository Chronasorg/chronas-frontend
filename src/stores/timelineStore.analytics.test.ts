/**
 * Analytics events sent by the timeline store (issue #83):
 * `year_change`, bundled, and `autoplay_start`.
 */

import { describe, it, expect, beforeEach, afterEach, vi, type Mock } from 'vitest';
import { useTimelineStore, initialState, defaultAutoplayConfig } from './timelineStore';
import { BUNDLE_DELAY_MS, cancelBundledEvent } from '../analytics/trackEvent';

describe('timeline store analytics', () => {
  let gtag: Mock<(...args: unknown[]) => void>;

  /** The events sent so far, as [name, parameters]. */
  function events(): [unknown, unknown][] {
    return gtag.mock.calls.map((call) => [call[1], call[2]]);
  }

  beforeEach(() => {
    vi.useFakeTimers();
    gtag = vi.fn<(...args: unknown[]) => void>();
    window.gtag = gtag;
    useTimelineStore.setState(initialState);
  });

  afterEach(() => {
    useTimelineStore.getState().stopAutoplay();
    cancelBundledEvent('year_change');
    vi.useRealTimers();
    delete window.gtag;
  });

  describe('year_change', () => {
    it('is sent once the chosen year has settled', () => {
      useTimelineStore.getState().setYear(1500);

      vi.advanceTimersByTime(BUNDLE_DELAY_MS - 1);
      expect(gtag).not.toHaveBeenCalled();

      vi.advanceTimersByTime(1);
      expect(events()).toEqual([['year_change', { year: 1500 }]]);
    });

    it('bundles a quick series of years into one event with the last year', () => {
      const { setYear } = useTimelineStore.getState();

      for (const year of [1100, 1200, 1300, 1400, 1500]) {
        setYear(year);
        vi.advanceTimersByTime(200);
      }
      vi.advanceTimersByTime(BUNDLE_DELAY_MS);

      expect(events()).toEqual([['year_change', { year: 1500 }]]);
    });

    it('reports the year the store ends up with, not the one requested', () => {
      useTimelineStore.getState().setYear(99999);
      vi.advanceTimersByTime(BUNDLE_DELAY_MS);

      expect(events()).toEqual([['year_change', { year: 2000 }]]);
    });

    it('is not sent when the year stays the same', () => {
      useTimelineStore.getState().setYear(initialState.selectedYear);
      vi.advanceTimersByTime(BUNDLE_DELAY_MS * 2);

      expect(gtag).not.toHaveBeenCalled();
    });

    it('is not sent when a quick series ends on the year it started from', () => {
      const { setYear } = useTimelineStore.getState();

      setYear(1500);
      vi.advanceTimersByTime(200);
      setYear(initialState.selectedYear);
      vi.advanceTimersByTime(BUNDLE_DELAY_MS * 2);

      expect(gtag).not.toHaveBeenCalled();

      // The next change counts from that year again
      setYear(1200);
      vi.advanceTimersByTime(BUNDLE_DELAY_MS);

      expect(events()).toEqual([['year_change', { year: 1200 }]]);
    });

    it('is sent when a later change goes back to an earlier year', () => {
      const { setYear } = useTimelineStore.getState();

      setYear(1500);
      vi.advanceTimersByTime(BUNDLE_DELAY_MS);
      setYear(initialState.selectedYear);
      vi.advanceTimersByTime(BUNDLE_DELAY_MS);

      expect(events()).toEqual([
        ['year_change', { year: 1500 }],
        ['year_change', { year: initialState.selectedYear }],
      ]);
    });

    it('is not sent for the steps of autoplay', () => {
      useTimelineStore.getState().startAutoplay();
      vi.advanceTimersByTime(defaultAutoplayConfig.delay * 5 + BUNDLE_DELAY_MS);

      expect(useTimelineStore.getState().selectedYear).toBeGreaterThan(defaultAutoplayConfig.startYear);
      expect(events().map(([name]) => name)).toEqual(['autoplay_start']);
    });

    it('is dropped when autoplay starts before it was sent', () => {
      useTimelineStore.getState().setYear(1500);
      useTimelineStore.getState().startAutoplay();
      vi.advanceTimersByTime(BUNDLE_DELAY_MS * 2);

      expect(events().map(([name]) => name)).toEqual(['autoplay_start']);
    });
  });

  describe('autoplay_start', () => {
    it('is sent with the autoplay settings', () => {
      useTimelineStore.getState().setAutoplayConfig({
        startYear: 1,
        endYear: 500,
        stepSize: 10,
        delay: 2000,
        direction: 'forward',
        repeat: false,
      });

      useTimelineStore.getState().startAutoplay();

      expect(events()).toEqual([
        [
          'autoplay_start',
          {
            start_year: 1,
            end_year: 500,
            step_years: 10,
            delay_ms: 2000,
            direction: 'forward',
            repeat: false,
          },
        ],
      ]);
    });
  });
});
