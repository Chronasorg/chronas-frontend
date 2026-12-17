/**
 * Drawer content for `?type=area&value=…` and `?type=marker&value=…` deep links.
 *
 * Lives outside App.tsx so it can be unit tested: `value` comes from the URL.
 * A link opens the drawer only for something the loaded data has, and the
 * drawer's heading and article come from that data, never from the URL: a
 * value that matches nothing opens nothing.
 */

import type { Feature, MultiPolygon, Polygon } from 'geojson';
import type { Marker } from '../api/types';
import {
  DIMENSION_INDEX,
  getOwnProvinceData,
  type AreaColorDimension,
  type AreaData,
  type EntityMetadata,
  type MetadataEntry,
} from '../stores/mapStore';
import type { DrawerContent } from '../stores/uiStore';
import { getOwn } from './ownProperty';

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

/** The drawer content of an entity: its name and its article, both from the metadata. */
function entityContent(entityId: string, entry: MetadataEntry): DrawerContent {
  const article = typeof entry.wiki === 'string' && entry.wiki !== '' ? entry.wiki : entry.name;
  return {
    type: 'epic',
    epicId: entityId,
    epicName: entry.name,
    wikiUrl: `https://en.wikipedia.org/wiki/${encodeURIComponent(article.replace(/ /g, '_'))}`,
  };
}

/** Whether a province of `areaData` belongs to the entity (ruler, culture, religion). */
function entityHasProvince(
  areaData: AreaData,
  dimension: EntityDimension,
  entityId: string
): boolean {
  if (dimension === 'religionGeneral') return false;
  const index = DIMENSION_INDEX[dimension];
  return Object.values(areaData).some(
    (province) => Array.isArray(province) && province[index] === entityId
  );
}

/** Whether `entry` is called `name`, in the UI language or by the API's own name. */
function hasName(entry: MetadataEntry, name: string): boolean {
  return (
    (typeof entry.name === 'string' && entry.name === name) ||
    (typeof entry.baseName === 'string' && entry.baseName === name)
  );
}

/**
 * The entity whose name is `name`, for links of the legacy app: its label clicks
 * put the entity's name in the URL (`value=France`), not its id. The name may be
 * the one of the visitor's language or the API's own (English) one. With more
 * than one entity of that name, the first one that has a province in `areaData` wins.
 */
function findEntityByName(
  name: string,
  dimensions: readonly EntityDimension[],
  areaData: AreaData,
  metadata: EntityMetadata
): DrawerContent | null {
  for (const dimension of dimensions) {
    const matches = Object.entries(metadata[dimension]).filter(([, entry]) => hasName(entry, name));
    const [first] = matches;
    if (!first) continue;
    const [entityId, entry] =
      matches.find(([id]) => entityHasProvince(areaData, dimension, id)) ?? first;
    return entityContent(entityId, entry);
  }
  return null;
}

/**
 * Resolves the drawer content for a `?type=area&value=…` deep link once metadata and
 * area data have loaded. Map clicks put a province ID in `value`; label clicks put
 * the entity ID (ruler, culture, religion) there, so a value that is not a province
 * is looked up as an entity, starting with the active color dimension. Then, in
 * this order: a province the map has a shape for but the year no data
 * (`provinces`, opens as a click on it does: name only), and an entity name
 * (links of the legacy app).
 *
 * `story` (a shared story link, issue #116) names the ruler whose story the
 * drawer keeps (`storyRulerId`), also where the province had another ruler
 * that year. If the province has no data that year and `value` is no entity,
 * the link opens a province of that ruler instead. A `story` the metadata has
 * no ruler for is ignored, as are links without one.
 *
 * `value` and `story` come from the URL, so all lookups are own-property
 * lookups or comparisons (`__proto__`, `constructor`; see getOwnProvinceData).
 */
export function resolveAreaDeepLink(
  value: string,
  activeColor: AreaColorDimension,
  currentAreaData: AreaData,
  metadata: EntityMetadata,
  getEntityWiki: (value: string, dimension: AreaColorDimension) => string | undefined,
  provinces?: readonly Feature<Polygon | MultiPolygon>[],
  story?: string
): DrawerContent | null {
  const storyRulerId =
    story !== undefined && typeof getOwn(metadata.ruler, story)?.name === 'string'
      ? story
      : undefined;
  const provinceContent = (provinceId: string): DrawerContent => ({
    type: 'area',
    provinceId,
    provinceName: provinceId,
    wikiUrl: buildWikiUrl(provinceId, activeColor, currentAreaData, getEntityWiki),
    ...(storyRulerId !== undefined ? { storyRulerId } : {}),
  });

  if (getOwnProvinceData(currentAreaData, value)) {
    return provinceContent(value);
  }

  const dimensions =
    activeColor === 'population'
      ? ENTITY_DIMENSIONS
      : [activeColor, ...ENTITY_DIMENSIONS.filter((d) => d !== activeColor)];
  for (const dimension of dimensions) {
    const entry = getOwn(metadata[dimension], value);
    if (entry && typeof entry.name === 'string') {
      return entityContent(value, entry);
    }
  }

  if (storyRulerId !== undefined) {
    const rulerProvince = Object.entries(currentAreaData).find(
      ([, province]) => Array.isArray(province) && province[DIMENSION_INDEX.ruler] === storyRulerId
    );
    if (rulerProvince) return provinceContent(rulerProvince[0]);
  }

  if (provinces?.some((feature) => feature.properties?.['name'] === value)) {
    return { type: 'area', provinceId: value, provinceName: value };
  }

  return findEntityByName(value, dimensions, currentAreaData, metadata);
}

/**
 * Resolves the drawer content for a `?type=marker&value=…` deep link: the
 * marker with that `_id` among the markers loaded for the link's year, opened
 * as a click on it opens it. Null if there is no such marker.
 */
export function resolveMarkerDeepLink(
  value: string,
  markers: readonly Marker[]
): DrawerContent | null {
  const marker = markers.find((candidate) => candidate._id === value);
  return marker ? { type: 'marker', marker } : null;
}
