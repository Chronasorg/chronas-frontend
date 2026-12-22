/**
 * LayersContent Component
 *
 * Content for the Layers menu drawer matching production Chronas exactly.
 * Structure: General card (Area, Markers, Epics, Migration) + Advanced card (Basemap, toggles)
 *
 * Requirements: 2.3, 7.1, 7.2, 7.5, 7.6, 7.7, 7.8, 7.9, 7.10, 7.11, 7.15, 7.16, 7.17, 7.18, 7.19
 */

import React, { useState, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import styles from './LayersContent.module.css';
import { LayerToggle } from '../../map/LayerToggle/LayerToggle';
import { getOwn } from '@/utils/ownProperty';
import { ToggleSwitch } from '../../ui/ToggleSwitch/ToggleSwitch';
import { useMapStore, type AreaColorDimension, type BasemapType } from '@/stores/mapStore';
import { useTimelineStore, EPIC_TYPES, type EpicType } from '@/stores/timelineStore';
import { trackEvent, trackEventBundled } from '@/analytics/trackEvent';

/**
 * Marker type configuration for filter toggles
 */
interface MarkerTypeConfig {
  type: string;
  label: string;
  iconX: number;
  iconY: number;
}

const ICON_WIDTH = 135;
const ICON_HEIGHT = 127;

/** i18n key suffix for each marker type */
const MARKER_TYPE_I18N: Record<string, string> = {
  ar: 'artifact', b: 'battle', si: 'siege', cp: 'capital', c: 'city', ca: 'castle',
  l: 'landmark', m: 'military', p: 'politician', e: 'explorer', s: 'scientist',
  a: 'artist', r: 'religious', at: 'athlete', op: 'unclassified', o: 'unknown',
};

const MARKER_TYPES: MarkerTypeConfig[] = [
  { type: 'ar', label: 'Artifact', iconX: 0, iconY: 3 * ICON_HEIGHT },
  { type: 'b', label: 'Battle', iconX: ICON_WIDTH, iconY: 3 * ICON_HEIGHT },
  { type: 'si', label: 'Siege', iconX: 2 * ICON_WIDTH, iconY: 3 * ICON_HEIGHT },
  { type: 'cp', label: 'Capital', iconX: 3 * ICON_WIDTH, iconY: 3 * ICON_HEIGHT },
  { type: 'c', label: 'City', iconX: 0, iconY: 5 * ICON_HEIGHT },
  { type: 'ca', label: 'Castle', iconX: 0, iconY: 4 * ICON_HEIGHT },
  { type: 'l', label: 'Landmark', iconX: 2 * ICON_WIDTH, iconY: 4 * ICON_HEIGHT },
  { type: 'm', label: 'Military', iconX: 2 * ICON_WIDTH, iconY: 2 * ICON_HEIGHT },
  { type: 'p', label: 'Politician', iconX: 2 * ICON_WIDTH, iconY: 0 },
  { type: 'e', label: 'Explorer', iconX: 3 * ICON_WIDTH, iconY: 0 },
  { type: 's', label: 'Scientist', iconX: 2 * ICON_WIDTH, iconY: ICON_HEIGHT },
  { type: 'a', label: 'Artist', iconX: 0, iconY: ICON_HEIGHT },
  { type: 'r', label: 'Religious', iconX: ICON_WIDTH, iconY: 0 },
  { type: 'at', label: 'Athlete', iconX: ICON_WIDTH, iconY: 2 * ICON_HEIGHT },
  { type: 'op', label: 'Unclassified', iconX: 3 * ICON_WIDTH, iconY: ICON_HEIGHT },
  { type: 'o', label: 'Unknown', iconX: 3 * ICON_WIDTH, iconY: 4 * ICON_HEIGHT },
];

interface BasemapOption { value: BasemapType; label: string; }
const BASEMAP_OPTIONS: BasemapOption[] = [
  { value: 'topographic', label: 'Topographic' },
  { value: 'satellite', label: 'Satellite' },
  { value: 'light', label: 'Light' },
  { value: 'none', label: 'None' },
];

/** i18n key suffix for each epic type */
const EPIC_TYPE_I18N: Record<string, string> = {
  war: 'wars', empire: 'empires', religion: 'religion', culture: 'culture', person: 'people', other: 'other',
};

interface EpicTypeConfig { type: EpicType; label: string; icon: string; }
const EPIC_TYPE_CONFIGS: EpicTypeConfig[] = [
  { type: 'war', label: 'Wars', icon: '⚔️' },
  { type: 'empire', label: 'Empires', icon: '🏰' },
  { type: 'religion', label: 'Religion', icon: '⛪' },
  { type: 'culture', label: 'Culture', icon: '🎭' },
  { type: 'person', label: 'People', icon: '👤' },
  { type: 'other', label: 'Other', icon: '📜' },
];

/** Production SVG icon paths */
const ICONS = {
  area: 'M20.5 3l-.16.03L15 5.1 9 3 3.36 4.9c-.21.07-.36.25-.36.48V20.5c0 .28.22.5.5.5l.16-.03L9 18.9l6 2.1 5.64-1.9c.21-.07.36-.25.36-.48V3.5c0-.28-.22-.5-.5-.5zM15 19l-6-2.11V5l6 2.11V19z',
  markers: 'M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5c-1.38 0-2.5-1.12-2.5-2.5s1.12-2.5 2.5-2.5 2.5 1.12 2.5 2.5-1.12 2.5-2.5 2.5z',
  epics: 'M1 5h2v14H1zm4 0h2v14H5zm17 0H10c-.55 0-1 .45-1 1v12c0 .55.45 1 1 1h12c.55 0 1-.45 1-1V6c0-.55-.45-1-1-1zM11 17l2.5-3.15L15.29 16l2.5-3.22L21 17H11z',
  migration: 'M9.01 14H2v2h7.01v3L13 15l-3.99-4v3zm5.98-1v-3H22V8h-7.01V5L11 9l3.99 4z',
  expandMore: 'M16.59 8.59L12 13.17 7.41 8.59 6 10l6 6 6-6z',
  expandLess: 'M12 8l-6 6 1.41 1.41L12 10.83l4.59 4.58L18 14z',
};

/** Production-style ListItem for Area/Markers/Epics/Migration */
interface ListItemProps {
  icon: string;
  label: string;
  expanded: boolean;
  onToggle: () => void;
  children: React.ReactNode;
  testId: string;
}

/**
 * `layer_change` event for a change made in this panel: which layer, its new
 * value (a dimension, a marker or epic type, a basemap), and on/off for switches.
 */
function trackLayerChange(layer: string, value?: string, enabled?: boolean): void {
  trackEvent('layer_change', { layer, layer_value: value, enabled });
}

const ListItem: React.FC<ListItemProps> = ({ icon, label, expanded, onToggle, children, testId }) => (
  <div data-testid={testId}>
    <span
      tabIndex={0}
      className={styles['listItem']}
      onClick={onToggle}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onToggle(); } }}
      role="button"
      aria-expanded={expanded}
      data-testid={`${testId}-toggle`}
    >
      <div>
        <div className={styles['listItemInner']}>
          <svg viewBox="0 0 24 24" className={styles['listItemIcon']}><path d={icon} /></svg>
          <button type="button" className={styles['listItemArrow']} tabIndex={-1} aria-hidden="true">
            <div>
              <svg viewBox="0 0 24 24" className={styles['listItemArrowSvg']}>
                <path d={expanded ? ICONS.expandLess : ICONS.expandMore} />
              </svg>
            </div>
          </button>
          <div>{label}</div>
        </div>
      </div>
    </span>
    {expanded && (
      <div className={styles['listItemContent']} data-testid={`${testId}-content`}>
        {children}
      </div>
    )}
  </div>
);

