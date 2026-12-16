/**
 * Text on a coloured background (issue #17): the story header is drawn in the
 * entity's map colour, and its text is dark or light, whichever has the higher
 * contrast to that colour (WCAG 2 contrast ratio).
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

/** `color` drawn over an opaque `background`. */
function composite(color: RgbaColor, background: RgbaColor): RgbaColor {
  const mix = (top: number, bottom: number): number => top * color.a + bottom * (1 - color.a);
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

/**
 * The tone of the text with the higher contrast on `background`, a colour
 * drawn over white (the panel); null for any value `isSafeColor` refuses.
 */
export function textToneFor(background: unknown): TextTone | null {
  const color = parseSafeColor(background);
  if (!color) return null;
  const shown = composite(color, LIGHT_TEXT);
  return contrastRatio(shown, LIGHT_TEXT) >= contrastRatio(shown, DARK_TEXT) ? 'light' : 'dark';
}
