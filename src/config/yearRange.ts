/**
 * The years the app can show: the timeline, the year dialog and every year
 * the API sends lie from MIN_YEAR to MAX_YEAR. In a module of its own so that
 * `src/api/sanitize.ts` can use the range without importing `timelineStore`,
 * which imports `sanitize.ts`.
 */
export const MIN_YEAR = -2000;
export const MAX_YEAR = 2000;
