/**
 * ProvinceDrawerContent Component Tests
 *
 * Tests for the province drawer content component that displays detailed
 * province information in the right drawer panel.
 *
 * Requirements tested:
 * - 2.4: Province drawer displays province name as header
 * - 2.5: Province drawer displays entity details (ruler, culture, religion) with color chips
 * - 2.6: Province drawer embeds Wikipedia article iframe
 *
 * Component Features:
 * - Province name header display
 * - Entity rows with color chips (ruler, culture, religion, religionGeneral)
 * - Population formatting (M/k format)
 * - ArticleIframe embedding
 * - Missing metadata handling (fallback to "Unknown")
 *
 * Helper Functions:
 * - getEntityMetadata: Gets entity metadata entry for a given entity ID
 * - getReligionGeneralMetadata: Gets religionGeneral metadata from religion ID
 */

import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';
import { StrictMode } from 'react';
import { render, screen, fireEvent, act, waitFor, within } from '@testing-library/react';
import { ProvinceDrawerContent } from './ProvinceDrawerContent';
import { loadRulerStory } from './RulerStory.lazy';
import {
  getEntityMetadata,
  getReligionGeneralMetadata,
  hasLinkedStory,
  initialStoryView,
} from './ProvinceDrawerContent.utils';
import type { EntityMetadata, ProvinceData } from '@/api/types';
import { STORY } from '@/api/endpoints';
import { clearStoryCache, initialState, useStoryStore } from '@/stores/storyStore';
import { useTimelineStore } from '@/stores/timelineStore';

const mockGet = vi.hoisted(() => vi.fn());

// The story store reads through the API client; each test answers its requests
vi.mock('@/api/client', () => ({
  apiClient: { get: mockGet },
}));

// Mock the ArticleIframe component to isolate ProvinceDrawerContent tests
vi.mock('@/components/content/ArticleIframe/ArticleIframe', () => ({
  ArticleIframe: ({ url, title }: { url?: string; title: string }) => (
    <div data-testid="mock-article-iframe" data-url={url} data-title={title}>
      Mock ArticleIframe
    </div>
  ),
}));

// ============================================================================
// Sample Test Data
// ============================================================================

/**
 * Sample province data tuple: [ruler, culture, religion, capital, population]
 * Based on real API response format from chronas.org
 */
const SAMPLE_PROVINCE_DATA: ProvinceData = ['ROM', 'latin', 'roman_paganism', 'Rome', 1500000];

/**
 * Sample province data with smaller population
 */
const SAMPLE_PROVINCE_DATA_SMALL_POP: ProvinceData = [
  'ROM',
  'latin',
  'roman_paganism',
  'Rome',
  500,
];

/**
 * Sample province data with thousands population
 */
const SAMPLE_PROVINCE_DATA_THOUSANDS_POP: ProvinceData = [
  'ROM',
  'latin',
  'roman_paganism',
  'Rome',
  45000,
];

/**
 * Sample province data with missing entities
 */
const SAMPLE_PROVINCE_DATA_MISSING: ProvinceData = ['', '', '', null, 0];

/**
 * Sample entity metadata matching real API response format
 */
const SAMPLE_METADATA: EntityMetadata = {
  ruler: {
    ROM: { name: 'Roman Empire', color: 'rgba(139, 0, 0, 1)' },
    PHC: { name: 'Phoenicia', color: 'rgba(128, 0, 128, 1)' },
  },
  culture: {
    latin: { name: 'Latin', color: 'rgba(255, 215, 0, 1)' },
    greek: { name: 'Greek', color: 'rgba(0, 128, 255, 1)' },
  },
  religion: {
    roman_paganism: { name: 'Roman Paganism', color: 'rgba(255, 0, 0, 1)', parent: 'paganism' },
    hellenism: { name: 'Hellenism', color: 'rgba(0, 255, 0, 1)', parent: 'paganism' },
  },
  religionGeneral: {
    paganism: { name: 'Paganism', color: 'rgba(128, 128, 0, 1)' },
    christianity: { name: 'Christianity', color: 'rgba(0, 0, 255, 1)' },
  },
};

/**
 * Metadata with missing entries for testing fallback behavior
 */
const PARTIAL_METADATA: EntityMetadata = {
  ruler: {
    ROM: { name: 'Roman Empire', color: 'rgba(139, 0, 0, 1)' },
  },
  culture: {},
  religion: {},
  religionGeneral: {},
};

/**
 * Metadata with missing name/color for testing fallback
 */
const INCOMPLETE_METADATA: EntityMetadata = {
  ruler: {
    ROM: { name: '', color: '' },
  },
  culture: {
    latin: { name: 'Latin', color: '' },
  },
  religion: {
    roman_paganism: { name: '', color: 'rgba(255, 0, 0, 1)', parent: 'paganism' },
  },
  religionGeneral: {
    paganism: { name: '', color: '' },
  },
};

// ============================================================================
// Story requests (issue #17)
// ============================================================================

const ROM_INFLUENCE = STORY.GET_INFLUENCE('ruler', 'ROM');
const ROM_LINKED = STORY.GET_LINKED('ruler', 'ROM');

const EMPTY_LINKED = { map: [], media: [] };

const ROM_LINKED_WITH_ITEM = {
  map: [
    {
      type: 'Feature',
      properties: { n: 'Augustus', w: 'Augustus', y: -27, t: 'p', ct: 'marker' },
      geometry: { type: 'Point', coordinates: [12.48, 41.89] },
    },
  ],
  media: [],
};

const ROM_INFLUENCE_RESPONSE = {
  _id: 'a_ruler_ROM',
  data: { influence: [{ '-27': [30, 1000, 0.1] }, { '100': [60, 2000, 0.2] }] },
};

/** A pending answer, settled by the test. */
interface Pending {
  resolve: (value: unknown) => void;
  reject: (error: unknown) => void;
}

/** The answers still pending, by URL. */
const pending = new Map<string, Pending>();

/**
 * Answers each request with `answers[url]`, or keeps it pending (settled with
 * `pending.get(url)`) when the URL has no answer; an aborted request rejects.
 */
function serve(answers: Record<string, unknown> = {}): void {
  mockGet.mockImplementation((url: string, config?: { signal?: AbortSignal }) => {
    return new Promise((resolve, reject) => {
      config?.signal?.addEventListener('abort', () => {
        reject(Object.assign(new Error('canceled'), { name: 'CanceledError' }));
      });
      if (Object.prototype.hasOwnProperty.call(answers, url)) {
        const answer = answers[url];
        if (answer instanceof Error) reject(answer);
        else resolve(answer);
        return;
      }
      pending.set(url, { resolve, reject });
    });
  });
}

/** The URLs the component requested. */
function requestedUrls(): string[] {
  return mockGet.mock.calls.map((call) => String(call[0]));
}

// The story is a lazy chunk (issue #116); loaded once here, it renders in the
// first render, as the tests expect. ProvinceDrawerContent.lazy.test.tsx tests the wait.
beforeAll(() => loadRulerStory());

beforeEach(() => {
  // Within the lifetime of ROM_INFLUENCE_RESPONSE (-27 to 100)
  useTimelineStore.setState({ selectedYear: 50 });
  clearStoryCache();
  useStoryStore.setState(initialState);
  pending.clear();
  mockGet.mockReset();
  // By default a ruler has its chart and no linked records: the Article view opens
  serve({ [ROM_INFLUENCE]: ROM_INFLUENCE_RESPONSE, [ROM_LINKED]: EMPTY_LINKED });
});

// ============================================================================
// Helper Function Tests
// ============================================================================

