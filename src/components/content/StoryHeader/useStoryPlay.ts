/**
 * useStoryPlay (issue #116): "Play its history", a run through an entity's
 * years with its own timer, so the timeline's autoplay and its settings
 * (`autoplayConfig`, the autoplay button and menu) stay as the visitor left
 * them.
 *
 * A play sets the app's year as the timeline's autoplay does: directly, not
 * through `setYear`, so no `year_change` per step (and no URL write of its
 * own; MapView writes the year and reads the area data of each year as it
 * does for autoplay). A start reports `story_play`, reaching the final year reports `story_complete`.
 *
 * A step lasts PLAY_STEP_MS, or until the area data of its year is there if
 * that takes longer (at most PLAY_MAX_WAIT_MS more, and all steps together at
 * most PLAY_MAX_TOTAL_WAIT_MS more, so a slow API cannot stretch a play much
 * beyond its 30 seconds): MapView reads a year's area data 300 ms after the
 * year changes and cancels the read of a year left before, so without the
 * wait a slow read would leave the map behind the header. While a play runs, `isStoryPlayActive` is set in the timeline store
 * and MapView reads no markers per step, only for the year the play ends on.
 *
 * It stops at the entity's last year (and stays there), on pause, when the
 * year changes otherwise (the timeline, the chart, keys, a link), when the
 * timeline's autoplay starts, when the drawer closes or shows another
 * selection, when a picture or the gallery opens (`stopStoryPlay()`), and
 * when the header is gone (another entity, another tab). Starting a play
 * stops the timeline's autoplay.
 *
 * On start the map shows the entity's provinces: of the start year, at once
 * when that year's area data is cached, else once it arrives; when the entity
 * has none there, of the first year of the play whose area data has some.
 * On phones it collapses an expanded sheet and centres the provinces above
 * the half-open one; with `prefers-reduced-motion` the
 * map jumps there.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { trackEvent } from '@/analytics/trackEvent';
import type { StoryDimension } from '@/api/types';
import { useMapStore, type AreaData } from '@/stores/mapStore';
import { clampYear, useTimelineStore } from '@/stores/timelineStore';
import { useUIStore } from '@/stores/uiStore';
import type { Lifetime } from './StoryHeader.utils';
import {
  PLAY_MAX_TOTAL_WAIT_MS,
  PLAY_MAX_WAIT_MS,
  PLAY_STEP_MS,
  entityBox,
  nextPlayYear,
  playStartYear,
  playStep,
  prefersReducedMotion,
  viewOfBox,
} from './storyPlay.utils';

/** The duration of the flight to the provinces when a play starts, in milliseconds. */
export const PLAY_FIT_DURATION_MS = 1200;

/** The index of each dimension in a province's area data. */
const DIMENSION_INDEX: Record<StoryDimension, number> = { ruler: 0, culture: 1, religion: 2 };

export interface StoryPlayOptions {
  lifetime: Pick<Lifetime, 'first' | 'last'> | null;
  dimension: StoryDimension;
  entityId: string;
  /** On phones: the sheet covers the lower part of the map. */
  isMobile: boolean;
}

export interface StoryPlay {
  playing: boolean;
  completed: boolean;
  /** Starts a play, or pauses the running one. */
  toggle: () => void;
  /** Stops a running play (a year the visitor picks). */
  stop: () => void;
}

/** The height of the timeline over the map (`--timeline-height` on <html>), 0 without it. */
function timelineHeight(): number {
  const value = parseFloat(
    getComputedStyle(document.documentElement).getPropertyValue('--timeline-height')
  );
  return Number.isFinite(value) && value > 0 ? value : 0;
}

/** Moves the map to the entity's provinces in `areaData`; false when it has none there. */
function showProvinces(
  areaData: AreaData,
  dimension: StoryDimension,
  entityId: string,
  isMobile: boolean
): boolean {
  const { provincesGeoJSON, flyTo, viewport } = useMapStore.getState();
  if (!provincesGeoJSON) return false;
  const box = entityBox(provincesGeoJSON, areaData, DIMENSION_INDEX[dimension], entityId);
  if (!box) return false;
  const container = document.querySelector('[data-testid="map-container"]');
  const rect = container?.getBoundingClientRect();
  const width = rect && rect.width > 0 ? rect.width : window.innerWidth;
  const height = rect && rect.height > 0 ? rect.height : window.innerHeight;
  // The phone map ends at the sheet. On desktop the timeline overlays the map.
  const timeline = isMobile ? 0 : timelineHeight();
  const view = viewOfBox(box, width, height - timeline, viewport.minZoom);
  if (!view) return false;
  flyTo({
    ...view,
    pitch: 0,
    bearing: 0,
    duration: prefersReducedMotion() ? 0 : PLAY_FIT_DURATION_MS,
    ...(timeline > 0 ? { offset: [0, -Math.round(timeline / 2)] as [number, number] } : {}),
  });
  return true;
}

