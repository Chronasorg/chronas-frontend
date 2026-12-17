/**
 * RulerStory (issue #17)
 *
 * The ruler tab of the area panel for a ruler with metadata: the story header
 * (flag, name, provinces chart) always on top, below it the views "Story" and
 * "Article" as tabs. Story opens first when the ruler has linked records (and
 * while they load), Article when it has none or they failed to load; a view the
 * visitor picks stays until another ruler is shown. When the records arrive
 * empty or fail while the Story tab has the focus, the focus moves to the
 * Article tab the panel switched to, so a screen reader announces the switch.
 * The Wikipedia article is mounted the first time Article is shown and kept
 * while the ruler stays, so switching back does not load it again.
 *
 * The Story view shows "At this time" (AtThisTime) whenever the ruler has
 * linked records, also when they are only pictures or videos (then with its
 * empty line), and "Pictures of this time" (StoryPictures) when it has
 * pictures or videos; a line while they load, when they failed and when the
 * ruler has no linked records at all. The gallery and the picture view of
 * StoryPictures cover the whole story; while one is open the header, the view
 * tabs and the views behind it are inert.
 *
 * The story follows the app's year: the header, "At this time" and the
 * pictures show the selected year, and the story data stays the one read for
 * the ruler (no read per year step). Before the first or after the last year
 * of the ruler's provinces data the two sections are hidden behind one line
 * that says so; they stay mounted, so an open gallery or picture view and a
 * longer "At this time" list survive the step out and back. While hidden they
 * keep the year they showed and do not follow the timeline (no filtering of
 * the linked records per autoplay step). The sections also wait for the
 * provinces data, so a year outside the lifetime never shows them first. A
 * focused control that the step out hides hands the focus to that line, and
 * the line gives it back on the way in (to the same control where it is shown
 * again, else to the Story tab).
 *
 * The underline of the selected view is drawn in the ruler's colour where
 * that colour reaches 3:1 on the theme's surface, else in the theme's ink.
 *
 * A switch of the visitor between the views is reported as `story_view_change`;
 * the first view, and a switch the records make, are not.
 */

import type React from 'react';
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { trackEvent } from '@/analytics/trackEvent';
import type { MetadataEntry } from '@/api/types';
import { ArticleIframe } from '@/components/content/ArticleIframe/ArticleIframe';
import { AtThisTime } from '@/components/content/AtThisTime/AtThisTime';
import { StoryHeader } from '@/components/content/StoryHeader/StoryHeader';
import { StoryPictures } from '@/components/content/StoryPictures/StoryPictures';
import {
  lifetimeOf,
  lifetimePhase,
  phaseTextKeys,
} from '@/components/content/StoryHeader/StoryHeader.utils';
import { useStoryStore } from '@/stores/storyStore';
import { useTimelineStore } from '@/stores/timelineStore';
import { isShown } from '@/utils/focusable';
import { formatYearForDisplay } from '@/utils/yearUtils';
import { type RgbaColor, indicatorColorOn, rgbTriplet } from '@/utils/colorContrast';
import styles from './ProvinceDrawerContent.module.css';
import { hasLinkedStory, initialStoryView, type StoryView } from './ProvinceDrawerContent.utils';

const VIEWS: readonly StoryView[] = ['story', 'article'];

const VIEW_LABEL_KEYS: Record<StoryView, string> = {
  story: 'story.views.story',
  article: 'story.views.article',
};

export interface RulerStoryProps {
  /** The ruler's id in the area data. */
  entityId: string;
  /** The ruler's metadata entry. */
  entry: MetadataEntry;
  /** The province's name and population, shown above the article. */
  details: React.ReactNode;
  /** The address of the ruler's Wikipedia article. */
  wikiUrl: string;
}

/**
 * The surface and ink of the view tabs in each theme (`.viewList` and
 * `.viewTabActive` in ProvinceDrawerContent.module.css), with the custom
 * property that carries the underline colour for that theme.
 */
const INDICATOR_THEMES: readonly { property: string; surface: RgbaColor; ink: RgbaColor }[] = [
  {
    property: '--story-accent',
    surface: { r: 255, g: 255, b: 255, a: 1 },
    ink: { r: 33, g: 33, b: 33, a: 1 },
  },
  {
    property: '--story-accent-dark',
    surface: { r: 30, g: 30, b: 30, a: 1 },
    ink: { r: 242, g: 242, b: 242, a: 1 },
  },
  {
    property: '--story-accent-luther',
    surface: { r: 2, g: 42, b: 71, a: 1 },
    ink: { r: 255, g: 243, b: 211, a: 1 },
  },
];

/** The underline colours of the selected view, one custom property per theme. */
function indicatorStyle(color: unknown): React.CSSProperties {
  const style: Record<string, string> = {};
  for (const { property, surface, ink } of INDICATOR_THEMES) {
    style[property] = rgbTriplet(indicatorColorOn(color, surface, ink));
  }
  return style;
}