/** Marker filter sub-component */
const MarkerFilters: React.FC<{
  filters: Record<string, boolean>;
  onFilterChange: (type: string, enabled: boolean) => void;
  markerLimit: number;
  onMarkerLimitChange: (limit: number) => void;
  clusterMarkers: boolean;
  onClusterChange: (enabled: boolean) => void;
}> = ({ filters, onFilterChange, markerLimit, onMarkerLimitChange, clusterMarkers, onClusterChange }) => {
  const { t } = useTranslation();
  const allEnabled = MARKER_TYPES.every((mt) => filters[mt.type] !== false);
  const handleToggleAll = useCallback(() => {
    const v = !allEnabled;
    MARKER_TYPES.forEach((mt) => { onFilterChange(mt.type, v); });
    trackLayerChange('marker', 'all', v);
  }, [allEnabled, onFilterChange]);

  return (
    <div className={styles['markerFilters']} data-testid="marker-filters">
      <div className={styles['toggleAllRow']}>
        <button type="button" className={styles['toggleAllButton']} onClick={handleToggleAll}
          aria-label={allEnabled ? t('layers.uncheckAllMarkers') : t('layers.checkAllMarkers')} data-testid="toggle-all-markers">
          {allEnabled ? t('layers.uncheckAll', 'Uncheck All') : t('layers.checkAll', 'Check All')}
        </button>
      </div>
      <div className={styles['markerTypeList']}>
        {MARKER_TYPES.map((mt) => {
          const coeff = 40 / 135;
          const bgX = Math.round(mt.iconX * coeff);
          const bgY = Math.round(mt.iconY * coeff);
          const isActive = filters[mt.type] !== false;
          const label = t(`layers.markerTypes.${MARKER_TYPE_I18N[mt.type] ?? mt.type}`, mt.label);
          return (
            <label key={mt.type} className={styles['markerTypeRow']} data-testid={`marker-filter-${mt.type}`}>
              <input type="checkbox" checked={isActive}
                onChange={(e) => { onFilterChange(mt.type, e.target.checked); trackLayerChange('marker', mt.type, e.target.checked); }}
                className={styles['markerCheckbox']} aria-label={label} />
              <span className={styles['markerIcon']} aria-hidden="true" style={{
                backgroundImage: 'url(/images/themed-atlas.png)',
                backgroundPosition: `-${String(bgX)}px -${String(bgY)}px`,
                backgroundSize: `${String(Math.round(540 * coeff))}px ${String(Math.round(893 * coeff))}px`,
                opacity: isActive ? 1 : 0.3,
              }} />
              <span className={styles['markerLabel']}>{label}</span>
            </label>
          );
        })}
      </div>
      <div className={styles['sliderRow']}>
        <label htmlFor="marker-limit" className={styles['sliderLabel']}>{t('layers.markerLimit', 'Marker Limit')}: {markerLimit.toLocaleString()}</label>
        <input id="marker-limit" type="range" min={0} max={10000} step={100} value={markerLimit}
          onChange={(e) => {
            const limit = Number(e.target.value);
            onMarkerLimitChange(limit);
            // Dragging the slider fires for every step: report where it stopped
            trackEventBundled('layer_change', { layer: 'marker_limit', layer_value: limit }, 'marker_limit');
          }}
          className={styles['slider']}
          aria-label={t('layers.markerLimit', 'Marker Limit')} data-testid="marker-limit-slider" />
      </div>
      <div className={styles['toggleRow']} data-testid="cluster-markers-toggle">
        <span className={styles['toggleLabel']}>{t('layers.clusterMarkers', 'Cluster Markers')}</span>
        <ToggleSwitch checked={clusterMarkers}
          onChange={(enabled) => { onClusterChange(enabled); trackLayerChange('marker_clusters', undefined, enabled); }}
          label={t('layers.clusterMarkers', 'Cluster Markers')} testId="cluster-markers-switch" />
      </div>
    </div>
  );
};