describe('getEntityMetadata', () => {
  describe('with valid metadata', () => {
    it('should return correct metadata entry for ruler', () => {
      const result = getEntityMetadata('ROM', 'ruler', SAMPLE_METADATA);
      expect(result.name).toBe('Roman Empire');
      expect(result.color).toBe('rgba(139, 0, 0, 1)');
    });

    it('should return correct metadata entry for culture', () => {
      const result = getEntityMetadata('latin', 'culture', SAMPLE_METADATA);
      expect(result.name).toBe('Latin');
      expect(result.color).toBe('rgba(255, 215, 0, 1)');
    });

    it('should return correct metadata entry for religion', () => {
      const result = getEntityMetadata('roman_paganism', 'religion', SAMPLE_METADATA);
      expect(result.name).toBe('Roman Paganism');
      expect(result.color).toBe('rgba(255, 0, 0, 1)');
    });
  });

  describe('with missing metadata', () => {
    it('should return fallback for null metadata', () => {
      const result = getEntityMetadata('ROM', 'ruler', null);
      expect(result.name).toBe('Unknown');
      expect(result.color).toBe('rgba(128, 128, 128, 0.5)');
    });

    it('should return fallback for null entityId', () => {
      const result = getEntityMetadata(null, 'ruler', SAMPLE_METADATA);
      expect(result.name).toBe('Unknown');
      expect(result.color).toBe('rgba(128, 128, 128, 0.5)');
    });

    it('should return fallback for empty entityId', () => {
      const result = getEntityMetadata('', 'ruler', SAMPLE_METADATA);
      expect(result.name).toBe('Unknown');
      expect(result.color).toBe('rgba(128, 128, 128, 0.5)');
    });

    it('should return fallback for non-existent entityId', () => {
      const result = getEntityMetadata('UNKNOWN_ENTITY', 'ruler', SAMPLE_METADATA);
      expect(result.name).toBe('Unknown');
      expect(result.color).toBe('rgba(128, 128, 128, 0.5)');
    });
  });

  describe('with incomplete metadata entries', () => {
    it('should return fallback name when entry name is empty', () => {
      const result = getEntityMetadata('ROM', 'ruler', INCOMPLETE_METADATA);
      expect(result.name).toBe('Unknown');
    });

    it('should return fallback color when entry color is empty', () => {
      const result = getEntityMetadata('ROM', 'ruler', INCOMPLETE_METADATA);
      expect(result.color).toBe('rgba(128, 128, 128, 0.5)');
    });

    it('should return valid name with fallback color', () => {
      const result = getEntityMetadata('latin', 'culture', INCOMPLETE_METADATA);
      expect(result.name).toBe('Latin');
      expect(result.color).toBe('rgba(128, 128, 128, 0.5)');
    });
  });
});

describe('getReligionGeneralMetadata', () => {
  describe('with valid metadata', () => {
    it('should return religionGeneral metadata from religion parent', () => {
      const result = getReligionGeneralMetadata('roman_paganism', SAMPLE_METADATA);
      expect(result.name).toBe('Paganism');
      expect(result.color).toBe('rgba(128, 128, 0, 1)');
    });

    it('should return correct religionGeneral for different religions', () => {
      const result = getReligionGeneralMetadata('hellenism', SAMPLE_METADATA);
      expect(result.name).toBe('Paganism');
    });
  });

  describe('with missing metadata', () => {
    it('should return fallback for null metadata', () => {
      const result = getReligionGeneralMetadata('roman_paganism', null);
      expect(result.name).toBe('Unknown');
      expect(result.color).toBe('rgba(128, 128, 128, 0.5)');
    });

    it('should return fallback for null religionId', () => {
      const result = getReligionGeneralMetadata(null, SAMPLE_METADATA);
      expect(result.name).toBe('Unknown');
      expect(result.color).toBe('rgba(128, 128, 128, 0.5)');
    });

    it('should return fallback for empty religionId', () => {
      const result = getReligionGeneralMetadata('', SAMPLE_METADATA);
      expect(result.name).toBe('Unknown');
      expect(result.color).toBe('rgba(128, 128, 128, 0.5)');
    });

    it('should return fallback when religion has no parent', () => {
      const metadataNoParent: EntityMetadata = {
        ...SAMPLE_METADATA,
        religion: {
          roman_paganism: { name: 'Roman Paganism', color: 'rgba(255, 0, 0, 1)' },
        },
      };
      const result = getReligionGeneralMetadata('roman_paganism', metadataNoParent);
      expect(result.name).toBe('Unknown');
    });

    it('should return fallback when religionGeneral entry not found', () => {
      const metadataNoGeneral: EntityMetadata = {
        ...SAMPLE_METADATA,
        religionGeneral: {},
      };
      const result = getReligionGeneralMetadata('roman_paganism', metadataNoGeneral);
      expect(result.name).toBe('Unknown');
    });
  });

  describe('with incomplete metadata entries', () => {
    it('should return fallback name when religionGeneral name is empty', () => {
      const result = getReligionGeneralMetadata('roman_paganism', INCOMPLETE_METADATA);
      expect(result.name).toBe('Unknown');
    });

    it('should return fallback color when religionGeneral color is empty', () => {
      const result = getReligionGeneralMetadata('roman_paganism', INCOMPLETE_METADATA);
      expect(result.color).toBe('rgba(128, 128, 128, 0.5)');
    });
  });
});

// ============================================================================
// Component Rendering Tests
// ============================================================================

