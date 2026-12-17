/**
 * The camera offset of a flight on phones, where the bottom sheet covers the
 * lower part of the map. A module of its own (not in AtThisTime.utils), so the
 * banner and others in the main bundle can use it without pulling in the
 * lazily loaded ruler story (issue #116).
 */

/**
 * The part of the screen height the bottom sheet covers on phones (62dvh in
 * RightDrawer.module.css): a flight there moves its target up by half of it,
 * into the middle of the map strip above the sheet.
 */
export const MOBILE_SHEET_SHARE = 0.62;

/** The camera offset of a flight on phones, in pixels: [0, up by half the sheet]. */
export function mobileFlyOffset(viewportHeight: number): [number, number] {
  return [0, -Math.round((viewportHeight * MOBILE_SHEET_SHARE) / 2)];
}
