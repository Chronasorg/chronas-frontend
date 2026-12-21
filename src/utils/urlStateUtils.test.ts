import { describe, it, expect, afterEach } from 'vitest';
import {
  mapHash,
  updateURLState,
  clearURLParams,
  parseURLState,
  getForeignSearch,
  isAppParam,
  getShareableURL,
} from './urlStateUtils';
import { getYearFromURL, updateQueryStringParameter } from './mapUtils';

/**
 * Regression tests for a visit to `chronas.org/` with no hash: mapUtils writes
 * `year`/`pos` into the plain query string, and selecting an area must not
 * overwrite them.
 */
describe('urlStateUtils with a plain query string (no hash)', () => {
  afterEach(() => {
    window.history.replaceState({}, '', '/');
  });

  it('keeps year and pos when the drawer params are added', () => {
    window.history.replaceState({}, '', '/?year=1200&pos=37,37,2.5');

    updateURLState({ type: 'area', value: 'BYZ' });

    expect(window.location.hash).toBe('');
    expect(parseURLState()).toMatchObject({
      year: 1200,
      pos: '37,37,2.5',
      type: 'area',
      value: 'BYZ',
    });
  });

  it('keeps year when the drawer params are cleared', () => {
    window.history.replaceState({}, '', '/?year=1200&type=area&value=BYZ');

    clearURLParams(['type', 'value']);

    expect(window.location.search).toBe('?year=1200');
  });

  it('writes into the same query string as updateQueryStringParameter', () => {
    window.history.replaceState({}, '', '/');

    updateQueryStringParameter('year', '800');
    updateURLState({ type: 'marker', value: 'm1' });
    updateQueryStringParameter('pos', '1,2,3');

    expect(parseURLState()).toMatchObject({ year: 800, type: 'marker', value: 'm1', pos: '1,2,3' });
  });

  it('still writes into the hash under HashRouter', () => {
    window.history.replaceState({}, '', '/#/?year=1000');

    updateURLState({ type: 'area', value: 'Athens' });

    expect(window.location.search).toBe('');
    expect(window.location.hash).toBe('#/?year=1000&type=area&value=Athens');
  });
});

/**
 * Campaign tags and click IDs are in front of the hash (`/?utm_source=x#/`).
 * Google Analytics reads them from there, so the functions that write the
 * app's state behind the hash must not drop them.
 */
describe('parameters of others in front of the hash', () => {
  afterEach(() => {
    window.history.replaceState({}, '', '/');
  });

  describe('getForeignSearch', () => {
    it('returns a query string without parameters of the app as it is', () => {
      expect(getForeignSearch('?utm_source=newsletter&utm_medium=email')).toBe(
        '?utm_source=newsletter&utm_medium=email'
      );
      // Not re-encoded: `%20` stays `%20`
      expect(getForeignSearch('?utm_campaign=winter%20sale&gclid=Cj0_x-y')).toBe(
        '?utm_campaign=winter%20sale&gclid=Cj0_x-y'
      );
    });

    it('removes the parameters of this app and of the legacy app', () => {
      expect(getForeignSearch('?utm_source=newsletter&year=1000&pos=1,2,3&gclid=abc')).toBe(
        '?utm_source=newsletter&gclid=abc'
      );
      expect(getForeignSearch('?position=1,2,3&fill=ruler&locale=de&fbclid=abc')).toBe(
        '?fbclid=abc'
      );
    });

    it('returns an empty string when nothing is left', () => {
      expect(getForeignSearch('')).toBe('');
      expect(getForeignSearch('?')).toBe('');
      expect(getForeignSearch('?year=1000&type=area&value=Athens')).toBe('');
    });

    it('reads the current URL by default', () => {
      window.history.replaceState({}, '', '/?utm_source=newsletter#/?year=1000');

      expect(getForeignSearch()).toBe('?utm_source=newsletter');
    });
  });

  describe('isAppParam', () => {
    it('knows the parameters of this app and of the legacy app', () => {
      for (const name of [
        'year',
        'type',
        'value',
        'limit',
        'pos',
        'color',
        'epics',
        'markersOff',
        'story',
      ]) {
        expect(isAppParam(name), name).toBe(true);
      }
      for (const name of ['position', 'fill', 'label', 'markers', 'locale', 'wiki']) {
        expect(isAppParam(name), name).toBe(true);
      }
    });

    it('does not claim campaign tags and click IDs', () => {
      for (const name of ['utm_source', 'utm_medium', 'utm_campaign', 'gclid', 'fbclid', 'ref']) {
        expect(isAppParam(name), name).toBe(false);
      }
    });
  });

  it('are kept by updateURLState and clearURLParams', () => {
    window.history.replaceState({}, '', '/?utm_source=newsletter&gclid=abc#/?year=1000');

    updateURLState({ type: 'area', value: 'Athens' });
    expect(window.location.search).toBe('?utm_source=newsletter&gclid=abc');
    expect(window.location.hash).toBe('#/?year=1000&type=area&value=Athens');

    clearURLParams(['type', 'value']);
    expect(window.location.search).toBe('?utm_source=newsletter&gclid=abc');
    expect(window.location.hash).toBe('#/?year=1000');
  });

  it('are kept by updateQueryStringParameter', () => {
    window.history.replaceState({}, '', '/?utm_source=newsletter#/');

    updateQueryStringParameter('year', '800');
    updateQueryStringParameter('pos', '1,2,3');

    expect(window.location.search).toBe('?utm_source=newsletter');
    expect(parseURLState()).toMatchObject({ year: 800, pos: '1,2,3' });
  });

  // `/?year=1000` gets a hash when the visitor clicks the logo. The year in
  // front of the hash is read first, so it must go with the first update.
  it('a parameter of the app left in front of the hash is dropped with the next update', () => {
    window.history.replaceState({}, '', '/?utm_source=newsletter&year=1000#/');

    updateQueryStringParameter('year', '1200');

    expect(window.location.search).toBe('?utm_source=newsletter');
    expect(getYearFromURL()).toBe(1200);

    window.history.replaceState({}, '', '/?year=1000#/');

    updateURLState({ year: 1300 });

    expect(window.location.search).toBe('');
    expect(getYearFromURL()).toBe(1300);
  });
});