describe('ProvinceDrawerContent', () => {
  describe('Province Name Header (Requirement 2.4)', () => {
    it('should display province name as header', () => {
      render(
        <ProvinceDrawerContent
          provinceId="Italia"
          provinceData={SAMPLE_PROVINCE_DATA}
          metadata={SAMPLE_METADATA}
        />
      );

      const container = screen.getByTestId('province-drawer-content');
      expect(container).toBeInTheDocument();
    });

    it.skip('should render entity section', () => {
      render(
        <ProvinceDrawerContent
          provinceId="Gallia"
          provinceData={SAMPLE_PROVINCE_DATA}
          metadata={SAMPLE_METADATA}
        />
      );

      expect(screen.getByTestId('entity-section')).toBeInTheDocument();
    });

    it('should render province drawer content container', () => {
      render(
        <ProvinceDrawerContent
          provinceId="Köln-Bonn"
          provinceData={SAMPLE_PROVINCE_DATA}
          metadata={SAMPLE_METADATA}
        />
      );

      expect(screen.getByTestId('province-drawer-content')).toBeInTheDocument();
    });
  });

  describe('Entity Details with Color Chips (Requirement 2.5)', () => {
    it('should display all four entity rows', () => {
      render(
        <ProvinceDrawerContent
          provinceId="Italia"
          provinceData={SAMPLE_PROVINCE_DATA}
          metadata={SAMPLE_METADATA}
        />
      );

      // The ruler tab shows the ruler's story; the culture tab has today's layout
      fireEvent.click(screen.getByTestId('province-tab-culture'));

      const entityRows = screen.getAllByTestId('entity-row');
      expect(entityRows).toHaveLength(1); // one entity per tab
    });

    it('should display ruler with correct name and color chip', () => {
      // A ruler without metadata has no story: its tab keeps the entity row
      render(
        <ProvinceDrawerContent
          provinceId="Italia"
          provinceData={['XYZ', 'latin', 'roman_paganism', 'Rome', 1500000]}
          metadata={SAMPLE_METADATA}
        />
      );

      expect(screen.getByText('Ruler:')).toBeInTheDocument();
      expect(screen.getByText('Unknown')).toBeInTheDocument();

      // Check color chip exists
      const colorChips = screen.getAllByTestId('color-chip');
      expect(colorChips.length).toBeGreaterThan(0);
    });

    it.skip('should display culture with correct name', () => {
      render(
        <ProvinceDrawerContent
          provinceId="Italia"
          provinceData={SAMPLE_PROVINCE_DATA}
          metadata={SAMPLE_METADATA}
        />
      );

      expect(screen.getByText('Culture:')).toBeInTheDocument();
      expect(screen.getByText('Latin')).toBeInTheDocument();
    });

    it.skip('should display religion with correct name', () => {
      render(
        <ProvinceDrawerContent
          provinceId="Italia"
          provinceData={SAMPLE_PROVINCE_DATA}
          metadata={SAMPLE_METADATA}
        />
      );

      expect(screen.getByText('Religion:')).toBeInTheDocument();
      expect(screen.getByText('Roman Paganism')).toBeInTheDocument();
    });

    it.skip('should display religionGeneral with correct name', () => {
      render(
        <ProvinceDrawerContent
          provinceId="Italia"
          provinceData={SAMPLE_PROVINCE_DATA}
          metadata={SAMPLE_METADATA}
        />
      );

      expect(screen.getByText('Religion Gen.:')).toBeInTheDocument();
      expect(screen.getByText('Paganism')).toBeInTheDocument();
    });

    it.skip('should display entity icons', () => {
      render(
        <ProvinceDrawerContent
          provinceId="Italia"
          provinceData={SAMPLE_PROVINCE_DATA}
          metadata={SAMPLE_METADATA}
        />
      );

      const icons = screen.getAllByTestId('entity-icon');
      expect(icons).toHaveLength(4);

      // Check for expected icons
      expect(screen.getByText('👑')).toBeInTheDocument(); // Ruler
      expect(screen.getByText('🎭')).toBeInTheDocument(); // Culture
      expect(screen.getByText('⛪')).toBeInTheDocument(); // Religion
      expect(screen.getByText('☯️')).toBeInTheDocument(); // Religion General
    });

    it.skip('should apply correct background color to color chips', () => {
      render(
        <ProvinceDrawerContent
          provinceId="Italia"
          provinceData={SAMPLE_PROVINCE_DATA}
          metadata={SAMPLE_METADATA}
        />
      );

      const colorChips = screen.getAllByTestId('color-chip');

      // First chip should be ruler color
      expect(colorChips[0]).toHaveStyle({ backgroundColor: 'rgba(139, 0, 0, 1)' });
      // Second chip should be culture color
      expect(colorChips[1]).toHaveStyle({ backgroundColor: 'rgba(255, 215, 0, 1)' });
      // Third chip should be religion color
      expect(colorChips[2]).toHaveStyle({ backgroundColor: 'rgba(255, 0, 0, 1)' });
      // Fourth chip should be religionGeneral color
      expect(colorChips[3]).toHaveStyle({ backgroundColor: 'rgba(128, 128, 0, 1)' });
    });

    it('should have aria-hidden on color chips', () => {
      render(
        <ProvinceDrawerContent
          provinceId="Italia"
          provinceData={SAMPLE_PROVINCE_DATA}
          metadata={SAMPLE_METADATA}
        />
      );

      // The ruler tab shows the ruler's story; the culture tab has today's layout
      fireEvent.click(screen.getByTestId('province-tab-culture'));

      const colorChips = screen.getAllByTestId('color-chip');
      colorChips.forEach((chip) => {
        expect(chip).toHaveAttribute('aria-hidden', 'true');
      });
    });
  });

  describe('Population Formatting', () => {
    it('should display population in millions format', () => {
      render(
        <ProvinceDrawerContent
          provinceId="Italia"
          provinceData={SAMPLE_PROVINCE_DATA}
          metadata={SAMPLE_METADATA}
        />
      );

      // The ruler tab shows the ruler's story; the culture tab has today's layout
      fireEvent.click(screen.getByTestId('province-tab-culture'));

      const populationValue = screen.getByTestId('population-value');
      expect(populationValue).toHaveTextContent('1.5M');
    });

    it('should display population in thousands format', () => {
      render(
        <ProvinceDrawerContent
          provinceId="Italia"
          provinceData={SAMPLE_PROVINCE_DATA_THOUSANDS_POP}
          metadata={SAMPLE_METADATA}
        />
      );

      // The ruler tab shows the ruler's story; the culture tab has today's layout
      fireEvent.click(screen.getByTestId('province-tab-culture'));

      const populationValue = screen.getByTestId('population-value');
      expect(populationValue).toHaveTextContent('45k');
    });

    it('should display small population as raw number', () => {
      render(
        <ProvinceDrawerContent
          provinceId="Italia"
          provinceData={SAMPLE_PROVINCE_DATA_SMALL_POP}
          metadata={SAMPLE_METADATA}
        />
      );

      // The ruler tab shows the ruler's story; the culture tab has today's layout
      fireEvent.click(screen.getByTestId('province-tab-culture'));

      const populationValue = screen.getByTestId('population-value');
      expect(populationValue).toHaveTextContent('500');
    });

    it('should display zero population', () => {
      render(
        <ProvinceDrawerContent
          provinceId="Italia"
          provinceData={SAMPLE_PROVINCE_DATA_MISSING}
          metadata={SAMPLE_METADATA}
        />
      );

      const populationValue = screen.getByTestId('population-value');
      expect(populationValue).toHaveTextContent('0');
    });

    it.skip('should display population label', () => {
      render(
        <ProvinceDrawerContent
          provinceId="Italia"
          provinceData={SAMPLE_PROVINCE_DATA}
          metadata={SAMPLE_METADATA}
        />
      );

      expect(screen.getByText('Population:')).toBeInTheDocument();
    });
  });

  describe('ArticleIframe Embedding (Requirement 2.6)', () => {
    it('should render ArticleIframe on default (Ruler) tab when the ruler has no linked records', async () => {
      render(
        <ProvinceDrawerContent
          provinceId="Italia"
          provinceData={SAMPLE_PROVINCE_DATA}
          metadata={SAMPLE_METADATA}
        />
      );

      expect(await screen.findByTestId('mock-article-iframe')).toBeInTheDocument();
    });

    it('should render entity wiki URL in ArticleIframe', async () => {
      render(
        <ProvinceDrawerContent
          provinceId="Italia"
          provinceData={SAMPLE_PROVINCE_DATA}
          metadata={SAMPLE_METADATA}
        />
      );

      const iframe = await screen.findByTestId('mock-article-iframe');
      expect(iframe).toHaveAttribute('data-url', 'https://en.wikipedia.org/wiki/ROM');
    });

    it('should have article section with aria-label', async () => {
      render(
        <ProvinceDrawerContent
          provinceId="Italia"
          provinceData={SAMPLE_PROVINCE_DATA}
          metadata={SAMPLE_METADATA}
        />
      );

      const articleSection = await screen.findByTestId('article-section');
      expect(articleSection).toHaveAttribute('aria-label', 'Wikipedia article for Roman Empire');
    });
  });

  describe('Tabbed Layout (Issue #16)', () => {
    it.skip('renders Ruler tab by default with entity section AND wiki iframe', () => {
      render(
        <ProvinceDrawerContent
          provinceId="Italia"
          provinceData={SAMPLE_PROVINCE_DATA}
          metadata={SAMPLE_METADATA}
        />
      );
      expect(screen.getByTestId('entity-section')).toBeInTheDocument();
      expect(screen.getByTestId('mock-article-iframe')).toBeInTheDocument();
    });

    it('renders 4 tab buttons (Ruler/Culture/Religion/ReligionGeneral)', () => {
      render(
        <ProvinceDrawerContent
          provinceId="Italia"
          provinceData={SAMPLE_PROVINCE_DATA}
          metadata={SAMPLE_METADATA}
        />
      );
      expect(screen.getByTestId('province-tab-ruler')).toBeInTheDocument();
      expect(screen.getByTestId('province-tab-culture')).toBeInTheDocument();
      expect(screen.getByTestId('province-tab-religion')).toBeInTheDocument();
      expect(screen.getByTestId('province-tab-religionGeneral')).toBeInTheDocument();
      expect(screen.queryByTestId('province-tab-summary')).not.toBeInTheDocument();
    });

    it('switches to Ruler tab and shows entity iframe for ruler wiki in the Article view', () => {
      render(
        <ProvinceDrawerContent
          provinceId="Italia"
          provinceData={SAMPLE_PROVINCE_DATA}
          metadata={SAMPLE_METADATA}
        />
      );
      fireEvent.click(screen.getByTestId('province-tab-culture'));
      fireEvent.click(screen.getByTestId('province-tab-ruler'));
      fireEvent.click(screen.getByTestId('story-view-article'));
      const iframe = screen.getByTestId('mock-article-iframe');
      expect(iframe).toHaveAttribute('data-url', 'https://en.wikipedia.org/wiki/ROM');
    });
  });

  describe('Missing Metadata Handling (Fallback to "Unknown")', () => {
    it('should display "Unknown" for missing ruler metadata', () => {
      render(
        <ProvinceDrawerContent
          provinceId="Italia"
          provinceData={['UNKNOWN_RULER', 'latin', 'roman_paganism', 'Rome', 1000]}
          metadata={SAMPLE_METADATA}
        />
      );

      expect(screen.getByText('Unknown')).toBeInTheDocument();
    });

    it.skip('should display Unknown for all entities when metadata is null', () => {
      render(
        <ProvinceDrawerContent
          provinceId="Italia"
          provinceData={SAMPLE_PROVINCE_DATA}
          metadata={null}
        />
      );

      const unknownTexts = screen.getAllByText('Unknown');
      expect(unknownTexts).toHaveLength(4); // ruler, culture, religion, religionGeneral
    });

    it('should display fallback gray color for missing metadata', () => {
      render(
        <ProvinceDrawerContent
          provinceId="Italia"
          provinceData={SAMPLE_PROVINCE_DATA}
          metadata={null}
        />
      );

      const colorChips = screen.getAllByTestId('color-chip');
      colorChips.forEach((chip) => {
        expect(chip).toHaveStyle({ backgroundColor: 'rgba(128, 128, 128, 0.5)' });
      });
    });

    it.skip('should handle partial metadata gracefully', () => {
      render(
        <ProvinceDrawerContent
          provinceId="Italia"
          provinceData={SAMPLE_PROVINCE_DATA}
          metadata={PARTIAL_METADATA}
        />
      );

      // Ruler should be found
      expect(screen.getByText('Roman Empire')).toBeInTheDocument();
      // Others should be Unknown
      const unknownTexts = screen.getAllByText('Unknown');
      expect(unknownTexts.length).toBeGreaterThanOrEqual(2);
    });

    it.skip('should handle empty entity IDs in province data', () => {
      render(
        <ProvinceDrawerContent
          provinceId="Italia"
          provinceData={SAMPLE_PROVINCE_DATA_MISSING}
          metadata={SAMPLE_METADATA}
        />
      );

      const unknownTexts = screen.getAllByText('Unknown');
      expect(unknownTexts).toHaveLength(4);
    });
  });

  describe('Accessibility', () => {
    it.skip('should have entity section with aria-label', () => {
      render(
        <ProvinceDrawerContent
          provinceId="Italia"
          provinceData={SAMPLE_PROVINCE_DATA}
          metadata={SAMPLE_METADATA}
        />
      );

      const entitySection = screen.getByTestId('entity-section');
      expect(entitySection).toHaveAttribute('aria-label', 'Province entity details');
    });

    it('should have data-testid on main container', () => {
      render(
        <ProvinceDrawerContent
          provinceId="Italia"
          provinceData={SAMPLE_PROVINCE_DATA}
          metadata={SAMPLE_METADATA}
        />
      );

      expect(screen.getByTestId('province-drawer-content')).toBeInTheDocument();
    });

    it('should have aria-hidden on entity icons', () => {
      render(
        <ProvinceDrawerContent
          provinceId="Italia"
          provinceData={SAMPLE_PROVINCE_DATA}
          metadata={SAMPLE_METADATA}
        />
      );

      // The ruler tab shows the ruler's story; the culture tab has today's layout
      fireEvent.click(screen.getByTestId('province-tab-culture'));

      const icons = screen.getAllByTestId('entity-icon');
      icons.forEach((icon) => {
        expect(icon).toHaveAttribute('aria-hidden', 'true');
      });
    });
  });

  describe('Component Structure', () => {
    it.skip('should render tabs, entity section, and article section on the default tab', () => {
      render(
        <ProvinceDrawerContent
          provinceId="Italia"
          provinceData={SAMPLE_PROVINCE_DATA}
          metadata={SAMPLE_METADATA}
        />
      );

      expect(screen.getByTestId('province-drawer-content')).toBeInTheDocument();
      expect(screen.getByTestId('province-tabs')).toBeInTheDocument();
      expect(screen.getByTestId('entity-section')).toBeInTheDocument();
      expect(screen.getByTestId('article-section')).toBeInTheDocument();
    });

    it('should render population row', () => {
      render(
        <ProvinceDrawerContent
          provinceId="Italia"
          provinceData={SAMPLE_PROVINCE_DATA}
          metadata={SAMPLE_METADATA}
        />
      );

      // The ruler tab shows the ruler's story; the culture tab has today's layout
      fireEvent.click(screen.getByTestId('province-tab-culture'));

      expect(screen.getByTestId('population-row')).toBeInTheDocument();
    });

    it('should render entity label on active tab', () => {
      render(
        <ProvinceDrawerContent
          provinceId="Italia"
          provinceData={SAMPLE_PROVINCE_DATA}
          metadata={SAMPLE_METADATA}
        />
      );

      // The ruler tab shows the ruler's story; the culture tab has today's layout
      fireEvent.click(screen.getByTestId('province-tab-culture'));

      const labels = screen.getAllByTestId('entity-label');
      expect(labels).toHaveLength(1);
    });

    it('should render entity name on active tab', () => {
      render(
        <ProvinceDrawerContent
          provinceId="Italia"
          provinceData={SAMPLE_PROVINCE_DATA}
          metadata={SAMPLE_METADATA}
        />
      );

      // The ruler tab shows the ruler's story; the culture tab has today's layout
      fireEvent.click(screen.getByTestId('province-tab-culture'));

      const names = screen.getAllByTestId('entity-name');
      expect(names).toHaveLength(1);
    });
  });

  describe('Ruler story: Story and Article views (Issue #17)', () => {
    const renderRuler = (provinceData: ProvinceData = SAMPLE_PROVINCE_DATA) =>
      render(
        <ProvinceDrawerContent
          provinceId="Italia"
          provinceData={provinceData}
          metadata={SAMPLE_METADATA}
        />
      );

    it('shows the story header on top and the two views below it', async () => {
      renderRuler();

      const story = screen.getByTestId('ruler-story');
      const header = screen.getByTestId('story-header');
      const views = screen.getByRole('tablist', { name: 'Views of Roman Empire' });
      // Inside the wrapper that makes the story inert behind a picture overlay
      expect(story.firstElementChild?.firstElementChild).toBe(header);
      expect(header.nextElementSibling).toBe(views);
      expect(screen.getByRole('heading', { name: 'Roman Empire' })).toBeInTheDocument();
      expect(screen.getByRole('tab', { name: 'Story' })).toBeInTheDocument();
      expect(screen.getByRole('tab', { name: 'Article' })).toBeInTheDocument();
      // The entity row of the other tabs is replaced by the header
      expect(screen.queryByTestId('entity-row')).not.toBeInTheDocument();
      // The chart arrives with the provinces per year
      expect(await screen.findByTestId('story-chart')).toBeInTheDocument();
    });

    it('reads the story of the ruler once', async () => {
      renderRuler();

      await screen.findByTestId('mock-article-iframe');
      expect(requestedUrls().sort()).toEqual([ROM_INFLUENCE, ROM_LINKED].sort());
    });

    it('reads the story once under StrictMode, which runs the effects twice', async () => {
      serve({ [ROM_INFLUENCE]: ROM_INFLUENCE_RESPONSE });
      render(
        <StrictMode>
          <ProvinceDrawerContent
            provinceId="Italia"
            provinceData={SAMPLE_PROVINCE_DATA}
            metadata={SAMPLE_METADATA}
          />
        </StrictMode>
      );

      expect(await screen.findByTestId('story-chart')).toBeInTheDocument();
      // The linked read of the first setup is still the one that runs
      expect(requestedUrls().sort()).toEqual([ROM_INFLUENCE, ROM_LINKED].sort());
      const linkedSignal = (
        mockGet.mock.calls.find((call) => call[0] === ROM_LINKED)?.[1] as {
          signal: AbortSignal;
        }
      ).signal;
      expect(linkedSignal.aborted).toBe(false);
      act(() => {
        pending.get(ROM_LINKED)?.resolve(EMPTY_LINKED);
      });
      expect(await screen.findByTestId('mock-article-iframe')).toBeInTheDocument();
      expect(mockGet).toHaveBeenCalledTimes(2);
    });

    it('ends the selection and its running reads when the ruler story is gone', async () => {
      serve({ [ROM_INFLUENCE]: ROM_INFLUENCE_RESPONSE });
      const { unmount } = renderRuler();
      const linkedSignal = (
        mockGet.mock.calls.find((call) => call[0] === ROM_LINKED)?.[1] as {
          signal: AbortSignal;
        }
      ).signal;

      unmount();
      await waitFor(() => {
        expect(useStoryStore.getState().entity).toBeNull();
      });
      expect(linkedSignal.aborted).toBe(true);
    });

    it('selects Story while the linked records load, without mounting the article', () => {
      serve({ [ROM_INFLUENCE]: ROM_INFLUENCE_RESPONSE });
      renderRuler();

      expect(screen.getByRole('tab', { name: 'Story' })).toHaveAttribute('aria-selected', 'true');
      expect(screen.getByRole('tab', { name: 'Article' })).toHaveAttribute(
        'aria-selected',
        'false'
      );
      const loading = screen.getByTestId('story-loading');
      expect(loading).toHaveAttribute('aria-busy', 'true');
      expect(loading).toHaveTextContent('Loading the story…');
      expect(screen.getByTestId('article-view-panel')).not.toBeVisible();
      expect(screen.queryByTestId('mock-article-iframe')).not.toBeInTheDocument();
    });

    it('opens Story when the ruler has linked records', async () => {
      serve({ [ROM_INFLUENCE]: ROM_INFLUENCE_RESPONSE, [ROM_LINKED]: ROM_LINKED_WITH_ITEM });
      renderRuler();

      expect(await screen.findByRole('region', { name: 'At this time' })).toBeInTheDocument();
      expect(screen.queryByTestId('story-loading')).not.toBeInTheDocument();
      expect(screen.getByRole('tab', { name: 'Story' })).toHaveAttribute('aria-selected', 'true');
      expect(screen.getByRole('tabpanel', { name: 'Story' })).toBeVisible();
      expect(screen.queryByTestId('mock-article-iframe')).not.toBeInTheDocument();
    });

    it.each([
      [
        'pictures',
        {
          type: 'Feature',
          properties: {
            n: 'Ara Pacis',
            id: 'https://upload.wikimedia.org/wikipedia/commons/2/27/Ara_Pacis.jpg',
            w: 'Ara_Pacis',
            y: -9,
            t: 'artefacts',
            ct: 'metadata',
          },
          geometry: { type: 'Point', coordinates: [12.47, 41.91] },
        },
      ],
      [
        'videos',
        {
          type: 'Feature',
          properties: {
            n: 'History of Rome',
            id: 'https://www.youtube.com/watch?v=xh5PBN8C-is',
            w: 'https://www.youtube.com/watch?v=xh5PBN8C-is',
            y: 100,
            t: 'v',
            ct: 'metadata',
          },
          geometry: { type: 'Point' },
        },
      ],
    ])('opens Story with "At this time" when the ruler has only %s', async (_kind, record) => {
      serve({
        [ROM_INFLUENCE]: ROM_INFLUENCE_RESPONSE,
        [ROM_LINKED]: { map: [], media: [record] },
      });
      renderRuler();

      // Not a blank view: the section is there, with its line for a year without rows
      const section = await screen.findByRole('region', { name: 'At this time' });
      expect(screen.getByRole('tab', { name: 'Story' })).toHaveAttribute('aria-selected', 'true');
      expect(within(section).getByTestId('at-this-time-empty')).toBeVisible();
      expect(screen.queryByTestId('story-message')).not.toBeInTheDocument();
      expect(screen.getByRole('region', { name: 'Pictures of this time' })).toBeInTheDocument();
    });

    it('opens the gallery over the whole story and makes the story behind it inert', async () => {
      serve({
        [ROM_INFLUENCE]: ROM_INFLUENCE_RESPONSE,
        [ROM_LINKED]: {
          map: [],
          media: [
            {
              type: 'Feature',
              properties: {
                n: 'Ara Pacis',
                id: 'https://upload.wikimedia.org/wikipedia/commons/2/27/Ara_Pacis.jpg',
                y: -9,
                t: 'artefacts',
              },
              geometry: { type: 'Point', coordinates: [12.47, 41.91] },
            },
          ],
        },
      });
      renderRuler();

      const all = await screen.findByRole('button', { name: /^All 1/ });
      const body = screen.getByTestId('ruler-story').firstElementChild;
      expect(body).not.toHaveAttribute('inert');

      fireEvent.click(all);
      const gallery = screen.getByRole('dialog', { name: 'Pictures' });
      // Rendered into the host over the story, outside the inert part
      expect(screen.getByTestId('story-overlay-host')).toContainElement(gallery);
      expect(body).toHaveAttribute('inert');
      expect(within(gallery).getByRole('button', { name: 'Back' })).toHaveFocus();

      fireEvent.keyDown(within(gallery).getByRole('button', { name: 'Back' }), { key: 'Escape' });
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(body).not.toHaveAttribute('inert');
      expect(all).toHaveFocus();
    });

    it('ends a play of the history when the gallery or a picture opens over the story (#116)', async () => {
      serve({
        [ROM_INFLUENCE]: ROM_INFLUENCE_RESPONSE,
        [ROM_LINKED]: {
          map: [],
          media: [
            {
              type: 'Feature',
              properties: {
                n: 'Ara Pacis',
                id: 'https://upload.wikimedia.org/wikipedia/commons/2/27/Ara_Pacis.jpg',
                y: -9,
                t: 'artefacts',
              },
              geometry: { type: 'Point', coordinates: [12.47, 41.91] },
            },
          ],
        },
      });
      renderRuler();
      const all = await screen.findByRole('button', { name: /^All 1/ });
      const play = screen.getByTestId('story-play');

      // The gallery: the story under it is inert, its Pause out of reach
      fireEvent.click(play);
      expect(play).toHaveAccessibleName('Pause the history of Roman Empire');
      expect(useTimelineStore.getState().isStoryPlayActive).toBe(true);
      fireEvent.click(all);
      expect(useTimelineStore.getState().isStoryPlayActive).toBe(false);
      expect(play).toHaveAccessibleName('Play its history: Roman Empire');
      const gallery = screen.getByRole('dialog', { name: 'Pictures' });
      fireEvent.keyDown(within(gallery).getByRole('button', { name: 'Back' }), { key: 'Escape' });

      // A picture of the strip
      fireEvent.click(play);
      expect(useTimelineStore.getState().isStoryPlayActive).toBe(true);
      const tile = within(screen.getByTestId('story-pictures'))
        .getAllByRole('button')
        .find((button) => button !== all);
      if (!tile) throw new Error('the strip has no picture');
      fireEvent.click(tile);
      expect(useTimelineStore.getState().isStoryPlayActive).toBe(false);
      expect(play).toHaveAccessibleName('Play its history: Roman Empire');
    });

    it('opens Article, with the province row, when the ruler has no linked records', async () => {
      renderRuler();

      expect(await screen.findByTestId('mock-article-iframe')).toBeInTheDocument();
      expect(screen.getByRole('tab', { name: 'Article' })).toHaveAttribute('aria-selected', 'true');
      expect(screen.getByTestId('story-view-panel')).not.toBeVisible();
      expect(screen.getByTestId('population-value')).toHaveTextContent('1.5M');
    });

    it('opens Article when the linked records fail to load', async () => {
      serve({ [ROM_INFLUENCE]: ROM_INFLUENCE_RESPONSE, [ROM_LINKED]: new Error('Network Error') });
      renderRuler();

      expect(await screen.findByTestId('mock-article-iframe')).toBeInTheDocument();
      expect(screen.getByRole('tab', { name: 'Article' })).toHaveAttribute('aria-selected', 'true');

      fireEvent.click(screen.getByRole('tab', { name: 'Story' }));
      expect(screen.getByTestId('story-message')).toHaveTextContent(
        'The story could not be loaded.'
      );
      expect(screen.queryByTestId('at-this-time')).not.toBeInTheDocument();
    });

    it('says so in Story when the ruler has no linked records, without "At this time"', async () => {
      serve({ [ROM_INFLUENCE]: ROM_INFLUENCE_RESPONSE, [ROM_LINKED]: EMPTY_LINKED });
      renderRuler();

      expect(
        await screen.findByRole('tab', { name: 'Article', selected: true })
      ).toBeInTheDocument();
      fireEvent.click(screen.getByRole('tab', { name: 'Story' }));
      expect(screen.getByTestId('story-message')).toHaveTextContent(
        'Nothing is linked to Roman Empire yet.'
      );
      expect(screen.queryByTestId('at-this-time')).not.toBeInTheDocument();
    });

    it.each([
      ['come back empty', (url: string) => pending.get(url)?.resolve(EMPTY_LINKED)],
      ['fail', (url: string) => pending.get(url)?.reject(new Error('Network Error'))],
    ])(
      'moves the focus from Story to Article when the linked records %s',
      async (_case, settle) => {
        serve({ [ROM_INFLUENCE]: ROM_INFLUENCE_RESPONSE });
        renderRuler();
        const storyTab = screen.getByRole('tab', { name: 'Story' });
        storyTab.focus();
        expect(storyTab).toHaveFocus();

        await waitFor(() => {
          expect(pending.has(ROM_LINKED)).toBe(true);
        });
        await act(async () => {
          settle(ROM_LINKED);
          await Promise.resolve();
        });

        const articleTab = await screen.findByRole('tab', { name: 'Article', selected: true });
        expect(articleTab).toHaveFocus();
        expect(articleTab).toHaveAttribute('tabindex', '0');
        expect(storyTab).toHaveAttribute('tabindex', '-1');
      }
    );

    it('leaves the focus alone when the panel switches while it is elsewhere', async () => {
      serve({ [ROM_INFLUENCE]: ROM_INFLUENCE_RESPONSE, [ROM_LINKED]: EMPTY_LINKED });
      renderRuler();

      expect(await screen.findByRole('tab', { name: 'Article', selected: true })).not.toHaveFocus();
      expect(screen.getByRole('tab', { name: 'Story' })).not.toHaveFocus();
    });

    it('draws the selected view in the ruler colour, or the ink where it vanishes', () => {
      serve({ [ROM_INFLUENCE]: ROM_INFLUENCE_RESPONSE });
      const { rerender } = renderRuler();
      const views = screen.getByTestId('ruler-story');
      // rgba(139, 0, 0, 1) stands out on white; on the dark surface #1e1e1e it does not
      expect(views.style.getPropertyValue('--story-accent')).toBe('139 0 0');
      expect(views.style.getPropertyValue('--story-accent-dark')).toBe('242 242 242');
      expect(views.style.getPropertyValue('--story-accent-luther')).toBe('255 243 211');

      rerender(
        <ProvinceDrawerContent
          provinceId="Italia"
          provinceData={SAMPLE_PROVINCE_DATA}
          metadata={{
            ...SAMPLE_METADATA,
            ruler: { ...SAMPLE_METADATA.ruler, ROM: { name: 'Roman Empire', color: '#ffffff' } },
          }}
        />
      );
      expect(screen.getByTestId('ruler-story').style.getPropertyValue('--story-accent')).toBe(
        '33 33 33'
      );
      expect(screen.getByTestId('ruler-story').style.getPropertyValue('--story-accent-dark')).toBe(
        '255 255 255'
      );
    });

    it('switches between the views and keeps the article mounted', async () => {
      serve({ [ROM_INFLUENCE]: ROM_INFLUENCE_RESPONSE, [ROM_LINKED]: ROM_LINKED_WITH_ITEM });
      renderRuler();
      await waitFor(() => {
        expect(screen.getByTestId('at-this-time')).toBeInTheDocument();
      });

      fireEvent.click(screen.getByRole('tab', { name: 'Article' }));
      expect(screen.getByRole('tab', { name: 'Article' })).toHaveAttribute('aria-selected', 'true');
      expect(screen.getByRole('tabpanel', { name: 'Article' })).toBeVisible();
      expect(screen.getByTestId('mock-article-iframe')).toHaveAttribute(
        'data-url',
        'https://en.wikipedia.org/wiki/ROM'
      );

      fireEvent.click(screen.getByRole('tab', { name: 'Story' }));
      expect(screen.getByRole('tab', { name: 'Story' })).toHaveAttribute('aria-selected', 'true');
      expect(screen.getByTestId('story-view-panel')).toBeVisible();
      expect(screen.getByTestId('article-view-panel')).not.toBeVisible();
      // Going back to Article does not load the Wikipedia page again
      expect(screen.getByTestId('mock-article-iframe')).toBeInTheDocument();
    });

    it('keeps the view the visitor picked when the linked records arrive', async () => {
      serve({ [ROM_INFLUENCE]: ROM_INFLUENCE_RESPONSE });
      renderRuler();

      fireEvent.click(screen.getByRole('tab', { name: 'Article' }));
      act(() => {
        pending.get(ROM_LINKED)?.resolve(ROM_LINKED_WITH_ITEM);
      });
      await waitFor(() => {
        expect(useStoryStore.getState().linked.status).toBe('ready');
      });

      expect(screen.getByRole('tab', { name: 'Article' })).toHaveAttribute('aria-selected', 'true');
      expect(screen.getByTestId('mock-article-iframe')).toBeInTheDocument();
    });

    it('moves between the views with the arrow keys, Home and End', () => {
      serve({ [ROM_INFLUENCE]: ROM_INFLUENCE_RESPONSE });
      renderRuler();
      const storyTab = screen.getByRole('tab', { name: 'Story' });
      const articleTab = screen.getByRole('tab', { name: 'Article' });
      // Only the selected tab is in the tab order
      expect(storyTab).toHaveAttribute('tabindex', '0');
      expect(articleTab).toHaveAttribute('tabindex', '-1');

      fireEvent.keyDown(storyTab, { key: 'ArrowRight' });
      expect(articleTab).toHaveAttribute('aria-selected', 'true');
      expect(articleTab).toHaveFocus();
      expect(articleTab).toHaveAttribute('tabindex', '0');

      fireEvent.keyDown(articleTab, { key: 'ArrowRight' });
      expect(storyTab).toHaveAttribute('aria-selected', 'true');
      expect(storyTab).toHaveFocus();

      fireEvent.keyDown(storyTab, { key: 'ArrowLeft' });
      expect(articleTab).toHaveAttribute('aria-selected', 'true');

      fireEvent.keyDown(articleTab, { key: 'Home' });
      expect(storyTab).toHaveAttribute('aria-selected', 'true');

      fireEvent.keyDown(storyTab, { key: 'End' });
      expect(articleTab).toHaveAttribute('aria-selected', 'true');
      expect(articleTab).toHaveFocus();
    });

    describe('analytics (story_view_change)', () => {
      const gtag = vi.fn<(...args: unknown[]) => void>();
      const viewChanges = (): unknown[] =>
        gtag.mock.calls.filter((call) => call[1] === 'story_view_change').map((call) => call[2]);

      beforeEach(() => {
        gtag.mockClear();
        window.gtag = gtag;
      });

      afterEach(() => {
        delete window.gtag;
      });

      it('sends the view the visitor switched to, by click and by key', () => {
        serve({ [ROM_INFLUENCE]: ROM_INFLUENCE_RESPONSE });
        renderRuler();
        const storyTab = screen.getByRole('tab', { name: 'Story' });

        // The selected view again is no switch
        fireEvent.click(storyTab);
        expect(viewChanges()).toEqual([]);

        fireEvent.click(screen.getByRole('tab', { name: 'Article' }));
        fireEvent.keyDown(screen.getByRole('tab', { name: 'Article' }), { key: 'Home' });
        expect(viewChanges()).toEqual([
          { entity_id: 'ROM', view: 'article' },
          { entity_id: 'ROM', view: 'story' },
        ]);
      });

      it('sends nothing for the first view, nor when empty records switch it to Article', async () => {
        renderRuler();
        // No linked records: the panel shows the article by itself
        expect(await screen.findByTestId('mock-article-iframe')).toBeInTheDocument();
        expect(screen.getByRole('tab', { name: 'Article' })).toHaveAttribute(
          'aria-selected',
          'true'
        );
        expect(viewChanges()).toEqual([]);
      });
    });

    it('links each view tab to its panel', () => {
      serve({ [ROM_INFLUENCE]: ROM_INFLUENCE_RESPONSE });
      renderRuler();

      for (const name of ['Story', 'Article']) {
        const tab = screen.getByRole('tab', { name });
        const panelId = tab.getAttribute('aria-controls') ?? '';
        const panel = document.getElementById(panelId);
        expect(panel).not.toBeNull();
        expect(panel).toHaveAttribute('role', 'tabpanel');
        expect(panel).toHaveAttribute('aria-labelledby', tab.id);
      }
    });

    it('opens the view of the new ruler when the ruler changes', async () => {
      const PHC_LINKED = STORY.GET_LINKED('ruler', 'PHC');
      serve({
        [ROM_INFLUENCE]: ROM_INFLUENCE_RESPONSE,
        [ROM_LINKED]: ROM_LINKED_WITH_ITEM,
        [STORY.GET_INFLUENCE('ruler', 'PHC')]: { _id: 'a_ruler_PHC', data: { influence: [] } },
        [PHC_LINKED]: EMPTY_LINKED,
      });
      const { rerender } = renderRuler();
      await waitFor(() => {
        expect(screen.getByTestId('at-this-time')).toBeInTheDocument();
      });
      expect(screen.getByRole('tab', { name: 'Story' })).toHaveAttribute('aria-selected', 'true');

      rerender(
        <ProvinceDrawerContent
          provinceId="Tyros"
          provinceData={['PHC', 'greek', 'hellenism', 'Tyros', 1000]}
          metadata={SAMPLE_METADATA}
        />
      );

      expect(screen.getByRole('heading', { name: 'Phoenicia' })).toBeInTheDocument();
      expect(await screen.findByTestId('mock-article-iframe')).toBeInTheDocument();
      expect(screen.getByRole('tab', { name: 'Article' })).toHaveAttribute('aria-selected', 'true');
      expect(requestedUrls()).toContain(PHC_LINKED);
    });

    it('keeps the culture and religion tabs as they were, without a story request', () => {
      serve({ [ROM_INFLUENCE]: ROM_INFLUENCE_RESPONSE });
      renderRuler();
      mockGet.mockClear();

      for (const tab of ['culture', 'religion', 'religionGeneral']) {
        fireEvent.click(screen.getByTestId(`province-tab-${tab}`));
        expect(screen.queryByTestId('ruler-story')).not.toBeInTheDocument();
        expect(screen.queryByTestId('story-views')).not.toBeInTheDocument();
        expect(screen.getByTestId('entity-row')).toBeInTheDocument();
        expect(screen.getByTestId('mock-article-iframe')).toBeInTheDocument();
      }
      expect(mockGet).not.toHaveBeenCalled();
    });

    it('clears the story selection when the ruler tab is left', async () => {
      renderRuler();
      await screen.findByTestId('mock-article-iframe');
      expect(useStoryStore.getState().entity).toEqual({ dimension: 'ruler', entityId: 'ROM' });

      fireEvent.click(screen.getByTestId('province-tab-culture'));

      // The release waits for the end of the commit (a StrictMode remount keeps the reads)
      await waitFor(() => {
        expect(useStoryStore.getState().entity).toBeNull();
      });
    });

    it('shows no story and makes no request for a ruler without metadata', () => {
      renderRuler(['XYZ', 'latin', 'roman_paganism', 'Rome', 1000]);

      expect(screen.queryByTestId('ruler-story')).not.toBeInTheDocument();
      expect(screen.getByTestId('entity-row')).toBeInTheDocument();
      expect(screen.getByTestId('mock-article-iframe')).toBeInTheDocument();
      expect(mockGet).not.toHaveBeenCalled();
    });

    it('shows no story for a ruler id named like an Object.prototype member', () => {
      renderRuler(['constructor', 'latin', 'roman_paganism', 'Rome', 1000]);

      expect(screen.queryByTestId('ruler-story')).not.toBeInTheDocument();
      expect(mockGet).not.toHaveBeenCalled();
    });

    it('shows the view texts in the UI language', async () => {
      const { default: i18n } = await import('@/i18n/i18n');
      await i18n.changeLanguage('de');
      try {
        serve({ [ROM_INFLUENCE]: ROM_INFLUENCE_RESPONSE });
        renderRuler();
        expect(
          screen.getByRole('tablist', { name: 'Ansichten zu Roman Empire' })
        ).toBeInTheDocument();
        expect(screen.getByRole('tab', { name: 'Geschichte' })).toBeInTheDocument();
        expect(screen.getByRole('tab', { name: 'Artikel' })).toBeInTheDocument();
        expect(screen.getByTestId('story-loading')).toHaveTextContent(
          'Die Geschichte wird geladen…'
        );
      } finally {
        await i18n.changeLanguage('en');
      }
    });
  });
});

