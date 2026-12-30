import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import type { AreaColorDimension } from '../../../stores/mapStore';
import { useNavigationStore } from '../../../stores/navigationStore';
import styles from './MapView.module.css';

/** Only the fill dimension explains the colours. Labels can be set independently. */
export function MapColorKey({ dimension }: { dimension: AreaColorDimension }) {
  const { t } = useTranslation();
  const openDrawer = useNavigationStore((state) => state.openDrawer);
  const drawer = useNavigationStore((state) => state.drawerContent);
  const button = useRef<HTMLButtonElement>(null);
  const openedHere = useRef(false);

  useEffect(() => {
    if (!openedHere.current || drawer === 'layers') return;
    openedHere.current = false;
    // Switching directly to another panel should leave focus in that panel.
    if (!drawer) button.current?.focus({ preventScroll: true });
  }, [drawer]);

  if (drawer) return null;
  return (
    <button
      type="button"
      ref={button}
      className={styles['colorKey']}
      data-testid="map-color-key"
      aria-haspopup="dialog"
      onClick={() => {
        openedHere.current = true;
        openDrawer('layers');
      }}
    >
      <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
        <path d="M1 3L6 1V15L1 17Z" fill="#9b5452" />
        <path d="M6 1L12 3V17L6 15Z" fill="#4a786a" />
        <path d="M12 3L17 1V15L12 17Z" fill="#bf9036" />
      </svg>
      <span>
        <small>{t('layers.color')}</small>{' '}
        {t(`map.${dimension}`)}
      </span>
      <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
        <path d="M2 4L6 8L10 4" fill="none" stroke="currentColor" strokeWidth="1.5" />
      </svg>
    </button>
  );
}
