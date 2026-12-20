/**
 * StoryHeader (issue #17)
 *
 * The top of an entity's story: flag, name and lifetime on the entity's map
 * colour, its provinces over time as a chart, and the selected year with the
 * provinces it had then. The chart is a slider of the app's year: dragging it
 * or its arrow keys (5 years, 50 with Shift; Home and End) set the year
 * through the timeline store and stop a running autoplay.
 *
 * The header is drawn in the entity's colour over white, the same in every
 * theme, with text that reaches 4.5:1 on it (`textInkFor`); secondary text is
 * faded only as far as it still does (`legibleAlpha`).
 *
 * Without provinces per year (none loaded, or none the chart can draw) the
 * header shows the flag, the name and the year only. Outside the entity's
 * lifetime (before its first or after its last point) the caption says
 * "Before its time" or "After its fall" instead of the provinces (or that the
 * recorded years begin or end there, where the data does not show the founding
 * or the fall: phaseTextKeys).
 *
 * On phones (`useIsMobile`) the header is compact (`data-compact`): a smaller
 * flag, name and year and a lower chart, so the province title, the tabs and
 * the whole header fit in the half-open bottom sheet. The chart takes touch
 * drags itself (`touch-action: none` and pointer capture), so a drag on it
 * moves the year and neither scrolls nor swipes the sheet.
 *
 * A year the visitor picks on the chart (pointer or keyboard) is reported as
 * `story_chart_drag`, bundled: one event per burst, with the year it started
 * from and the year it ended on, and none for a burst that ends where it
 * started.
 *
 * "Play its history" (issue #116, `useStoryPlay`): a button at the end of the
 * year line runs the years of the chart from the selected year (or from the
 * first, at or outside the end) to the last one in about 30 seconds, and
 * turns into "Pause" while it runs. Its accessible name has the entity's name.
 * A year picked on the chart stops it.
 *
 * "Share" (issue #116, `StoryShare`): a button at the end of the name line
 * opens native sharing on supported phones, otherwise copies the link of the current view (`getShareableURL()`, as Settings does)
 * with the year the header shows (the URL gets it only after the map's pause)
 * and `story=<ruler>`: with the drawer's `type=area&value=` it opens the same
 * story, also in a year the province had another ruler or no data (see
 * resolveAreaDeepLink). "Link to this story copied" shows for SHARE_CONFIRMATION_MS in a
 * status region (read by screen readers) and the copy is reported as
 * `story_share_copy`. A refused clipboard only logs a console warning.
 */

import type React from 'react';
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import {
  cancelBundledEvent,
  hasBundledEvent,
  trackEvent,
  trackEventBundled,
} from '@/analytics/trackEvent';
import type { InfluencePoint, MetadataEntry, StoryDimension } from '@/api/types';
import { useIsMobile } from '@/hooks/useIsMobile';
import { useTimelineStore } from '@/stores/timelineStore';
import { useStoryPlay } from './useStoryPlay';
import {
  LIGHT_TEXT,
  legibleAlpha,
  rgbTriplet,
  textInkFor,
  type TextInk,
} from '@/utils/colorContrast';
import { storyLink } from '@/components/navigation/StoriesContent/storyLink';
import { nextStory } from './nextStory';
import { storyShareUrl } from '@/utils/storyPreview';
import { getShareableURL, isValidStoryParam } from '@/utils/urlStateUtils';
import { wikimediaSources } from '@/utils/wikimediaImage';
import { formatYearForDisplay } from '@/utils/yearUtils';
import styles from './StoryHeader.module.css';
import {
  CHART_HEIGHT,
  CHART_WIDTH,
  KEY_STEP,
  KEY_STEP_LARGE,
  buildChart,
  clampToChart,
  lifetimeOf,
  lifetimePhase,
  phaseTextKeys,
  provincesAt,
  type ChartGeometry,
} from './StoryHeader.utils';

/** The header colour when the entity's colour is missing or not a safe colour. */
export const FALLBACK_STORY_COLOR = '#455a64';

/** The opacities of the secondary texts in the mockup, raised where they would be below 4.5:1. */
const LIFETIME_ALPHA = 0.75;
const ENDS_ALPHA = 0.65;
const CAPTION_ALPHA = 0.85;

/** The width the flag is shown at, in CSS pixels (26), at twice the density. */
const FLAG_WIDTH = 52;

export interface StoryHeaderProps {
  /** The entity's metadata: name, map colour and flag. */
  entity: Pick<MetadataEntry, 'name' | 'color' | 'icon'>;
  /** The entity's dimension and dataset id, for the analytics event of the chart. */
  dimension: StoryDimension;
  entityId: string;
  /** Its provinces per year, sorted by year; null or empty while there are none. */
  influence: readonly InfluencePoint[] | null;
}

