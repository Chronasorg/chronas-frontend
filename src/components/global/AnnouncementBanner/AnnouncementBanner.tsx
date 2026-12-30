import { useLayoutEffect, useRef } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { trackEvent } from '@/analytics/trackEvent';
import { useMapStore } from '@/stores/mapStore';
import { useUIStore } from '../../../stores/uiStore';

/** Height of the visible banner, for layers that start at the top edge. */
export const BANNER_HEIGHT_VAR = '--banner-height';
import styles from './AnnouncementBanner.module.css';

/**
 * Where "New: Empire stories" leads (issue #17): Thrace in 1025, whose ruler,
 * the Byzantine Empire, has the most linked people, battles and pictures. A
 * hash link, so App's hashchange handler opens the drawer as for any link.
 */
export const STORY_DEMO_HREF = '#/?year=1025&type=area&value=Thrace&pos=41,28,5';

/**
 * Thrace and Constantinople. A link's `pos` is read on page load only, so the
 * click flies the map there itself (as a search result does).
 */
const STORY_DEMO_PLACE = { latitude: 41, longitude: 28, zoom: 5 };

export const AnnouncementBanner: React.FC = () => {
  const { t, i18n } = useTranslation();
  const bannerVisible = useUIStore((s) => s.bannerVisible);
  const toggleBanner = useUIStore((s) => s.toggleBanner);
  const firstVisit = useUIStore((s) => s.firstVisitHint);

  const bannerRef = useRef<HTMLDivElement>(null);

  // The banner is fixed over the top edge (z-index 10000). Panels that also
  // start at top: 0, like the right drawer, read this variable to begin below
  // it; otherwise the banner covers their header and takes its clicks.
  useLayoutEffect(() => {
    const root = document.documentElement;
    const banner = bannerRef.current;
    if (!bannerVisible || !banner) {
      root.style.removeProperty(BANNER_HEIGHT_VAR);
      return undefined;
    }
    const publish = () => {
      root.style.setProperty(BANNER_HEIGHT_VAR, `${String(banner.offsetHeight)}px`);
    };
    publish();
    // The text wraps on narrow screens, so the height is not a constant.
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(publish);
    observer?.observe(banner);
    return () => {
      observer?.disconnect();
      root.style.removeProperty(BANNER_HEIGHT_VAR);
    };
  }, [bannerVisible]);

  if (!bannerVisible) return null;

  return (
    <div ref={bannerRef} className={styles['banner']} data-first-visit={firstVisit} role="banner">
      {firstVisit ? (
        <span dir={i18n.dir(i18n.resolvedLanguage)} data-testid="first-visit-hint">
          <span className={styles['mouse']}>{t('banner.clickHint')}</span>
          <span className={styles['touch']}>{t('banner.tapHint')}</span>
        </span>
      ) : (
        <Announcement />
      )}
      <button
        className={styles['closeButton']}
        onClick={toggleBanner}
        aria-label={t('banner.dismiss')}
      >
        &times;
      </button>
    </div>
  );
};

function Announcement() {
  const { t, i18n } = useTranslation();
  const flyTo = useMapStore((s) => s.flyTo);
  return (
    <>
      {/* The app's layout is left-to-right only; the link takes the direction of
          its text, so an Arabic one reads in order (and its arrow points left) */}
      <a
        className={styles['story']}
        dir={i18n.dir(i18n.resolvedLanguage)}
        href={STORY_DEMO_HREF}
        onClick={() => {
          trackEvent('story_banner_click');
          flyTo({
            ...STORY_DEMO_PLACE,
            duration: 2000,
          });
        }}
      >
        <Trans
          t={t}
          i18nKey="banner.story"
          components={{
            badge: <span className={styles['badge']} />,
            try: <span className={styles['try']} />,
          }}
        />
      </a>
      <span className={styles['divider']} aria-hidden="true" />
      <span className={styles['message']} data-testid="banner-message">
        {/* The parts in <optional> are left out on narrow screens */}
        <Trans
          t={t}
          i18nKey="banner.message"
          components={{ optional: <span className={styles['optional']} /> }}
        />
      </span>{' '}
      <a
        className={styles['link']}
        href="https://github.com/Chronasorg/chronas-frontend/issues"
        target="_blank"
        rel="noopener noreferrer"
      >
        {t('banner.link')}
      </a>
    </>
  );
}
