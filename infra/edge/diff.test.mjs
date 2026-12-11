import { describe, expect, it } from 'vitest';

import { canonical, diffLines, hasChanges, sortedJsonLines } from './diff.mjs';

describe('canonical', () => {
  it('ignores key order but not array order', () => {
    expect(canonical({ a: 1, b: { c: 2, d: 3 } })).toBe(canonical({ b: { d: 3, c: 2 }, a: 1 }));
    expect(canonical([1, 2])).not.toBe(canonical([2, 1]));
    expect(canonical({ a: [{ y: 1, x: 2 }] })).toBe(canonical({ a: [{ x: 2, y: 1 }] }));
  });

  it('treats a missing value as null', () => {
    expect(canonical(undefined)).toBe('null');
    expect(canonical(null)).toBe('null');
  });
});

describe('sortedJsonLines', () => {
  it('prints sorted keys, one per line', () => {
    expect(sortedJsonLines({ b: 1, a: { d: 2, c: 3 } })).toEqual([
      '{',
      '  "a": {',
      '    "c": 3,',
      '    "d": 2',
      '  },',
      '  "b": 1',
      '}',
    ]);
  });
});

describe('diffLines', () => {
  it('marks kept, removed and added lines in order', () => {
    expect(diffLines(['a', 'b', 'c'], ['a', 'c', 'd'])).toEqual(['  a', '- b', '  c', '+ d']);
  });

  it('keeps the longest common run', () => {
    expect(diffLines(['x', 'a', 'b', 'c'], ['a', 'b', 'c', 'y'])).toEqual([
      '- x',
      '  a',
      '  b',
      '  c',
      '+ y',
    ]);
  });

  it('handles empty sides', () => {
    expect(diffLines([], [])).toEqual([]);
    expect(diffLines([], ['x'])).toEqual(['+ x']);
    expect(diffLines(['x'], [])).toEqual(['- x']);
  });

  it('lists every line of both sides exactly once', () => {
    const before = ['{', '"a": 1,', '"b": 2', '}'];
    const after = ['{', '"a": 1,', '"c": 3', '}'];
    const lines = diffLines(before, after);
    expect(lines.filter((l) => !l.startsWith('+ ')).map((l) => l.slice(2))).toEqual(before);
    expect(lines.filter((l) => !l.startsWith('- ')).map((l) => l.slice(2))).toEqual(after);
  });
});

describe('hasChanges', () => {
  it('is true only for a diff with removed or added lines', () => {
    expect(hasChanges(diffLines(['a', 'b'], ['a', 'b']))).toBe(false);
    expect(hasChanges(diffLines(['a'], ['b']))).toBe(true);
    expect(hasChanges([])).toBe(false);
  });
});
