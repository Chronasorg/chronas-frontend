import { describe, it, expect } from 'vitest';
import { SUPPORTED_LANGUAGES } from './i18n';
import en from './locales/en.json';

/**
 * Every language file must have the texts of en.json.
 *
 * i18next falls back to English for a missing key, so a gap shows no error: the
 * UI is just partly English. That is how the search panel, the support dialog
 * and parts of the settings stayed untranslated in 16 languages.
 */

interface LocaleModule {
  default: unknown;
}

const modules = import.meta.glob<LocaleModule>('./locales/*.json', { eager: true });

/** Language code → its texts, e.g. `de` → de.json */
const locales = new Map(
  Object.entries(modules).map(([path, module]) => [
    path.replace('./locales/', '').replace('.json', ''),
    module.default,
  ])
);

/** `{ nav: { search: 'Search' } }` → `{ 'nav.search': 'Search' }` */
function flatten(node: unknown, prefix = ''): Record<string, unknown> {
  if (typeof node !== 'object' || node === null) {
    return { [prefix.slice(0, -1)]: node };
  }
  return Object.entries(node).reduce<Record<string, unknown>>(
    (all, [key, value]) => ({ ...all, ...flatten(value, `${prefix}${key}.`) }),
    {}
  );
}

/** The `{{name}}` placeholders of a text, sorted */
function placeholders(text: unknown): string[] {
  return typeof text === 'string'
    ? [...text.matchAll(/{{\s*([^}\s]+)\s*}}/g)].map((m) => m[1] ?? '').sort()
    : [];
}

/**
 * The tags of a text, sorted: `<highlight>`, `</highlight>`. <Trans> puts a
 * component where the text has such a tag, so a text without it loses the
 * link or the highlight, and a misspelled one shows the tag itself.
 */
function tags(text: unknown): string[] {
  return typeof text === 'string'
    ? [...text.matchAll(/<\/?[A-Za-z][^>]*>/g)].map((m) => m[0]).sort()
    : [];
}

const english = flatten(en);
const codes = [...locales.keys()].filter((code) => code !== 'en').sort();

describe('language files', () => {
  it('exist for every language the app offers, and for no other', () => {
    expect([...locales.keys()].sort()).toEqual(SUPPORTED_LANGUAGES.map((l) => l.code).sort());
  });

  it.each(codes)('%s has every text of en.json', (code) => {
    const texts = flatten(locales.get(code));

    expect(Object.keys(english).filter((key) => !(key in texts))).toEqual([]);
  });

  it.each(codes)('%s has no text that en.json lacks', (code) => {
    const texts = flatten(locales.get(code));

    expect(Object.keys(texts).filter((key) => !(key in english))).toEqual([]);
  });

  it.each(codes)('%s has no empty text', (code) => {
    const texts = flatten(locales.get(code));
    const empty = Object.entries(texts)
      .filter(([, text]) => typeof text !== 'string' || text.trim() === '')
      .map(([key]) => key);

    expect(empty).toEqual([]);
  });

  it.each(codes)('%s keeps the placeholders of the English text', (code) => {
    const texts = flatten(locales.get(code));
    const different = Object.keys(english).filter(
      (key) => placeholders(texts[key]).join() !== placeholders(english[key]).join()
    );

    expect(different).toEqual([]);
  });

  it.each(codes)('%s keeps the <Trans> tags of the English text', (code) => {
    const texts = flatten(locales.get(code));
    const different = Object.keys(english).filter(
      (key) => tags(texts[key]).join() !== tags(english[key]).join()
    );

    expect(different).toEqual([]);
  });

  it('has tags only in the texts that <Trans> shows', () => {
    const tagged = Object.keys(english).filter((key) => tags(english[key]).length > 0);

    expect(tagged.sort()).toEqual([
      'banner.message',
      'banner.story',
      'info.translations',
      'info.welcomeContact',
      'info.welcomeIntro',
      'info.welcomeTutorial',
      'story.lifetime',
    ]);
  });
});
