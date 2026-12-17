import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import {
  BLACK_TEXT,
  DARK_TEXT,
  LIGHT_TEXT,
  MIN_INDICATOR_CONTRAST,
  MIN_TEXT_CONTRAST,
  composite,
  contrastRatio,
  indicatorColorOn,
  legibleAlpha,
  parseSafeColor,
  relativeLuminance,
  rgbTriplet,
  textInkFor,
} from './colorContrast';

describe('parseSafeColor', () => {
  it('reads hex, rgb(a) and hsl(a) colours', () => {
    expect(parseSafeColor('#fff')).toEqual({ r: 255, g: 255, b: 255, a: 1 });
    expect(parseSafeColor('#00000080')).toEqual({ r: 0, g: 0, b: 0, a: 128 / 255 });
    expect(parseSafeColor('#921342')).toEqual({ r: 146, g: 19, b: 66, a: 1 });
    expect(parseSafeColor('rgba(146, 19, 66, 0.5)')).toEqual({ r: 146, g: 19, b: 66, a: 0.5 });
    expect(parseSafeColor('rgb(1,2,3)')).toEqual({ r: 1, g: 2, b: 3, a: 1 });
    const red = parseSafeColor('hsl(0, 100%, 50%)');
    expect(red?.r).toBeCloseTo(255);
    expect(red?.g).toBeCloseTo(0);
    expect(red?.b).toBeCloseTo(0);
    const green = parseSafeColor('hsla(120deg, 100%, 25%, 0.4)');
    expect(green?.g).toBeCloseTo(127.5);
    expect(green?.a).toBe(0.4);
  });

  it('refuses what isSafeColor refuses', () => {
    for (const value of ['red', 'rgb(256, 0, 0)', 'url(x)', '', null, 42, '#12345']) {
      expect(parseSafeColor(value)).toBeNull();
    }
  });
});

describe('contrast', () => {
  it('has the WCAG luminance and contrast of black and white', () => {
    expect(relativeLuminance(LIGHT_TEXT)).toBeCloseTo(1);
    expect(relativeLuminance({ r: 0, g: 0, b: 0, a: 1 })).toBe(0);
    expect(contrastRatio(LIGHT_TEXT, { r: 0, g: 0, b: 0, a: 1 })).toBeCloseTo(21);
    expect(contrastRatio(DARK_TEXT, DARK_TEXT)).toBe(1);
  });

  const tone = (color: string): string | undefined => textInkFor(color)?.tone;

  it('picks white or #212121, whichever has the higher contrast', () => {
    expect(tone('rgba(146,19,66,1)')).toBe('light');
    expect(tone('#1a237e')).toBe('light');
    expect(tone('#ffeb3b')).toBe('dark');
    expect(textInkFor('#ffeb3b')?.ink).toEqual(DARK_TEXT);
    expect(tone('rgb(200, 230, 201)')).toBe('dark');
    // A faint colour is drawn over white
    expect(tone('rgba(0, 0, 0, 0.05)')).toBe('dark');
    expect(textInkFor('rgba(20, 20, 20, 0.1)')?.surface).toEqual({ r: 232, g: 232, b: 232, a: 1 });
    expect(textInkFor('not a colour')).toBeNull();
  });

  it('takes black where neither white nor #212121 reaches 4.5:1', () => {
    // White on #7d7d7d is 4.12:1, #212121 3.91:1, black 5.1:1
    const grey = { r: 125, g: 125, b: 125, a: 1 };
    expect(contrastRatio(grey, LIGHT_TEXT)).toBeLessThan(MIN_TEXT_CONTRAST);
    expect(contrastRatio(grey, DARK_TEXT)).toBeLessThan(MIN_TEXT_CONTRAST);
    expect(textInkFor('#7d7d7d')).toEqual({ tone: 'dark', ink: BLACK_TEXT, surface: grey });
    // #767676 is the lightest grey white still reaches 4.5:1 on
    expect(textInkFor('#767676')?.ink).toEqual(LIGHT_TEXT);
    expect(textInkFor('#777777')?.ink).toEqual(BLACK_TEXT);
  });

  it('reaches 4.5:1 on every colour', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 255 }),
        fc.integer({ min: 0, max: 255 }),
        fc.integer({ min: 0, max: 255 }),
        fc.integer({ min: 0, max: 100 }),
        (r, g, b, alpha) => {
          const ink = textInkFor(
            `rgba(${String(r)}, ${String(g)}, ${String(b)}, ${String(alpha / 100)})`
          );
          expect(ink).not.toBeNull();
          if (!ink) return;
          expect(contrastRatio(ink.ink, ink.surface)).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST);
          for (const wanted of [0.65, 0.75, 0.85]) {
            const faded = composite(
              { ...ink.ink, a: legibleAlpha(ink.ink, ink.surface, wanted) },
              ink.surface
            );
            expect(contrastRatio(faded, ink.surface)).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST);
          }
        }
      ),
      { numRuns: 300 }
    );
  });
});

