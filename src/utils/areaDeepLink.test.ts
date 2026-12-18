import { describe, it, expect } from 'vitest';
import type { Feature, MultiPolygon, Polygon } from 'geojson';
import { buildWikiUrl, resolveAreaDeepLink, resolveMarkerDeepLink } from './areaDeepLink';
import type { AreaData, EntityMetadata } from '../stores/mapStore';
import type { Marker } from '../api/types';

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

describe('resolveAreaDeepLink: links that are not a province of the year', () => {
  const province = (name: string): Feature<Polygon | MultiPolygon> => ({
    type: 'Feature',
    properties: { name },
    geometry: {
      type: 'Polygon',
      coordinates: [
        [
          [0, 0],
          [1, 0],
          [1, 1],
          [0, 0],
        ],
      ],
    },
  });

  it('opens a province the map has a shape for, by name only (as a click on it does)', () => {
    expect(
      resolveAreaDeepLink('Thule', 'ruler', areaData, metadata, getEntityWiki, [province('Thule')])
    ).toEqual({ type: 'area', provinceId: 'Thule', provinceName: 'Thule' });
  });

  it('opens an entity by its name, for links of the legacy app (value=France)', () => {
    const withFrance: EntityMetadata = {
      ...metadata,
      ruler: {
        ...metadata.ruler,
        FRA: { name: 'France', color: 'rgb(20,50,210)', wiki: 'France' },
      },
    };
    const parisData: AreaData = { 'Île-de-France': ['FRA', 'french', 'catholic', 'Paris', 1] };
    expect(resolveAreaDeepLink('France', 'ruler', parisData, withFrance, getEntityWiki)).toEqual({
      type: 'epic',
      epicId: 'FRA',
      epicName: 'France',
      wikiUrl: 'https://en.wikipedia.org/wiki/France',
    });
  });

  it("opens an entity by its English name or by its name in the visitor's language", () => {
    // Metadata loaded for German: the API's name is kept as baseName (see sanitize.ts)
    const german: EntityMetadata = {
      ...metadata,
      ruler: {
        FRA: { name: 'Frankreich', baseName: 'France', color: 'rgb(20,50,210)', wiki: 'France' },
      },
    };
    const parisData: AreaData = { 'Île-de-France': ['FRA', 'french', 'catholic', 'Paris', 1] };
    const expected = {
      type: 'epic',
      epicId: 'FRA',
      epicName: 'Frankreich',
      wikiUrl: 'https://en.wikipedia.org/wiki/France',
    };
    expect(resolveAreaDeepLink('France', 'ruler', parisData, german, getEntityWiki)).toEqual(
      expected
    );
    expect(resolveAreaDeepLink('Frankreich', 'ruler', parisData, german, getEntityWiki)).toEqual(
      expected
    );
    expect(resolveAreaDeepLink('Francia', 'ruler', parisData, german, getEntityWiki)).toBeNull();
  });

  it('prefers the entity of that name that has a province in the year', () => {
    const twoNamed: EntityMetadata = {
      ...metadata,
      ruler: {
        OLD: { name: 'Twin', color: 'rgb(1,1,1)', wiki: 'Old_Twin' },
        NEW: { name: 'Twin', color: 'rgb(2,2,2)', wiki: 'New_Twin' },
      },
    };
    const data: AreaData = { Somewhere: ['NEW', '', '', null, 0] };
    expect(resolveAreaDeepLink('Twin', 'ruler', data, twoNamed, getEntityWiki)).toMatchObject({
      epicId: 'NEW',
      wikiUrl: 'https://en.wikipedia.org/wiki/New_Twin',
    });
  });

  it('never takes the heading or the article from the URL', () => {
    for (const value of ['Unknown Heading', 'https://example.org/', '<b>x</b>', '__proto__']) {
      expect(
        resolveAreaDeepLink(value, 'ruler', areaData, metadata, getEntityWiki, [province('Thule')]),
        value
      ).toBeNull();
    }
  });
});

