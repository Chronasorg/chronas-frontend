import { useTranslation } from 'react-i18next';
import { useIsMobile } from '../../../hooks/useIsMobile';
import { useMapStore } from '../../../stores/mapStore';
import { useTimelineStore } from '../../../stores/timelineStore';
import { cards, type StoryCard } from '../../../utils/storyPreview';
import { getForeignSearch } from '../../../utils/urlStateUtils';
import styles from './StoriesContent.module.css';

const rulers = [...new Set(cards.map((card) => card.ruler))];

export function StoriesContent({ onClose }: { onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const mobile = useIsMobile();
  // A plain ?year=... before the hash wins over the new story year. Keep
  // campaign parameters on the root and carry map settings into the hash.
  const search = getForeignSearch();
  const current = new URLSearchParams(window.location.hash.split('?')[1] ?? window.location.search);

  function entry(card: StoryCard, name: string) {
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
    return (
      <a
        key={year}
        href={`/${search}#/?${query.toString()}`}
        aria-label={`${name} · ${String(year)}`}
        data-testid={`story-entry-${ruler}-${String(year)}`}
        onClick={(event) => {
          if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
          const timeline = useTimelineStore.getState();
          if (timeline.isAutoplayActive) timeline.stopAutoplay();
          timeline.stopStoryPlay();
          onClose();
          // The hash change opens the drawer. The map only reads pos on initial load.
          useMapStore.getState().flyTo({
            latitude,
            longitude,
            zoom,
            duration: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 1000,
          });
        }}
      >
        <img src={`/s/${ruler}-${String(year)}-v2.jpg`} alt="" loading="lazy" />
        <span>
          {year}
          <span aria-hidden="true">→</span>
        </span>
      </a>
    );
  }

  return (
    <div
      className={styles['catalogue']}
      data-testid="stories-content"
      dir={i18n.dir(i18n.resolvedLanguage)}
    >
      {rulers.map((ruler) => {
        const name = t(`nav.empires.${ruler}`);
        return (
          <section key={ruler}>
            <h3>{name}</h3>
            <div className={styles['years']}>
              {cards
                .filter((c) => c.ruler === ruler)
                .sort((a, b) => a.year - b.year)
                .map((card) => entry(card, name))}
            </div>
          </section>
        );
      })}
    </div>
  );
}
