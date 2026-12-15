import { useLayoutEffect, useRef } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { useUIStore } from '../../../stores/uiStore';

/** Height of the visible banner, for layers that start at the top edge. */
export const BANNER_HEIGHT_VAR = '--banner-height';
import styles from './AnnouncementBanner.module.css';

export const AnnouncementBanner: React.FC = () => {
  const { t } = useTranslation();
  const bannerVisible = useUIStore((s) => s.bannerVisible);
  const toggleBanner = useUIStore((s) => s.toggleBanner);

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
    <div ref={bannerRef} className={styles['banner']} role="banner">
      <span className={styles['message']}>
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
