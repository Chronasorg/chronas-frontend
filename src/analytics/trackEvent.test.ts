import {
  describe,
  it,
  expect,
  beforeEach,
  afterEach,
  vi,
  type Mock,
  type MockInstance,
} from 'vitest';
import {
  BUNDLE_DELAY_MS,
  cancelBundledEvent,
  flushBundledEvents,
  hasBundledEvent,
  RESERVED_PARAMS,
  RESERVED_PREFIXES,
  trackEvent,
  trackEventBundled,
  type AnalyticsParams,
} from './trackEvent';

describe('trackEvent', () => {
  afterEach(() => {
    delete window.gtag;
  });

  it('does nothing when Google Analytics is not loaded', () => {
    delete window.gtag;

    expect(() => trackEvent('support_open')).not.toThrow();
  });

  it('sends a GA4 event with its parameters', () => {
    const gtag = vi.fn();
    window.gtag = gtag;

    trackEvent('select_area', { area_id: 'Athens', year: -431, from_map: true });

    expect(gtag).toHaveBeenCalledTimes(1);
    expect(gtag).toHaveBeenCalledWith('event', 'select_area', {
      area_id: 'Athens',
      year: -431,
      from_map: true,
    });
  });

  it('sends an empty parameter object when there are no parameters', () => {
    const gtag = vi.fn();
    window.gtag = gtag;

    trackEvent('support_open');

    expect(gtag).toHaveBeenCalledWith('event', 'support_open', {});
  });

  it('leaves out undefined parameters', () => {
    const gtag = vi.fn();
    window.gtag = gtag;

    trackEvent('layer_change', { layer: 'basemap', layer_value: undefined });

    expect(gtag).toHaveBeenCalledWith('event', 'layer_change', { layer: 'basemap' });
  });

  describe('parameter names Google Analytics reads for itself', () => {
    let consoleError: MockInstance<typeof console.error>;

    beforeEach(() => {
      consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    });

    afterEach(() => {
      consoleError.mockRestore();
    });

    it.each([...RESERVED_PARAMS, ...RESERVED_PREFIXES.map((prefix) => `${prefix}custom`)])(
      'leaves out %s and says so',
      (name) => {
        const gtag = vi.fn();
        window.gtag = gtag;

        // The type refuses a computed key; the cast stands for a caller that got around it.
        trackEvent('select_area', {
          area_id: 'Athens',
          [name]: 'map',
        } as unknown as AnalyticsParams);

        expect(gtag).toHaveBeenCalledWith('event', 'select_area', { area_id: 'Athens' });
        expect(consoleError).toHaveBeenCalledTimes(1);
        expect(consoleError.mock.calls[0]?.[0]).toContain(`select_area`);
        expect(consoleError.mock.calls[0]?.[0]).toContain(`"${name}"`);
      }
    );

    it('leaves out a number named value, which would count as money', () => {
      const gtag = vi.fn();
      window.gtag = gtag;

      trackEvent('layer_change', {
        layer: 'marker_limit',
        value: 300,
      } as unknown as AnalyticsParams);

      expect(gtag).toHaveBeenCalledWith('event', 'layer_change', { layer: 'marker_limit' });
    });

    it('does not accept an object whose names the type cannot see', () => {
      const gtag = vi.fn();
      window.gtag = gtag;
      const params: Record<string, string | number> = { layer: 'basemap', source: 'map' };

      // @ts-expect-error a Record<string, …> could hold a reserved name
      trackEvent('layer_change', params);

      expect(gtag).toHaveBeenCalledWith('event', 'layer_change', { layer: 'basemap' });
      expect(consoleError).toHaveBeenCalledTimes(1);
    });

    it('says so without Google Analytics too, as on the dev server', () => {
      delete window.gtag;

      trackEvent('select_area', { source: 'map' } as unknown as AnalyticsParams);

      expect(consoleError).toHaveBeenCalledTimes(1);
    });

    it('says nothing about a reserved name without a value', () => {
      window.gtag = vi.fn();

      trackEvent('layer_change', {
        layer: 'basemap',
        value: undefined,
      } as unknown as AnalyticsParams);

      expect(consoleError).not.toHaveBeenCalled();
    });

    it('does not accept a reserved name at compile time', () => {
      window.gtag = vi.fn();

      // @ts-expect-error `source` would be read as the visit's traffic source
      trackEvent('select_area', { source: 'map' });
      // @ts-expect-error `language` would replace the browser language of the event
      trackEvent('language_change', { language: 'de' });
      // @ts-expect-error Google Analytics keeps the `ga_` prefix for itself
      trackEvent('select_area', { ga_area: 'Athens' });

      trackEvent('select_area', { method: 'map' });
      trackEvent('language_change', { new_language: 'de', previous_language: 'en' });
      expect(window.gtag).toHaveBeenCalledTimes(5);
      expect(window.gtag).toHaveBeenLastCalledWith('event', 'language_change', {
        new_language: 'de',
        previous_language: 'en',
      });
    });
  });

  it('cuts string parameters at 100 characters', () => {
    const gtag = vi.fn();
    window.gtag = gtag;

    trackEvent('exception', { description: 'x'.repeat(250) });

    const params = gtag.mock.calls[0]?.[2] as { description: string };
    expect(params.description).toHaveLength(100);
  });

  it('does not let a failing gtag break the caller', () => {
    window.gtag = () => {
      throw new Error('blocked');
    };

    expect(() => trackEvent('share_copy')).not.toThrow();
  });
});