/** Epic filter sub-component */
const EpicFilters: React.FC<{
  filters: Record<EpicType, boolean>;
  onFilterChange: (type: EpicType, enabled: boolean) => void;
  onSetAllFilters: (enabled: boolean) => void;
}> = ({ filters, onFilterChange, onSetAllFilters }) => {
  const { t } = useTranslation();
  const allEnabled = EPIC_TYPES.every((type) => filters[type]);
  const handleToggleAll = useCallback(() => {
    onSetAllFilters(!allEnabled);
    trackLayerChange('epic', 'all', !allEnabled);
  }, [allEnabled, onSetAllFilters]);
  return (
    <div className={styles['epicFilters']} data-testid="epic-filters">
      <div className={styles['toggleAllRow']}>
        <button type="button" className={styles['toggleAllButton']} onClick={handleToggleAll}
          aria-label={allEnabled ? t('layers.uncheckAllEpics') : t('layers.checkAllEpics')} data-testid="toggle-all-epics">
          {allEnabled ? t('layers.uncheckAll', 'Uncheck All') : t('layers.checkAll', 'Check All')}
        </button>
      </div>
      <div className={styles['epicTypeList']}>
        {EPIC_TYPE_CONFIGS.map((config) => {
          const label = t(`layers.epicTypes.${EPIC_TYPE_I18N[config.type] ?? config.type}`, config.label);
          return (
            <label key={config.type} className={styles['epicTypeRow']} data-testid={`epic-filter-${config.type}`}>
              <input type="checkbox" checked={filters[config.type]}
                onChange={(e) => { onFilterChange(config.type, e.target.checked); trackLayerChange('epic', config.type, e.target.checked); }}
                className={styles['epicCheckbox']} aria-label={label} />
              <span className={styles['epicIcon']} aria-hidden="true">{config.icon}</span>
              <span className={styles['epicLabel']}>{label}</span>
            </label>
          );
        })}
      </div>
    </div>
  );
};

