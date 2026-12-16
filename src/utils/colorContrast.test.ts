import { describe, expect, it } from 'vitest';
import {
  DARK_TEXT,
  LIGHT_TEXT,
  contrastRatio,
  parseSafeColor,
  relativeLuminance,
  textToneFor,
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

  it('picks the tone with the higher contrast', () => {
    expect(textToneFor('rgba(146,19,66,1)')).toBe('light');
    expect(textToneFor('#1a237e')).toBe('light');
    expect(textToneFor('#ffeb3b')).toBe('dark');
    expect(textToneFor('rgb(200, 230, 201)')).toBe('dark');
    // A faint colour is drawn over the white panel
    expect(textToneFor('rgba(0, 0, 0, 0.05)')).toBe('dark');
    expect(textToneFor('not a colour')).toBeNull();
  });
});
