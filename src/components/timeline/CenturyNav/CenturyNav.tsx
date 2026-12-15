import type React from 'react';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import styles from './CenturyNav.module.css';

/** Years of the buttons; a year before 0 is labelled "500 BCE" */
const CENTURIES = [-500, 0, 500, 1000, 1500, 2000];

interface CenturyNavProps {
  selectedYear: number;
  onJumpToYear: (year: number) => void;
}

export const CenturyNav: React.FC<CenturyNavProps> = ({ selectedYear, onJumpToYear }) => {
  const { t } = useTranslation();
  const getActiveIndex = useCallback(() => {
    let closest = 0;
    let minDist = Infinity;
    CENTURIES.forEach((year, i) => {
      const dist = Math.abs(selectedYear - year);
      if (dist < minDist) {
        minDist = dist;
        closest = i;
      }
    });
    return closest;
  }, [selectedYear]);

  const activeIndex = getActiveIndex();

  return (
    <div className={styles['centuryNav']} role="toolbar" aria-label={t('timeline.centuryNav')}>
      {CENTURIES.map((year, i) => {
        const label = year < 0 ? t('common.yearBce', { year: Math.abs(year) }) : String(year);
        return (
          <button
            key={year}
            type="button"
            className={`${styles['centuryBtn'] ?? ''} ${i === activeIndex ? styles['active'] ?? '' : ''}`}
            onClick={() => onJumpToYear(year)}
            aria-label={t('timeline.jumpToYear', { year: label })}
            aria-current={i === activeIndex ? 'true' : undefined}
          >
            {label}
          </button>
        );
      })}
    </div>
  );
};

export default CenturyNav;
