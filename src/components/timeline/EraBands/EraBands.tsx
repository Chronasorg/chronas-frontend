import type React from 'react';
import { useTranslation } from 'react-i18next';
import styles from './EraBands.module.css';

/**
 * Historical era definitions with approximate year ranges.
 * Used as subtle background labels for orientation.
 * `nameKey` is the key of the era's name in the language files.
 */
const ERAS = [
  { nameKey: 'timeline.eras.ancient', start: -2000, end: -500 },
  { nameKey: 'timeline.eras.classical', start: -500, end: 500 },
  { nameKey: 'timeline.eras.earlyMedieval', start: 500, end: 1000 },
  { nameKey: 'timeline.eras.highMedieval', start: 1000, end: 1300 },
  { nameKey: 'timeline.eras.lateMedieval', start: 1300, end: 1500 },
  { nameKey: 'timeline.eras.renaissance', start: 1500, end: 1700 },
  { nameKey: 'timeline.eras.modern', start: 1700, end: 2000 },
];

/** Full timeline range in years */
const TOTAL_RANGE_START = -2500;
const TOTAL_RANGE_END = 2500;
const TOTAL_SPAN = TOTAL_RANGE_END - TOTAL_RANGE_START;

interface EraBandsProps {
  className?: string;
}

export const EraBands: React.FC<EraBandsProps> = ({ className }) => {
  const { t } = useTranslation();

  return (
    <div className={`${styles['eraBands'] ?? ''} ${className ?? ''}`} aria-hidden="true">
      {ERAS.map((era) => {
        const leftPct = ((era.start - TOTAL_RANGE_START) / TOTAL_SPAN) * 100;
        const widthPct = ((era.end - era.start) / TOTAL_SPAN) * 100;
        return (
          <div
            key={era.nameKey}
            className={styles['eraBand']}
            style={{ left: `${String(leftPct)}%`, width: `${String(widthPct)}%` }}
          >
            <span className={styles['eraLabel']}>{t(era.nameKey)}</span>
          </div>
        );
      })}
    </div>
  );
};

export default EraBands;
