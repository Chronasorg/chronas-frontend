import { SUPPORTED_LANGUAGES } from '../i18n/languages.ts';

// The build emits a localized HTML file per entry and language. Older shared
// URLs are immutable, so keep previous versions available when updating cards.
export const catalogueCards = [
  {
    ruler: 'KHA',
    year: 1263,
    province: 'Altai',
    position: { latitude: 43, longitude: 104, zoom: 1.95 },
  },
  {
    ruler: 'KHA',
    year: 1259,
    province: 'Altai',
    position: { latitude: 44, longitude: 85, zoom: 1.65 },
  },
  {
    ruler: 'BYZ',
    year: 1025,
    province: 'Thrace',
    position: { latitude: 39, longitude: 33, zoom: 3.05 },
  },
  {
    ruler: 'BYZ',
    year: 1000,
    province: 'Thrace',
    position: { latitude: 39, longitude: 33, zoom: 3.05 },
  },
  {
    ruler: 'ROM',
    year: 117,
    province: 'Roma',
    position: { latitude: 39, longitude: 17, zoom: 1.95 },
  },
  {
    ruler: 'ROM',
    year: 200,
    province: 'Roma',
    position: { latitude: 39, longitude: 17, zoom: 1.95 },
  },
  {
    ruler: 'TUR',
    year: 1520,
    province: 'Thrace',
    position: { latitude: 36, longitude: 35, zoom: 2.45 },
  },
  {
    ruler: 'TUR',
    year: 1683,
    province: 'Thrace',
    position: { latitude: 37, longitude: 33, zoom: 2.3 },
  },
] as const;

// The Golden Horde is reached from playback, outside the two-column catalogue.
export const goldenHorde = {
  ruler: 'GLH',
  year: 1300,
  province: 'Sarai',
  position: { latitude: 49, longitude: 48, zoom: 2.4 },
} as const;

export const cards = [...catalogueCards, goldenHorde] as const;
export type StoryCard = (typeof cards)[number];
export type CardLanguage = (typeof SUPPORTED_LANGUAGES)[number]['code'];

export function cardPath(card: StoryCard, language: CardLanguage): string {
  return `/s/${language}/${card.ruler}-${String(card.year)}-v2.html`;
}

export function storyShareUrl(
  link: string,
  ruler: string | undefined,
  year: number,
  language = 'en'
): string {
  const card = cards.find((c) => c.ruler === ruler && c.year === year);
  if (!card) return link;
  const url = new URL(link);
  if (url.pathname !== '/' || !url.hash.startsWith('#/?')) return link;
  const code = SUPPORTED_LANGUAGES.find((l) => l.code === language)?.code ?? 'en';
  url.pathname = cardPath(card, code);
  return url.href;
}

export function phoneStoryPosition(ruler: string | null, year: number | null) {
  return cards.find((c) => c.ruler === ruler && c.year === year)?.position;
}
