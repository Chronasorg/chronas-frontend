import { describe, it, expect, beforeEach, afterEach, vi, type Mock } from 'vitest';
import {
  initExceptionTracking,
  MAX_EXCEPTIONS_PER_PAGE,
  resetExceptionTracking,
  trackException,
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
        filename: 'https://chronas.org/assets/index-abc123.js?v=1',
        lineno: 42,
      })
    );

    expect(descriptions()).toEqual(['TypeError: map is undefined (index-abc123.js:42)']);
  });

  it('falls back to the event message when there is no error object', () => {
    initExceptionTracking();

    window.dispatchEvent(new ErrorEvent('error', { message: 'Script error.' }));

    expect(descriptions()).toEqual(['Script error.']);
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