/** The entity's flag: each address of `wikimediaSources()` in turn, hidden when none loads. */
function StoryFlag({ icon }: { icon: string | undefined }): React.ReactElement | null {
  const sources = useMemo(() => wikimediaSources(icon, FLAG_WIDTH), [icon]);
  const [failed, setFailed] = useState(0);
  const source = sources[failed];
  if (source === undefined) return null;
  return (
    <img
      className={styles['flag']}
      src={source}
      alt=""
      referrerPolicy="no-referrer"
      decoding="async"
      onError={() => {
        setFailed((count) => count + 1);
      }}
      data-testid="story-flag"
    />
  );
}

/** The provinces of a year as text. */
function useProvincesText(): (provinces: number) => string {
  const { t } = useTranslation();
  return useCallback(
    (provinces: number) => {
      if (provinces <= 0) return t('story.noTerritory');
      if (provinces === 1) return t('story.oneProvince');
      return t('story.provinceCount', { number: provinces });
    },
    [t]
  );
}

interface StoryChartProps {
  chart: ChartGeometry;
  points: readonly InfluencePoint[];
  name: string;
  year: number;
  dimension: StoryDimension;
  entityId: string;
  /** Called when the visitor picks a year on the chart: it stops a running play. */
  onPick: () => void;
}

/** How long "Link to this story copied" shows after a copy, in milliseconds. */
export const SHARE_CONFIRMATION_MS = 2000;

interface StoryShareProps {
  name: string;
  dimension: StoryDimension;
  entityId: string;
}

/** The share button: opens native sharing on supported phones, otherwise copies the link of the current view and confirms it. */
function StoryShare({ name, dimension, entityId }: StoryShareProps): React.ReactElement {
  const { t, i18n } = useTranslation();
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (timer.current !== null) clearTimeout(timer.current);
      timer.current = null;
    };
  }, []);

  const mobile = useIsMobile();
  const native = mobile && typeof navigator.share === 'function';

  const share = async (): Promise<void> => {
    try {
      // The year the header shows (the map writes it into the URL only after a
      // pause), and the ruler: the province may have another one in that year.
      // Only a `story` the receiving app reads; else the link leaves it out.
      const story = dimension === 'ruler' && isValidStoryParam(entityId) ? entityId : undefined;
      const year = useTimelineStore.getState().selectedYear;
      const url = storyShareUrl(
        getShareableURL({ year, story }),
        story,
        year,
        i18n.resolvedLanguage
      );
      if (native) {
        setCopied(false);
        try {
          await navigator.share({ title: name, url });
          return;
        } catch (error) {
          // Dismissing the sheet must never overwrite the clipboard.
          if (
            typeof error === 'object' &&
            error !== null &&
            'name' in error &&
            error.name === 'AbortError'
          ) {
            return;
          }
        }
      }
      // Without a clipboard (an insecure origin) this throws as a refusal does
      await navigator.clipboard.writeText(url);
    } catch (err) {
      console.warn('Clipboard write failed:', err);
      return;
    }
    trackEvent('story_share_copy', { entity_type: dimension, entity_id: entityId });
    if (!mounted.current) return;
    if (timer.current !== null) clearTimeout(timer.current);
    setCopied(true);
    timer.current = setTimeout(() => {
      timer.current = null;
      setCopied(false);
    }, SHARE_CONFIRMATION_MS);
  };

  return (
    <span className={styles['share']}>
      <button
        type="button"
        className={styles['shareButton']}
        onClick={() => {
          void share();
        }}
        aria-label={
          native
            ? `${t('story.share.button')} · ${name}`
            : `${t('story.share.button')} · ${t('story.share.label', { name })}`
        }
        title={native ? name : t('story.share.title')}
        data-testid="story-share"
      >
        <svg className={styles['shareIcon']} viewBox="0 0 20 20" aria-hidden="true">
          <path d="M8.5 11.5a3.5 3.5 0 0 0 5 0l3-3a3.5 3.5 0 0 0-5-5l-1 1M11.5 8.5a3.5 3.5 0 0 0-5 0l-3 3a3.5 3.5 0 0 0 5 5l1-1" />
        </svg>
        {t('story.share.button')}
      </button>
      {/* Always there, so screen readers announce the text when it appears */}
      <span className={styles['shareStatus']} role="status" data-testid="story-share-status">
        {copied ? t('story.share.copied') : ''}
      </span>
    </span>
  );
}

/**
 * The key prefix of the bundled `story_chart_drag`. Each mounted chart adds its
 * own id, so a burst on one chart neither cancels nor replaces the pending
 * event of another (the story of the previous ruler, which is still sent).
 */
export const CHART_DRAG_EVENT_KEY = 'story_chart_drag';

