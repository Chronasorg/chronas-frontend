/**
 * The rules of the pictures of an entity's story (issue #17), as in
 * docs/mockups/empire-story.html:
 *
 * - The strip shows up to STRIP_SIZE pictures (Wikimedia only, no videos),
 *   nearest to the selected year first; a picture without a year comes last.
 *   Records at the same distance keep the API's order.
 * - The gallery shows pictures and videos in the same order, GALLERY_PAGE at a
 *   time, filtered by kind; it offers only the kinds that have entries.
 * - A picture that loaded from none of its addresses is left out everywhere,
 *   so the next one takes its place.
 */

import type { LinkedPicture, LinkedPictureKind, LinkedVideo } from '@/api/types';

/** The most pictures the strip shows. */
export const STRIP_SIZE = 10;
/** How many entries the gallery shows first and adds with each "Show more". */
export const GALLERY_PAGE = 12;
/** The width the tiles ask Wikimedia for (104 CSS pixels at twice the density, rounded up). */
export const TILE_WIDTH = 250;
/** The width the picture view asks Wikimedia for (its widest delivered thumbnail). */
export const VIEW_WIDTH = 960;

/** The kind of a gallery entry: the kind of a picture, or `videos`. */
export type GalleryKind = LinkedPictureKind | 'videos';

/** The kind filters of the gallery, in the order they are shown, behind "All". */
export const GALLERY_KINDS: readonly GalleryKind[] = [
  'people',
  'battles',
  'artefacts',
  'cities',
  'sources',
  'videos',
  'misc',
];

/** A picture or a video of the gallery, with a key unique in the story. */
export type GalleryEntry =
  | { type: 'picture'; key: string; kind: LinkedPictureKind; record: LinkedPicture }
  | { type: 'video'; key: string; kind: 'videos'; record: LinkedVideo };

/** The key of a picture: its address, which the API layer keeps unique per story. */
export function pictureKey(picture: LinkedPicture): string {
  return `picture:${picture.image}`;
}

/** The pictures and videos as gallery entries, pictures first, each list in the API's order. */
export function galleryEntries(
  pictures: readonly LinkedPicture[],
  videos: readonly LinkedVideo[]
): GalleryEntry[] {
  return [
    ...pictures.map((record): GalleryEntry => ({
      type: 'picture',
      key: pictureKey(record),
      kind: record.kind,
      record,
    })),
    ...videos.map((record): GalleryEntry => ({
      type: 'video',
      key: `video:${record.youtubeId}`,
      kind: 'videos',
      record,
    })),
  ];
}

/** How far `recordYear` is from `year`; a record without a year is the farthest. */
export function yearDistance(recordYear: number | undefined, year: number): number {
  return recordYear === undefined ? Infinity : Math.abs(recordYear - year);
}

/**
 * The records nearest to `year` first (`yearOf` reads a record's year); at the
 * same distance in their given order.
 */
export function nearestFirst<T>(
  list: readonly T[],
  year: number,
  yearOf: (record: T) => number | undefined
): T[] {
  return list
    .map((record, index) => ({ record, index, distance: yearDistance(yearOf(record), year) }))
    .sort((a, b) => a.distance - b.distance || a.index - b.index)
    .map(({ record }) => record);
}

/** The pictures of the strip: the STRIP_SIZE pictures nearest to `year` that did not fail. */
export function stripPictures(
  pictures: readonly LinkedPicture[],
  year: number,
  failed: ReadonlySet<string>
): LinkedPicture[] {
  return nearestFirst(
    pictures.filter((picture) => !failed.has(pictureKey(picture))),
    year,
    (picture) => picture.year
  ).slice(0, STRIP_SIZE);
}

/** The number of entries per kind, for the kinds in GALLERY_KINDS that have any. */
export function kindCounts(
  entries: readonly GalleryEntry[]
): { kind: GalleryKind; count: number }[] {
  return GALLERY_KINDS.map((kind) => ({
    kind,
    count: entries.filter((entry) => entry.kind === kind).length,
  })).filter(({ count }) => count > 0);
}

/** The entries of `kind` (all for `null`), nearest to `year` first. */
export function galleryList(
  entries: readonly GalleryEntry[],
  kind: GalleryKind | null,
  year: number
): GalleryEntry[] {
  const filtered = kind === null ? entries : entries.filter((entry) => entry.kind === kind);
  return nearestFirst(filtered, year, (entry) => entry.record.year);
}

/** The English Wikipedia article of a title, as the panel's own article. */
export function wikipediaArticleUrl(title: string): string {
  return `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}`;
}

/** The YouTube page of a video id (checked by the API layer: 11 characters). */
export function youtubeWatchUrl(youtubeId: string): string {
  return `https://www.youtube.com/watch?v=${encodeURIComponent(youtubeId)}`;
}