export function useStoryPlay({
  lifetime,
  dimension,
  entityId,
  isMobile,
}: StoryPlayOptions): StoryPlay {
  const [playing, setPlaying] = useState(false);
  const [completion, setCompletion] = useState<{
    id: string;
    year: number;
    dimension: StoryDimension;
  } | null>(null);
  // A visit to the last year via a link, Back or the slider isn't a completion.
  useEffect(() => {
    if (!completion) return;
    return useTimelineStore.subscribe((state) => {
      if (state.selectedYear !== completion.year || state.isAutoplayActive) setCompletion(null);
    });
  }, [completion]);
  /** Ends the running play; null while none runs. */
  const endRef = useRef<(() => void) | null>(null);

  const stop = useCallback(() => {
    endRef.current?.();
  }, []);

  const start = useCallback(() => {
    if (!lifetime) return;
    endRef.current?.();
    setCompletion(null);
    useTimelineStore.getState().stopAutoplay();

    const last = clampYear(lifetime.last);
    const step = playStep(lifetime);
    let year = clampYear(playStartYear(lifetime, useTimelineStore.getState().selectedYear));
    const from = year;
    trackEvent('story_play', {
      entity_type: dimension,
      entity_id: entityId,
      from_year: year,
      to_year: last,
    });

    const cleanups: (() => void)[] = [];
    const end = (): void => {
      for (const cleanup of cleanups.splice(0)) cleanup();
      if (endRef.current === end) endRef.current = null;
      useTimelineStore.getState().stopStoryPlay();
      setPlaying(false);
    };
    endRef.current = end;
    setPlaying(true);

    if (isMobile) useUIStore.getState().collapseSheet();
    useTimelineStore.setState({ selectedYear: year, isStoryPlayActive: true });

    // The provinces of the play's year once its area data is there; a year
    // without them tries the next one
    let tried: AreaData | undefined;
    const fit = (): boolean => {
      const areaData = useMapStore.getState().areaDataCache.get(year);
      if (!areaData || areaData === tried) return false;
      tried = areaData;
      return showProvinces(areaData, dimension, entityId, isMobile);
    };
    if (!fit()) {
      const unsubscribe = useMapStore.subscribe(() => {
        if (fit()) unsubscribe();
      });
      cleanups.push(unsubscribe);
    }

    // A step: PLAY_STEP_MS, then the area data of its year (see above)
    let stepCleanup: (() => void) | null = null;
    const next = (): void => {
      stepCleanup = null;
      year = nextPlayYear(year, step, last);
      useTimelineStore.setState({ selectedYear: year });
      if (year < last) {
        schedule();
        return;
      }
      end();
      if (last === lifetime.last && from < last) {
        setCompletion({ id: entityId, dimension, year: last });
        trackEvent('story_complete', {
          entity_type: dimension,
          entity_id: entityId,
          from_year: from,
          to_year: last,
        });
      }
    };
    /** What is left of PLAY_MAX_TOTAL_WAIT_MS for this play. */
    let waitLeft = PLAY_MAX_TOTAL_WAIT_MS;
    /** Goes on once the area data of the year is there or its read failed. */
    const whenShown = (errorBefore: unknown): void => {
      const { areaDataCache, error } = useMapStore.getState();
      if (areaDataCache.has(year) || (error && error !== errorBefore) || waitLeft <= 0) {
        next();
        return;
      }
      const waitStart = Date.now();
      const goOn = (): void => {
        stepCleanup?.();
        waitLeft -= Date.now() - waitStart;
        next();
      };
      const unsubscribe = useMapStore.subscribe((state) => {
        if (state.areaDataCache.has(year) || (state.error && state.error !== errorBefore)) {
          goOn();
        }
      });
      const wait = setTimeout(goOn, Math.min(PLAY_MAX_WAIT_MS, waitLeft));
      stepCleanup = () => {
        clearTimeout(wait);
        unsubscribe();
      };
    };
    const schedule = (): void => {
      // An error from before this step is not about its year
      const errorBefore = useMapStore.getState().error;
      const timer = setTimeout(() => {
        whenShown(errorBefore);
      }, PLAY_STEP_MS);
      stepCleanup = () => {
        clearTimeout(timer);
      };
    };
    schedule();
    cleanups.push(() => {
      stepCleanup?.();
    });

    // Any other year, the timeline's autoplay or stopStoryPlay() ends the play
    cleanups.push(
      useTimelineStore.subscribe((state, previous) => {
        if (
          state.selectedYear !== year ||
          (state.isAutoplayActive && !previous.isAutoplayActive) ||
          !state.isStoryPlayActive
        ) {
          end();
        }
      })
    );
    // So does a closed drawer or another selection in it
    cleanups.push(
      useUIStore.subscribe((state, previous) => {
        if (
          !state.rightDrawerOpen ||
          state.rightDrawerSelection !== previous.rightDrawerSelection
        ) {
          end();
        }
      })
    );
  }, [lifetime, dimension, entityId, isMobile]);

  const toggle = useCallback(() => {
    if (endRef.current) endRef.current();
    else start();
  }, [start]);

  // Another entity, or the header is gone
  useEffect(
    () => () => {
      endRef.current?.();
    },
    [dimension, entityId]
  );

  const completed =
    completion?.id === entityId &&
    completion.dimension === dimension &&
    completion.year === lifetime?.last;
  return { playing, completed, toggle, stop };
}