export interface LayersContentProps {
  className?: string;
  testId?: string;
  onClose?: () => void;
}

/**
 * LayersContent - matches production Chronas layers panel exactly.
 * Two white cards: General (Area, Markers, Epics, Migration) and Advanced (Basemap, toggles).
 */
export const LayersContent: React.FC<LayersContentProps> = ({ className, testId = 'layers-content', onClose }) => {
  const { t } = useTranslation();
  const closeButton = React.useRef<HTMLButtonElement>(null);
  // Layers has its own heading, so MenuDrawer's usual close button is hidden.
  React.useEffect(() => {
    // The drawer can still be visibility:hidden on its first animation frame.
    let frame = 0;
    let attempts = 0;
    const focusClose = () => {
      const button = closeButton.current;
      if (!button) return;
      button.focus({ preventScroll: true });
      if (document.activeElement !== button && attempts < 30) {
        attempts += 1;
        frame = requestAnimationFrame(focusClose);
      }
    };
    focusClose();
    return () => { cancelAnimationFrame(frame); };
  }, []);

  const [areaExpanded, setAreaExpanded] = useState(true);
  const [markersExpanded, setMarkersExpanded] = useState(true);
  const [epicsExpanded, setEpicsExpanded] = useState(true);
  const [generalExpanded, setGeneralExpanded] = useState(true);
  const [advancedExpanded, setAdvancedExpanded] = useState(false);

  // Map store
  const activeColor = useMapStore((s) => s.activeColor);
  const activeLabel = useMapStore((s) => s.activeLabel);
  const metadata = useMapStore((s) => s.metadata);
  // Show a real example of the two religion dimensions in the current locale.
  // Never infer a parent when the loaded metadata does not supply one.
  const faithExample = React.useMemo(() => {
    if (!metadata) return null;
    for (const religion of Object.values(metadata.religion)) {
      if (!religion.parent || !religion.name) continue;
      const faith = getOwn(metadata.religionGeneral, religion.parent);
      if (faith?.name && faith.name !== religion.name) {
        return { religion: religion.name, faith: faith.name };
      }
    }
    return null;
  }, [metadata]);
  const colorLabelLocked = useMapStore((s) => s.colorLabelLocked);
  const markerFilters = useMapStore((s) => s.markerFilters);
  const setActiveColor = useMapStore((s) => s.setActiveColor);
  const setActiveLabel = useMapStore((s) => s.setActiveLabel);
  const setColorLabelLocked = useMapStore((s) => s.setColorLabelLocked);
  const setMarkerFilter = useMapStore((s) => s.setMarkerFilter);
  const basemap = useMapStore((s) => s.basemap);
  const setBasemap = useMapStore((s) => s.setBasemap);
  const showProvinceBorders = useMapStore((s) => s.showProvinceBorders);
  const setShowProvinceBorders = useMapStore((s) => s.setShowProvinceBorders);
  const markerLimit = useMapStore((s) => s.markerLimit);
  const setMarkerLimit = useMapStore((s) => s.setMarkerLimit);
  const clusterMarkers = useMapStore((s) => s.clusterMarkers);
  const setClusterMarkers = useMapStore((s) => s.setClusterMarkers);

  // Timeline store
  const epicFilters = useTimelineStore((s) => s.epicFilters);
  const setEpicFilter = useTimelineStore((s) => s.setEpicFilter);
  const setAllEpicFilters = useTimelineStore((s) => s.setAllEpicFilters);

  // LayerToggle sends the layer_change event for the radio that was clicked
  const handleColorChange = useCallback((d: AreaColorDimension) => { setActiveColor(d); }, [setActiveColor]);
  const handleLabelChange = useCallback((d: AreaColorDimension) => { setActiveLabel(d); }, [setActiveLabel]);
  const handleLockChange = useCallback((l: boolean) => { setColorLabelLocked(l); }, [setColorLabelLocked]);
  const handleMarkerFilterChange = useCallback((type: string, enabled: boolean) => {
    setMarkerFilter(type, enabled);
  }, [setMarkerFilter]);

  return (
    <div className={[styles['layersContent'], className].filter(Boolean).join(' ')} data-testid={testId}>
      {/* Layers banner header - production style with shadow and close chevron */}
      <div className={styles['layersBanner']} data-testid="layers-header">
        <div className={styles['layersBannerTitle']}>
          <span>{t('layers.title', 'Layers')}</span>
        </div>
        {onClose && (
          <div className={styles['layersBannerClose']}>
            <button ref={closeButton} type="button" onClick={onClose} aria-label={t('layers.collapsePanel')} data-testid="layers-collapse-button">
              <div>
                <svg viewBox="0 0 24 24" className={styles['chevronLeft']} aria-hidden="true">
                  <path d="M15.41 7.41L14 6l-6 6 6 6 1.41-1.41L10.83 12z" fill="currentColor" />
                </svg>
              </div>
            </button>
          </div>
        )}
      </div>

      {/* General Card - white bg, 3-sided border */}
      <div className={styles['card']} data-testid="general-section">
        <button type="button" className={styles['cardHeaderBtn']} onClick={() => setGeneralExpanded(!generalExpanded)}
          aria-expanded={generalExpanded} aria-controls="general-section-content" data-testid="general-section-toggle">
          <span className={styles['cardHeader']}>{t('layers.general', 'GENERAL')}</span>
        </button>
        {generalExpanded && (
          <div className={styles['sectionContent']} data-testid="general-section-content">
            <ListItem icon={ICONS.area} label={t('layers.area', 'Area')} expanded={areaExpanded}
              onToggle={() => setAreaExpanded(!areaExpanded)} testId="area-section">
              <LayerToggle activeColor={activeColor} activeLabel={activeLabel} locked={colorLabelLocked}
                onColorChange={handleColorChange} onLabelChange={handleLabelChange} onLockChange={handleLockChange} />
              {faithExample && (
                <p className={styles['faithExample']}>
                  {t('map.religion')} · <bdi>{faithExample.religion}</bdi>
                  <br />
                  {t('map.religionGeneral')} · <bdi>{faithExample.faith}</bdi>
                </p>
              )}
            </ListItem>
            <ListItem icon={ICONS.markers} label={t('layers.markers', 'Markers')} expanded={markersExpanded}
              onToggle={() => setMarkersExpanded(!markersExpanded)} testId="markers-section">
              <MarkerFilters filters={markerFilters} onFilterChange={handleMarkerFilterChange}
                markerLimit={markerLimit} onMarkerLimitChange={setMarkerLimit}
                clusterMarkers={clusterMarkers} onClusterChange={setClusterMarkers} />
            </ListItem>
            <ListItem icon={ICONS.epics} label={t('layers.epics', 'Epics')} expanded={epicsExpanded}
              onToggle={() => setEpicsExpanded(!epicsExpanded)} testId="epics-section">
              <EpicFilters filters={epicFilters} onFilterChange={setEpicFilter} onSetAllFilters={setAllEpicFilters} />
            </ListItem>
          </div>
        )}
      </div>

      {/* Advanced section: basemap and province borders */}
      <div className={styles['hiddenSection']} data-testid="advanced-section">
        <button type="button" className={styles['cardHeaderBtn']} onClick={() => setAdvancedExpanded(!advancedExpanded)}
          aria-expanded={advancedExpanded} aria-controls="advanced-section-content" data-testid="advanced-section-toggle">
          <span className={styles['cardHeader']}>{t('layers.advanced', 'Advanced')}</span>
        </button>
        {advancedExpanded && (
          <div className={styles['sectionContent']} data-testid="advanced-section-content">
            <div className={styles['basemapRow']} data-testid="advanced-settings">
              <select value={basemap}
                onChange={(e) => { setBasemap(e.target.value as BasemapType); trackLayerChange('basemap', e.target.value); }}
                className={styles['basemapSelect']} data-testid="basemap-select" aria-label={t('layers.basemap')}>
                {BASEMAP_OPTIONS.map((o) => <option key={o.value} value={o.value}>{t(`layers.basemapTypes.${o.value}`, o.label)}</option>)}
              </select>
            </div>
            <label className={styles['toggleRow']} data-testid="show-provinces-toggle">
              <div className={styles['toggleLabel']}>{t('layers.showProvinces', 'Show Provinces')}</div>
              <ToggleSwitch checked={showProvinceBorders}
                onChange={(enabled) => { setShowProvinceBorders(enabled); trackLayerChange('province_borders', undefined, enabled); }}
                label={t('layers.showProvinceBorders')} testId="show-provinces-switch" />
            </label>
          </div>
        )}
      </div>

      {/* Suggestions footer */}
      <div className={styles['suggestions']}>
        <div className={styles['suggestionsText']}>
          <p><i>{t('layers.suggestions', 'Suggestions based on your machine...')}</i></p>
        </div>
      </div>
    </div>
  );
};

export default LayersContent;
