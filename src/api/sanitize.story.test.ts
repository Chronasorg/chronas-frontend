/**
 * The checks of an entity's story data (issue #17): provinces per year and
 * the linked people, events, pictures and videos of getLinked.
 */
import { describe, it, expect } from 'vitest';
import {
  STORY_PROVINCE_LIMIT,
  STORY_RECORD_LIMIT,
  STORY_TEXT_LIMIT,
  STORY_YEAR_LIMIT,
  sanitizeInfluence,
  sanitizeLinkedItems,
  youtubeVideoId,
} from './sanitize';

const PICTURE = 'https://upload.wikimedia.org/wikipedia/commons/5/50/San_Bonifacio_IV_papa1.gif';
const PICTURE_2 = 'https://upload.wikimedia.org/wikipedia/commons/2/27/Anatolios.jpg';

function feature(properties: Record<string, unknown>, coordinates?: unknown): unknown {
  return {
    type: 'Feature',
    properties,
    geometry: coordinates === undefined ? { type: 'Point' } : { type: 'Point', coordinates },
  };
}

function person(extra: Record<string, unknown> = {}): unknown {
  return feature(
    { n: 'Justin II', w: 'Justin_II', y: 565, t: 'p', ct: 'marker', ...extra },
    [28.98, 41.01]
  );
}

function picture(extra: Record<string, unknown> = {}): unknown {
  return feature(
    {
      n: 'Pope Boniface IV',
      id: PICTURE,
      w: 'Pope_Boniface_IV',
      s: 0,
      y: 550,
      t: 'people',
      ct: 'metadata',
      ...extra,
    },
    [13.438, 42.047]
  );
}

function video(extra: Record<string, unknown> = {}): unknown {
  return feature({
    n: 'History of the Byzantine Empire',
    id: 'https://www.youtube.com/watch?v=xh5PBN8C-is',
    w: 'https://www.youtube.com/watch?v=xh5PBN8C-is',
    y: 896,
    t: 'v',
    ct: 'metadata',
    ...extra,
  });
}

describe('sanitizeInfluence', () => {
  it('keeps the provinces per year, sorted by year', () => {
    const data = {
      _id: 'a_ruler_BYZ',
      data: {
        influence: [
          { '409': [91, 871820, 8.07] },
          { '395': [0, 0, 0] },
          { '396': [89, 764579, 8.12] },
          { '-50': [3, 1000, 0.1] },
        ],
      },
    };
    expect(sanitizeInfluence(data)).toEqual([
      { year: -50, provinces: 3 },
      { year: 395, provinces: 0 },
      { year: 396, provinces: 89 },
      { year: 409, provinces: 91 },
    ]);
  });

  it('returns null without a data.influence list', () => {
    expect(sanitizeInfluence(null)).toBeNull();
    expect(sanitizeInfluence([])).toBeNull();
    expect(sanitizeInfluence({})).toBeNull();
    expect(sanitizeInfluence({ data: null })).toBeNull();
    expect(sanitizeInfluence({ data: { influence: {} } })).toBeNull();
    expect(sanitizeInfluence({ data: { influence: [] } })).toEqual([]);
  });

  it('drops malformed entries and keeps the rest', () => {
    const data = {
      data: {
        influence: [
          null,
          'x',
          [],
          { '400': 'many' },
          { '401': [] },
          { '402': [-1, 0, 0] },
          { '403': [1.5, 0, 0] },
          { '404': [Number.NaN, 0, 0] },
          { '405': [Infinity, 0, 0] },
          { '406': ['7', 0, 0] },
          { '1e3': [5, 0, 0] },
          { '407.5': [5, 0, 0] },
          { abc: [5, 0, 0] },
          { '': [5, 0, 0] },
          { '410': [12, 'not a number', null] },
        ],
      },
    };
    expect(sanitizeInfluence(data)).toEqual([{ year: 410, provinces: 12 }]);
  });

  it('keeps the first entry of a year and reads every key of an entry', () => {
    const data = {
      data: { influence: [{ '500': [4, 0, 0] }, { '500': [9, 0, 0], '501': [5, 0, 0] }] },
    };
    expect(sanitizeInfluence(data)).toEqual([
      { year: 500, provinces: 4 },
      { year: 501, provinces: 5 },
    ]);
  });

  it('drops years beyond the story limit instead of clamping them', () => {
    const data = {
      data: {
        influence: [
          { '-999999': [1, 0, 0] },
          { '999999': [2, 0, 0] },
          { [String(STORY_YEAR_LIMIT + 1)]: [3, 0, 0] },
          { [String(-STORY_YEAR_LIMIT)]: [4, 0, 0] },
          { [String(STORY_YEAR_LIMIT)]: [5, 0, 0] },
        ],
      },
    };
    expect(sanitizeInfluence(data)).toEqual([
      { year: -STORY_YEAR_LIMIT, provinces: 4 },
      { year: STORY_YEAR_LIMIT, provinces: 5 },
    ]);
  });

  it('drops a province count above the limit or beyond safe integers', () => {
    const data = {
      data: {
        influence: [
          { '700': [Number.MAX_VALUE, 0, 0] },
          { '701': [Number.MAX_SAFE_INTEGER + 2, 0, 0] },
          { '702': [STORY_PROVINCE_LIMIT + 1, 0, 0] },
          { '703': [STORY_PROVINCE_LIMIT, 0, 0] },
          { '704': [0, 0, 0] },
        ],
      },
    };
    expect(sanitizeInfluence(data)).toEqual([
      { year: 703, provinces: STORY_PROVINCE_LIMIT },
      { year: 704, provinces: 0 },
    ]);
  });

  it('treats prototype-named keys as ordinary, malformed years', () => {
    const influence = JSON.parse(
      '[{"__proto__": [5, 0, 0]}, {"constructor": [5, 0, 0]}, {"600": [7, 0, 0]}]'
    ) as unknown;
    expect(sanitizeInfluence({ data: { influence } })).toEqual([{ year: 600, provinces: 7 }]);
  });
});