describe('trackEventBundled', () => {
  let gtag: Mock<(...args: unknown[]) => void>;

  beforeEach(() => {
    vi.useFakeTimers();
    gtag = vi.fn<(...args: unknown[]) => void>();
    window.gtag = gtag;
  });

  afterEach(() => {
    cancelBundledEvent('year_change');
    cancelBundledEvent('marker_limit');
    vi.useRealTimers();
    delete window.gtag;
  });

  it('sends nothing before the action has paused', () => {
    trackEventBundled('year_change', { year: 1500 });
    vi.advanceTimersByTime(BUNDLE_DELAY_MS - 1);

    expect(gtag).not.toHaveBeenCalled();
  });

  it('sends the event once the action has paused', () => {
    trackEventBundled('year_change', { year: 1500 });
    vi.advanceTimersByTime(BUNDLE_DELAY_MS);

    expect(gtag).toHaveBeenCalledTimes(1);
    expect(gtag).toHaveBeenCalledWith('event', 'year_change', { year: 1500 });
  });

  it('bundles a quick series into one event with the last parameters', () => {
    for (const year of [1000, 1100, 1200, 1300, 1400]) {
      trackEventBundled('year_change', { year });
      vi.advanceTimersByTime(BUNDLE_DELAY_MS / 4);
    }
    vi.advanceTimersByTime(BUNDLE_DELAY_MS);

    expect(gtag).toHaveBeenCalledTimes(1);
    expect(gtag).toHaveBeenCalledWith('event', 'year_change', { year: 1400 });
  });

  it('sends separate events for actions that are further apart', () => {
    trackEventBundled('year_change', { year: 1000 });
    vi.advanceTimersByTime(BUNDLE_DELAY_MS);
    trackEventBundled('year_change', { year: 1789 });
    vi.advanceTimersByTime(BUNDLE_DELAY_MS);

    expect(gtag.mock.calls.map((call) => (call[2] as { year: number }).year)).toEqual([1000, 1789]);
  });

  it('bundles per key, so different actions do not replace each other', () => {
    trackEventBundled('year_change', { year: 1500 });
    trackEventBundled('layer_change', { layer: 'marker_limit', layer_value: 300 }, 'marker_limit');
    vi.advanceTimersByTime(BUNDLE_DELAY_MS);

    expect(gtag.mock.calls.map((call) => call[1])).toEqual(['year_change', 'layer_change']);
  });

  it('drops a pending event when it is cancelled', () => {
    trackEventBundled('year_change', { year: 1500 });
    cancelBundledEvent('year_change');
    vi.advanceTimersByTime(BUNDLE_DELAY_MS * 2);

    expect(gtag).not.toHaveBeenCalled();
  });

  it('reads the parameters when the event is sent, if given a function', () => {
    let results = 1;
    trackEventBundled('search', () => ({ query_length: 4, result_count: results }));
    results = 4;
    vi.advanceTimersByTime(BUNDLE_DELAY_MS);

    expect(gtag).toHaveBeenCalledWith('event', 'search', { query_length: 4, result_count: 4 });
    cancelBundledEvent('search');
  });

  it('tells whether an event is still waiting', () => {
    expect(hasBundledEvent('year_change')).toBe(false);
    trackEventBundled('year_change', { year: 1500 });
    expect(hasBundledEvent('year_change')).toBe(true);
    vi.advanceTimersByTime(BUNDLE_DELAY_MS);
    expect(hasBundledEvent('year_change')).toBe(false);
  });

  it('sends waiting events at once when the page is closed, and only once', () => {
    trackEventBundled('year_change', { year: 1500 });
    window.dispatchEvent(new Event('pagehide'));

    expect(gtag).toHaveBeenCalledTimes(1);
    expect(gtag).toHaveBeenCalledWith('event', 'year_change', { year: 1500 });

    vi.advanceTimersByTime(BUNDLE_DELAY_MS * 2);
    expect(gtag).toHaveBeenCalledTimes(1);
  });

  it('sends waiting events when the tab is hidden', () => {
    trackEventBundled('year_change', { year: 1500 });
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    document.dispatchEvent(new Event('visibilitychange'));
    visibility.mockRestore();

    expect(gtag).toHaveBeenCalledTimes(1);
  });

  it('flushes nothing when no event is waiting', () => {
    flushBundledEvents();

    expect(gtag).not.toHaveBeenCalled();
  });
});
