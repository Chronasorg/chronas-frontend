import { describe, it, expect, afterEach, vi } from 'vitest';
import { collapseLeadingSlashes, replaceUrl } from './historyUrl';
import { updateQueryStringParameter } from './mapUtils';
import { clearURLParams, updateURLState } from './urlStateUtils';

/** Puts the test page at `path` on its own origin. */
function goTo(path: string): void {
  window.history.replaceState({}, '', `${window.location.origin}${path}`);
}

describe('replaceUrl', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    goTo('/');
  });

  it('replaces the hash and keeps the path', () => {
    goTo('/#/?year=1000');
    replaceUrl({ hash: '#/?year=1200' });
    expect(window.location.pathname).toBe('/');
    expect(window.location.hash).toBe('#/?year=1200');
  });

  it('replaces the query and keeps the hash', () => {
    goTo('/?a=1#section');
    replaceUrl({ search: '?b=2' });
    expect(window.location.search).toBe('?b=2');
    expect(window.location.hash).toBe('#section');
  });

  it('stays on the same origin when the path starts with two slashes', () => {
    // A relative `${pathname}#…` would be another host here, which the browser refuses
    goTo('//example.org/#/?year=1000');
    const origin = window.location.origin;
    expect(() => {
      window.history.replaceState({}, '', `${window.location.pathname}#/?year=1100`);
    }).toThrow();

    replaceUrl({ search: '', hash: '#/?year=1200' });
    expect(window.location.origin).toBe(origin);
    expect(window.location.pathname).toBe('//example.org/');
    expect(window.location.hash).toBe('#/?year=1200');
  });

  it('keeps the old address when the browser refuses the update', () => {
    goTo('/#/?year=1000');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(window.history, 'replaceState').mockImplementation(() => {
      throw new DOMException('refused', 'SecurityError');
    });
    expect(() => {
      replaceUrl({ hash: '#/?year=1200' });
    }).not.toThrow();
    expect(warn).toHaveBeenCalled();
  });
});

describe('URL writers on a path that starts with two slashes', () => {
  afterEach(() => {
    goTo('/');
  });

  it('updateQueryStringParameter writes the year', () => {
    goTo('//example.org/#/?year=1000');
    updateQueryStringParameter('year', '1500');
    expect(window.location.pathname).toBe('//example.org/');
    expect(window.location.hash).toBe('#/?year=1500');
  });

  it('updateURLState and clearURLParams write and remove the selection', () => {
    goTo('//example.org/#/?year=1000');
    updateURLState({ type: 'area', value: 'Athens' });
    expect(window.location.hash).toBe('#/?year=1000&type=area&value=Athens');
    clearURLParams(['type', 'value']);
    expect(window.location.hash).toBe('#/?year=1000');
    expect(window.location.pathname).toBe('//example.org/');
  });
});

describe('collapseLeadingSlashes', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    goTo('/');
  });

  it('gives a path that starts with two slashes one, and keeps the rest of the address', () => {
    goTo('//example.org/path/?a=1#/?year=1000&type=area&value=Athens');
    window.history.replaceState({ kept: true }, '', window.location.href);
    const origin = window.location.origin;

    collapseLeadingSlashes();

    expect(window.location.origin).toBe(origin);
    expect(window.location.pathname).toBe('/example.org/path/');
    expect(window.location.search).toBe('?a=1');
    expect(window.location.hash).toBe('#/?year=1000&type=area&value=Athens');
    expect(window.history.state).toEqual({ kept: true });
    // An address written relative to the path stays on the page now
    expect(() => {
      window.history.replaceState({}, '', `${window.location.pathname}#/?year=1100`);
    }).not.toThrow();
    expect(window.location.origin).toBe(origin);
  });

  it('collapses any number of leading slashes', () => {
    goTo('///example.org/#/');
    collapseLeadingSlashes();
    expect(window.location.pathname).toBe('/example.org/');
  });

  it('leaves every other path as it is', () => {
    const replaceState = vi.spyOn(window.history, 'replaceState');
    for (const path of ['/', '/index.html', '/a//b', '/%2F%2Fexample.org/']) {
      goTo(path);
      replaceState.mockClear();
      collapseLeadingSlashes();
      expect(replaceState, path).not.toHaveBeenCalled();
    }
  });

  it('keeps the address when the browser refuses the update', () => {
    goTo('//example.org/#/');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(window.history, 'replaceState').mockImplementation(() => {
      throw new DOMException('refused', 'SecurityError');
    });
    expect(() => {
      collapseLeadingSlashes();
    }).not.toThrow();
    expect(warn).toHaveBeenCalled();
  });
});
