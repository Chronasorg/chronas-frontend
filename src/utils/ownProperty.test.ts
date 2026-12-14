import { describe, it, expect } from 'vitest';
import { createDictionary, getOwn, hasOwnKey } from './ownProperty';

const PROTOTYPE_NAMES = ['__proto__', 'constructor', 'toString', 'hasOwnProperty', 'valueOf'];

describe('hasOwnKey / getOwn', () => {
  const record: Record<string, number> = { Athens: 1 };

  it('finds own keys', () => {
    expect(hasOwnKey(record, 'Athens')).toBe(true);
    expect(getOwn(record, 'Athens')).toBe(1);
  });

  it('does not find what every object inherits', () => {
    for (const key of PROTOTYPE_NAMES) {
      expect(hasOwnKey(record, key), key).toBe(false);
      expect(getOwn(record, key), key).toBeUndefined();
    }
  });

  it('finds a prototype name that is an own key (parsed from JSON)', () => {
    const parsed = JSON.parse('{"__proto__": 7, "constructor": 8}') as Record<string, number>;
    expect(getOwn(parsed, '__proto__')).toBe(7);
    expect(getOwn(parsed, 'constructor')).toBe(8);
  });

  it('accepts a missing record', () => {
    expect(hasOwnKey(null, 'x')).toBe(false);
    expect(getOwn(undefined, 'x')).toBeUndefined();
  });

  it('works on records without a prototype', () => {
    const dictionary = createDictionary<number>();
    dictionary['x'] = 1;
    expect(getOwn(dictionary, 'x')).toBe(1);
    expect(getOwn(dictionary, 'toString')).toBeUndefined();
  });
});

describe('createDictionary', () => {
  it('has no prototype, so prototype names are ordinary keys', () => {
    const dictionary = createDictionary<string>();
    expect(Object.getPrototypeOf(dictionary)).toBeNull();
    for (const key of PROTOTYPE_NAMES) {
      expect(dictionary[key], key).toBeUndefined();
      dictionary[key] = key;
    }
    expect(Object.keys(dictionary)).toEqual(PROTOTYPE_NAMES);
  });
});
