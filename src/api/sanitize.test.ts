import { describe, it, expect } from 'vitest';
import {
  isLngLat,
  isSafeColor,
  sanitizeAreaData,
  sanitizeLocalizedNames,
  sanitizeMarker,
  sanitizeMarkers,
  sanitizeMetadataDimension,
  sanitizeProvincesGeoJSON,
  toLngLat,
} from './sanitize';

const ring = [
  [10, 10],
  [11, 10],
  [11, 11],
  [10, 10],
];

describe('isSafeColor', () => {
  it('accepts the color formats the metadata uses', () => {
    for (const color of [
      'rgb(20,50,210)',
      'rgba(20, 50, 210, 0.5)',
      'rgba(1,2,3,1)',
      '#fff',
      '#ffff',
      '#a1b2c3',
      '#a1b2c3d4',
      'hsl(120, 50%, 50%)',
      'hsla(120deg, 50%, 50%, 0.3)',
    ]) {
      expect(isSafeColor(color), color).toBe(true);
    }
  });

  it('refuses what MapLibre cannot draw', () => {
    for (const color of [
      'not-a-color',
      'rgb(256,0,0)',
      'rgba(0,0,0,2)',
      'hsl(400, 50%, 50%)',
      '#12',
      'url(https://example.org/)',
      '',
      `rgb(${'1'.repeat(70)})`,
      42,
      null,
      undefined,
    ]) {
      expect(isSafeColor(color), String(color)).toBe(false);
    }
  });
});

describe('isLngLat / toLngLat', () => {
  it('accepts positions on the map and copies them', () => {
    expect(isLngLat([13.4, 52.5])).toBe(true);
    expect(toLngLat([13.4, 52.5, 100])).toEqual([13.4, 52.5]);
  });

  it('refuses positions off the map or not numbers', () => {
    for (const value of [[200, 0], [0, 91], ['a', null], [Number.NaN, 0], [1], null, 'x', {}]) {
      expect(isLngLat(value), JSON.stringify(value)).toBe(false);
      expect(toLngLat(value)).toBeUndefined();
    }
  });
});

describe('sanitizeAreaData', () => {
  it('keeps well-formed provinces unchanged', () => {
    const data = {
      Athens: ['BYZ', 'greek', 'chalcedonism', 'Athens', 13000],
      Thule: ['', '', '', null, 0],
    };
    expect(sanitizeAreaData(data)).toEqual(data);
  });

  it('drops provinces that are not arrays and repairs fields of the wrong type', () => {
    const result = sanitizeAreaData({
      Bad: null,
      Num: 5,
      Mixed: [5, null, { x: 1 }, 7, Number.POSITIVE_INFINITY],
      Pop: ['A', 'b', 'c', 'Cap', '1200'],
    });
    expect(result).not.toBeNull();
    expect(Object.keys(result ?? {})).toEqual(['Mixed', 'Pop']);
    expect(result?.['Mixed']).toEqual(['', '', '', null, 0]);
    expect(result?.['Pop']).toEqual(['A', 'b', 'c', 'Cap', '1200']);
  });

  it('returns null for a response that is not an object', () => {
    for (const value of [null, [], 'x', 5, undefined]) {
      expect(sanitizeAreaData(value)).toBeNull();
    }
  });

  it('treats prototype names as ordinary provinces, and only own ones', () => {
    const parsed = JSON.parse('{"__proto__":["X","y","z","w",1]}') as unknown;
    const result = sanitizeAreaData(parsed);
    expect(Object.prototype.hasOwnProperty.call(result, '__proto__')).toBe(true);
    expect(result?.['__proto__']).toEqual(['X', 'y', 'z', 'w', 1]);
    expect(Object.prototype.hasOwnProperty.call(result, 'constructor')).toBe(false);
  });
});

