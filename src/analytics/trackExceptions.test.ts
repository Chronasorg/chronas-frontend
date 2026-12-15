import { describe, it, expect, beforeEach, afterEach, vi, type Mock } from 'vitest';
import {
  initExceptionTracking,
  MAX_EXCEPTIONS_PER_PAGE,
  resetExceptionTracking,
  trackException,
  trackRenderError,
} from './trackExceptions';

describe('exception tracking', () => {
  let gtag: Mock<(...args: unknown[]) => void>;

  beforeEach(() => {
    gtag = vi.fn<(...args: unknown[]) => void>();
    window.gtag = gtag;
  });

  afterEach(() => {
    resetExceptionTracking();
    delete window.gtag;
  });

  function descriptions(): string[] {
    return gtag.mock.calls.map((call) => (call[2] as { description: string }).description);
  }

  it('sends an exception event with description and fatal flag', () => {
    trackException('webgl context lost', true);

    expect(gtag).toHaveBeenCalledWith('event', 'exception', {
      description: 'webgl context lost',
      fatal: true,
    });
  });

  it('reports the same description only once per page load', () => {
    trackException('TypeError: boom');
    trackException('TypeError: boom');

    expect(gtag).toHaveBeenCalledTimes(1);
  });

  it('stops after the limit per page load', () => {
    for (let i = 0; i < MAX_EXCEPTIONS_PER_PAGE + 3; i++) {
      trackException(`error ${String(i)}`);
    }

    expect(gtag).toHaveBeenCalledTimes(MAX_EXCEPTIONS_PER_PAGE);
  });

  it('reports uncaught errors with the file and line, without the origin', () => {
    initExceptionTracking();

    window.dispatchEvent(
      new ErrorEvent('error', {
        error: new TypeError('map is undefined'),
        message: 'Uncaught TypeError: map is undefined',
        filename: `${window.location.origin}/assets/index-abc123.js?v=1`,
        lineno: 42,
      })
    );

    expect(descriptions()).toEqual(['TypeError: map is undefined (index-abc123.js:42)']);
  });

  it('falls back to the event message when there is no error object', () => {
    initExceptionTracking();

    window.dispatchEvent(new ErrorEvent('error', { message: 'Uncaught SyntaxError: bad token' }));

    expect(descriptions()).toEqual(['Uncaught SyntaxError: bad token']);
  });

  it('leaves out errors from scripts of another origin', () => {
    initExceptionTracking();

    for (const filename of [
      'chrome-extension://abcdefghijklmnop/content.js',
      'https://www.googletagmanager.com/gtag/js?id=G-TEST',
    ]) {
      window.dispatchEvent(
        new ErrorEvent('error', {
          error: new TypeError('not ours'),
          message: 'not ours',
          filename,
          lineno: 12,
        })
      );
    }

    expect(gtag).not.toHaveBeenCalled();
  });

  it('reports an error from a worker of this origin', () => {
    initExceptionTracking();

    window.dispatchEvent(
      new ErrorEvent('error', {
        error: new RangeError('tile too large'),
        filename: `blob:${window.location.origin}/3f2a`,
        lineno: 9,
      })
    );

    expect(descriptions()).toEqual(['RangeError: tile too large (3f2a:9)']);
  });

  it('leaves out the cross-origin "Script error." and the ResizeObserver notice', () => {
    initExceptionTracking();

    window.dispatchEvent(new ErrorEvent('error', { message: 'Script error.' }));
    window.dispatchEvent(
      new ErrorEvent('error', {
        message: 'ResizeObserver loop completed with undelivered notifications.',
      })
    );

    expect(gtag).not.toHaveBeenCalled();
  });

  it('keeps the reports for our own errors when noise comes first', () => {
    initExceptionTracking();

    for (let i = 0; i < MAX_EXCEPTIONS_PER_PAGE + 2; i++) {
      window.dispatchEvent(
        new ErrorEvent('error', {
          message: `extension error ${String(i)}`,
          filename: 'moz-extension://abc/inject.js',
        })
      );
    }
    window.dispatchEvent(
      new ErrorEvent('error', {
        error: new TypeError('map is undefined'),
        filename: `${window.location.origin}/assets/index-abc123.js`,
        lineno: 7,
      })
    );

    expect(descriptions()).toEqual(['TypeError: map is undefined (index-abc123.js:7)']);
  });

  it('replaces URLs in a message, so a query string cannot reach GA', () => {
    trackException(
      'TypeError: Failed to fetch https://api.chronas.org/v1/markers?search=secret now'
    );

    expect(descriptions()).toEqual(['TypeError: Failed to fetch <url> now']);
  });

  it('does not pass on a thrown string', () => {
    initExceptionTracking();

    const event = new Event('unhandledrejection') as Event & { reason?: unknown };
    event.reason = 'whatever the visitor typed';
    window.dispatchEvent(event);

    expect(descriptions()).toEqual(['unhandledrejection: string thrown']);
  });

  it('reports a render error with the name of the boundary that caught it', () => {
    trackRenderError(new TypeError('layer is undefined'), 'map', true);

    expect(gtag).toHaveBeenCalledWith('event', 'exception', {
      description: 'TypeError: layer is undefined [map]',
      fatal: true,
    });
  });

  it('reports unhandled promise rejections', () => {
    initExceptionTracking();

    const event = new Event('unhandledrejection') as Event & { reason?: unknown };
    event.reason = new Error('request failed');
    window.dispatchEvent(event);

    expect(descriptions()).toEqual(['unhandledrejection: Error: request failed']);
  });

  it('does not put a thrown object into the description', () => {
    initExceptionTracking();

    const event = new Event('unhandledrejection') as Event & { reason?: unknown };
    event.reason = { email: 'someone@example.org' };
    window.dispatchEvent(event);

    expect(descriptions()).toEqual(['unhandledrejection: non-error value thrown']);
  });

  it('installs its listeners only once', () => {
    initExceptionTracking();
    initExceptionTracking();

    window.dispatchEvent(new ErrorEvent('error', { message: 'once' }));

    expect(gtag).toHaveBeenCalledTimes(1);
  });
});