/** The story's share link (issue #116): the URL with the year and the ruler of the story. */
describe('getShareableURL', () => {
  afterEach(() => {
    window.history.replaceState({}, '', '/');
  });

  it('is the address as it is without overrides', () => {
    window.history.replaceState({}, '', '/?utm_source=mail#/?year=1025&type=area&value=Thrace');
    expect(getShareableURL()).toBe(window.location.href);
  });

  it('replaces the year and adds story in the link only, behind the hash', () => {
    window.history.replaceState({}, '', '/?utm_source=mail#/?year=1025&type=area&value=Thrace');
    expect(getShareableURL({ year: 1300, story: 'BYZ' })).toBe(
      `${window.location.origin}/?utm_source=mail#/?year=1300&type=area&value=Thrace&story=BYZ`
    );
    expect(window.location.hash).toBe('#/?year=1025&type=area&value=Thrace');
  });

  it('writes the overrides into a plain query string (no hash)', () => {
    window.history.replaceState({}, '', '/?year=1025&type=area&value=Thrace');
    expect(getShareableURL({ year: 1300, story: 'BYZ' })).toBe(
      `${window.location.origin}/?year=1300&type=area&value=Thrace&story=BYZ`
    );
  });

  it('encodes a story id', () => {
    window.history.replaceState({}, '', '/#/?year=1025');
    const link = new URL(getShareableURL({ story: 'a&b=c #d' }));
    expect(new URLSearchParams(link.hash.slice(link.hash.indexOf('?') + 1)).get('story')).toBe(
      'a&b=c #d'
    );
  });
});

describe('parseURLState story', () => {
  afterEach(() => {
    window.history.replaceState({}, '', '/');
  });

  it('reads story, and leaves out an empty or overlong one', () => {
    window.history.replaceState({}, '', '/#/?type=area&value=Thrace&story=BYZ');
    expect(parseURLState().story).toBe('BYZ');
    window.history.replaceState({}, '', '/#/?type=area&value=Thrace&story=');
    expect(parseURLState().story).toBeUndefined();
    window.history.replaceState({}, '', `/#/?type=area&value=Thrace&story=${'x'.repeat(201)}`);
    expect(parseURLState().story).toBeUndefined();
  });
});

it('corrects the route once without decoding the query', () => {
  const query = '?year=1789&pos=1,2,3&type=area&value=A%252FB&story=BYZ';
  for (const route of ['#.', '#/%0a', '#/%0D', '#/%E2%80%A8', '#/%', '#article', '#//old', '#/']) {
    const next = mapHash(route + query);
    expect(next).toBe('#/' + query);
    expect(mapHash(next)).toBe(next);
  }
  expect(mapHash('')).toBe('');
});
