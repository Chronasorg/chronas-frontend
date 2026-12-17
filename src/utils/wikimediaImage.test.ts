import { describe, it, expect } from 'vitest';
import {
  WIKIMEDIA_THUMBNAIL_WIDTHS,
  isWikimediaImage,
  wikimediaOriginal,
  wikimediaSources,
  wikimediaThumbnail,
} from './wikimediaImage';

const ORIGINAL = 'https://upload.wikimedia.org/wikipedia/commons/2/27/Anatolios.jpg';
const STORED_THUMBNAIL =
  'https://upload.wikimedia.org/wikipedia/commons/thumb/2/27/Anatolios.jpg/400px-Anatolios.jpg';

describe('wikimediaThumbnail', () => {
  it('asks for a delivered width of an original file', () => {
    expect(wikimediaThumbnail(ORIGINAL, 250)).toBe(
      'https://upload.wikimedia.org/wikipedia/commons/thumb/2/27/Anatolios.jpg/250px-Anatolios.jpg'
    );
  });

  it('replaces the width of a stored thumbnail that Wikimedia no longer delivers', () => {
    expect(wikimediaThumbnail(STORED_THUMBNAIL, 250)).toBe(
      'https://upload.wikimedia.org/wikipedia/commons/thumb/2/27/Anatolios.jpg/250px-Anatolios.jpg'
    );
    expect(
      wikimediaThumbnail(
        'https://upload.wikimedia.org/wikipedia/commons/thumb/0/03/The_Chronicle.jpg/1024px-The_Chronicle.jpg',
        960
      )
    ).toBe(
      'https://upload.wikimedia.org/wikipedia/commons/thumb/0/03/The_Chronicle.jpg/960px-The_Chronicle.jpg'
    );
  });

  it('takes the next delivered width up, and the largest one above that', () => {
    const width = (asked: number) =>
      /\/(\d+)px-/.exec(wikimediaThumbnail(ORIGINAL, asked) ?? '')?.[1];
    expect(width(1)).toBe('120');
    expect(width(120)).toBe('120');
    expect(width(121)).toBe('250');
    expect(width(400)).toBe('500');
    expect(width(960)).toBe('960');
    expect(width(5000)).toBe('960');
  });

  it('uses the smallest width for a width that is no number or not positive', () => {
    expect(wikimediaThumbnail(ORIGINAL, Number.NaN)).toContain('/120px-');
    expect(wikimediaThumbnail(ORIGINAL, Number.NEGATIVE_INFINITY)).toContain('/120px-');
    expect(wikimediaThumbnail(ORIGINAL, -5)).toContain('/120px-');
    expect(wikimediaThumbnail(ORIGINAL, 0)).toContain('/120px-');
  });

  it('uses the largest width for an infinite width', () => {
    expect(wikimediaThumbnail(ORIGINAL, Number.POSITIVE_INFINITY)).toContain('/960px-');
  });

  it('only ever asks for a width of the list', () => {
    for (let asked = 0; asked <= 1200; asked += 37) {
      const width = Number(/\/(\d+)px-/.exec(wikimediaThumbnail(ORIGINAL, asked) ?? '')?.[1]);
      expect(WIKIMEDIA_THUMBNAIL_WIDTHS).toContain(width);
    }
  });

  it('asks for a PNG of a drawing', () => {
    const flag =
      'https://upload.wikimedia.org/wikipedia/commons/5/58/Byzantine_imperial_flag%2C_14th_century%2C_square.svg';
    expect(wikimediaThumbnail(flag, 120)).toBe(
      'https://upload.wikimedia.org/wikipedia/commons/thumb/5/58/Byzantine_imperial_flag%2C_14th_century%2C_square.svg/120px-Byzantine_imperial_flag%2C_14th_century%2C_square.svg.png'
    );
    // A stored thumbnail of a drawing names the file without the `.png`.
    expect(
      wikimediaThumbnail(
        'https://upload.wikimedia.org/wikipedia/commons/thumb/5/58/Flag.svg/400px-Flag.svg.png',
        120
      )
    ).toBe('https://upload.wikimedia.org/wikipedia/commons/thumb/5/58/Flag.svg/120px-Flag.svg.png');
  });

  it('keeps the percent-encoding of the file name', () => {
    expect(
      wikimediaThumbnail(
        'https://upload.wikimedia.org/wikipedia/commons/b/b4/Diederik_VI_%28IV%29.jpg',
        250
      )
    ).toBe(
      'https://upload.wikimedia.org/wikipedia/commons/thumb/b/b4/Diederik_VI_%28IV%29.jpg/250px-Diederik_VI_%28IV%29.jpg'
    );
  });

  it('upgrades a stored http address and drops a query and a fragment', () => {
    expect(
      wikimediaThumbnail(
        'http://upload.wikimedia.org/wikipedia/commons/2/27/Anatolios.jpg?x=1#y',
        250
      )
    ).toBe(
      'https://upload.wikimedia.org/wikipedia/commons/thumb/2/27/Anatolios.jpg/250px-Anatolios.jpg'
    );
  });

  it('works for a wiki that keeps files of its own', () => {
    expect(
      wikimediaThumbnail('https://upload.wikimedia.org/wikipedia/en/a/ab/Cover.png', 250)
    ).toBe('https://upload.wikimedia.org/wikipedia/en/thumb/a/ab/Cover.png/250px-Cover.png');
  });

  it('keeps the form of a thumbnail Wikimedia rendered of a scan', () => {
    const rendered = (width: number) =>
      `https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Charter.tif/lossy-page1-${String(width)}px-Charter.tif.jpg`;
    expect(wikimediaThumbnail(rendered(400), 250)).toBe(rendered(250));
    expect(wikimediaThumbnail(rendered(400), 5000)).toBe(rendered(960));
    expect(
      wikimediaThumbnail(
        'https://upload.wikimedia.org/wikipedia/commons/thumb/c/c3/Map.pdf/page2-1024px-Map.pdf.jpg',
        300
      )
    ).toBe(
      'https://upload.wikimedia.org/wikipedia/commons/thumb/c/c3/Map.pdf/page2-330px-Map.pdf.jpg'
    );
  });

  it('refuses a scan without a rendered thumbnail, and a thumbnail of another file', () => {
    for (const url of [
      'https://upload.wikimedia.org/wikipedia/commons/a/ab/Charter.tif',
      'https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Charter.tif/lossy-page1-400px-Other.tif.jpg',
      'https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Charter.tif/evil-400px-Charter.tif.jpg',
      'https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Charter.tif/400px-Charter.tif',
      'https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Speech.ogg/400px-Speech.ogg.jpg.exe',
    ]) {
      expect(wikimediaThumbnail(url, 250)).toBeNull();
      expect(wikimediaOriginal(url)).toBeNull();
      expect(isWikimediaImage(url)).toBe(false);
    }
  });

  it('refuses a thumbnail address of a photo or a drawing whose thumbnail is of another file', () => {
    for (const url of [
      'https://upload.wikimedia.org/wikipedia/commons/thumb/2/27/Anatolios.jpg/250px-Other.jpg',
      'https://upload.wikimedia.org/wikipedia/commons/thumb/2/27/Anatolios.jpg/Anatolios.jpg',
      'https://upload.wikimedia.org/wikipedia/commons/thumb/2/27/Anatolios.jpg/anything',
      'https://upload.wikimedia.org/wikipedia/commons/thumb/2/27/Anatolios.jpg/lossy-page1-250px-Anatolios.jpg',
      'https://upload.wikimedia.org/wikipedia/commons/thumb/2/27/Anatolios.jpg/250px-Anatolios.jpg.png',
      'https://upload.wikimedia.org/wikipedia/commons/thumb/5/58/Flag.svg/250px-Flag.svg',
      'https://upload.wikimedia.org/wikipedia/commons/thumb/5/58/Flag.svg/250px-Other.svg.png',
    ]) {
      expect(wikimediaThumbnail(url, 250)).toBeNull();
      expect(wikimediaOriginal(url)).toBeNull();
      expect(wikimediaSources(url, 250)).toEqual([]);
      expect(isWikimediaImage(url)).toBe(false);
    }
  });

  it('gives null for every other value, never the value itself', () => {
    const others: unknown[] = [
      'https://i.redd.it/abzpztjxlu801.jpg',
      'https://upload.wikimedia.org.example.org/wikipedia/commons/2/27/Anatolios.jpg',
      'https://example.org/upload.wikimedia.org/wikipedia/commons/2/27/Anatolios.jpg',
      'https://commons.wikimedia.org/wiki/File:Anatolios.jpg',
      'https://upload.wikimedia.org/wikipedia/commons/archive/2/27/2020-Anatolios.jpg',
      // The second folder does not start with the first one.
      'https://upload.wikimedia.org/wikipedia/commons/2/37/Anatolios.jpg',
      // A thumbnail folder without the thumbnail's name, and an original with something behind it.
      'https://upload.wikimedia.org/wikipedia/commons/thumb/2/27/Anatolios.jpg',
      'https://upload.wikimedia.org/wikipedia/commons/2/27/Anatolios.jpg/250px-Anatolios.jpg',
      'https://user@upload.wikimedia.org/wikipedia/commons/2/27/Anatolios.jpg',
      'https://upload.wikimedia.org:8443/wikipedia/commons/2/27/Anatolios.jpg',
      'javascript:alert(1)',
      'not an address',
      '',
      null,
      undefined,
      42,
      { toString: () => ORIGINAL },
    ];
    for (const url of others) {
      expect(wikimediaThumbnail(url, 250)).toBeNull();
      expect(wikimediaOriginal(url)).toBeNull();
      expect(isWikimediaImage(url)).toBe(false);
    }
  });
});

