/**
 * Text on a coloured background (issue #17): the story header is drawn in the
 * entity's map colour over white, and its text is light or dark so that it
 * reaches the WCAG 2 AA contrast of 4.5:1 on that colour.
 *
 * Only colours `isSafeColor` accepts are read (hex, `rgb()`/`rgba()`,
 * `hsl()`/`hsla()`); any other value has no tone.
 */

import { isSafeColor } from '@/api/sanitize';

/** A colour as red, green and blue from 0 to 255 and alpha from 0 to 1. */
export interface RgbaColor {
  r: number;
  g: number;
  b: number;
  a: number;
}

/** The tone of the text on a background: `light` (white) or `dark`. */
export type TextTone = 'light' | 'dark';

/** The light text colour: white. */
export const LIGHT_TEXT: RgbaColor = { r: 255, g: 255, b: 255, a: 1 };
/** The dark text colour: the app's ink, #212121. */
export const DARK_TEXT: RgbaColor = { r: 33, g: 33, b: 33, a: 1 };
/** The dark text colour on a background where neither white nor #212121 reaches 4.5:1. */
export const BLACK_TEXT: RgbaColor = { r: 0, g: 0, b: 0, a: 1 };

/** The contrast WCAG 2 AA asks of normal text (below 18pt, or 14pt bold). */
export const MIN_TEXT_CONTRAST = 4.5;

const NUMBERS = /\d*\.?\d+/g;

function parseHex(value: string): RgbaColor {
  let digits = value.slice(1);
  // Hex digits only (isSafeColor), so a character is a code unit
  if (digits.length <= 4) digits = digits.replace(/./g, (digit) => digit + digit);
  const channel = (index: number): number => parseInt(digits.slice(index, index + 2), 16);
  return {
    r: channel(0),
    g: channel(2),
    b: channel(4),
    a: digits.length === 8 ? channel(6) / 255 : 1,
  };
}

function hslToRgb(hue: number, saturation: number, lightness: number): [number, number, number] {
  const s = saturation / 100;
  const l = lightness / 100;
  const k = (n: number): number => (n + hue / 30) % 12;
  const f = (n: number): number =>
    l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  return [f(0) * 255, f(8) * 255, f(4) * 255];
}

/**
 * The colour of `value`, or null for any value `isSafeColor` refuses.
 */
export function parseSafeColor(value: unknown): RgbaColor | null {
  if (!isSafeColor(value)) return null;
  if (value.startsWith('#')) return parseHex(value);
  const numbers = (value.match(NUMBERS) ?? []).map(Number);
  const [first = 0, second = 0, third = 0, alpha = 1] = numbers;
  if (/^hsl/i.test(value)) {
    const [r, g, b] = hslToRgb(first, second, third);
    return { r, g, b, a: alpha };
  }
  return { r: first, g: second, b: third, a: alpha };
}

/**
 * `color` drawn over an opaque `background`, with whole channels: the colour
 * CSS shows when `rgb(r g b)` of the result is set.
 */
export function composite(color: RgbaColor, background: RgbaColor): RgbaColor {
  const mix = (top: number, bottom: number): number =>
    Math.round(top * color.a + bottom * (1 - color.a));
  return {
    r: mix(color.r, background.r),
    g: mix(color.g, background.g),
    b: mix(color.b, background.b),
    a: 1,
  };
}

/** The relative luminance of an opaque colour (WCAG 2), from 0 to 1. */
export function relativeLuminance({ r, g, b }: RgbaColor): number {
  const linear = (channel: number): number => {
    const c = channel / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

/** The contrast ratio of two opaque colours (WCAG 2), from 1 to 21. */
export function contrastRatio(first: RgbaColor, second: RgbaColor): number {
  const a = relativeLuminance(first);
  const b = relativeLuminance(second);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

/** The colours of text on a background. */
export interface TextInk {
  /** `light` for white text, `dark` for #212121 or black. */
  tone: TextTone;
  /** The opaque text colour. */
  ink: RgbaColor;
  /** The background as shown: the colour drawn over white, opaque. */
  surface: RgbaColor;
}

/**
 * The text colour for `background`, a colour drawn over white: white or the
 * app's ink #212121, whichever has the higher contrast; when that is below
 * 4.5:1 (mid greys such as #7d7d7d), white or black, whichever has the higher
 * contrast, which is always at least 4.58:1. Null for any value `isSafeColor`
 * refuses.
 */
export function textInkFor(background: unknown): TextInk | null {
  const color = parseSafeColor(background);
  if (!color) return null;
  const surface = composite(color, LIGHT_TEXT);
  const onLight = contrastRatio(surface, LIGHT_TEXT);
  const onDark = contrastRatio(surface, DARK_TEXT);
  if (Math.max(onLight, onDark) >= MIN_TEXT_CONTRAST) {
    return onLight >= onDark
      ? { tone: 'light', ink: LIGHT_TEXT, surface }
      : { tone: 'dark', ink: DARK_TEXT, surface };
  }
  return onLight >= contrastRatio(surface, BLACK_TEXT)
    ? { tone: 'light', ink: LIGHT_TEXT, surface }
    : { tone: 'dark', ink: BLACK_TEXT, surface };
}

/**
 * The opacity for text in `ink` on `surface` that is meant to show at
 * `alpha`: `alpha` itself when the faded text still reaches 4.5:1, else the
 * lowest opacity in steps of 0.01 that does (1 at most).
 */
export function legibleAlpha(ink: RgbaColor, surface: RgbaColor, alpha: number): number {
  for (let percent = Math.round(alpha * 100); percent < 100; percent += 1) {
    const shown = composite({ ...ink, a: percent / 100 }, surface);
    if (contrastRatio(shown, surface) >= MIN_TEXT_CONTRAST) return percent / 100;
  }
  return 1;
}

/** The contrast WCAG 2.1 (1.4.11) asks of a state indicator against the surface it is drawn on. */
export const MIN_INDICATOR_CONTRAST = 3;

/**
 * The colour of a state indicator, such as the underline of a selected tab,
 * meant to be drawn in `color` on the opaque `surface`: `color` over that
 * surface when it reaches 3:1 there, else `fallback` (the theme's ink). A value
 * `isSafeColor` refuses gets `fallback` too.
 */
export function indicatorColorOn(
  color: unknown,
  surface: RgbaColor,
  fallback: RgbaColor
): RgbaColor {
  const parsed = parseSafeColor(color);
  if (!parsed) return fallback;
  const shown = composite(parsed, surface);
  return contrastRatio(shown, surface) >= MIN_INDICATOR_CONTRAST ? shown : fallback;
}

/** An opaque colour as the `r g b` triplet CSS reads in `rgb(var(--x) / alpha)`. */
export function rgbTriplet({ r, g, b }: RgbaColor): string {
  return `${String(Math.round(r))} ${String(Math.round(g))} ${String(Math.round(b))}`;
}