/** A shared story link (issue #116): `story` names the ruler the drawer keeps. */
describe('resolveAreaDeepLink with story', () => {
  const ottomanYear: AreaData = {
    Athens: ['OTT', 'greek', 'orthodox', 'Athens', 1000],
    Thrace: ['OTT', 'greek', 'orthodox', 'Adrianople', 1000],
    Morea: ['BYZ', 'greek', 'orthodox', 'Mistra', 500],
  };
  const withOttomans: EntityMetadata = {
    ...metadata,
    ruler: { ...metadata.ruler, OTT: { name: 'Ottoman Empire', color: 'rgba(4,5,6,1)' } },
  };
  const thule: Feature<Polygon | MultiPolygon> = {
    type: 'Feature',
    properties: { name: 'Thule' },
    geometry: { type: 'Polygon', coordinates: [] },
  };

  it('keeps the story ruler for a province that has another ruler that year', () => {
    expect(
      resolveAreaDeepLink('Athens', 'ruler', ottomanYear, withOttomans, getEntityWiki, [], 'BYZ')
    ).toMatchObject({ type: 'area', provinceId: 'Athens', storyRulerId: 'BYZ' });
  });

  it("opens a province of the story ruler when the link's province has no data that year", () => {
    expect(
      resolveAreaDeepLink(
        'Thule',
        'ruler',
        ottomanYear,
        withOttomans,
        getEntityWiki,
        [thule],
        'BYZ'
      )
    ).toMatchObject({ type: 'area', provinceId: 'Morea', storyRulerId: 'BYZ' });
  });

  it('falls back to the link without story when the ruler has no province that year', () => {
    const noByzantines: AreaData = { Athens: ['OTT', 'greek', 'orthodox', 'Athens', 1000] };
    expect(
      resolveAreaDeepLink(
        'Thule',
        'ruler',
        noByzantines,
        withOttomans,
        getEntityWiki,
        [thule],
        'BYZ'
      )
    ).toEqual({ type: 'area', provinceId: 'Thule', provinceName: 'Thule' });
  });

  it('ignores a story the metadata has no ruler for, also names of Object.prototype', () => {
    for (const story of ['NOPE', '__proto__', 'constructor', 'greek']) {
      const content = resolveAreaDeepLink(
        'Athens',
        'ruler',
        ottomanYear,
        withOttomans,
        getEntityWiki,
        [],
        story
      );
      expect(content, story).toMatchObject({ type: 'area', provinceId: 'Athens' });
      expect(content, story).not.toHaveProperty('storyRulerId');
    }
  });

  it('leaves entity links as they are', () => {
    expect(
      resolveAreaDeepLink('greek', 'ruler', ottomanYear, withOttomans, getEntityWiki, [], 'BYZ')
    ).toMatchObject({ type: 'epic', epicId: 'greek' });
  });
});

describe('resolveMarkerDeepLink', () => {
  const markers: Marker[] = [
    { _id: 'Abd_al-Malik', name: "'Abd al-Malik", type: 'p', year: 975, coo: [-4.7, 37.8] },
    {
      _id: 'Battle_of_Hastings',
      name: 'Battle of Hastings',
      type: 'b',
      year: 1066,
      coo: [0.5, 50.9],
    },
  ];

  it('opens the loaded marker with that id, as a click on it does', () => {
    expect(resolveMarkerDeepLink('Battle_of_Hastings', markers)).toEqual({
      type: 'marker',
      marker: markers[1],
    });
  });

  it('opens nothing for an id the loaded markers do not have', () => {
    for (const value of ['Atlantis', 'https://en.wikipedia.org/wiki/Special:Random', '__proto__']) {
      expect(resolveMarkerDeepLink(value, markers), value).toBeNull();
    }
    expect(resolveMarkerDeepLink('Battle_of_Hastings', [])).toBeNull();
  });
});
