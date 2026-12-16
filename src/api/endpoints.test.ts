/**
 * API Endpoints Unit Tests
 *
 * Tests endpoint URL generation for historical data visualization.
 * Requirements: 9.1
 *
 * Note: Endpoints do NOT include /v1 prefix because the base URL
 * (VITE_API_BASE_URL) already includes /v1.
 */

import { describe, it, expect } from 'vitest';
import { METADATA, MARKERS, AREAS, EPICS, STORY } from './endpoints';

describe('API Endpoints', () => {
  describe('METADATA endpoints', () => {
    it('should have LIST endpoint', () => {
      expect(METADATA.LIST).toBe('/metadata');
    });

    it('should have LIST_V1 endpoint (same as LIST since base URL includes /v1)', () => {
      expect(METADATA.LIST_V1).toBe('/metadata');
    });

    it('should generate GET_BY_TYPE endpoint with type parameter', () => {
      expect(METADATA.GET_BY_TYPE('ruler')).toBe('/metadata?type=ruler');
      expect(METADATA.GET_BY_TYPE('culture')).toBe('/metadata?type=culture');
      expect(METADATA.GET_BY_TYPE('religion')).toBe('/metadata?type=religion');
    });

    it('should handle special characters in type parameter', () => {
      expect(METADATA.GET_BY_TYPE('religion-general')).toBe('/metadata?type=religion-general');
    });

    it('should handle empty type parameter', () => {
      expect(METADATA.GET_BY_TYPE('')).toBe('/metadata?type=');
    });

    it('should generate GET_INIT_LOCALIZED endpoint with locale-suffixed fields', () => {
      const url = METADATA.GET_INIT_LOCALIZED('de');
      expect(url).toBe(
        '/metadata?type=g&locale=de&f=ruler_de,culture_de,religion_de,religionGeneral_de'
      );
    });

    it('should generate GET_INIT_LOCALIZED for other locales', () => {
      const esUrl = METADATA.GET_INIT_LOCALIZED('es');
      expect(esUrl).toContain('locale=es');
      expect(esUrl).toContain('ruler_es');
      expect(esUrl).toContain('culture_es');

      const frUrl = METADATA.GET_INIT_LOCALIZED('fr');
      expect(frUrl).toContain('locale=fr');
      expect(frUrl).toContain('ruler_fr');
    });
  });

  describe('MARKERS endpoints', () => {
    it('should have LIST endpoint', () => {
      expect(MARKERS.LIST).toBe('/markers');
    });

    it('should generate GET_BY_YEAR endpoint with year parameter', () => {
      expect(MARKERS.GET_BY_YEAR(1000)).toBe('/markers?year=1000');
      expect(MARKERS.GET_BY_YEAR(1500)).toBe('/markers?year=1500');
      expect(MARKERS.GET_BY_YEAR(2000)).toBe('/markers?year=2000');
    });

    it('should handle negative years (BCE)', () => {
      expect(MARKERS.GET_BY_YEAR(-500)).toBe('/markers?year=-500');
      expect(MARKERS.GET_BY_YEAR(-3000)).toBe('/markers?year=-3000');
    });

    it('should handle year zero', () => {
      expect(MARKERS.GET_BY_YEAR(0)).toBe('/markers?year=0');
    });

    it('should generate GET_BY_YEAR_AND_TYPE endpoint with both parameters', () => {
      expect(MARKERS.GET_BY_YEAR_AND_TYPE(1500, 'battle')).toBe('/markers?year=1500&type=battle');
      expect(MARKERS.GET_BY_YEAR_AND_TYPE(1800, 'city')).toBe('/markers?year=1800&type=city');
      expect(MARKERS.GET_BY_YEAR_AND_TYPE(1900, 'capital')).toBe('/markers?year=1900&type=capital');
    });

    it('should handle all marker types', () => {
      const markerTypes = ['battle', 'city', 'capital', 'person', 'event', 'other'];
      markerTypes.forEach((type) => {
        expect(MARKERS.GET_BY_YEAR_AND_TYPE(1000, type)).toBe(`/markers?year=1000&type=${type}`);
      });
    });

    it('should handle negative years with type', () => {
      expect(MARKERS.GET_BY_YEAR_AND_TYPE(-500, 'battle')).toBe('/markers?year=-500&type=battle');
    });
  });

  describe('AREAS endpoints', () => {
    it('should generate GET_BY_YEAR endpoint with year parameter', () => {
      expect(AREAS.GET_BY_YEAR(1000)).toBe('/areas/1000');
      expect(AREAS.GET_BY_YEAR(1500)).toBe('/areas/1500');
    });

    it('should handle negative years (BCE)', () => {
      expect(AREAS.GET_BY_YEAR(-500)).toBe('/areas/-500');
    });
  });
});

describe('STORY endpoints', () => {
  it('reads the provinces per year of an entity of a dimension', () => {
    expect(STORY.GET_INFLUENCE('ruler', 'BYZ')).toBe('/metadata/a_ruler_BYZ');
    expect(STORY.GET_INFLUENCE('culture', 'greek')).toBe('/metadata/a_culture_greek');
    expect(STORY.GET_INFLUENCE('ruler', 'a/b?c')).toBe('/metadata/a_ruler_a%2Fb%3Fc');
  });

  it('reads the linked items of an entity of a dimension', () => {
    expect(STORY.GET_LINKED('ruler', 'BYZ')).toBe(
      '/metadata/links/getLinked?source=1:ae%7Cruler%7CBYZ'
    );
    expect(STORY.GET_LINKED('religion', 'a&b')).toBe(
      '/metadata/links/getLinked?source=1:ae%7Creligion%7Ca%26b'
    );
  });

  it('does not throw for an id with a lone surrogate', () => {
    expect(STORY.GET_INFLUENCE('ruler', 'A\uD800B')).toBe('/metadata/a_ruler_A%EF%BF%BDB');
    expect(STORY.GET_LINKED('ruler', '\uDC00')).toBe(
      '/metadata/links/getLinked?source=1:ae%7Cruler%7C%EF%BF%BD'
    );
    // A pair stays as it is.
    expect(STORY.GET_INFLUENCE('ruler', '\uD83D\uDE00')).toBe('/metadata/a_ruler_%F0%9F%98%80');
  });

  it('keeps the linked content of an epic', () => {
    expect(EPICS.GET_LINKED("e_Mongol_invasion_of_Rus'")).toBe(
      "/metadata/links/getLinked?source=1:e_Mongol_invasion_of_Rus'"
    );
  });
});
