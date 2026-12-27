import type { StoryCard } from '../src/utils/storyPreview.ts';

export function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

export function mapQuery(card: StoryCard): string {
  const { ruler, year, province, position } = card;
  const { latitude, longitude, zoom } = position;
  return new URLSearchParams({
    year: String(year),
    type: 'area',
    value: province,
    story: ruler,
    pos: [latitude, longitude, zoom].join(','),
  }).toString();
}