describe('sanitizeMetadataDimension', () => {
  const fallbackColor = 'rgba(0,0,0,0.3)';

  it('converts well-formed entries', () => {
    expect(
      sanitizeMetadataDimension(
        { FRA: ['France', 'rgb(20,50,210)', 'France', 'c/c3/Flag_of_France.svg'] },
        { fallbackColor }
      )
    ).toEqual({
      FRA: {
        name: 'France',
        color: 'rgb(20,50,210)',
        wiki: 'France',
        icon: 'https://upload.wikimedia.org/wikipedia/commons/c/c3/Flag_of_France.svg',
      },
    });
  });

  it('reads the icon behind the parent of religions and drops one that is no Commons file', () => {
    const result = sanitizeMetadataDimension(
      {
        sunni: ['Sunni', 'rgb(0,128,0)', 'Sunni_Islam', 'islam', 'd/db/Mosque.jpg'],
        noIcon: ['No icon', 'rgb(0,128,0)', 'X', 'islam'],
      },
      { fallbackColor, hasParent: true }
    );
    expect(result['sunni']?.icon).toBe(
      'https://upload.wikimedia.org/wikipedia/commons/d/db/Mosque.jpg'
    );
    expect(result['noIcon']).not.toHaveProperty('icon');
    const bad = sanitizeMetadataDimension(
      {
        host: ['A', 'rgb(1,2,3)', 'A', 'https://evil.example/a.svg'],
        folder: ['B', 'rgb(1,2,3)', 'B', 'c/d3/Flag.svg'],
        query: ['C', 'rgb(1,2,3)', 'C', 'c/c3/Flag.svg?x=1'],
        traversal: ['D', 'rgb(1,2,3)', 'D', 'c/c3/../x.svg'],
        scan: ['E', 'rgb(1,2,3)', 'E', 'c/c3/Charter.tif'],
        number: ['F', 'rgb(1,2,3)', 'F', 5],
      },
      { fallbackColor }
    );
    expect(Object.values(bad).filter((entry) => entry.icon !== undefined)).toEqual([]);
  });

  it('reads the parent of religions and the localized name', () => {
    const result = sanitizeMetadataDimension(
      { sunni: ['Sunni Islam', 'rgb(0,128,0)', 'Sunni_Islam', 'islam'] },
      { fallbackColor, hasParent: true, localizedNames: { sunni: 'Sunnitischer Islam' } }
    );
    expect(result['sunni']).toEqual({
      name: 'Sunnitischer Islam',
      baseName: 'Sunni Islam',
      color: 'rgb(0,128,0)',
      wiki: 'Sunni_Islam',
      parent: 'islam',
    });
  });

  it("keeps the API's name as baseName only when a different localized name replaces it", () => {
    const result = sanitizeMetadataDimension(
      {
        FRA: ['France', 'rgb(20,50,210)'],
        ITA: ['Italia', 'rgb(1,2,3)'],
        ENG: ['England', 'rgb(4,5,6)'],
        unnamed: [7, 'rgb(7,8,9)'],
      },
      {
        fallbackColor,
        localizedNames: { FRA: 'Frankreich', ITA: 'Italia', unnamed: 'Ohne Namen' },
      }
    );
    expect(result['FRA']).toEqual({
      name: 'Frankreich',
      baseName: 'France',
      color: 'rgb(20,50,210)',
    });
    expect(result['ITA']).toEqual({ name: 'Italia', color: 'rgb(1,2,3)' });
    expect(result['ENG']).toEqual({ name: 'England', color: 'rgb(4,5,6)' });
    expect(result['unnamed']).toEqual({ name: 'Ohne Namen', color: 'rgb(7,8,9)' });
  });

  it('drops entries that are not arrays and repairs fields of the wrong type', () => {
    const result = sanitizeMetadataDimension(
      {
        nullEntry: null,
        short: ['Only name'],
        badColor: ['Bad', 'not-a-color'],
        badName: [42, 'rgb(1,2,3)', 7],
      },
      { fallbackColor }
    );
    expect(Object.keys(result)).toEqual(['badColor', 'badName']);
    expect(result['badColor']).toEqual({ name: 'Bad', color: fallbackColor });
    expect(result['badName']).toEqual({ name: 'badName', color: 'rgb(1,2,3)' });
  });

  it('returns an empty dimension for a value that is not an object', () => {
    expect(sanitizeMetadataDimension(null, { fallbackColor })).toEqual({});
    expect(sanitizeMetadataDimension([1, 2], { fallbackColor })).toEqual({});
  });

  it('ignores localized names inherited from Object.prototype', () => {
    const result = sanitizeMetadataDimension(
      { constructor: ['Constructor Kingdom', 'rgb(1,2,3)'] },
      { fallbackColor, localizedNames: {} }
    );
    expect(Object.getOwnPropertyDescriptor(result, 'constructor')?.value).toEqual({
      name: 'Constructor Kingdom',
      color: 'rgb(1,2,3)',
    });
  });
});

