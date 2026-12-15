import { describe, it, expect } from 'vitest';
import en from './locales/en.json';

/**
 * Every text key the code uses must be in en.json.
 *
 * A call has no English text of its own (`t('map.loading')`) and the keys are
 * not typed, so a mistyped key shows the key itself on the page, without an
 * error. locales.test.ts then checks that the other languages have the keys
 * of en.json.
 *
 * What it does not see: a key built at run time (`layers.markerTypes.${type}`)
 * and a key in double quotes (`t("…")`). And it takes every quoted string that
 * starts with a namespace of en.json for a key, so `'settings.json'` in the
 * code would fail here.
 */

const sources = import.meta.glob<string>(['../**/*.{ts,tsx}', '!../**/*.test.{ts,tsx}'], {
  query: '?raw',
  import: 'default',
  eager: true,
});

/** `{ nav: { search: 'Search' } }` → `['nav.search']` */
function keysOf(node: unknown, prefix = ''): string[] {
  if (typeof node !== 'object' || node === null) {
    return [prefix.slice(0, -1)];
  }
  return Object.entries(node).flatMap(([key, value]) => keysOf(value, `${prefix}${key}.`));
}

const english = new Set(keysOf(en));
const namespaces = Object.keys(en).join('|');

/** How a key is written in the code */
const KEY_PATTERNS = [
  // t('map.loading') and i18n.t('map.loading')
  /\bt\(\s*'([^'`$]+)'/g,
  // <Trans i18nKey="banner.message" />
  /i18nKey="([^"]+)"/g,
  // A key kept in a table and passed to t() later: { labelKey: 'info.tabs.welcome' }
  new RegExp(`'((?:${namespaces})\\.[A-Za-z0-9_.]+)'`, 'g'),
];

/** The keys a source file uses */
function usedKeys(code: string): string[] {
  return KEY_PATTERNS.flatMap((pattern) => [...code.matchAll(pattern)].map((m) => m[1] ?? ''));
}

describe('text keys used in the code', () => {
  it('are found in the source files', () => {
    const used = new Set(Object.values(sources).flatMap(usedKeys));

    // Fails if the glob or the patterns stop matching, which would make the
    // next test pass without checking anything
    expect(used.size).toBeGreaterThan(200);
    expect(used).toContain('banner.message');
    expect(used).toContain('timeline.eras.ancient');
  });

  it('are all in en.json', () => {
    const missing = Object.entries(sources).flatMap(([file, code]) =>
      usedKeys(code)
        .filter((key) => !english.has(key))
        .map((key) => `${file}: ${key}`)
    );

    expect([...new Set(missing)]).toEqual([]);
  });
});
