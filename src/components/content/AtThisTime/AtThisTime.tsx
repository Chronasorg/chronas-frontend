/**
 * AtThisTime (issue #17): the people and events of an entity's linked records
 * that belong to the selected year (rules in AtThisTime.utils.ts), as in
 * docs/mockups/empire-story.html. Four rows, "Show N more" for up to twelve.
 *
 * A row shows the year in serif digits, the name in the visitor's language
 * and a short role for a person. Clicking a row ends autoplay (which would
 * otherwise move the year on and take the row away); an event also sets the
 * app's year to it, and a row with a place flies the map there. The panel
 * stays open; on phones an expanded bottom sheet shrinks to its half height
 * (collapseSheet), and the flight puts the place in the middle of the map
 * strip above it instead of under it.
 *
 * While `paused` (hidden outside the ruler's lifetime) it keeps the year it
 * showed and does not follow the timeline (useYearWhileShown).
 *
 * A row that flies the map sends `story_show_on_map` with `place: 'at_this_time'`.
 */

import type React from 'react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { trackEvent } from '@/analytics/trackEvent';
import type { LinkedItem } from '@/api/types';
import { useIsMobile } from '@/hooks/useIsMobile';
import { useYearWhileShown } from '@/hooks/useYearWhileShown';
import { useMapStore } from '@/stores/mapStore';
import { useTimelineStore } from '@/stores/timelineStore';
import { useUIStore } from '@/stores/uiStore';
import { mobileFlyOffset } from '@/utils/mobileFlyOffset';
import { formatYearForDisplay } from '@/utils/yearUtils';
import styles from './AtThisTime.module.css';
import {
  COLLAPSED_ROWS,
  EXPANDED_ROWS,
  isEvent,
  nameIn,
  roleKeyOf,
  selectRows,
} from './AtThisTime.utils';

/** The zoom and the duration of the flight to a row's place, as for a search result. */
export const ROW_FLY_ZOOM = 6;
export const ROW_FLY_DURATION_MS = 1500;

export interface AtThisTimeProps {
  /** The dataset id of the entity whose story this is, for the analytics event of a row. */
  entityId: string;
  /** The entity's linked people and events (`items` of LinkedStoryItems). */
  items: readonly LinkedItem[];
  /** The section is hidden: it keeps its rows and does not follow the year. */
  paused?: boolean;
}

export function AtThisTime({
  entityId,
  items,
  paused = false,
}: AtThisTimeProps): React.ReactElement {
  const { t } = useTranslation();
  const year = useYearWhileShown(paused);
  const setYear = useTimelineStore((s) => s.setYear);
  const stopAutoplay = useTimelineStore((s) => s.stopAutoplay);
  const flyTo = useMapStore((s) => s.flyTo);
  const locale = useUIStore((s) => s.locale);
  const collapseSheet = useUIStore((s) => s.collapseSheet);
  const isMobile = useIsMobile();
  const [expanded, setExpanded] = useState(false);
  const headingId = useId();
  const listId = useId();

  const { rows, total } = selectRows(items, year, expanded ? EXPANDED_ROWS : COLLAPSED_ROWS);
  // How many rows "Show more" adds (at most EXPANDED_ROWS - COLLAPSED_ROWS)
  const moreCount = Math.min(total, EXPANDED_ROWS) - rows.length;

  const select = (item: LinkedItem): void => {
    // Autoplay would move the year on from the row the visitor picked
    stopAutoplay();
    if (isEvent(item)) setYear(item.year);
    if (item.coordinates) {
      // An expanded sheet covers the whole map; the offset is for the half-height one
      if (isMobile) collapseSheet();
      trackEvent('story_show_on_map', {
        entity_id: entityId,
        item_kind: item.kind,
        place: 'at_this_time',
      });
      flyTo({
        longitude: item.coordinates[0],
        latitude: item.coordinates[1],
        zoom: ROW_FLY_ZOOM,
        duration: ROW_FLY_DURATION_MS,
        ...(isMobile ? { offset: mobileFlyOffset(window.innerHeight) } : {}),
      });
    }
  };

  return (
    <section className={styles['section']} aria-labelledby={headingId} data-testid="at-this-time">
      <h2 id={headingId} className={styles['heading']}>
        {t('story.now.title')}
      </h2>
      {rows.length === 0 ? (
        <p className={styles['empty']} data-testid="at-this-time-empty">
          {t('story.now.empty')}
        </p>
      ) : (
        <ul id={listId} className={styles['list']}>
          {rows.map((item, index) => {
            const roleKey = roleKeyOf(item);
            const content = (
              <>
                <span className={styles['year']}>{formatYearForDisplay(item.year)}</span>
                <span className={styles['name']}>{nameIn(item, locale)}</span>
                {roleKey !== null && <span className={styles['role']}>{t(roleKey)}</span>}
              </>
            );
            const clickable = isEvent(item) || item.coordinates !== undefined;
            return (
              <li key={`${item.kind}-${String(item.year)}-${item.name}-${String(index)}`}>
                {clickable ? (
                  <button
                    type="button"
                    className={`${styles['row'] ?? ''} ${styles['rowButton'] ?? ''}`}
                    onClick={() => select(item)}
                    data-testid="at-this-time-row"
                  >
                    {content}
                  </button>
                ) : (
                  <div className={styles['row']} data-testid="at-this-time-row">
                    {content}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {total > COLLAPSED_ROWS && (
        <button
          type="button"
          className={styles['more']}
          aria-expanded={expanded}
          aria-controls={listId}
          onClick={() => setExpanded((open) => !open)}
          data-testid="at-this-time-more"
        >
          {expanded ? t('story.now.showFewer') : t('story.now.showMore', { number: moreCount })}
        </button>
      )}
    </section>
  );
}