describe('legibleAlpha', () => {
  it('keeps the wanted opacity while the faded text reaches 4.5:1', () => {
    expect(legibleAlpha(LIGHT_TEXT, { r: 26, g: 35, b: 126, a: 1 }, 0.65)).toBe(0.65);
  });

  it('raises the opacity where the faded text would not reach 4.5:1', () => {
    // White at 65 % on the Byzantine colour #921342 is about 4.4:1
    const byzantine = { r: 146, g: 19, b: 66, a: 1 };
    const faded = composite({ ...LIGHT_TEXT, a: 0.65 }, byzantine);
    expect(contrastRatio(faded, byzantine)).toBeLessThan(MIN_TEXT_CONTRAST);
    const alpha = legibleAlpha(LIGHT_TEXT, byzantine, 0.65);
    expect(alpha).toBeGreaterThan(0.65);
    expect(alpha).toBeLessThan(0.75);
    const raised = composite({ ...LIGHT_TEXT, a: alpha }, byzantine);
    expect(contrastRatio(raised, byzantine)).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST);
  });

  it('gives full opacity at most', () => {
    expect(legibleAlpha(LIGHT_TEXT, { r: 119, g: 119, b: 119, a: 1 }, 0.5)).toBe(1);
  });
});

describe('indicatorColorOn', () => {
  const WHITE = { r: 255, g: 255, b: 255, a: 1 };
  const DARK_SURFACE = { r: 30, g: 30, b: 30, a: 1 };

  it('keeps a colour that stands out from the surface', () => {
    expect(indicatorColorOn('#8b0000', WHITE, DARK_TEXT)).toEqual({ r: 139, g: 0, b: 0, a: 1 });
    expect(indicatorColorOn('#ffd700', DARK_SURFACE, LIGHT_TEXT)).toEqual({
      r: 255,
      g: 215,
      b: 0,
      a: 1,
    });
  });

  it('takes the fallback for a colour that vanishes on the surface', () => {
    // White and yellow on the light theme, a dark red on the dark theme
    expect(indicatorColorOn('#ffffff', WHITE, DARK_TEXT)).toBe(DARK_TEXT);
    expect(indicatorColorOn('#ffff66', WHITE, DARK_TEXT)).toBe(DARK_TEXT);
    expect(indicatorColorOn('#3a0000', DARK_SURFACE, LIGHT_TEXT)).toBe(LIGHT_TEXT);
  });

  it('judges a translucent colour as it shows over the surface', () => {
    expect(indicatorColorOn('rgba(139, 0, 0, 0.1)', WHITE, DARK_TEXT)).toBe(DARK_TEXT);
  });

  it('takes the fallback for a value isSafeColor refuses', () => {
    expect(indicatorColorOn('url(x)', WHITE, DARK_TEXT)).toBe(DARK_TEXT);
    expect(indicatorColorOn(undefined, WHITE, DARK_TEXT)).toBe(DARK_TEXT);
  });

  it('always returns a colour with 3:1 on the surface when the fallback has it', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 255 }),
        fc.integer({ min: 0, max: 255 }),
        fc.integer({ min: 0, max: 255 }),
        (r, g, b) => {
          const shown = indicatorColorOn(
            `rgb(${String(r)}, ${String(g)}, ${String(b)})`,
            WHITE,
            DARK_TEXT
          );
          expect(contrastRatio(shown, WHITE)).toBeGreaterThanOrEqual(MIN_INDICATOR_CONTRAST);
        }
      )
    );
  });
});

describe('rgbTriplet', () => {
  it('writes whole channels', () => {
    expect(rgbTriplet({ r: 255, g: 254.6, b: 0.2, a: 1 })).toBe('255 255 0');
  });
});