describe('sanitizeLocalizedNames', () => {
  it('keeps non-empty strings only', () => {
    expect(sanitizeLocalizedNames({ a: 'Alpha', b: 3, c: '', d: null })).toEqual({ a: 'Alpha' });
    expect(sanitizeLocalizedNames('x')).toEqual({});
  });
});

describe('sanitizeProvincesGeoJSON', () => {
  it('keeps provinces with a name and a valid polygon or multipolygon', () => {
    const good = {
      type: 'Feature',
      properties: { name: 'Athens' },
      geometry: { type: 'Polygon', coordinates: [ring] },
    };
    const multi = {
      type: 'Feature',
      properties: { name: 'Crete' },
      geometry: { type: 'MultiPolygon', coordinates: [[ring], [ring]] },
    };
    const result = sanitizeProvincesGeoJSON({ type: 'FeatureCollection', features: [good, multi] });
    expect(result?.features).toEqual([good, multi]);
  });

  it('drops features without geometry, name or valid coordinates', () => {
    const base = { type: 'Feature', properties: { name: 'X' } };
    const result = sanitizeProvincesGeoJSON({
      features: [
        { ...base, geometry: null },
        { ...base, geometry: { type: 'Point', coordinates: [1, 2] } },
        {
          ...base,
          geometry: {
            type: 'Polygon',
            coordinates: [
              [
                [0, 0],
                [1, 1],
              ],
            ],
          },
        },
        {
          ...base,
          geometry: {
            type: 'Polygon',
            coordinates: [
              [
                [0, 0],
                [1, 95],
                [1, 1],
                [0, 0],
              ],
            ],
          },
        },
        {
          ...base,
          geometry: {
            type: 'Polygon',
            coordinates: [
              [
                ['a', 0],
                [1, 1],
                [2, 2],
                [0, 0],
              ],
            ],
          },
        },
        { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [ring] } },
        null,
      ],
    });
    expect(result?.features).toEqual([]);
  });

  it('returns null without a feature list', () => {
    expect(sanitizeProvincesGeoJSON({})).toBeNull();
    expect(sanitizeProvincesGeoJSON(null)).toBeNull();
  });
});

