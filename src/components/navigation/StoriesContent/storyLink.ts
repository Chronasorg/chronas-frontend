import type { AnchorHTMLAttributes } from 'react';
import { useMapStore } from '../../../stores/mapStore';
import { useTimelineStore } from '../../../stores/timelineStore';
import { getForeignSearch } from '../../../utils/urlStateUtils';

export interface StoryTarget {
  ruler: string;
  year: number;
  province: string;
  position: { latitude: number; longitude: number; zoom: number };
}

export function storyLink(
  card: StoryTarget,
  mobile: boolean,
  onOpen: () => void
): AnchorHTMLAttributes<HTMLAnchorElement> {
  // A plain ?year=... before the hash wins over the new story year. Keep
  // campaign parameters on the root and carry map settings into the hash.
  const search = getForeignSearch();
  const current = new URLSearchParams(window.location.hash.split('?')[1] ?? window.location.search);

  const { ruler, province, year, position } = card;
  const { latitude, longitude } = position;
  const zoom = position.zoom + (mobile ? 0 : 1);
  const query = new URLSearchParams({
    year: String(year),
    type: 'area',
    value: province,
    story: ruler,
    pos: [latitude, longitude, zoom].join(','),
  });
  for (const key of ['color', 'limit', 'epics', 'markersOff']) {
    const value = current.get(key);
    if (value !== null) query.set(key, value);
  }
  return {
    href: `/${search}#/?${query.toString()}`,
    onClick: (event) => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      const timeline = useTimelineStore.getState();
      if (timeline.isAutoplayActive) timeline.stopAutoplay();
      timeline.stopStoryPlay();
      onOpen();
      // The hash change opens the drawer. The map only reads pos on initial load.
      useMapStore.getState().flyTo({
        latitude,
        longitude,
        zoom,
        duration: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 1000,
      });
    },
  };
}
