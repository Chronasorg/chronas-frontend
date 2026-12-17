/**
 * useStoryPlay (issue #116): "Play its history", a run through an entity's
 * years with its own timer, so the timeline's autoplay and its settings
 * (`autoplayConfig`, the autoplay button and menu) stay as the visitor left
 * them.
 *
 * A play sets the app's year as the timeline's autoplay does: directly, not
 * through `setYear`, so no `year_change` per step (and no URL write of its
 * own; MapView writes the year and reads the area data of each year as it
 * does for autoplay). It is reported once, as `story_play`.
 *
 * It stops at the entity's last year (and stays there), on pause, when the
 * year changes otherwise (the timeline, the chart, keys, a link), when the
 * timeline's autoplay starts, when the drawer closes or shows another
 * selection, and when the header is gone (another entity, another tab).
 * Starting a play stops the timeline's autoplay.
 *
 * On start the map shows the entity's provinces of the start year: at once
 * when that year's area data is cached, else with the first area data that
 * arrives during the play. On phones it collapses an expanded sheet and
 * centres the provinces above the half-open one (`mobileFlyOffset`); with
 * `prefers-reduced-motion` the map jumps there.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { trackEvent } from '@/analytics/trackEvent';
import type { StoryDimension } from '@/api/types';
import { useMapStore, type AreaData } from '@/stores/mapStore';
import { clampYear, useTimelineStore } from '@/stores/timelineStore';
import { useUIStore } from '@/stores/uiStore';
import { mobileFlyOffset, MOBILE_SHEET_SHARE } from '@/utils/mobileFlyOffset';
import type { Lifetime } from './StoryHeader.utils';
import {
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
  const { provincesGeoJSON, flyTo } = useMapStore.getState();
  if (!provincesGeoJSON) return false;
  const box = entityBox(provincesGeoJSON, areaData, DIMENSION_INDEX[dimension], entityId);
  if (!box) return false;
  const container = document.querySelector('[data-testid="map-container"]');
  const rect = container?.getBoundingClientRect();
  const width = rect && rect.width > 0 ? rect.width : window.innerWidth;
  const height = rect && rect.height > 0 ? rect.height : window.innerHeight;
  // On phones only the strip above the half-open sheet shows the map; on wider
  // screens the timeline covers the bottom of the map (on phones it hides
  // while the drawer is open)
  const timeline = isMobile ? 0 : timelineHeight();
  const freeHeight = isMobile
    ? height - window.innerHeight * MOBILE_SHEET_SHARE
    : height - timeline;
  const view = viewOfBox(box, width, freeHeight);
  if (!view) return false;
  flyTo({
    ...view,
    duration: prefersReducedMotion() ? 0 : PLAY_FIT_DURATION_MS,
    ...(isMobile
      ? { offset: mobileFlyOffset(window.innerHeight) }
      : timeline > 0
        ? { offset: [0, -Math.round(timeline / 2)] as [number, number] }
        : {}),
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
  /** Ends the running play; null while none runs. */
  const endRef = useRef<(() => void) | null>(null);

  const stop = useCallback(() => {
    endRef.current?.();
  }, []);

  const start = useCallback(() => {
    if (!lifetime) return;
    endRef.current?.();
    useTimelineStore.getState().stopAutoplay();

    const last = clampYear(lifetime.last);
    const step = playStep(lifetime);
    let year = clampYear(playStartYear(lifetime, useTimelineStore.getState().selectedYear));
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
      setPlaying(false);
    };
    endRef.current = end;
    setPlaying(true);

    if (isMobile) useUIStore.getState().collapseSheet();
    useTimelineStore.setState({ selectedYear: year });

    // The provinces of the start year, or of the first year whose area data arrives
    const cached = useMapStore.getState().areaDataCache.get(year);
    if (!cached || !showProvinces(cached, dimension, entityId, isMobile)) {
      const unsubscribe = useMapStore.subscribe((state, previous) => {
        if (!state.currentAreaData || state.currentAreaData === previous.currentAreaData) return;
        unsubscribe();
        showProvinces(state.currentAreaData, dimension, entityId, isMobile);
      });
      cleanups.push(unsubscribe);
    }

    const timer = setInterval(() => {
      year = nextPlayYear(year, step, last);
      useTimelineStore.setState({ selectedYear: year });
      if (year >= last) end();
    }, PLAY_STEP_MS);
    cleanups.push(() => {
      clearInterval(timer);
    });

    // Any other year, or the timeline's autoplay, ends the play
    cleanups.push(
      useTimelineStore.subscribe((state, previous) => {
        if (state.selectedYear !== year || (state.isAutoplayActive && !previous.isAutoplayActive)) {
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

  return { playing, toggle, stop };
}