/** The provinces chart, a slider of the app's year. */
function StoryChart({
  chart,
  points,
  name,
  year,
  dimension,
  entityId,
  onPick,
}: StoryChartProps): React.ReactElement {
  const { t } = useTranslation();
  const setYear = useTimelineStore((s) => s.setYear);
  const stopAutoplay = useTimelineStore((s) => s.stopAutoplay);
  const provincesText = useProvincesText();
  const dragging = useRef(false);
  /** The year a burst of chart moves started from (see trackEventBundled). */
  const burstStart = useRef(year);
  const eventKey = `${CHART_DRAG_EVENT_KEY}:${useId()}`;

  const shownYear = clampToChart(chart, year);

  /** Sets a year the visitor picked on the chart and reports it, bundled. */
  const moveTo = (next: number): void => {
    if (!hasBundledEvent(eventKey)) burstStart.current = year;
    setYear(next);
    if (next === burstStart.current) {
      // Back where the burst started: the year did not move
      cancelBundledEvent(eventKey);
      return;
    }
    trackEventBundled(
      'story_chart_drag',
      {
        entity_type: dimension,
        entity_id: entityId,
        from_year: burstStart.current,
        to_year: next,
      },
      eventKey
    );
  };
  const markerX = chart.x(shownYear);
  const markerY = chart.y(provincesAt(points, shownYear));

  const pick = (event: React.PointerEvent<SVGSVGElement>): void => {
    const box = event.currentTarget.getBoundingClientRect();
    if (box.width <= 0) return;
    const share = Math.min(1, Math.max(0, (event.clientX - box.left) / box.width));
    moveTo(clampToChart(chart, chart.start + share * (chart.end - chart.start)));
  };

  const handlePointerDown = (event: React.PointerEvent<SVGSVGElement>): void => {
    if (event.button !== 0) return;
    // A year the visitor picks ends autoplay and a play, which would otherwise move on from it
    stopAutoplay();
    onPick();
    dragging.current = true;
    // jsdom has no pointer capture
    if ('setPointerCapture' in event.currentTarget) {
      event.currentTarget.setPointerCapture(event.pointerId);
    }
    pick(event);
  };

  const handlePointerMove = (event: React.PointerEvent<SVGSVGElement>): void => {
    if (dragging.current) pick(event);
  };

  const stopDragging = (): void => {
    dragging.current = false;
  };

  const handleKeyDown = (event: React.KeyboardEvent<SVGSVGElement>): void => {
    const step = event.shiftKey ? KEY_STEP_LARGE : KEY_STEP;
    let next: number;
    switch (event.key) {
      case 'ArrowRight':
      case 'ArrowUp':
        next = shownYear + step;
        break;
      case 'ArrowLeft':
      case 'ArrowDown':
        next = shownYear - step;
        break;
      case 'Home':
        next = chart.start;
        break;
      case 'End':
        next = chart.end;
        break;
      default:
        return;
    }
    event.preventDefault();
    stopAutoplay();
    onPick();
    moveTo(clampToChart(chart, next));
  };

  return (
    <div className={styles['chartBox']}>
      {/* The knob is placed in percent of this box, so the chart can have any height */}
      <div className={styles['plot']}>
        <svg
          className={styles['chart']}
          viewBox={`0 0 ${String(CHART_WIDTH)} ${String(CHART_HEIGHT)}`}
          preserveAspectRatio="none"
          tabIndex={0}
          role="slider"
          aria-label={t('story.chartLabel', { name })}
          aria-valuemin={chart.start}
          aria-valuemax={chart.end}
          aria-valuenow={shownYear}
          aria-valuetext={t('story.chartValue', {
            year: formatYearForDisplay(shownYear),
            provinces: provincesText(provincesAt(points, shownYear)),
          })}
          aria-orientation="horizontal"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={stopDragging}
          onPointerCancel={stopDragging}
          onLostPointerCapture={stopDragging}
          onKeyDown={handleKeyDown}
          data-testid="story-chart"
        >
          <path className={styles['area']} d={chart.areaPath} />
          <path className={styles['line']} d={chart.linePath} />
          <line className={styles['cursor']} x1={markerX} x2={markerX} y1={0} y2={CHART_HEIGHT} />
        </svg>
        <span
          className={styles['knob']}
          style={{
            left: `${String((markerX / CHART_WIDTH) * 100)}%`,
            top: `${String((markerY / CHART_HEIGHT) * 100)}%`,
          }}
          aria-hidden="true"
          data-testid="story-chart-knob"
        />
      </div>
      <div className={styles['ends']} aria-hidden="true">
        <span>{formatYearForDisplay(chart.start)}</span>
        <span>{formatYearForDisplay(chart.end)}</span>
      </div>
    </div>
  );
}

/**
 * The story header of an entity.
 */
/** The colours of FALLBACK_STORY_COLOR (#455a64): white text. */
const FALLBACK_INK: TextInk = {
  tone: 'light',
  ink: LIGHT_TEXT,
  surface: { r: 0x45, g: 0x5a, b: 0x64, a: 1 },
};