/** The view the visitor picked, for the ruler it was picked for. */
interface ChosenView {
  entityId: string;
  view: StoryView;
}

export function RulerStory({
  entityId,
  entry,
  details,
  wikiUrl,
}: RulerStoryProps): React.ReactElement {
  const { t } = useTranslation();
  const loadStory = useStoryStore((s) => s.loadStory);
  const releaseStory = useStoryStore((s) => s.releaseStory);
  const storyEntity = useStoryStore((s) => s.entity);
  const influence = useStoryStore((s) => s.influence);
  const linked = useStoryStore((s) => s.linked);

  const [chosen, setChosen] = useState<ChosenView | null>(null);
  const [articleKeptFor, setArticleKeptFor] = useState<string | null>(null);
  const [overlayHost, setOverlayHost] = useState<HTMLDivElement | null>(null);
  const [overlayOpen, setOverlayOpen] = useState(false);
  const tabRefs = useRef<Partial<Record<StoryView, HTMLButtonElement | null>>>({});
  const baseId = useId();

  useEffect(() => {
    loadStory('ruler', entityId);
  }, [loadStory, entityId]);

  // Leaving the ruler tab or closing the panel ends the selection and its
  // running reads; a StrictMode remount, which selects the ruler again at
  // once, keeps them (see releaseStory).
  useEffect(() => () => releaseStory(), [releaseStory]);

  // Until the store has this ruler (the first render, a ruler change) its parts count as loading
  const isCurrent = storyEntity?.dimension === 'ruler' && storyEntity.entityId === entityId;
  const linkedStatus = isCurrent ? linked.status : 'loading';
  const influenceStatus = isCurrent ? influence.status : 'loading';
  const points = isCurrent && influence.status === 'ready' ? influence.data : null;
  const linkedData = isCurrent && linked.status === 'ready' ? linked.data : null;

  // Only the phase is selected, so a year step within the lifetime renders nothing here
  const lifetime = useMemo(() => lifetimeOf(points ?? []), [points]);
  const phase = useTimelineStore((s) => lifetimePhase(lifetime, s.selectedYear));
  // Until the provinces data settles the phase is not known yet (a failed read: always within)
  const influenceLoading = influenceStatus === 'idle' || influenceStatus === 'loading';
  const sectionsHidden = phase !== 'during' || influenceLoading;

  // The step out of the lifetime hides a focused control: the line takes the
  // focus; on the way back the line hides and gives it back. A layout effect,
  // so the browser has not moved the focus to the page yet.
  const sectionsRef = useRef<HTMLDivElement>(null);
  const outsideRef = useRef<HTMLParagraphElement>(null);
  const focusBeforeOutside = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const active = document.activeElement;
    if (!(active instanceof HTMLElement)) return;
    if (phase !== 'during') {
      if (sectionsRef.current?.contains(active) && outsideRef.current) {
        focusBeforeOutside.current = active;
        outsideRef.current.focus();
      }
      return;
    }
    if (active !== outsideRef.current) return;
    const before = focusBeforeOutside.current;
    focusBeforeOutside.current = null;
    (before && isShown(before) ? before : tabRefs.current.story)?.focus();
  }, [phase]);

  /** An overlay closed while its section is hidden: the line takes the focus. */
  const onPicturesFocusLost = (): void => {
    (outsideRef.current && isShown(outsideRef.current)
      ? outsideRef.current
      : tabRefs.current[view]
    )?.focus();
  };

  const view: StoryView =
    chosen?.entityId === entityId ? chosen.view : initialStoryView(linkedStatus, linkedData);
  const showArticle = view === 'article' || articleKeptFor === entityId;

  // The panel switched views without the visitor (the records came back empty
  // or failed): a focused tab of the old view hands the focus to the new one.
  // A view the visitor picks has the focus already, so this does nothing then.
  const shownView = useRef<StoryView>(view);
  useEffect(() => {
    const before = shownView.current;
    shownView.current = view;
    if (before !== view && document.activeElement === tabRefs.current[before]) {
      tabRefs.current[view]?.focus();
    }
  }, [view]);

  const selectView = (next: StoryView): void => {
    // Only a switch the visitor makes; the first view is chosen by the records
    if (next !== view) trackEvent('story_view_change', { entity_id: entityId, view: next });
    setChosen({ entityId, view: next });
    if (next === 'article' || view === 'article') setArticleKeptFor(entityId);
  };

  const onTabKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>): void => {
    const index = VIEWS.indexOf(view);
    let next: StoryView | undefined;
    if (event.key === 'ArrowRight') next = VIEWS[(index + 1) % VIEWS.length];
    else if (event.key === 'ArrowLeft') next = VIEWS[(index - 1 + VIEWS.length) % VIEWS.length];
    else if (event.key === 'Home') next = VIEWS[0];
    else if (event.key === 'End') next = VIEWS[VIEWS.length - 1];
    if (next === undefined) return;
    event.preventDefault();
    selectView(next);
    tabRefs.current[next]?.focus();
  };

  const accentStyle = useMemo(() => indicatorStyle(entry.color), [entry.color]);
  const tabId = (id: StoryView): string => `${baseId}-tab-${id}`;
  const panelId = (id: StoryView): string => `${baseId}-panel-${id}`;
  const hasStory = linkedData !== null && hasLinkedStory(linkedData);
  // The records, and for a ruler with records also the provinces data (see sectionsHidden)
  const loading =
    linkedStatus === 'idle' || linkedStatus === 'loading' || (hasStory && influenceLoading);
  const outsideKeys = lifetime && phase !== 'during' ? phaseTextKeys(lifetime, phase) : null;

  return (
    <div className={styles['story']} style={accentStyle} data-testid="ruler-story">
      {/* Makes the story inert while a picture overlay covers it; display: contents,
          except on short phone screens, where it scrolls (ProvinceDrawerContent.module.css) */}
      <div className={styles['storyBody']} inert={overlayOpen} data-testid="story-body">
        <StoryHeader entity={entry} dimension="ruler" entityId={entityId} influence={points} />

        <div
          role="tablist"
          aria-label={t('story.views.label', { name: entry.name })}
          className={styles['viewList']}
          data-testid="story-views"
        >
          {VIEWS.map((id) => (
            <button
              key={id}
              ref={(node) => {
                tabRefs.current[id] = node;
              }}
              type="button"
              role="tab"
              id={tabId(id)}
              aria-selected={view === id}
              aria-controls={panelId(id)}
              tabIndex={view === id ? 0 : -1}
              className={`${styles['viewTab'] ?? ''} ${view === id ? (styles['viewTabActive'] ?? '') : ''}`}
              onClick={() => selectView(id)}
              onKeyDown={onTabKeyDown}
              data-testid={`story-view-${id}`}
            >
              {t(VIEW_LABEL_KEYS[id])}
            </button>
          ))}
        </div>

        <div
          role="tabpanel"
          id={panelId('story')}
          aria-labelledby={tabId('story')}
          hidden={view !== 'story'}
          className={styles['storyView']}
          data-testid="story-view-panel"
        >
          {loading && (
            <section
              className={styles['storyMessage']}
              aria-label={t('story.views.story')}
              aria-busy="true"
              data-testid="story-loading"
            >
              <p>{t('story.loading')}</p>
            </section>
          )}
          {linkedStatus === 'error' && (
            <p className={styles['storyMessage']} data-testid="story-message">
              {t('story.unavailable')}
            </p>
          )}
          {/* Hidden, not unmounted, within the lifetime, so it can hand the focus back */}
          {hasStory && lifetime && (
            <p
              ref={outsideRef}
              className={styles['storyMessage']}
              tabIndex={-1}
              hidden={outsideKeys === null}
              data-testid="story-outside"
            >
              {outsideKeys &&
                t(outsideKeys.line, {
                  name: entry.name,
                  year: formatYearForDisplay(phase === 'before' ? lifetime.first : lifetime.last),
                })}
            </p>
          )}
          {/* Hidden, not unmounted, outside the lifetime (see above) */}
          <div ref={sectionsRef} className={styles['storySections']} hidden={sectionsHidden}>
            {linkedData && hasStory && (
              <AtThisTime
                key={entityId}
                entityId={entityId}
                items={linkedData.items}
                paused={sectionsHidden}
              />
            )}
            {linkedData && (linkedData.pictures.length > 0 || linkedData.videos.length > 0) && (
              <StoryPictures
                key={`pictures-${entityId}`}
                entityId={entityId}
                pictures={linkedData.pictures}
                videos={linkedData.videos}
                overlayHost={overlayHost}
                onOverlayChange={setOverlayOpen}
                paused={sectionsHidden}
                onFocusLost={onPicturesFocusLost}
              />
            )}
          </div>
          {linkedStatus === 'ready' && !hasLinkedStory(linkedData) && (
            <p className={styles['storyMessage']} data-testid="story-message">
              {t('story.nothingLinked', { name: entry.name })}
            </p>
          )}
        </div>

        <div
          role="tabpanel"
          id={panelId('article')}
          aria-labelledby={tabId('article')}
          hidden={view !== 'article'}
          className={styles['articleView']}
          data-testid="article-view-panel"
        >
          {showArticle && (
            <>
              {details}
              <section
                className={styles['articleSection']}
                data-testid="article-section"
                aria-label={t('drawer.wikiArticleFor', { name: entry.name })}
              >
                <ArticleIframe
                  url={wikiUrl}
                  title={t('drawer.wikiArticleFor', { name: entry.name })}
                />
              </section>
            </>
          )}
        </div>
      </div>

      <div ref={setOverlayHost} data-testid="story-overlay-host" />
    </div>
  );
}