describe('sanitizeLinkedItems', () => {
  it('returns null for a response that is not an object', () => {
    expect(sanitizeLinkedItems(null)).toBeNull();
    expect(sanitizeLinkedItems('x')).toBeNull();
    expect(sanitizeLinkedItems([])).toBeNull();
  });

  it('returns null for an object with neither a map nor a media list', () => {
    expect(sanitizeLinkedItems({})).toBeNull();
    expect(sanitizeLinkedItems({ error: 'Internal error' })).toBeNull();
    expect(sanitizeLinkedItems({ map: 'x', media: { a: 1 } })).toBeNull();
  });

  it('gives an empty list for one missing or malformed list', () => {
    const empty = { items: [], pictures: [], videos: [] };
    expect(sanitizeLinkedItems({ map: [], media: [] })).toEqual(empty);
    expect(sanitizeLinkedItems({ map: [] })).toEqual(empty);
    expect(sanitizeLinkedItems({ map: 'x', media: [] })).toEqual(empty);
    expect(sanitizeLinkedItems({ map: [person()], media: null })?.items).toHaveLength(1);
  });

  describe('people and events (map)', () => {
    it('keeps a person as the API sends it', () => {
      const result = sanitizeLinkedItems({ map: [person()], media: [] });
      expect(result?.items).toEqual([
        {
          name: 'Justin II',
          wiki: 'Justin_II',
          coordinates: [28.98, 41.01],
          kind: 'people',
          year: 565,
          content: 'marker',
        },
      ]);
    });

    it('keeps the id of a metadata entry such as a war', () => {
      const war = feature({
        n: 'Vandalic War',
        id: 'e_Vandalic_War',
        w: 'Vandalic_War',
        s: 0,
        y: 533,
        t: 'ew',
        ct: 'metadata',
      });
      expect(sanitizeLinkedItems({ map: [war] })?.items).toEqual([
        {
          name: 'Vandalic War',
          wiki: 'Vandalic_War',
          kind: 'wars',
          year: 533,
          content: 'metadata',
          id: 'e_Vandalic_War',
        },
      ]);
    });

    it('normalizes every kind code', () => {
      const codes = {
        p: 'people',
        r: 'religious',
        s: 'scholars',
        a: 'artists',
        m: 'military',
        e: 'explorers',
        b: 'battles',
        si: 'sieges',
        ew: 'wars',
        ei: 'events',
        ps: 'sources',
      };
      const map = Object.keys(codes).map((t) => person({ t }));
      expect(sanitizeLinkedItems({ map })?.items.map((item) => item.kind)).toEqual(
        Object.values(codes)
      );
    });

    it('drops a record without a name, a known kind or a year, and keeps the others', () => {
      const map = [
        null,
        'x',
        { properties: null },
        person({ n: '' }),
        person({ n: 42 }),
        person({ t: 'zz' }),
        person({ t: 7 }),
        person({ t: '__proto__' }),
        person({ t: 'constructor' }),
        person({ t: 'toString' }),
        person({ y: null }),
        person({ y: '565' }),
        person({ y: Number.NaN }),
        person({ n: 'Kept' }),
      ];
      const items = sanitizeLinkedItems({ map })?.items ?? [];
      expect(items.map((item) => item.name)).toEqual(['Kept']);
    });

    it('drops malformed optional fields, not the record', () => {
      const map = [
        feature({ n: 'A', y: 600, t: 'p', w: 5, ct: 'other', id: 'x' }, [200, 10]),
        feature({ n: 'B', y: 600, t: 'p', w: '' }, ['1', '2']),
        { type: 'Feature', properties: { n: 'C', y: 600, t: 'b' }, geometry: null },
        feature({ n: 'D', y: 600, t: 'p' }, [10, 95]),
      ];
      expect(sanitizeLinkedItems({ map })?.items).toEqual([
        { name: 'A', kind: 'people', year: 600 },
        { name: 'B', kind: 'people', year: 600 },
        { name: 'C', kind: 'battles', year: 600 },
        { name: 'D', kind: 'people', year: 600 },
      ]);
    });

    it('decodes a URL-encoded name like a marker name', () => {
      const items = sanitizeLinkedItems({
        map: [person({ n: '%C3%8D%C3%B1igo of O%C3%B1a' }), person({ n: '50% of %C3%96l' })],
      })?.items;
      expect(items?.map((item) => item.name)).toEqual(['Íñigo of Oña', '50% of %C3%96l']);
    });

    it('rounds years and drops a record whose year is beyond the limit', () => {
      const items = sanitizeLinkedItems({
        map: [
          person({ y: 1e9 }),
          person({ y: -1e9 }),
          person({ y: STORY_YEAR_LIMIT }),
          person({ y: 565.6, yd: 1e9 }),
        ],
      })?.items;
      expect(items?.map((item) => item.year)).toEqual([STORY_YEAR_LIMIT, 566]);
      expect(items?.[1]).not.toHaveProperty('death');
    });

    it('accepts names per language, a year of death and a source when they are valid', () => {
      const [item] =
        sanitizeLinkedItems({
          map: [
            person({
              names: { de: 'Justin II.', fr: 'Justin%20II', xx1: 'bad', en: '', ja: 5 },
              yd: 578,
              source: 'wikidata',
            }),
          ],
        })?.items ?? [];
      expect({ ...item?.names }).toEqual({ de: 'Justin II.', fr: 'Justin II' });
      expect(item?.death).toBe(578);
      expect(item?.source).toBe('wikidata');
    });

    it('leaves out invalid optional future fields', () => {
      const [item] =
        sanitizeLinkedItems({
          map: [person({ names: { xx1: 'bad' }, yd: 500, source: 'not a source!' })],
        })?.items ?? [];
      expect(item).toBeDefined();
      expect(item).not.toHaveProperty('names');
      expect(item).not.toHaveProperty('death');
      expect(item).not.toHaveProperty('source');
      const [other] =
        sanitizeLinkedItems({ map: [person({ names: 'x', yd: 'x', source: 3 })] })?.items ?? [];
      expect(other).not.toHaveProperty('names');
      expect(other).not.toHaveProperty('death');
      expect(other).not.toHaveProperty('source');
    });

    it('keeps names per language in a dictionary without a prototype', () => {
      const names = JSON.parse('{"__proto__": "x", "de": "Justin II."}') as unknown;
      const [item] = sanitizeLinkedItems({ map: [person({ names })] })?.items ?? [];
      expect(Object.getPrototypeOf(item?.names)).toBeNull();
      expect(Object.keys(item?.names ?? {})).toEqual(['de']);
    });
  });

  describe('pictures and videos (media)', () => {
    it('keeps a Wikimedia picture', () => {
      expect(sanitizeLinkedItems({ media: [picture()] })?.pictures).toEqual([
        {
          name: 'Pope Boniface IV',
          wiki: 'Pope_Boniface_IV',
          coordinates: [13.438, 42.047],
          kind: 'people',
          image: PICTURE,
          year: 550,
        },
      ]);
    });

    it('keeps only pictures on Wikimedia', () => {
      const media = [
        picture({ id: 'https://i.redd.it/bk8dydfc3c4y.jpg' }),
        picture({ id: 'http://i.imgur.com/orhbiR0.jpg' }),
        picture({ id: 'javascript:alert(1)' }),
        picture({ id: 5 }),
        picture({ id: PICTURE_2, n: 'Kept' }),
      ];
      expect(sanitizeLinkedItems({ media })?.pictures.map((p) => p.name)).toEqual(['Kept']);
    });

    it('normalizes the kinds of pictures and drops unknown ones', () => {
      const kinds = [
        'people',
        'battles',
        'battle',
        'artefacts',
        'cities',
        'misc',
        'ps',
        'zz',
        '__proto__',
        'hasOwnProperty',
      ];
      const media = kinds.map((t, index) =>
        picture({
          t,
          id: `https://upload.wikimedia.org/wikipedia/commons/a/ab/P${String(index)}.jpg`,
        })
      );
      expect(sanitizeLinkedItems({ media })?.pictures.map((p) => p.kind)).toEqual([
        'people',
        'battles',
        'battles',
        'artefacts',
        'cities',
        'misc',
        'sources',
      ]);
    });

    it('keeps a picture without a year or a place, and drops a second one of the same address', () => {
      const media = [picture({ y: null }), picture({ n: 'Again' })];
      const pictures = sanitizeLinkedItems({ media })?.pictures ?? [];
      expect(pictures).toHaveLength(1);
      expect(pictures[0]).not.toHaveProperty('year');
      const [noPlace] =
        sanitizeLinkedItems({ media: [feature({ n: 'X', id: PICTURE, t: 'misc' })] })?.pictures ??
        [];
      expect(noPlace).toEqual({ name: 'X', kind: 'misc', image: PICTURE });
    });

    it('drops a thumbnail of a file it already has, and the original after a thumbnail', () => {
      const thumb = (width: number, file: string): string =>
        `https://upload.wikimedia.org/wikipedia/commons/thumb/${file}/${String(width)}px-${file.split('/')[2] ?? ''}`;
      const media = [
        picture(),
        picture({ n: 'Thumb', id: thumb(250, '5/50/San_Bonifacio_IV_papa1.gif') }),
        picture({ n: 'Thumb 2', id: thumb(500, '2/27/Anatolios.jpg') }),
        picture({ n: 'Original 2', id: PICTURE_2 }),
      ];
      expect(sanitizeLinkedItems({ media })?.pictures.map((p) => p.name)).toEqual([
        'Pope Boniface IV',
        'Thumb 2',
      ]);
    });

    it('keeps a video with a YouTube id, without its address as a Wikipedia title', () => {
      expect(sanitizeLinkedItems({ media: [video()] })?.videos).toEqual([
        { name: 'History of the Byzantine Empire', youtubeId: 'xh5PBN8C-is', year: 896 },
      ]);
    });

    it('drops videos without a valid YouTube id, and a second one of the same id', () => {
      const media = [
        video({ id: 'https://vimeo.com/123', w: 'https://vimeo.com/123' }),
        video({ id: 'https://www.youtube.com/watch?v=short', w: '' }),
        video({ id: 'https://www.youtube.com.evil.example/watch?v=xh5PBN8C-is', w: null }),
        video({ id: 'https://youtu.be/w5zYpWcz1-E', n: 'Kept' }),
        video({ id: 'https://youtu.be/w5zYpWcz1-E', n: 'Again' }),
      ];
      expect(sanitizeLinkedItems({ media })?.videos.map((v) => v.name)).toEqual(['Kept']);
    });

    it('does not take a YouTube address as a picture', () => {
      const result = sanitizeLinkedItems({ media: [video({ t: 'people' })] });
      expect(result?.pictures).toEqual([]);
      expect(result?.videos).toEqual([]);
    });

    it('drops a malformed media record and keeps the others', () => {
      const media = [null, 3, { properties: [] }, picture({ n: '' }), picture({ t: 4 }), picture()];
      const result = sanitizeLinkedItems({ media });
      expect(result?.pictures).toHaveLength(1);
    });

    it('gives the HTTPS address of the original, never the stored address', () => {
      const thumb =
        'https://upload.wikimedia.org/wikipedia/commons/thumb/2/27/Anatolios.jpg/400px-Anatolios.jpg';
      const media = [
        picture({
          id: 'http://upload.wikimedia.org/wikipedia/commons/5/50/San_Bonifacio_IV_papa1.gif',
        }),
        picture({ n: 'Thumb', id: thumb }),
      ];
      expect(sanitizeLinkedItems({ media })?.pictures.map((p) => p.image)).toEqual([
        PICTURE,
        PICTURE_2,
      ]);
    });

    it('gives the widest delivered thumbnail of a scan a browser does not show', () => {
      const scan =
        'http://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Charter.tif/lossy-page1-400px-Charter.tif.jpg';
      const [kept] = sanitizeLinkedItems({ media: [picture({ id: scan })] })?.pictures ?? [];
      expect(kept?.image).toBe(
        'https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Charter.tif/lossy-page1-960px-Charter.tif.jpg'
      );
    });
  });

  describe('limits and visible text', () => {
    it(`keeps the first ${String(STORY_RECORD_LIMIT)} records of each list`, () => {
      const map = Array.from({ length: STORY_RECORD_LIMIT + 5 }, (_, i) =>
        person({ n: `P${String(i)}` })
      );
      const media = [
        ...Array.from({ length: STORY_RECORD_LIMIT + 5 }, (_, i) =>
          picture({
            n: `M${String(i)}`,
            id: `https://upload.wikimedia.org/wikipedia/commons/a/ab/F${String(i)}.jpg`,
          })
        ),
        video(),
      ];
      const result = sanitizeLinkedItems({ map, media });
      expect(result?.items).toHaveLength(STORY_RECORD_LIMIT);
      expect(result?.items.at(-1)?.name).toBe(`P${String(STORY_RECORD_LIMIT - 1)}`);
      expect(result?.pictures).toHaveLength(STORY_RECORD_LIMIT);
      // A full picture list does not stop the videos behind it.
      expect(result?.videos).toHaveLength(1);
    });

    it(`drops a record whose name is longer than ${String(STORY_TEXT_LIMIT)}`, () => {
      const atLimit = 'x'.repeat(STORY_TEXT_LIMIT);
      const map = [person({ n: atLimit }), person({ n: `${atLimit}x` })];
      expect(sanitizeLinkedItems({ map })?.items.map((i) => i.name)).toEqual([atLimit]);
      const [item] =
        sanitizeLinkedItems({ map: [person({ w: 'w'.repeat(STORY_TEXT_LIMIT + 1) })] })?.items ??
        [];
      expect(item?.name).toBe('Justin II');
      expect(item).not.toHaveProperty('wiki');
    });

    it('drops names without a visible character or with a control character, and trims', () => {
      const map = [
        person({ n: '   ' }),
        person({ n: '\u200B' }),
        person({ n: 'Justin\u0000II' }),
        person({ n: 'Justin%00II' }),
        person({ n: ' Justin\nII' }),
        person({ n: '  Leo III  ', w: ' \t ' }),
      ];
      const items = sanitizeLinkedItems({ map })?.items ?? [];
      // 'Justin%00II' stays encoded (decodeMarkerName does not decode to a control character).
      expect(items.map((i) => i.name)).toEqual(['Justin%00II', 'Leo III']);
      expect(items[1]).not.toHaveProperty('wiki');
    });

    it('drops such names per language and keeps at most 32 of them', () => {
      const names = Object.fromEntries(
        Array.from({ length: 40 }, (_, i) => [
          String.fromCharCode(97 + Math.floor(i / 26), 97 + (i % 26)),
          `N${String(i)}`,
        ])
      );
      names['aa'] = ' ';
      names['ab'] = 'A\u0007';
      const [item] = sanitizeLinkedItems({ map: [person({ names })] })?.items ?? [];
      const codes = Object.keys(item?.names ?? {});
      expect(codes).toHaveLength(32);
      expect(codes).not.toContain('aa');
      expect(codes).not.toContain('ab');
    });
  });
});