describe('wikimediaOriginal', () => {
  it('gives the file a stored thumbnail was made from', () => {
    expect(wikimediaOriginal(STORED_THUMBNAIL)).toBe(ORIGINAL);
    expect(
      wikimediaOriginal(
        'https://upload.wikimedia.org/wikipedia/commons/thumb/5/58/Flag.svg/400px-Flag.svg.png'
      )
    ).toBe('https://upload.wikimedia.org/wikipedia/commons/5/58/Flag.svg');
  });

  it('has no original to show for a rendered scan', () => {
    expect(
      wikimediaOriginal(
        'https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Charter.tif/lossy-page1-400px-Charter.tif.jpg'
      )
    ).toBeNull();
  });

  it('keeps an original, over HTTPS', () => {
    expect(wikimediaOriginal(ORIGINAL)).toBe(ORIGINAL);
    expect(wikimediaOriginal(ORIGINAL.replace('https:', 'http:'))).toBe(ORIGINAL);
  });
});

describe('wikimediaSources', () => {
  it('tries the original after the thumbnail of a photo or a drawing', () => {
    expect(wikimediaSources(STORED_THUMBNAIL, 400)).toEqual([
      'https://upload.wikimedia.org/wikipedia/commons/thumb/2/27/Anatolios.jpg/500px-Anatolios.jpg',
      ORIGINAL,
    ]);
    expect(
      wikimediaSources('https://upload.wikimedia.org/wikipedia/commons/5/58/Flag.svg', 120)
    ).toEqual([
      'https://upload.wikimedia.org/wikipedia/commons/thumb/5/58/Flag.svg/120px-Flag.svg.png',
      'https://upload.wikimedia.org/wikipedia/commons/5/58/Flag.svg',
    ]);
  });

  it('tries the smaller delivered widths of a rendered scan, widest first', () => {
    const rendered = (width: number) =>
      `https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Charter.tif/lossy-page1-${String(width)}px-Charter.tif.jpg`;
    expect(wikimediaSources(rendered(1024), 400)).toEqual([
      rendered(500),
      rendered(330),
      rendered(250),
      rendered(120),
    ]);
    expect(wikimediaSources(rendered(400), 100)).toEqual([rendered(120)]);
  });

  it('without the original, tries only the delivered widths up to the one asked for', () => {
    const thumb = (width: number) =>
      `https://upload.wikimedia.org/wikipedia/commons/thumb/2/27/Anatolios.jpg/${String(width)}px-Anatolios.jpg`;
    expect(wikimediaSources(STORED_THUMBNAIL, 250, { original: false })).toEqual([
      thumb(250),
      thumb(120),
    ]);
    expect(wikimediaSources(ORIGINAL, 250, { original: false })).not.toContain(ORIGINAL);
    expect(
      wikimediaSources('https://upload.wikimedia.org/wikipedia/commons/5/58/Flag.svg', 120, {
        original: false,
      })
    ).toEqual([
      'https://upload.wikimedia.org/wikipedia/commons/thumb/5/58/Flag.svg/120px-Flag.svg.png',
    ]);
  });

  it('is empty for a value that is no picture', () => {
    expect(wikimediaSources('https://i.redd.it/abzpztjxlu801.jpg', 250)).toEqual([]);
    expect(wikimediaSources(null, 250)).toEqual([]);
  });
});

