/**
 * StoryPictures rules (issue #17): order by distance to the year, the strip's
 * size and failed pictures, the kind filters and the links.
 */

import { describe, expect, it } from 'vitest';
import type { LinkedPicture, LinkedVideo } from '@/api/types';
import {
  STRIP_SIZE,
  galleryEntries,
  galleryList,
  kindCounts,
  nearestFirst,
  pictureKey,
  stripPictures,
  wikipediaArticleUrl,
  youtubeWatchUrl,
} from './StoryPictures.utils';

const picture = (
  name: string,
  year: number | undefined,
  kind: LinkedPicture['kind'] = 'people'
) => {
  const record: LinkedPicture = {
    name,
    kind,
    image: `https://upload.wikimedia.org/wikipedia/commons/a/ab/${name}.jpg`,
  };
  if (year !== undefined) record.year = year;
  return record;
};

const video = (name: string, year: number, youtubeId = 'xh5PBN8C-is'): LinkedVideo => ({
  name,
  year,
  youtubeId,
});

const names = (list: readonly { name: string }[]): string[] => list.map((record) => record.name);

describe('nearestFirst', () => {
  it('orders by distance to the year, in both directions, without a year last', () => {
    const list = [
      picture('Far', 700),
      picture('None', undefined),
      picture('After', 1020),
      picture('Before', 995),
    ];
    expect(names(nearestFirst(list, 1000, (record) => record.year))).toEqual([
      'Before',
      'After',
      'Far',
      'None',
    ]);
  });

  it('keeps the given order at the same distance, also for several without a year', () => {
    const list = [
      picture('NoneA', undefined),
      picture('Later', 1010),
      picture('Earlier', 990),
      picture('NoneB', undefined),
    ];
    expect(names(nearestFirst(list, 1000, (record) => record.year))).toEqual([
      'Later',
      'Earlier',
      'NoneA',
      'NoneB',
    ]);
  });

  it('does not change the list it is given', () => {
    const list = [picture('B', 900), picture('A', 1000)];
    nearestFirst(list, 1000, (record) => record.year);
    expect(names(list)).toEqual(['B', 'A']);
  });
});

describe('stripPictures', () => {
  const many = Array.from({ length: 14 }, (_, index) =>
    picture(`P${String(index)}`, 1000 + index * 10)
  );

  it(`takes the ${String(STRIP_SIZE)} pictures nearest to the year`, () => {
    const strip = stripPictures(many, 1135, new Set());
    expect(strip).toHaveLength(STRIP_SIZE);
    expect(names(strip).slice(0, 3)).toEqual(['P13', 'P12', 'P11']);
    expect(names(strip)).not.toContain('P0');
  });

  it('leaves a failed picture out, and the next nearest takes its place', () => {
    const failed = new Set([pictureKey(many[13] as LinkedPicture)]);
    const strip = stripPictures(many, 1135, failed);
    expect(names(strip)).not.toContain('P13');
    expect(strip).toHaveLength(STRIP_SIZE);
    expect(names(strip)).toContain('P3');
  });
});

describe('gallery', () => {
  const entries = galleryEntries(
    [
      picture('Basil', 1000),
      picture('Kleidion', 1014, 'battles'),
      picture('Vase', 600, 'artefacts'),
    ],
    [video('Documentary', 1005)]
  );

  it('counts the kinds that have entries, in the filter order', () => {
    expect(kindCounts(entries)).toEqual([
      { kind: 'people', count: 1 },
      { kind: 'battles', count: 1 },
      { kind: 'artefacts', count: 1 },
      { kind: 'videos', count: 1 },
    ]);
  });

  it('filters by kind and orders by distance to the year', () => {
    expect(galleryList(entries, null, 1010).map((entry) => entry.record.name)).toEqual([
      'Kleidion',
      'Documentary',
      'Basil',
      'Vase',
    ]);
    expect(galleryList(entries, 'videos', 1010).map((entry) => entry.type)).toEqual(['video']);
    expect(galleryList(entries, 'cities', 1010)).toEqual([]);
  });

  it('gives each entry its own key', () => {
    const keys = entries.map((entry) => entry.key);
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe('links', () => {
  it('builds the Wikipedia and YouTube addresses', () => {
    expect(wikipediaArticleUrl('Battle of Kleidion')).toBe(
      'https://en.wikipedia.org/wiki/Battle_of_Kleidion'
    );
    expect(wikipediaArticleUrl('AC/DC?')).toBe('https://en.wikipedia.org/wiki/AC%2FDC%3F');
    expect(youtubeWatchUrl('xh5PBN8C-is')).toBe('https://www.youtube.com/watch?v=xh5PBN8C-is');
  });
});
