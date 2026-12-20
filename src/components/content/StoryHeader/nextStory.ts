import { cards, goldenHorde } from '@/utils/storyPreview';
import type { StoryTarget } from '@/components/navigation/StoriesContent/storyLink';

// Curated continuations, not a claim that every transition is a succession.
export function nextStory(ruler: string): StoryTarget | undefined {
  switch (ruler) {
    case 'KHA':
      return goldenHorde;
    case 'ROM':
      return cards.find((c) => c.ruler === 'BYZ' && c.year === 1000);
    case 'BYZ':
    case 'GLH':
      return cards.find((c) => c.ruler === 'TUR' && c.year === 1520);
    case 'TUR':
      return cards.find((c) => c.ruler === 'BYZ' && c.year === 1025);
    default:
      return undefined;
  }
}
