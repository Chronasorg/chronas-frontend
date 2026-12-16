/**
 * The numbers and the drawing of the story header's provinces chart (issue #17).
 */

import type { InfluencePoint } from '@/api/types';

/** The width of the chart's SVG coordinate space; it is stretched to the header. */
export const CHART_WIDTH = 600;
/** The height of the chart in CSS pixels, also of its coordinate space. */
export const CHART_HEIGHT = 84;
/** Space above the highest point, and below the line at 0 provinces. */
const TOP_MARGIN = 12;
const BOTTOM_MARGIN = 2;

/** Years one arrow key moves the chart's year, and with Shift. */
export const KEY_STEP = 5;
export const KEY_STEP_LARGE = 50;

/**
 * The provinces of an entity in `year`: those of the last point at or before
 * it, and 0 before the first point. `points` are sorted by year.
 */
export function provincesAt(points: readonly InfluencePoint[], year: number): number {
  let provinces = 0;
  for (const point of points) {
    if (point.year > year) break;
    provinces = point.provinces;
  }
  return provinces;
}

/** The years of an entity's chart: its first and its last point. */
export interface Lifetime {
  first: number;
  last: number;
}

/**
 * The lifetime of an entity, the years its chart spans: from its first point
 * (the API's points begin with the founding year, often at 0 provinces, as
 * Byzantium's 395) to its last. Null where `buildChart` draws nothing: fewer
 * than two years, or no point with provinces. `points` are sorted by year.
 */
export function lifetimeOf(points: readonly InfluencePoint[]): Lifetime | null {
  const first = points[0];
  const last = points[points.length - 1];
  if (!first || !last || last.year <= first.year) return null;
  if (!points.some((point) => point.provinces > 0)) return null;
  return { first: first.year, last: last.year };
}

/**
 * Where a year lies in an entity's lifetime: before its first point, after its
 * last one, or within (also when the lifetime is unknown).
 */
export type LifetimePhase = 'before' | 'during' | 'after';

/** The phase of `year` in `lifetime` (see LifetimePhase). */
export function lifetimePhase(lifetime: Lifetime | null, year: number): LifetimePhase {
  if (!lifetime) return 'during';
  if (year < lifetime.first) return 'before';
  if (year > lifetime.last) return 'after';
  return 'during';
}

/** The drawing of a chart and its scales. */
export interface ChartGeometry {
  /** The year at the left and at the right edge. */
  start: number;
  end: number;
  /** The step line of the provinces. */
  linePath: string;
  /** The area below the line. */
  areaPath: string;
  /** The x of a year, from 0 to CHART_WIDTH. */
  x: (year: number) => number;
  /** The y of a number of provinces, from CHART_HEIGHT (0) up. */
  y: (provinces: number) => number;
}

const coordinate = (value: number): string => value.toFixed(1);

/**
 * The chart of `points` (sorted by year), from its first to its last point,
 * or null when there is nothing to draw: fewer than two points, or no point
 * with provinces.
 */
export function buildChart(points: readonly InfluencePoint[]): ChartGeometry | null {
  const first = points[0];
  const last = points[points.length - 1];
  if (!first || !last || last.year <= first.year) return null;
  const highest = Math.max(...points.map((point) => point.provinces));
  if (highest <= 0) return null;

  const start = first.year;
  const end = last.year;
  const x = (year: number): number => ((year - start) / (end - start)) * CHART_WIDTH;
  const y = (provinces: number): number =>
    CHART_HEIGHT -
    BOTTOM_MARGIN -
    (provinces / highest) * (CHART_HEIGHT - TOP_MARGIN - BOTTOM_MARGIN);

  let linePath = '';
  let previous: InfluencePoint | undefined;
  for (const point of points) {
    const px = coordinate(x(point.year));
    linePath += previous
      ? ` L${px} ${coordinate(y(previous.provinces))} L${px} ${coordinate(y(point.provinces))}`
      : `M${px} ${coordinate(y(point.provinces))}`;
    previous = point;
  }
  const areaPath = `${linePath} L${String(CHART_WIDTH)} ${String(CHART_HEIGHT)} L0 ${String(CHART_HEIGHT)} Z`;
  return { start, end, linePath, areaPath, x, y };
}

/** `year` moved into the chart's years. */
export function clampToChart(chart: Pick<ChartGeometry, 'start' | 'end'>, year: number): number {
  return Math.min(chart.end, Math.max(chart.start, Math.round(year)));
}