describe('isWikimediaImage', () => {
  it('accepts photos, scans and drawings on upload.wikimedia.org', () => {
    expect(isWikimediaImage(ORIGINAL)).toBe(true);
    expect(isWikimediaImage(STORED_THUMBNAIL)).toBe(true);
    expect(isWikimediaImage('https://upload.wikimedia.org/wikipedia/commons/5/50/Papa.gif')).toBe(
      true
    );
    expect(isWikimediaImage('https://upload.wikimedia.org/wikipedia/commons/5/58/Flag.svg')).toBe(
      true
    );
    expect(isWikimediaImage('https://upload.wikimedia.org/wikipedia/commons/5/58/PHOTO.JPEG')).toBe(
      true
    );
    expect(
      isWikimediaImage(
        'https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Charter.tif/lossy-page1-400px-Charter.tif.jpg'
      )
    ).toBe(true);
  });

  it('refuses files that are no picture and values that are no text', () => {
    expect(
      isWikimediaImage('https://upload.wikimedia.org/wikipedia/commons/a/ab/Charter.tif')
    ).toBe(false);
    expect(isWikimediaImage('https://upload.wikimedia.org/wikipedia/commons/a/ab/Speech.ogg')).toBe(
      false
    );
    expect(isWikimediaImage('https://www.youtube.com/watch?v=xh5PBN8C-is')).toBe(false);
    expect(isWikimediaImage(null)).toBe(false);
    expect(isWikimediaImage(undefined)).toBe(false);
    expect(isWikimediaImage(42)).toBe(false);
    expect(isWikimediaImage({ toString: () => ORIGINAL })).toBe(false);
  });
});
