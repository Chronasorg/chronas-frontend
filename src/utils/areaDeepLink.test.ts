import { describe, it, expect } from 'vitest';
import { buildWikiUrl, resolveAreaDeepLink } from './areaDeepLink';
import type { AreaData, EntityMetadata } from '../stores/mapStore';

const areaData: AreaData = { Athens: ['BYZ', 'greek', 'orthodox', 'Athens', 1000] };

const metadata: EntityMetadata = {
  ruler: {
    BYZ: { name: 'Byzantine Empire', color: 'rgba(1,2,3,1)', wiki: 'Byzantine_Empire' },
    shared: { name: 'Shared Ruler', color: 'rgba(1,2,3,1)' },
  },
  culture: {
    greek: { name: 'Greek', color: 'rgba(1,2,3,1)', wiki: 'Greeks' },
    shared: { name: 'Shared Culture', color: 'rgba(1,2,3,1)' },
  },
  religion: { orthodox: { name: 'Eastern Orthodox', color: 'rgba(1,2,3,1)' } },
  religionGeneral: {},
};

const getEntityWiki = (value: string): string | undefined =>
  value === 'BYZ' ? 'Byzantine_Empire' : undefined;

describe('buildWikiUrl', () => {
  it('uses the wiki article of the active entity of the province', () => {
    expect(buildWikiUrl('Athens', 'ruler', areaData, getEntityWiki)).toBe(
      'https://en.wikipedia.org/wiki/Byzantine_Empire'
    );
  });

  it('falls back to the province name, also for names inherited from Object.prototype', () => {
    expect(buildWikiUrl('New York', 'ruler', areaData, getEntityWiki)).toBe(
      'https://en.wikipedia.org/wiki/New_York'
    );
    expect(buildWikiUrl('constructor', 'ruler', areaData, getEntityWiki)).toBe(
      'https://en.wikipedia.org/wiki/constructor'
    );
    expect(buildWikiUrl('Athens', 'ruler', null, getEntityWiki)).toBe(
      'https://en.wikipedia.org/wiki/Athens'
    );
  });
});

describe('resolveAreaDeepLink', () => {
  it('opens a province as area content', () => {
    expect(resolveAreaDeepLink('Athens', 'ruler', areaData, metadata, getEntityWiki)).toEqual({
      type: 'area',
      provinceId: 'Athens',
      provinceName: 'Athens',
      wikiUrl: 'https://en.wikipedia.org/wiki/Byzantine_Empire',
    });
  });

  it('opens an entity id (from a label click) as its article', () => {
    expect(resolveAreaDeepLink('greek', 'ruler', areaData, metadata, getEntityWiki)).toEqual({
      type: 'epic',
      epicId: 'greek',
      epicName: 'Greek',
      wikiUrl: 'https://en.wikipedia.org/wiki/Greeks',
    });
  });

  it('uses the entity name when the entity has no wiki article', () => {
    expect(resolveAreaDeepLink('orthodox', 'ruler', areaData, metadata, getEntityWiki)).toEqual({
      type: 'epic',
      epicId: 'orthodox',
      epicName: 'Eastern Orthodox',
      wikiUrl: 'https://en.wikipedia.org/wiki/Eastern_Orthodox',
    });
  });

  it('looks in the active color dimension first', () => {
    const asRuler = resolveAreaDeepLink('shared', 'ruler', areaData, metadata, getEntityWiki);
    const asCulture = resolveAreaDeepLink('shared', 'culture', areaData, metadata, getEntityWiki);
    const asPopulation = resolveAreaDeepLink(
      'shared',
      'population',
      areaData,
      metadata,
      getEntityWiki
    );
    expect(asRuler).toMatchObject({ epicName: 'Shared Ruler' });
    expect(asCulture).toMatchObject({ epicName: 'Shared Culture' });
    expect(asPopulation).toMatchObject({ epicName: 'Shared Ruler' });
  });

  it('returns null for a value that is neither a province nor an entity', () => {
    expect(resolveAreaDeepLink('Atlantis', 'ruler', areaData, metadata, getEntityWiki)).toBeNull();
  });

  it('returns null for names inherited from Object.prototype (the value is from the URL)', () => {
    for (const value of ['__proto__', 'constructor', 'toString', 'hasOwnProperty', 'valueOf']) {
      expect(
        resolveAreaDeepLink(value, 'ruler', areaData, metadata, getEntityWiki),
        value
      ).toBeNull();
    }
  });

  it('skips an entity whose name is not a string instead of throwing', () => {
    const malformed = {
      ...metadata,
      ruler: { broken: { name: 42, color: 'rgba(1,2,3,1)' } },
    } as unknown as EntityMetadata;
    expect(resolveAreaDeepLink('broken', 'ruler', areaData, malformed, getEntityWiki)).toBeNull();
  });
});