describe('youtubeVideoId', () => {
  it.each([
    ['https://www.youtube.com/watch?v=xh5PBN8C-is', 'xh5PBN8C-is'],
    ['http://youtube.com/watch?v=xh5PBN8C-is&t=10', 'xh5PBN8C-is'],
    ['https://m.youtube.com/watch?v=xh5PBN8C-is', 'xh5PBN8C-is'],
    ['https://youtu.be/w5zYpWcz1-E', 'w5zYpWcz1-E'],
    ['https://www.youtube.com/embed/w5zYpWcz1-E', 'w5zYpWcz1-E'],
    ['https://www.youtube.com/shorts/w5zYpWcz1-E', 'w5zYpWcz1-E'],
  ])('reads %s', (address, id) => {
    expect(youtubeVideoId(address)).toBe(id);
  });

  it.each([
    [undefined],
    [42],
    ['xh5PBN8C-is'],
    ['ftp://www.youtube.com/watch?v=xh5PBN8C-is'],
    ['https://user@www.youtube.com/watch?v=xh5PBN8C-is'],
    ['https://www.youtube.com:8080/watch?v=xh5PBN8C-is'],
    ['https://notyoutube.com/watch?v=xh5PBN8C-is'],
    ['https://www.youtube.com/watch?v=xh5PBN8C-is<script>'],
    ['https://www.youtube.com/watch'],
    ['https://youtu.be/w5zYpWcz1-E/extra'],
  ])('refuses %s', (address) => {
    expect(youtubeVideoId(address)).toBeUndefined();
  });
});
