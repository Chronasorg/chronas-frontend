/**
 * Drawer content for `?type=area&value=…` deep links.
 *
 * Lives outside App.tsx so it can be unit tested: `value` comes from the URL.
 */

import {
  getOwnProvinceData,
  type AreaColorDimension,
  type AreaData,
  type EntityMetadata,
} from '../stores/mapStore';
import type { DrawerContent } from '../stores/uiStore';

/**
 * Builds a wiki URL for a province based on metadata.
 * Uses the entity's wiki URL from metadata if available, otherwise falls back to province name.
 *
 * @param provinceId - The province ID
 * @param activeColor - The active color dimension
 * @param currentAreaData - The current area data
 * @param getEntityWiki - Function to get wiki URL from metadata
 * @returns The wiki URL
 */
export function buildWikiUrl(
  provinceId: string,
  activeColor: string,
  currentAreaData: Record<string, [string, string, string, string | null, number]> | null,
  getEntityWiki: (
    value: string,
    dimension: 'ruler' | 'culture' | 'religion' | 'religionGeneral' | 'population'
  ) => string | undefined
): string {
  const provinceData = getOwnProvinceData(currentAreaData, provinceId);
  if (!provinceData) {
    return `https://en.wikipedia.org/wiki/${encodeURIComponent(provinceId.replace(/ /g, '_'))}`;
  }

  // Get the entity value based on active color dimension
  // For religionGeneral, we use index 2 (religion) because we need the religion ID
  // to look up its parent (religionGeneral ID) in the metadata
  const dimension = activeColor as
    'ruler' | 'culture' | 'religion' | 'religionGeneral' | 'population';
  const entityValue =
    provinceData[
      dimension === 'ruler'
        ? 0
        : dimension === 'culture'
          ? 1
          : dimension === 'religion'
            ? 2
            : dimension === 'religionGeneral'
              ? 2
              : 0
    ];

  // Get wiki URL from metadata for the active entity
  const metadataWiki =
    dimension !== 'population' && entityValue ? getEntityWiki(entityValue, dimension) : undefined;

  // Build wiki URL: prefer metadata wiki, fallback to province name
  return metadataWiki
    ? `https://en.wikipedia.org/wiki/${encodeURIComponent(metadataWiki.replace(/ /g, '_'))}`
    : `https://en.wikipedia.org/wiki/${encodeURIComponent(provinceId.replace(/ /g, '_'))}`;
}

type EntityDimension = 'ruler' | 'culture' | 'religion' | 'religionGeneral';
const ENTITY_DIMENSIONS: EntityDimension[] = ['ruler', 'culture', 'religion', 'religionGeneral'];

/**
 * Resolves the drawer content for a `?type=area&value=…` deep link once metadata and
 * area data have loaded. Map clicks put a province ID in `value`; label clicks put
 * the entity ID (ruler, culture, religion) there, so a value that is not a province
 * is looked up as an entity, starting with the active color dimension.
 *
 * `value` comes from the URL, so both lookups are own-property lookups
 * (`__proto__`, `constructor`; see getOwnProvinceData).
 */
export function resolveAreaDeepLink(
  value: string,
  activeColor: AreaColorDimension,
  currentAreaData: AreaData,
  metadata: EntityMetadata,
  getEntityWiki: (value: string, dimension: AreaColorDimension) => string | undefined
): DrawerContent | null {
  if (getOwnProvinceData(currentAreaData, value)) {
    return {
      type: 'area',
      provinceId: value,
      provinceName: value,
      wikiUrl: buildWikiUrl(value, activeColor, currentAreaData, getEntityWiki),
    };
  }

  const dimensions =
    activeColor === 'population'
      ? ENTITY_DIMENSIONS
      : [activeColor, ...ENTITY_DIMENSIONS.filter((d) => d !== activeColor)];
  for (const dimension of dimensions) {
    const entries = metadata[dimension];
    const entry = Object.prototype.hasOwnProperty.call(entries, value) ? entries[value] : undefined;
    if (entry && typeof entry.name === 'string') {
      const article = typeof entry.wiki === 'string' && entry.wiki !== '' ? entry.wiki : entry.name;
      return {
        type: 'epic',
        epicId: value,
        epicName: entry.name,
        wikiUrl: `https://en.wikipedia.org/wiki/${encodeURIComponent(article.replace(/ /g, '_'))}`,
      };
    }
  }
  return null;
}
