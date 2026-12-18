/**
 * The ruler story as a lazy chunk (issue #116): the Ruler tab shows a
 * placeholder of the header's height, without visible text (a status for
 * screen readers), until the chunk is there,
 * then the story. A file of its own, because the chunk loads once per test
 * file: the other files load it in a beforeAll (loadRulerStory) and never see
 * the placeholder.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { EntityMetadata, ProvinceData } from '@/api/types';
import { clearStoryCache, initialState, useStoryStore } from '@/stores/storyStore';
import { ProvinceDrawerContent } from './ProvinceDrawerContent';

const mockGet = vi.hoisted(() => vi.fn());

// The story's reads never answer: these tests are about the chunk, not the data
vi.mock('@/api/client', () => ({
  apiClient: { get: mockGet },
}));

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

beforeEach(() => {
  clearStoryCache();
  useStoryStore.setState(initialState);
  mockGet.mockReset();
  mockGet.mockImplementation(() => new Promise<never>(() => undefined));
});

describe('The ruler story as a lazy chunk (Issue #116)', () => {
  it('shows the placeholder until the chunk is there, then the story; later stories render at once', async () => {
    const { rerender } = render(
      <ProvinceDrawerContent
        provinceId="Italia"
        provinceData={ruledBy('ROM')}
        metadata={METADATA}
      />
    );

    // The first render: the placeholder in the ruler's colour, no story, no visible
    // text; a screen reader hears that the story loads
    const placeholder = screen.getByTestId('ruler-story-placeholder');
    expect(placeholder).toHaveStyle({ backgroundColor: 'rgba(139, 0, 0, 1)' });
    expect(screen.getByRole('status')).toBe(placeholder);
    expect(placeholder).toHaveTextContent('Loading the story…');
    expect(screen.getByRole('tabpanel')).toHaveTextContent(/^Loading the story…$/);
    expect(screen.queryByTestId('ruler-story')).not.toBeInTheDocument();
    // The province tabs do not wait for the chunk
    expect(screen.getByRole('tab', { name: 'Ruler' })).toBeInTheDocument();

    // The chunk arrives: the story replaces the placeholder
    expect(await screen.findByTestId('ruler-story')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Roman Empire' })).toBeInTheDocument();
    expect(screen.queryByTestId('ruler-story-placeholder')).not.toBeInTheDocument();

    // Another ruler's story needs no wait: no placeholder in between
    rerender(
      <ProvinceDrawerContent
        provinceId="Phoenicia"
        provinceData={ruledBy('PHC')}
        metadata={METADATA}
      />
    );
    expect(screen.queryByTestId('ruler-story-placeholder')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Phoenicia' })).toBeInTheDocument();
  });

  it('shows a ruler without metadata at once, without the placeholder', () => {
    render(
      <ProvinceDrawerContent
        provinceId="Italia"
        provinceData={ruledBy('XYZ')}
        metadata={METADATA}
      />
    );
    expect(screen.queryByTestId('ruler-story-placeholder')).not.toBeInTheDocument();
    expect(screen.queryByTestId('ruler-story')).not.toBeInTheDocument();
    expect(screen.getByTestId('entity-row')).toBeInTheDocument();
    expect(screen.getByTestId('mock-article-iframe')).toBeInTheDocument();
  });
});