/** The colours of the header: the entity's colour, or the fallback colour for an unsafe one. */
function headerInk(color: string): TextInk {
  return textInkFor(color) ?? FALLBACK_INK;
}

export function StoryHeader({
  entity,
  dimension,
  entityId,
  influence,
}: StoryHeaderProps): React.ReactElement {
  const { t } = useTranslation();
  const year = useTimelineStore((s) => s.selectedYear);
  const provincesText = useProvincesText();
  const compact = useIsMobile();

  const points = useMemo(() => influence ?? [], [influence]);
  const chart = useMemo(() => buildChart(points), [points]);
  const lifetime = useMemo(() => lifetimeOf(points), [points]);
  const phase = lifetimePhase(lifetime, year);
  const play = useStoryPlay({ lifetime, dimension, entityId, isMobile: compact });

  const next = play.completed && dimension === 'ruler' ? nextStory(entityId) : undefined;
  const colors = useMemo(() => {
    const { tone, ink, surface } = headerInk(entity.color);
    const alpha = (wanted: number): string => String(legibleAlpha(ink, surface, wanted));
    return {
      tone,
      style: {
        '--story-surface': rgbTriplet(surface),
        '--story-ink': rgbTriplet(ink),
        '--story-lifetime-alpha': alpha(LIFETIME_ALPHA),
        '--story-ends-alpha': alpha(ENDS_ALPHA),
        '--story-caption-alpha': alpha(CAPTION_ALPHA),
      } as React.CSSProperties,
    };
  }, [entity.color]);

  return (
    <header
      className={styles['header']}
      style={colors.style}
      data-tone={colors.tone}
      data-phase={phase}
      data-compact={compact ? 'true' : undefined}
      data-testid="story-header"
    >
      <div className={styles['who']}>
        <StoryFlag key={entity.icon ?? ''} icon={entity.icon} />
        <h2 className={styles['name']}>{entity.name}</h2>
        {lifetime && (
          <span className={styles['lifetime']} data-testid="story-lifetime">
            <Trans
              t={t}
              i18nKey="story.lifetime"
              values={{
                first: formatYearForDisplay(lifetime.first),
                last: formatYearForDisplay(lifetime.last),
              }}
              components={{ year: <span className={styles['digits']} /> }}
            />
          </span>
        )}
        <StoryShare
          key={`${dimension}:${entityId}`}
          name={entity.name}
          dimension={dimension}
          entityId={entityId}
        />
      </div>

      {chart && (
        // A chart per entity: its bursts (and their bundle key) are its own
        <StoryChart
          key={`${dimension}:${entityId}`}
          chart={chart}
          points={points}
          name={entity.name}
          year={year}
          dimension={dimension}
          entityId={entityId}
          onPick={play.stop}
        />
      )}

      <p className={styles['caption']} data-testid="story-caption">
        <b className={styles['year']}>{formatYearForDisplay(year)}</b>
        {chart && (
          <>
            <span className={styles['separator']} aria-hidden="true">
              ·
            </span>
            <span className={styles['provinces']} data-testid="story-provinces">
              {phase === 'during' || !lifetime
                ? provincesText(provincesAt(points, year))
                : t(phaseTextKeys(lifetime, phase).caption)}
            </span>
          </>
        )}
        {chart && lifetime && (
          <button
            type="button"
            className={styles['play']}
            onClick={play.toggle}
            aria-label={t(play.playing ? 'story.play.pauseLabel' : 'story.play.startLabel', {
              name: entity.name,
            })}
            data-playing={play.playing ? 'true' : undefined}
            data-testid="story-play"
          >
            {/* The pill; the button around it is the target (44px on phones) */}
            <span className={styles['playPill']}>
              <svg className={styles['playIcon']} viewBox="0 0 16 16" aria-hidden="true">
                <path d={play.playing ? 'M3 2h4v12H3zM9 2h4v12H9z' : 'M3 1.5v13l11-6.5z'} />
              </svg>
              {t(play.playing ? 'story.play.pause' : 'story.play.start')}
            </span>
          </button>
        )}
      </p>
      <div aria-live="polite">
        {next && (
          <a
            className={styles['next']}
            data-testid="story-next"
            {...storyLink(next, compact, () => {
              trackEvent('story_next_click', {
                entity_type: dimension,
                entity_id: entityId,
                next_entity_id: next.ruler,
                to_year: next.year,
              });
            })}
          >
            <span>
              <span className={styles['nextLabel']}>{t('story.next')}</span>
              <strong>
                {t(`nav.empires.${next.ruler}`)} · {next.year}
              </strong>
            </span>
            <span aria-hidden="true">→</span>
          </a>
        )}
      </div>
    </header>
  );
}

export default StoryHeader;
