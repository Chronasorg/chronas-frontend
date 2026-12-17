/**
 * ProvinceDrawerContent Component
 *
 * Displays detailed province information in the right drawer with
 * tabbed navigation matching the map tooltip categories:
 *   Ruler | Culture | Religion | Religion General
 *
 * Each tab shows the entity's color + name as a header, then embeds that
 * entity's Wikipedia article. The ruler tab of a ruler with metadata shows
 * its story instead (`RulerStory`, issue #17): the story header, then the
 * views "Story" and "Article".
 *
 * The story follows the year but not the province's next ruler: the ruler tab
 * keeps the ruler the province had when it was selected (`selection`) for as
 * long as that ruler has a story, also after the year changed and the
 * province passed to another ruler. A new selection (a click on an area, also
 * the same one; a deep link; back/forward) takes the province's ruler of that
 * moment, except a shared story link (`?story=<ruler>`, `storyRulerId`),
 * which keeps the ruler of the story that was shared, also in a year the
 * province had another ruler. A ruler without a story is not kept: the tab
 * shows the province's ruler of the current year, as before. The culture
 * and religion tabs always show the current year's data.
 *
 * The story is loaded lazily (issue #116, RulerStory.lazy.ts): `RulerStory`
 * with the story header, "At this time" and the pictures is a chunk of its
 * own, fetched the first time the Ruler tab shows a story, so it is not in the
 * JS the page loads on `/`. Until it is there the tab shows `StoryPlaceholder`,
 * a block of the header's height in the ruler's colour, without visible text
 * (a screen reader hears "Loading the story…").
 */