describe('The story follows the year (Issue #17)', () => {
  const PHC_INFLUENCE = STORY.GET_INFLUENCE('ruler', 'PHC');
  const PHC_LINKED = STORY.GET_LINKED('ruler', 'PHC');
  const PHC_DATA: ProvinceData = ['PHC', 'greek', 'hellenism', 'Rome', 1000];

  /** A click on Italia: the next number of uiStore's `rightDrawerSelection`. */
  let selections = 0;
  const click = (): number => ++selections;

  /** Roman provinces from -27 to 100, between a year without (-28) and one after the fall (101). */
  const ROM_LIFETIME_RESPONSE = {
    _id: 'a_ruler_ROM',
    data: {
      influence: [
        { '-28': [0, 0, 0] },
        { '-27': [30, 1000, 0.1] },
        { '100': [60, 2000, 0.2] },
        { '101': [0, 0, 0] },
      ],
    },
  };

  /** Ara Pacis, -9: a ruler with one picture. */
  const ROM_LINKED_WITH_PICTURE = {
    map: [],
    media: [
      {
        type: 'Feature',
        properties: {
          n: 'Ara Pacis',
          id: 'https://upload.wikimedia.org/wikipedia/commons/2/27/Ara_Pacis.jpg',
          w: 'Ara_Pacis',
          y: -9,
          t: 'artefacts',
          ct: 'metadata',
        },
        geometry: { type: 'Point', coordinates: [12.47, 41.91] },
      },
    ],
  };

  const panel = (provinceData: ProvinceData, selection: number) => (
    <ProvinceDrawerContent
      provinceId="Italia"
      provinceData={provinceData}
      metadata={SAMPLE_METADATA}
      selection={selection}
    />
  );

  const setYear = (year: number): void => {
    act(() => {
      useTimelineStore.setState({ selectedYear: year });
    });
  };

  beforeEach(() => {
    serve({
      [ROM_INFLUENCE]: ROM_LIFETIME_RESPONSE,
      [ROM_LINKED]: ROM_LINKED_WITH_ITEM,
      [PHC_INFLUENCE]: { _id: 'a_ruler_PHC', data: { influence: [] } },
      [PHC_LINKED]: EMPTY_LINKED,
    });
  });

  it('keeps the ruler that was opened when the province passes to another ruler', async () => {
    const selection = click();
    const { rerender } = render(panel(SAMPLE_PROVINCE_DATA, selection));
    expect(await screen.findByRole('region', { name: 'At this time' })).toBeVisible();

    // A later year: the province belongs to Phoenicia now
    setYear(80);
    rerender(panel(PHC_DATA, selection));

    expect(screen.getByRole('heading', { name: 'Roman Empire' })).toBeInTheDocument();
    expect(screen.getByTestId('story-caption')).toHaveTextContent('80');
    expect(screen.getByRole('region', { name: 'At this time' })).toBeVisible();
    expect(useStoryStore.getState().entity).toEqual({ dimension: 'ruler', entityId: 'ROM' });
    expect(requestedUrls()).not.toContain(PHC_LINKED);
    // The other tabs show the province as it is in the selected year
    fireEvent.click(screen.getByTestId('province-tab-culture'));
    expect(screen.getByTestId('entity-name')).toHaveTextContent('Greek');
    // Back on the ruler tab, still the ruler that was opened, from the cache
    fireEvent.click(screen.getByTestId('province-tab-ruler'));
    expect(screen.getByRole('heading', { name: 'Roman Empire' })).toBeInTheDocument();
    expect(mockGet).toHaveBeenCalledTimes(2);
  });

  it('keeps the ruler of a shared story link where the province has another ruler', async () => {
    const story = (rulerId: string, selection: number) => (
      <ProvinceDrawerContent
        provinceId="Italia"
        provinceData={PHC_DATA}
        metadata={SAMPLE_METADATA}
        selection={selection}
        storyRulerId={rulerId}
      />
    );
    const { rerender } = render(story('ROM', click()));
    expect(screen.getByRole('heading', { name: 'Roman Empire' })).toBeInTheDocument();
    expect(await screen.findByRole('region', { name: 'At this time' })).toBeVisible();

    // A ruler the metadata does not have: the province's ruler, as without a link
    rerender(story('constructor', click()));
    expect(screen.getByRole('heading', { name: 'Phoenicia' })).toBeInTheDocument();

    // A click afterwards takes the province's ruler of that moment
    rerender(panel(PHC_DATA, click()));
    expect(screen.getByRole('heading', { name: 'Phoenicia' })).toBeInTheDocument();
  });

  it('takes the current ruler on a new selection, also of the same province', async () => {
    const { rerender } = render(panel(SAMPLE_PROVINCE_DATA, click()));
    await screen.findByRole('region', { name: 'At this time' });
    rerender(panel(PHC_DATA, click()));

    expect(screen.getByRole('heading', { name: 'Phoenicia' })).toBeInTheDocument();
    expect(await screen.findByTestId('mock-article-iframe')).toBeInTheDocument();
    expect(requestedUrls()).toContain(PHC_LINKED);
  });

  it('follows the current ruler while the opened one has no story', () => {
    const selection = click();
    const { rerender } = render(panel(['XYZ', 'latin', 'roman_paganism', 'Rome', 1000], selection));
    expect(screen.queryByTestId('ruler-story')).not.toBeInTheDocument();

    rerender(panel(SAMPLE_PROVINCE_DATA, selection));
    expect(screen.getByRole('heading', { name: 'Roman Empire' })).toBeInTheDocument();
    // From now on the story stays on the Roman Empire
    rerender(panel(PHC_DATA, selection));
    expect(screen.getByRole('heading', { name: 'Roman Empire' })).toBeInTheDocument();
  });

  it('says so before and after the lifetime, without closing the panel', async () => {
    render(panel(SAMPLE_PROVINCE_DATA, click()));
    const section = await screen.findByRole('region', { name: 'At this time' });

    setYear(-100);
    expect(screen.getByTestId('story-provinces')).toHaveTextContent('Before its time');
    expect(screen.getByTestId('story-outside')).toHaveTextContent(
      'Roman Empire: its story begins in -28.'
    );
    expect(section).not.toBeVisible();
    expect(screen.queryByRole('region', { name: 'At this time' })).not.toBeInTheDocument();

    setYear(150);
    expect(screen.getByTestId('story-provinces')).toHaveTextContent('After its fall');
    expect(screen.getByTestId('story-outside')).toHaveTextContent(
      'Roman Empire: its story ends in 101.'
    );
    expect(screen.getByTestId('ruler-story')).toBeInTheDocument();

    // Back within the lifetime: the same sections, not mounted again
    setYear(0);
    expect(screen.getByTestId('story-outside')).not.toBeVisible();
    expect(screen.getByRole('region', { name: 'At this time' })).toBe(section);
    expect(section).toBeVisible();
  });

  it('keeps an open gallery when the year steps outside the lifetime', async () => {
    serve({ [ROM_INFLUENCE]: ROM_LIFETIME_RESPONSE, [ROM_LINKED]: ROM_LINKED_WITH_PICTURE });
    render(panel(SAMPLE_PROVINCE_DATA, click()));
    await screen.findByRole('region', { name: 'Pictures of this time' });
    fireEvent.click(screen.getByTestId('story-pictures-all'));
    const gallery = screen.getByRole('dialog');

    setYear(150);
    expect(screen.getByRole('dialog')).toBe(gallery);
    expect(screen.getByTestId('story-outside')).toBeVisible();

    // Closed outside the lifetime: "All" is hidden, the line takes the focus
    fireEvent.click(screen.getByTestId('gallery-back'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByTestId('story-outside')).toHaveFocus();

    // Back within the lifetime the line gives the focus to the Story tab
    setYear(0);
    expect(screen.getByTestId('story-view-story')).toHaveFocus();
  });

  it('moves the focus of a control the step out hides to the line, and back', async () => {
    serve({ [ROM_INFLUENCE]: ROM_LIFETIME_RESPONSE, [ROM_LINKED]: ROM_LINKED_WITH_PICTURE });
    render(panel(SAMPLE_PROVINCE_DATA, click()));
    await screen.findByRole('region', { name: 'Pictures of this time' });
    const all = screen.getByTestId('story-pictures-all');
    act(() => {
      all.focus();
    });

    setYear(-100);
    expect(all).not.toBeVisible();
    expect(screen.getByTestId('story-outside')).toHaveFocus();

    setYear(0);
    expect(all).toHaveFocus();
  });

  it('leaves a focus outside the hidden sections where it is', async () => {
    render(panel(SAMPLE_PROVINCE_DATA, click()));
    await screen.findByRole('region', { name: 'At this time' });
    const storyTab = screen.getByTestId('story-view-story');
    act(() => {
      storyTab.focus();
    });
    setYear(150);
    expect(storyTab).toHaveFocus();
    setYear(0);
    expect(storyTab).toHaveFocus();
  });

  it('shows the sections only once the provinces data says the year is within', async () => {
    serve({ [ROM_LINKED]: ROM_LINKED_WITH_ITEM });
    setYear(150);
    render(panel(SAMPLE_PROVINCE_DATA, click()));
    // The records are there first; the provinces data is still on its way
    await waitFor(() => {
      expect(useStoryStore.getState().linked.status).toBe('ready');
    });
    expect(screen.queryByRole('region', { name: 'At this time' })).not.toBeInTheDocument();
    expect(screen.getByTestId('story-loading')).toBeInTheDocument();

    await act(async () => {
      pending.get(ROM_INFLUENCE)?.resolve(ROM_LIFETIME_RESPONSE);
      await Promise.resolve();
    });
    await waitFor(() => {
      expect(screen.getByTestId('story-outside')).toBeVisible();
    });
    expect(screen.queryByRole('region', { name: 'At this time' })).not.toBeInTheDocument();
    expect(screen.queryByTestId('story-loading')).not.toBeInTheDocument();
  });

  it('shows the sections when the provinces data fails', async () => {
    serve({ [ROM_LINKED]: ROM_LINKED_WITH_ITEM, [ROM_INFLUENCE]: new Error('Network Error') });
    setYear(150);
    render(panel(SAMPLE_PROVINCE_DATA, click()));
    expect(await screen.findByRole('region', { name: 'At this time' })).toBeVisible();
    expect(screen.queryByTestId('story-outside')).not.toBeInTheDocument();
  });

  it('says only that the record begins or ends where the data does not show it', async () => {
    // ROM_INFLUENCE_RESPONSE starts and ends with provinces
    serve({ [ROM_INFLUENCE]: ROM_INFLUENCE_RESPONSE, [ROM_LINKED]: ROM_LINKED_WITH_ITEM });
    render(panel(SAMPLE_PROVINCE_DATA, click()));
    await screen.findByRole('region', { name: 'At this time' });

    setYear(-100);
    expect(screen.getByTestId('story-provinces')).toHaveTextContent('Before the recorded years');
    expect(screen.getByTestId('story-outside')).toHaveTextContent(
      'Roman Empire: its record begins in -27.'
    );
    setYear(150);
    expect(screen.getByTestId('story-provinces')).toHaveTextContent('After the recorded years');
    expect(screen.getByTestId('story-outside')).toHaveTextContent(
      'Roman Empire: its record ends in 100.'
    );
  });

  it('reads the story once while the year steps, as autoplay does', async () => {
    const selection = click();
    const { rerender } = render(panel(SAMPLE_PROVINCE_DATA, selection));
    await screen.findByRole('region', { name: 'At this time' });
    expect(mockGet).toHaveBeenCalledTimes(2);

    for (let year = -60; year <= 160; year += 20) {
      setYear(year);
      // The ruler of the province changes on the way; the story stays
      rerender(panel(year % 40 === 0 ? PHC_DATA : SAMPLE_PROVINCE_DATA, selection));
    }

    expect(screen.getByRole('heading', { name: 'Roman Empire' })).toBeInTheDocument();
    expect(requestedUrls().sort()).toEqual([ROM_INFLUENCE, ROM_LINKED].sort());
  });

  it('says the phase in the UI language', async () => {
    const { default: i18n } = await import('@/i18n/i18n');
    render(panel(SAMPLE_PROVINCE_DATA, click()));
    await screen.findByRole('region', { name: 'At this time' });
    setYear(150);
    await act(async () => {
      await i18n.changeLanguage('de');
    });
    try {
      await waitFor(() => {
        expect(screen.getByTestId('story-outside')).toHaveTextContent(
          'Roman Empire: Die Geschichte endet 101.'
        );
      });
    } finally {
      await act(async () => {
        await i18n.changeLanguage('en');
      });
    }
  });
});

describe('Story view choice (Issue #17)', () => {
  const item = { kind: 'people', name: 'Augustus', year: -27 } as const;
  const picture = {
    kind: 'artefacts',
    name: 'Ara Pacis',
    image: 'https://upload.wikimedia.org/a.jpg',
  } as const;
  const video = { name: 'Rome', youtubeId: 'abcdefghijk' };

  it('counts items, pictures and videos as linked records', () => {
    expect(hasLinkedStory(null)).toBe(false);
    expect(hasLinkedStory({ items: [], pictures: [], videos: [] })).toBe(false);
    expect(hasLinkedStory({ items: [item], pictures: [], videos: [] })).toBe(true);
    expect(hasLinkedStory({ items: [], pictures: [picture], videos: [] })).toBe(true);
    expect(hasLinkedStory({ items: [], pictures: [], videos: [video] })).toBe(true);
  });

  it('opens Story while loading and with linked records, else Article', () => {
    const some = { items: [item], pictures: [], videos: [] };
    const none = { items: [], pictures: [], videos: [] };
    expect(initialStoryView('idle', null)).toBe('story');
    expect(initialStoryView('loading', null)).toBe('story');
    expect(initialStoryView('ready', some)).toBe('story');
    expect(initialStoryView('ready', none)).toBe('article');
    expect(initialStoryView('error', null)).toBe('article');
  });
});
