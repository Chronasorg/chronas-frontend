/**
 * A failed load of the story's chunk (issue #116): the Ruler tab shows the
 * article instead, and the next ruler tries the chunk again. A file of its
 * own, because the chunk loads once per test file.
 */

import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { EntityMetadata, ProvinceData } from '@/api/types';
import { ProvinceDrawerContent } from './ProvinceDrawerContent';

const chunk = vi.hoisted(() => ({ fail: true, loads: 0 }));

// The first fetch of the chunk fails (as a deploy or a lost connection can make it)
vi.mock('./RulerStory', () => {
  chunk.loads += 1;
  if (chunk.fail) throw new TypeError('Failed to fetch dynamically imported module');
  return {
    RulerStory: ({ entityId }: { entityId: string }) => (
      <div data-testid="ruler-story" data-entity={entityId} />
    ),
  };
});

vi.mock('@/components/content/ArticleIframe/ArticleIframe', () => ({
  ArticleIframe: ({ title }: { title: string }) => (
    <div data-testid="mock-article-iframe" data-title={title} />
  ),
}));

const METADATA: EntityMetadata = {
  ruler: {
    ROM: { name: 'Roman Empire', color: 'rgba(139, 0, 0, 1)' },
    PHC: { name: 'Phoenicia', color: 'rgba(128, 0, 128, 1)' },
  },
  culture: { latin: { name: 'Latin', color: 'rgba(255, 215, 0, 1)' } },
  religion: { roman_paganism: { name: 'Roman Paganism', color: 'rgba(255, 0, 0, 1)' } },
  religionGeneral: {},
};

const ruledBy = (ruler: string): ProvinceData => [ruler, 'latin', 'roman_paganism', 'Rome', 1000];

describe('A failed load of the story chunk (Issue #116)', () => {
  it('shows the article, fetches once per try, and loads the story on the next try', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { rerender } = render(
      <ProvinceDrawerContent
        provinceId="Italia"
        provinceData={ruledBy('ROM')}
        metadata={METADATA}
      />
    );

    // The load fails: the tab keeps working with the ruler's article, the province tabs stay
    expect(await screen.findByTestId('mock-article-iframe')).toBeInTheDocument();
    expect(screen.getByTestId('entity-row')).toBeInTheDocument();
    expect(screen.queryByTestId('ruler-story')).not.toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Ruler' })).toBeInTheDocument();
    expect(consoleError).toHaveBeenCalledWith(
      '[ruler story] failed to render:',
      expect.any(Error),
      expect.anything()
    );
    // One fetch for the failure, not one per render
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(chunk.loads).toBe(1);

    // The chunk is there again: another ruler gets its story
    chunk.fail = false;
    rerender(
      <ProvinceDrawerContent
        provinceId="Phoenicia"
        provinceData={ruledBy('PHC')}
        metadata={METADATA}
      />
    );
    expect(await screen.findByTestId('ruler-story')).toHaveAttribute('data-entity', 'PHC');
    expect(chunk.loads).toBe(2);
    consoleError.mockRestore();
  });
});
