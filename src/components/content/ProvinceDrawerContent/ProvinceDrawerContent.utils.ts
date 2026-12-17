/**
 * ProvinceDrawerContent Utility Functions
 *
 * Helper functions for entity metadata lookup.
 * Extracted from ProvinceDrawerContent.tsx to satisfy react-refresh/only-export-components.
 */

import type { EntityMetadata, LinkedStoryItems, MetadataEntry } from '@/api/types';
import type { StoryPartStatus } from '@/stores/storyStore';
import { getOwn } from '@/utils/ownProperty';

/**
 * Fallback color for entities when metadata is not available
 * Requirement: Display "Unknown" with a fallback gray Color_Chip for missing metadata
 */
const FALLBACK_COLOR = 'rgba(128, 128, 128, 0.5)';

/**
 * Fallback name for entities when metadata is not available. It also names the
 * Wikipedia article of such an entity, so it stays English here; the drawer
 * shows `map.unknownEntity` of the language files in its place.
 */
export const FALLBACK_NAME = 'Unknown';

/**
 * Gets entity metadata entry for a given entity ID
 *
 * @param entityId - The entity ID to look up
 * @param metadataKey - The metadata category to search in
 * @param metadata - The full metadata object
 * @returns The metadata entry or a fallback entry
 */
export function getEntityMetadata(
  entityId: string | null,
  metadataKey: keyof EntityMetadata,
  metadata: EntityMetadata | null
): MetadataEntry {
  if (!metadata || !entityId) {
    return { name: FALLBACK_NAME, color: FALLBACK_COLOR };
  }

  // Own keys only: the id comes from the area data
  const entry = getOwn(metadata[metadataKey], entityId);
  if (!entry) {
    return { name: FALLBACK_NAME, color: FALLBACK_COLOR };
  }

  return {
    name: entry.name || FALLBACK_NAME,
    color: entry.color || FALLBACK_COLOR,
    ...(entry.wiki ? { wiki: entry.wiki } : {}),
    ...(entry.icon ? { icon: entry.icon } : {}),
  };
}

/** The two views of a ruler's area panel (issue #17). */
export type StoryView = 'story' | 'article';

/** Whether an entity has linked records the Story view shows: items, pictures or videos. */
export function hasLinkedStory(linked: LinkedStoryItems | null): boolean {
  if (!linked) return false;
  return linked.items.length > 0 || linked.pictures.length > 0 || linked.videos.length > 0;
}

/**
 * The view the panel opens with: Story while the linked records load and
 * when the entity has some, Article when it has none or they failed to load.
 */
export function initialStoryView(status: StoryPartStatus, linked: LinkedStoryItems | null): StoryView {
  if (status === 'error') return 'article';
  if (status === 'ready') return hasLinkedStory(linked) ? 'story' : 'article';
  return 'story';
}

/**
 * Builds a Wikipedia article URL from a metadata wiki field or entity name.
 * Preserves behaviour elsewhere: spaces → underscores, URI-encoded.
 */
export function buildEntityWikiUrl(entry: MetadataEntry, fallbackId: string): string {
  const article = entry.wiki && entry.wiki.length > 0 ? entry.wiki : fallbackId;
  return `https://en.wikipedia.org/wiki/${encodeURIComponent(article.replace(/ /g, '_'))}`;
}

/**
 * Gets religionGeneral metadata from religion ID
 * ReligionGeneral is derived from the religion's parent field
 *
 * @param religionId - The religion ID to look up
 * @param metadata - The full metadata object
 * @returns The religionGeneral metadata entry or a fallback entry
 */
export function getReligionGeneralMetadata(
  religionId: string | null,
  metadata: EntityMetadata | null
): MetadataEntry {
  if (!metadata || !religionId) {
    return { name: FALLBACK_NAME, color: FALLBACK_COLOR };
  }

  // First, get the religion entry to find its parent (religionGeneral)
  const religionEntry = getOwn(metadata.religion, religionId);
  if (!religionEntry?.parent) {
    return { name: FALLBACK_NAME, color: FALLBACK_COLOR };
  }

  // Look up the religionGeneral using the parent ID
  const religionGeneralEntry = getOwn(metadata.religionGeneral, religionEntry.parent);
  if (!religionGeneralEntry) {
    return { name: FALLBACK_NAME, color: FALLBACK_COLOR };
  }

  return {
    name: religionGeneralEntry.name || FALLBACK_NAME,
    color: religionGeneralEntry.color || FALLBACK_COLOR,
  };
}
