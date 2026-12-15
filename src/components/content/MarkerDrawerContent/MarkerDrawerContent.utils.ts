/**
 * MarkerDrawerContent Utility Functions
 *
 * Helper functions for marker type icons, display names, and year formatting.
 * Extracted from MarkerDrawerContent.tsx to satisfy react-refresh/only-export-components.
 */

import i18n from '../../../i18n/i18n';
import { getOwn } from '../../../utils/ownProperty';

/**
 * Marker type icon mapping
 * Maps marker type strings to their corresponding emoji icons
 * Based on chronas.org marker icons
 */
const MARKER_TYPE_ICONS: Record<string, string> = {
  battle: '⚔️',
  b: '⚔️',
  city: '🏛️',
  c: '🏛️',
  capital: '🏰',
  person: '👤',
  p: '👤',
  scholar: '📚',
  s: '📚',
  artist: '🎨',
  a: '🎨',
  artwork: '🖼️',
  ar: '🖼️',
  artifact: '🏺',
  event: '📜',
  e: '📜',
  organization: '🏢',
  o: '🏢',
  architecture: '🏛️',
  ai: '🏛️',
  default: '📍',
};

/**
 * Marker type display name mapping
 * Maps marker type codes to the key of their name in the language files
 */
const MARKER_TYPE_NAME_KEYS: Record<string, string> = {
  battle: 'layers.markerTypes.battle',
  b: 'layers.markerTypes.battle',
  city: 'layers.markerTypes.city',
  c: 'layers.markerTypes.city',
  capital: 'layers.markerTypes.capital',
  person: 'layers.markerTypes.person',
  p: 'layers.markerTypes.person',
  scholar: 'layers.markerTypes.scholar',
  s: 'layers.markerTypes.scholar',
  artist: 'layers.markerTypes.artist',
  a: 'layers.markerTypes.artist',
  artwork: 'layers.markerTypes.artwork',
  ar: 'layers.markerTypes.artwork',
  artifact: 'layers.markerTypes.artifact',
  event: 'layers.markerTypes.event',
  e: 'layers.markerTypes.event',
  organization: 'layers.markerTypes.organization',
  o: 'layers.markerTypes.organization',
  architecture: 'layers.markerTypes.architecture',
  ai: 'layers.markerTypes.architecture',
};

/**
 * Capitalizes the first letter of a string
 *
 * @param str - The string to capitalize
 * @returns The string with the first letter capitalized
 */
function capitalizeFirst(str: string): string {
  if (!str) return str;
  return str.charAt(0).toUpperCase() + str.slice(1).toLowerCase();
}

/**
 * Gets the icon for a marker type
 *
 * @param type - The marker type string
 * @returns The emoji icon for the marker type
 */
export function getMarkerIcon(type: string): string {
  // Own keys only: the type comes from the API
  const icon = typeof type === 'string' ? getOwn(MARKER_TYPE_ICONS, type.toLowerCase()) : undefined;
  return icon ?? MARKER_TYPE_ICONS['default'] ?? '📍';
}

/**
 * Gets the display name for a marker type, in the language of the UI
 *
 * @param type - The marker type string
 * @returns The human-readable name for the marker type
 */
export function getMarkerTypeName(type: string): string {
  if (typeof type !== 'string') return '';
  // Own keys only: the type comes from the API
  const key = getOwn(MARKER_TYPE_NAME_KEYS, type.toLowerCase());
  return key ? i18n.t(key) : capitalizeFirst(type);
}

/**
 * Formats a year for display, handling BCE years, in the language of the UI
 *
 * @param year - The year to format (negative for BCE)
 * @returns Formatted year string (e.g., "31 BCE" or "1066 CE")
 */
export function formatYear(year: number): string {
  if (year < 0) {
    return i18n.t('common.yearBce', { year: Math.abs(year) });
  }
  return i18n.t('common.yearCe', { year });
}
