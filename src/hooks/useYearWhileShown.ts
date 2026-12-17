/**
 * useYearWhileShown (issue #17)
 *
 * The app's selected year for a section that may be hidden but stays mounted
 * (the Story view's sections outside the ruler's lifetime). While `paused` it
 * returns the year it returned last and does not subscribe to the timeline
 * store, so autoplay's year steps neither render the section nor run its
 * filtering of the linked records; the section keeps its state. Once it is
 * shown again it returns the current year.
 */

import { useCallback, useRef, useSyncExternalStore } from 'react';
import { useTimelineStore } from '@/stores/timelineStore';

const NO_SUBSCRIPTION = (): void => undefined;

export function useYearWhileShown(paused: boolean): number {
  const last = useRef<number | null>(null);

  const subscribe = useCallback(
    (notify: () => void) => (paused ? NO_SUBSCRIPTION : useTimelineStore.subscribe(notify)),
    [paused]
  );

  const getSnapshot = useCallback((): number => {
    if (!paused || last.current === null) {
      last.current = useTimelineStore.getState().selectedYear;
    }
    return last.current;
  }, [paused]);

  return useSyncExternalStore(subscribe, getSnapshot);
}
