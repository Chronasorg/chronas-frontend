/**
 * "Play its history" (issue #116): the steps of a play through an entity's
 * lifetime, and the view of the map that shows its provinces.
 *
 * A play takes about PLAY_TARGET_STEPS steps of PLAY_STEP_MS each (about 30
 * seconds) for an entity of any age: the step is the lifetime divided by
 * PLAY_TARGET_STEPS, rounded up, at least one year. A short lifetime has fewer
 * steps of one year. The last step lands on the last year, however far the
 * step before it was.
 */

import type { Feature, FeatureCollection, MultiPolygon, Polygon } from 'geojson';
import { bbox } from '@turf/turf';
import { getOwnProvinceData, type AreaData } from '@/stores/mapStore';
import type { Lifetime } from './StoryHeader.utils';

/** The time between two years of a play, in milliseconds. */
export const PLAY_STEP_MS = 500;

/** The number of steps a play of a long lifetime takes (60 x 500 ms = 30 s). */
export const PLAY_TARGET_STEPS = 60;

/** The years of a step: the lifetime over PLAY_TARGET_STEPS, rounded up, at least 1. */
export function playStep(lifetime: Pick<Lifetime, 'first' | 'last'>): number {
  return Math.max(1, Math.ceil((lifetime.last - lifetime.first) / PLAY_TARGET_STEPS));
}

/**
 * The year a play starts from: the selected year when it lies within the
 * lifetime and before its last year, else the first year (a play at or after
 * the end, or before the beginning, starts over).
 */
export function playStartYear(lifetime: Pick<Lifetime, 'first' | 'last'>, year: number): number {
  return year >= lifetime.first && year < lifetime.last ? year : lifetime.first;
}

/** The year after `year` in a play that ends on `last`. */
export function nextPlayYear(year: number, step: number, last: number): number {
  return Math.min(last, year + step);
}

/** The number of steps of a play from `from` to the lifetime's last year. */
export function playStepCount(lifetime: Pick<Lifetime, 'first' | 'last'>, from: number): number {
  return Math.max(0, Math.ceil((lifetime.last - from) / playStep(lifetime)));
}

/** The tile size of MapLibre: the world is 512 px wide at zoom 0. */
const TILE_SIZE = 512;

/** The zoom of a view is kept in this range (a whole continent to a small realm). */
export const FIT_MIN_ZOOM = 1;
export const FIT_MAX_ZOOM = 7;

/** The space left free around the provinces, in pixels. */
export const FIT_PADDING = 40;

/** Mercator y of a latitude, 0 (north) to 1 (south). */
function mercatorY(latitude: number): number {
  const phi = (Math.max(-85, Math.min(85, latitude)) * Math.PI) / 180;
  return (1 - Math.log(Math.tan(Math.PI / 4 + phi / 2)) / Math.PI) / 2;
}

/** The latitude of a Mercator y. */
function latitudeOf(y: number): number {
  return (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI;
}

/** The centre and zoom of a view. */
export interface MapView {
  longitude: number;
  latitude: number;
  zoom: number;
}

/**
 * The view that shows the box [west, south, east, north] in a map area of
 * `width` x `height` pixels with FIT_PADDING around it, or null for an empty
 * area or a box that is not finite.
 */
export function viewOfBox(
  box: readonly [number, number, number, number],
  width: number,
  height: number
): MapView | null {
  const [west, south, east, north] = box;
  if (![west, south, east, north].every(Number.isFinite)) return null;
  const freeWidth = width - 2 * FIT_PADDING;
  const freeHeight = height - 2 * FIT_PADDING;
  if (freeWidth <= 0 || freeHeight <= 0) return null;
  const top = mercatorY(north);
  const bottom = mercatorY(south);
  const xShare = Math.max((east - west) / 360, 1e-6);
  const yShare = Math.max(bottom - top, 1e-6);
  const zoom = Math.log2(
    Math.min(freeWidth / (TILE_SIZE * xShare), freeHeight / (TILE_SIZE * yShare))
  );
  return {
    longitude: (west + east) / 2,
    latitude: latitudeOf((top + bottom) / 2),
    zoom: Math.max(FIT_MIN_ZOOM, Math.min(FIT_MAX_ZOOM, zoom)),
  };
}

/**
 * The box of the provinces whose value at `index` of the area data is
 * `entityId` (index 0: the ruler), or null when it has none.
 */
export function entityBox(
  provinces: FeatureCollection<Polygon | MultiPolygon>,
  areaData: AreaData,
  index: number,
  entityId: string
): [number, number, number, number] | null {
  const features: Feature<Polygon | MultiPolygon>[] = [];
  for (const feature of provinces.features) {
    const properties = feature.properties;
    const id: unknown = properties?.['id'] ?? properties?.['name'];
    if (typeof id !== 'string') continue;
    if (getOwnProvinceData(areaData, id)?.[index] === entityId) features.push(feature);
  }
  if (features.length === 0) return null;
  const [west, south, east, north] = bbox({ type: 'FeatureCollection', features });
  return [west, south, east, north];
}

/** Whether the visitor asked for less motion. */
export function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}
