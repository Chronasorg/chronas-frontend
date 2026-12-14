/**
 * buildColorMatchExpression: the province colors of one dimension as a MapLibre
 * expression. Checked with MapLibre's own expression parser, which refuses a
 * whole `match` for one label it can't take.
 */

import { describe, it, expect } from 'vitest';
import {
  expression,
  latest,
  type StylePropertySpecification,
} from '@maplibre/maplibre-gl-style-spec';
import { FALLBACK_COLOR } from '../../../stores/mapStore';
import { createDictionary } from '../../../utils/ownProperty';
import { buildColorMatchExpression } from './MapView.utils';

/** Ids named like Object.prototype members */
const PROTOTYPE_NAMES = ['__proto__', 'constructor', 'toString', 'hasOwnProperty', 'valueOf'];

/** Parses `value` as the `fill-color` of a fill layer, as MapLibre does when it sets the style. */
function parseFillColor(value: unknown) {
  const spec = latest.paint_fill['fill-color'] as StylePropertySpecification;
  return expression.createExpression(value, 'fill-color', spec);
}

/** The color the parsed expression gives a province whose `property` is `id`. */
function colorFor(value: unknown, property: string, id: string): string {
  const parsed = parseFillColor(value);
  if (parsed.result !== 'success') {
    throw new Error(parsed.value.map((error) => error.message).join('; '));
  }
  const color: unknown = parsed.value.evaluate(
    { zoom: 3 },
    { type: 'Polygon', properties: { [property]: id } }
  );
  return String(color);
}

/** The branch labels of a `match` expression (every other entry after the input). */
function matchLabels(value: unknown): unknown[] {
  if (!Array.isArray(value)) return [];
  const match = value[0] === 'case' ? value[value.length - 1] : value;
  if (!Array.isArray(match) || match[0] !== 'match') return [];
  return match.slice(2, -1).filter((_, index) => index % 2 === 0);
}

describe('buildColorMatchExpression', () => {
  it('matches each id to its color, and anything else to the fallback', () => {
    const colors = { ROM: '#ff0000', BYZ: 'rgba(0,0,255,1)' };
    const result = buildColorMatchExpression('r', colors);

    expect(result).toEqual([
      'match',
      ['get', 'r'],
      'ROM',
      '#ff0000',
      'BYZ',
      'rgba(0,0,255,1)',
      FALLBACK_COLOR,
    ]);
    expect(parseFillColor(result).result).toBe('success');
    expect(colorFor(result, 'r', 'ROM')).toBe('rgba(255,0,0,1)');
    expect(colorFor(result, 'r', 'BYZ')).toBe('rgba(0,0,255,1)');
    expect(colorFor(result, 'r', 'unknown')).toBe('rgba(1,1,1,0.3)');
  });

  it('is the fallback color without any id', () => {
    expect(buildColorMatchExpression('r', {})).toBe(FALLBACK_COLOR);
    expect(buildColorMatchExpression('r', {}, '#000000')).toBe('#000000');
  });

  it('keeps the expression valid, and every province colored, with ids named like prototype members', () => {
    const colors = createDictionary<string>();
    colors['ROM'] = '#ff0000';
    for (const name of PROTOTYPE_NAMES) colors[name] = '#00ff00';
    colors['BYZ'] = '#0000ff';

    const result = buildColorMatchExpression('c', colors);

    const parsed = parseFillColor(result);
    expect(parsed.result, JSON.stringify(parsed.value)).toBe('success');
    const labels = matchLabels(result);
    expect(labels).toEqual(['ROM', 'BYZ']);
    expect(new Set(labels).size).toBe(labels.length);

    expect(colorFor(result, 'c', 'ROM')).toBe('rgba(255,0,0,1)');
    expect(colorFor(result, 'c', 'BYZ')).toBe('rgba(0,0,255,1)');
    for (const name of PROTOTYPE_NAMES) {
      expect(colorFor(result, 'c', name), name).toBe('rgba(0,255,0,1)');
    }
    // Other prototype names the data doesn't have stay unmatched
    expect(colorFor(result, 'c', 'isPrototypeOf')).toBe('rgba(1,1,1,0.3)');
    expect(colorFor(result, 'c', 'unknown')).toBe('rgba(1,1,1,0.3)');
  });

  it('works when every id is named like a prototype member', () => {
    const id = 'constructor';
    const colors = createDictionary<string>();
    colors[id] = '#00ff00';

    const result = buildColorMatchExpression('g', colors);

    expect(result).toEqual([
      'case',
      ['==', ['get', 'g'], 'constructor'],
      '#00ff00',
      FALLBACK_COLOR,
    ]);
    expect(colorFor(result, 'g', 'constructor')).toBe('rgba(0,255,0,1)');
    expect(colorFor(result, 'g', 'toString')).toBe('rgba(1,1,1,0.3)');
  });

  it('is what MapLibre refuses without that care: one prototype-named label in a match', () => {
    const parsed = parseFillColor([
      'match',
      ['get', 'r'],
      'constructor',
      '#00ff00',
      FALLBACK_COLOR,
    ]);
    expect(parsed.result).toBe('error');
  });
});
