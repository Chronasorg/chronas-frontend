import { describe, it, expect, afterEach } from 'vitest';
import { getLegacyLocaleParam, migrateLegacyUrl, translateLegacyUrl } from './legacyUrl';
import { parseURLState } from './urlStateUtils';
import { getPositionFromURL, updateQueryStringParameter } from './mapUtils';

/** Splits a URL like `/?a=1#/article` into the parts of `window.location`. */
function parts(url: string) {
  const { pathname, search, hash } = new URL(url, 'https://chronas.org');
  return { pathname, search, hash };
}

/** Query parameters behind the hash of a translated URL, as an object. */
function hashQuery(url: string | null) {
  expect(url).not.toBeNull();
  const hash = new URL(url ?? '', 'https://chronas.org').hash;
  return Object.fromEntries(new URLSearchParams(hash.slice(hash.indexOf('?') + 1)));
}

describe('translateLegacyUrl', () => {
  it('moves the query of a legacy link behind the hash and keeps the route', () => {
    const url = translateLegacyUrl(parts('/?year=1789&type=area&value=France#/article'));

    expect(url).toBe('/#/article?year=1789&type=area&value=France');
  });

  it('renames position to pos and fill to color', () => {
    const url = translateLegacyUrl(parts('/?year=1789&fill=religion&position=48.5,2.3,4.5#/'));

    expect(hashQuery(url)).toEqual({ year: '1789', color: 'religion', pos: '48.5,2.3,4.5' });
  });

  it('translates a complete link as the legacy app wrote it', () => {
    const url = translateLegacyUrl(
      parts(
        '/?year=1789&epics=&markers=a,ar,at&limit=2000&type=area&fill=ruler&label=ruler' +
          '&value=France&locale=en&position=37,37,2.5#/article'
      )
    );

    expect(url?.startsWith('/#/article?')).toBe(true);
    expect(hashQuery(url)).toEqual({
      year: '1789',
      epics: '',
      markers: 'a,ar,at',
      limit: '2000',
      type: 'area',
      color: 'ruler',
      label: 'ruler',
      value: 'France',
      pos: '37,37,2.5',
    });
  });

  it('removes locale from the URL', () => {
    expect(translateLegacyUrl(parts('/?locale=de#/'))).toBe('/#/');
    expect(translateLegacyUrl(parts('/?locale=de'))).toBe('/');
    expect(translateLegacyUrl(parts('/#/?year=1000&locale=de'))).toBe('/#/?year=1000');
  });

  it('keeps the current name when a link has both names', () => {
    const url = translateLegacyUrl(parts('/?pos=1,2,3&position=4,5,6&color=culture&fill=ruler#/'));

    expect(hashQuery(url)).toEqual({ pos: '1,2,3', color: 'culture' });
  });

  it('drops an empty legacy parameter instead of writing an empty one', () => {
    const url = translateLegacyUrl(parts('/?year=1000&fill=&position=#/'));

    expect(hashQuery(url)).toEqual({ year: '1000' });
  });

  it('renames the parameters in place when the URL has no hash', () => {
    const url = translateLegacyUrl(parts('/?year=1789&fill=culture&position=10,20,3'));

    expect(url).toBe('/?year=1789&pos=10%2C20%2C3&color=culture');
  });

  it('renames legacy parameters that are already behind the hash', () => {
    const url = translateLegacyUrl(parts('/#/?year=1789&position=10,20,3'));

    expect(hashQuery(url)).toEqual({ year: '1789', pos: '10,20,3' });
  });

  it('lets a parameter in front of the hash win over the same one behind it', () => {
    const url = translateLegacyUrl(parts('/?year=1789#/?year=1500&type=area'));

    expect(hashQuery(url)).toEqual({ year: '1789', type: 'area' });
  });

  it('keeps special characters in values', () => {
    const url = translateLegacyUrl(parts('/?type=area&value=Holy%20Roman%20Empire%20%26%20Co#/'));

    expect(hashQuery(url)).toEqual({ type: 'area', value: 'Holy Roman Empire & Co' });
  });

  it('keeps the path of the page', () => {
    expect(translateLegacyUrl(parts('/index.html?year=5#/discover'))).toBe(
      '/index.html#/discover?year=5'
    );
  });

  it('returns null for URLs of this app', () => {
    for (const url of [
      '/',
      '/#/',
      '/?year=1000',
      '/?year=1000&pos=37,37,2.5&color=religion',
      '/#/?year=1000&type=area&value=Athens&pos=37,37,2.5&color=religion',
      '/#/article',
    ]) {
      expect(translateLegacyUrl(parts(url)), url).toBeNull();
    }
  });
});

describe('getLegacyLocaleParam', () => {
  it('reads locale in front of the hash', () => {
    expect(getLegacyLocaleParam(parts('/?year=1789&locale=de#/article'))).toBe('de');
  });

  it('reads locale behind the hash', () => {
    expect(getLegacyLocaleParam(parts('/#/?year=1789&locale=fr'))).toBe('fr');
  });

  it('returns null without a locale parameter', () => {
    expect(getLegacyLocaleParam(parts('/?year=1789#/article'))).toBeNull();
    expect(getLegacyLocaleParam(parts('/'))).toBeNull();
  });
});

describe('migrateLegacyUrl', () => {
  afterEach(() => {
    window.history.replaceState({}, '', '/');
  });

  it('rewrites a legacy link so the URL readers find year, selection, position and color', () => {
    window.history.replaceState(
      {},
      '',
      '/?year=1789&type=area&value=France&fill=religion&locale=de&position=48.5,2.3,4.5#/article'
    );

    migrateLegacyUrl();

    expect(window.location.search).toBe('');
    expect(window.location.hash.startsWith('#/article?')).toBe(true);
    expect(parseURLState()).toEqual({
      year: 1789,
      type: 'area',
      value: 'France',
      color: 'religion',
      pos: '48.5,2.3,4.5',
    });
    expect(getPositionFromURL()).toEqual({ latitude: 48.5, longitude: 2.3, zoom: 4.5 });
  });

  it('keeps the selection when the app updates the URL afterwards', () => {
    // Without the migration the first update dropped everything in front of the hash
    window.history.replaceState({}, '', '/?year=1789&type=area&value=France#/');

    migrateLegacyUrl();
    updateQueryStringParameter('pos', '1,2,3');

    expect(parseURLState()).toEqual({ year: 1789, type: 'area', value: 'France', pos: '1,2,3' });
  });

  it('leaves a URL of this app untouched', () => {
    window.history.replaceState({ kept: true }, '', '/#/?year=1000&type=area&value=Athens');

    migrateLegacyUrl();

    expect(window.location.hash).toBe('#/?year=1000&type=area&value=Athens');
    expect(window.history.state).toEqual({ kept: true });
  });
});