describe('sanitizeMarker(s)', () => {
  const marker = {
    _id: 'Battle_of_Hastings',
    name: 'Battle of Hastings',
    type: 'b',
    year: 1066,
    coo: [0.5, 50.9],
    wiki: 'Battle_of_Hastings',
    data: { description: 'A battle', image: 'img.jpg' },
  };

  it('keeps a well-formed marker as it is', () => {
    expect(sanitizeMarker(marker)).toEqual(marker);
  });

  it('refuses markers without the fields every marker has', () => {
    for (const value of [
      null,
      5,
      { ...marker, _id: '' },
      { ...marker, _id: 5 },
      { ...marker, type: 5 },
      { ...marker, name: null },
      { ...marker, year: 'x' },
    ]) {
      expect(sanitizeMarker(value), JSON.stringify(value)).toBeNull();
    }
  });

  it('removes optional fields of the wrong shape', () => {
    const result = sanitizeMarker({
      ...marker,
      coo: ['a', null],
      coo2: [500, 0],
      end: 'soon',
      wiki: 7,
      data: { description: 5, image: 'ok.jpg' },
      names: 'Hastings',
      capital: { from: 1000 },
    });
    expect(result).not.toBeNull();
    expect(result).not.toHaveProperty('coo');
    expect(result).not.toHaveProperty('coo2');
    expect(result).not.toHaveProperty('end');
    expect(result).not.toHaveProperty('wiki');
    expect(result).not.toHaveProperty('names');
    expect(result).not.toHaveProperty('capital');
    expect(result?.data).toEqual({ image: 'ok.jpg' });
  });

  it('keeps name histories and capital years as they are (read entry by entry later)', () => {
    // Real cities have capital years without a ruler: [869, 971, null]
    const city = {
      _id: 'Canasapura',
      name: 'Canasapura',
      type: 'c',
      year: 869,
      coo: [101.47, 14.55],
      names: [[null, 1100, 'Old name'], 'bad'],
      capital: [
        [869, 971, null],
        [null, null, null],
      ],
    };
    expect(sanitizeMarker(city)).toEqual(city);
  });

  it('decodes a name the API stored URL-encoded', () => {
    const person = {
      _id: 'Íñigo_of_Oña',
      name: '%C3%8D%C3%B1igo of O%C3%B1a',
      type: 'p',
      year: 1000,
      coo: [-3.4, 42.7],
      wiki: null,
    };
    expect(sanitizeMarker(person)?.name).toBe('Íñigo of Oña');
    // The id, which links and the article use, stays as it is. `wiki: null` is
    // removed as before: it is not a string.
    expect(sanitizeMarker(person)).toEqual({
      _id: 'Íñigo_of_Oña',
      name: 'Íñigo of Oña',
      type: 'p',
      year: 1000,
      coo: [-3.4, 42.7],
    });
    for (const [stored, shown] of [
      ['Al-Sha%60rani', 'Al-Sha`rani'],
      ['%C5%9Eah Sultan (daughter of Selim I)', 'Şah Sultan (daughter of Selim I)'],
      ['Aleksander Ma%C5%82ecki', 'Aleksander Małecki'],
      ['Al-Ma%CA%BFarri', 'Al-Maʿarri'],
      // Lower-case escapes, as some encoders write them
      ['Dromt%c3%b6n', 'Dromtön'],
    ]) {
      expect(sanitizeMarker({ ...person, name: stored })?.name, stored).toBe(shown);
    }
  });

  it('keeps a name that is not URL-encoded, or not a text once decoded', () => {
    for (const name of [
      'Battle of Hastings',
      'Íñigo of Oña',
      '',
      // A percent sign that starts no escape
      '100% Design',
      'Fifty %',
      '%',
      '%4',
      '%zz',
      // A percent sign that starts no escape next to an escape: not URL-encoded text
      '50% of %C3%96l',
      // Escapes that are not UTF-8 (Latin-1 "é", a lone continuation byte)
      'Caf%E9',
      '%80',
      // A line break, a NUL and a C1 control once decoded
      'First%0ASecond',
      'Name%00',
      'Name%C2%85',
    ]) {
      expect(sanitizeMarker({ ...marker, name })?.name, JSON.stringify(name)).toBe(name);
    }
  });

  it('decodes a name once', () => {
    // "%2541" is the encoded form of the text "%41", not of "A"
    expect(sanitizeMarker({ ...marker, name: '%2541' })?.name).toBe('%41');
    expect(sanitizeMarker({ ...marker, name: '50%25 of %C3%96l' })?.name).toBe('50% of Öl');
  });

  it('decodes the names of a whole response', () => {
    const result = sanitizeMarkers([
      marker,
      { _id: 'Dromtön', name: 'Dromt%C3%B6n', type: 'p', year: 1005 },
    ]);
    expect(result?.map((entry) => entry.name)).toEqual(['Battle of Hastings', 'Dromtön']);
  });

  it('drops entries that are not markers and repeated ids', () => {
    const result = sanitizeMarkers([marker, null, { ...marker, name: 'Again' }, { _id: 'x' }]);
    expect(result).toEqual([marker]);
  });

  it('returns null for a response that is not an array', () => {
    expect(sanitizeMarkers({ markers: [] })).toBeNull();
    expect(sanitizeMarkers(null)).toBeNull();
  });
});