import type React from 'react';
import { Suspense, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import styles from './ProvinceDrawerContent.module.css';
import { formatPopulation } from '@/utils/formatUtils';
import { ArticleIframe } from '@/components/content/ArticleIframe/ArticleIframe';
import type { EntityMetadata, MetadataEntry, ProvinceData } from '@/api/types';
import {
  FALLBACK_NAME,
  buildEntityWikiUrl,
  getEntityMetadata,
  getReligionGeneralMetadata,
} from './ProvinceDrawerContent.utils';
import { hasOwnKey } from '@/utils/ownProperty';
import { SectionErrorBoundary } from '@/components/global/ErrorBoundary';
import { LazyRulerStory, retryRulerStory } from './RulerStory.lazy';

/**
 * What the Ruler tab shows while the story's chunk loads: the header's height
 * (ProvinceDrawerContent.module.css) in the ruler's colour, so the story does
 * not push the panel down when it arrives, and no visible text, so nothing
 * shows in another language first. A screen reader gets a status of its own.
 * An unsafe colour is dropped by the browser and the block keeps the header's
 * fallback colour.
 */
const StoryPlaceholder: React.FC<{ color: string }> = ({ color }) => {
  const { t } = useTranslation();
  return (
    <div
      className={styles['storyPlaceholder']}
      style={{ backgroundColor: color }}
      role="status"
      data-testid="ruler-story-placeholder"
    >
      <span className={styles['srOnly']}>{t('story.loading')}</span>
    </div>
  );
};

export interface ProvinceDrawerContentProps {
  /** Province ID (name) */
  provinceId: string;
  /** Province data tuple: [ruler, culture, religion, capital, population] */
  provinceData: ProvinceData;
  /** Entity metadata for colors and names */
  metadata: EntityMetadata | null;
  /** Optional Wikipedia URL for the province */
  wikiUrl?: string;
  /**
   * The number of the visitor's selection (uiStore's `rightDrawerSelection`,
   * one more per openRightDrawer call); a new number picks the province's
   * ruler again, other renders keep it. Without it, a new `provinceId` does.
   */
  selection?: number;
  /**
   * The ruler of a shared story link (issue #116): a selection keeps it instead
   * of the province's ruler, if the metadata has it.
   */
  storyRulerId?: string;
}

/** The ruler the ruler tab shows for a selection (see the comment on top). */
interface RulerPin {
  selection: number | undefined;
  provinceId: string;
  rulerId: string;
}

type TabId = 'ruler' | 'culture' | 'religion' | 'religionGeneral';

interface EntityTabConfig {
  id: TabId;
  dataIndex: number;
  metadataKey: keyof EntityMetadata;
  labelKey: string;
  labelFallback: string;
  icon: string;
  isDerived?: boolean;
}

const ENTITY_TABS: EntityTabConfig[] = [
  { id: 'ruler', dataIndex: 0, metadataKey: 'ruler', labelKey: 'map.ruler', labelFallback: 'Ruler', icon: '👑' },
  { id: 'culture', dataIndex: 1, metadataKey: 'culture', labelKey: 'map.culture', labelFallback: 'Culture', icon: '🎭' },
  { id: 'religion', dataIndex: 2, metadataKey: 'religion', labelKey: 'map.religion', labelFallback: 'Religion', icon: '⛪' },
  { id: 'religionGeneral', dataIndex: -1, metadataKey: 'religionGeneral', labelKey: 'map.religionGeneral', labelFallback: 'Religion Gen.', icon: '☯️', isDerived: true },
];

interface EntityRowProps {
  label: string;
  /** Name to show: the entity's, or the translated "Unknown" */
  name: string;
  entry: MetadataEntry;
  icon: string;
}

const EntityRow: React.FC<EntityRowProps> = ({ label, name, entry, icon }) => (
  <div className={styles['entityRow']} data-testid="entity-row">
    <div
      className={styles['colorChip']}
      style={{ backgroundColor: entry.color }}
      data-testid="color-chip"
      aria-hidden="true"
    />
    <span className={styles['entityLabel']} data-testid="entity-label">
      {label}:
    </span>
    <span className={styles['entityName']} data-testid="entity-name">
      {name}
    </span>
    <span className={styles['entityIcon']} data-testid="entity-icon" aria-hidden="true">
      {icon}
    </span>
  </div>
);

export const ProvinceDrawerContent: React.FC<ProvinceDrawerContentProps> = ({
  provinceId,
  provinceData,
  metadata,
  selection,
  storyRulerId,
}) => {
  const { t } = useTranslation();
  const [activeTab, setActiveTab] = useState<TabId>('ruler');

  // The ruler of the selection; replaced while rendering, so no frame shows the other one
  const currentRulerId = provinceData[0];
  // A shared story link names the ruler to keep; otherwise the province's ruler
  const selectedRulerId =
    storyRulerId !== undefined && hasOwnKey(metadata?.ruler, storyRulerId)
      ? storyRulerId
      : currentRulerId;
  const [pin, setPin] = useState<RulerPin>({ selection, provinceId, rulerId: selectedRulerId });
  const repin =
    pin.selection !== selection ||
    pin.provinceId !== provinceId ||
    (pin.rulerId !== currentRulerId && !hasOwnKey(metadata?.ruler, pin.rulerId));
  if (repin) setPin({ selection, provinceId, rulerId: selectedRulerId });
  const rulerId = repin ? selectedRulerId : pin.rulerId;

  const [, , religionId, , population] = provinceData;
  const formattedPopulation = formatPopulation(population);
  const religionGeneralEntry = getReligionGeneralMetadata(religionId, metadata);

  // Precompute entity entries + their wiki urls so the tab panels render cleanly
  const entityEntries = useMemo(() => {
    return ENTITY_TABS.map((cfg) => {
      if (cfg.isDerived) {
        return { cfg, entityId: religionGeneralEntry.name, entry: religionGeneralEntry, wiki: buildEntityWikiUrl(religionGeneralEntry, religionGeneralEntry.name) };
      }
      const entityId = cfg.id === 'ruler' ? rulerId : (provinceData[cfg.dataIndex] as string);
      const entry = getEntityMetadata(entityId, cfg.metadataKey, metadata);
      return { cfg, entityId, entry, wiki: buildEntityWikiUrl(entry, entityId) };
    });
  }, [provinceData, metadata, religionGeneralEntry, rulerId]);

  const tabLabel = (id: TabId): string => {
    const cfg = ENTITY_TABS.find(tab => tab.id === id);
    return cfg ? t(cfg.labelKey, cfg.labelFallback) : id;
  };

  const TAB_ORDER: TabId[] = ['ruler', 'culture', 'religion', 'religionGeneral'];

  const renderTabPanel = (): React.ReactNode => {
    const found = entityEntries.find((e) => e.cfg.id === activeTab);
    if (!found) return null;
    const { entry, entityId, wiki, cfg } = found;
    // An entity without metadata has the English placeholder as its name
    const name = entry.name === FALLBACK_NAME ? t('map.unknownEntity') : entry.name;
    const provinceRow = (
      <div className={styles['populationRow']} data-testid="population-row">
        <span className={styles['populationLabel']}>
          {provinceId}
        </span>
        <span className={styles['populationValue']} data-testid="population-value">
          {formattedPopulation}
        </span>
      </div>
    );

    const plainPanel = (
      <>
        <section
          className={styles['entitySection']}
          aria-label={t('drawer.entityDetails', { label: tabLabel(activeTab) })}
        >
          <EntityRow
            label={t(cfg.labelKey, cfg.labelFallback)}
            name={name}
            entry={entry}
            icon={cfg.icon}
          />
          {provinceRow}
        </section>
        <section
          className={styles['articleSection']}
          data-testid="article-section"
          aria-label={t('drawer.wikiArticleFor', { name })}
        >
          <ArticleIframe url={wiki} title={t('drawer.wikiArticleFor', { name: name || entityId })} />
        </section>
      </>
    );

    // A ruler with metadata gets its story (issue #17); one without keeps the article only.
    // A story that fails (its chunk did not load, an error while rendering) leaves the
    // tab with the article; another ruler, or the drawer opened again, tries again.
    if (cfg.id === 'ruler' && hasOwnKey(metadata?.ruler, entityId)) {
      return (
        <SectionErrorBoundary
          name="ruler story"
          resetKey={entityId}
          fallback={plainPanel}
          onError={retryRulerStory}
        >
          <Suspense fallback={<StoryPlaceholder color={entry.color} />}>
            <LazyRulerStory
              key={entityId}
              entityId={entityId}
              entry={entry}
              details={<div className={styles['provinceDetails']}>{provinceRow}</div>}
              wikiUrl={wiki}
            />
          </Suspense>
        </SectionErrorBoundary>
      );
    }

    return plainPanel;
  };

  return (
    <div className={styles['container']} data-testid="province-drawer-content">
      <div
        role="tablist"
        aria-label={t('drawer.provinceTabs')}
        className={styles['tabList']}
        data-testid="province-tabs"
      >
        {TAB_ORDER.map((id) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={activeTab === id}
            aria-controls={`tab-panel-${id}`}
            id={`tab-${id}`}
            className={`${styles['tabButton'] ?? ''} ${activeTab === id ? (styles['tabButtonActive'] ?? '') : ''}`}
            onClick={() => setActiveTab(id)}
            data-testid={`province-tab-${id}`}
          >
            {tabLabel(id)}
          </button>
        ))}
      </div>

      <div
        role="tabpanel"
        id={`tab-panel-${activeTab}`}
        aria-labelledby={`tab-${activeTab}`}
        className={styles['tabPanel']}
      >
        {renderTabPanel()}
      </div>
    </div>
  );
};

export default ProvinceDrawerContent;
