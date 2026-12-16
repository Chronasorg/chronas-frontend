/**
 * RulerStory (issue #17)
 *
 * The ruler tab of the area panel for a ruler with metadata: the story header
 * (flag, name, provinces chart) always on top, below it the views "Story" and
 * "Article" as tabs. Story opens first when the ruler has linked records (and
 * while they load), Article when it has none or they failed to load; a view the
 * visitor picks stays until another ruler is shown. The Wikipedia article is
 * mounted the first time Article is shown and kept while the ruler stays, so
 * switching back does not load it again.
 */

import type React from 'react';
import { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { isSafeColor } from '@/api/sanitize';
import type { MetadataEntry } from '@/api/types';
import { ArticleIframe } from '@/components/content/ArticleIframe/ArticleIframe';
import { FALLBACK_STORY_COLOR, StoryHeader } from '@/components/content/StoryHeader/StoryHeader';
import { useStoryStore } from '@/stores/storyStore';
import styles from './ProvinceDrawerContent.module.css';
import { initialStoryView, type StoryView } from './ProvinceDrawerContent.utils';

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

/** The view the visitor picked, for the ruler it was picked for. */
interface ChosenView {
  entityId: string;
  view: StoryView;
}

export function RulerStory({ entityId, entry, details, wikiUrl }: RulerStoryProps): React.ReactElement {
  const { t } = useTranslation();
  const loadStory = useStoryStore((s) => s.loadStory);
  const clearStory = useStoryStore((s) => s.clearStory);
  const storyEntity = useStoryStore((s) => s.entity);
  const influence = useStoryStore((s) => s.influence);
  const linked = useStoryStore((s) => s.linked);

  const [chosen, setChosen] = useState<ChosenView | null>(null);
  const [articleKeptFor, setArticleKeptFor] = useState<string | null>(null);
  const tabRefs = useRef<Partial<Record<StoryView, HTMLButtonElement | null>>>({});
  const baseId = useId();

  useEffect(() => {
    loadStory('ruler', entityId);
  }, [loadStory, entityId]);

  // Leaving the ruler tab or closing the panel ends the selection and its running reads
  useEffect(() => () => clearStory(), [clearStory]);

  // Until the store has this ruler (the first render, a ruler change) its parts count as loading
  const isCurrent = storyEntity?.dimension === 'ruler' && storyEntity.entityId === entityId;
  const linkedStatus = isCurrent ? linked.status : 'loading';
  const points = isCurrent && influence.status === 'ready' ? influence.data : null;

  const view: StoryView =
    chosen?.entityId === entityId
      ? chosen.view
      : initialStoryView(linkedStatus, isCurrent ? linked.data : null);
  const showArticle = view === 'article' || articleKeptFor === entityId;

  const selectView = (next: StoryView): void => {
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

  const accent = isSafeColor(entry.color) ? entry.color : FALLBACK_STORY_COLOR;
  const tabId = (id: StoryView): string => `${baseId}-tab-${id}`;
  const panelId = (id: StoryView): string => `${baseId}-panel-${id}`;
  const loading = linkedStatus === 'idle' || linkedStatus === 'loading';

  return (
    <div className={styles['story']} data-testid="ruler-story">
      <StoryHeader entity={entry} influence={points} />

      <div
        role="tablist"
        aria-label={t('story.views.label', { name: entry.name })}
        className={styles['viewList']}
        style={{ '--story-accent': accent } as React.CSSProperties}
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
        <section
          className={styles['storyPlaceholder']}
          aria-label={t('story.views.story')}
          aria-busy={loading}
          data-testid="story-placeholder"
        >
          <p>{loading ? t('story.loading') : t('story.placeholder')}</p>
        </section>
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
              <ArticleIframe url={wikiUrl} title={t('drawer.wikiArticleFor', { name: entry.name })} />
            </section>
          </>
        )}
      </div>
    </div>
  );
}
