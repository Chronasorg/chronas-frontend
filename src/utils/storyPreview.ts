// Versioned public files use the same immutable caching as other static assets.
// Publish a new filename when changing a card. Unlisted pairs stay on the SPA.
const cards = [
  { ruler: 'KHA', year: 1263, position: { latitude: 43, longitude: 104, zoom: 1.95 } },
  { ruler: 'BYZ', year: 1025, position: { latitude: 39, longitude: 33, zoom: 3.05 } },
];

export function storyShareUrl(link: string, ruler: string | undefined, year: number): string {
  const card = cards.find((c) => c.ruler === ruler && c.year === year);
  if (!card) return link;
  const url = new URL(link);
  if (url.pathname !== '/' || !url.hash.startsWith('#/?')) return link;
  url.pathname = `/s/${card.ruler}-${String(year)}-v1.html`;
  return url.href;
}

export function phoneStoryPosition(ruler: string | null, year: number | null) {
  return cards.find((c) => c.ruler === ruler && c.year === year)?.position;
}
