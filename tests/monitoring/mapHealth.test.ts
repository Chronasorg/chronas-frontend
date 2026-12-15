/**
 * checkMapHealth (issue #95 item 5), against a scripted fake page: no browser
 * and no network. Each test scripts the page's network events and what the
 * DOM shows; the check must sort them into hard failures and provider
 * warnings, in both modes (with and without `data-map-state`).
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';
import type { Page } from '@playwright/test';
import {
  API_HOSTS,
  PROVIDER_HOSTS,
  checkMapHealth,
  classifyConsoleError,
  classifyUrl,
  type MapDomSnapshot,
  type MapHealthOptions,
} from './mapHealth';
import { BASEMAP_ORIGINS } from '../../src/config/basemapGuard';
// @ts-expect-error -- a plain .mjs module without type declarations
import { CSP_DIRECTIVES } from '../../infra/edge/security-headers-config.mjs';

const SITE = 'https://chronas.org';
const API = 'https://d24mkpax7rmotx.cloudfront.net/v1';
const OFM = 'https://tiles.openfreemap.org';
const CONTEXT = { ownOrigin: SITE, apiHosts: API_HOSTS, providerHosts: PROVIDER_HOSTS };

type Handler = (arg: unknown) => void;

interface FakeRequest {
  url: () => string;
  method: () => string;
  resourceType: () => string;
  failure: () => { errorText: string } | null;
}

function request(url: string, resourceType = 'fetch', errorText?: string): FakeRequest {
  return {
    url: () => url,
    method: () => 'GET',
    resourceType: () => resourceType,
    failure: () => (errorText === undefined ? null : { errorText }),
  };
}

function response(url: string, status: number, contentType: string, resourceType = 'fetch') {
  const req = request(url, resourceType);
  return {
    url: () => url,
    status: () => status,
    headers: () => ({ 'content-type': contentType }),
    request: () => req,
  };
}

function consoleError(text: string, locationUrl = `${SITE}/assets/index-abc.js`) {
  return { type: () => 'error', text: () => text, location: () => ({ url: locationUrl }) };
}

const LOADING: MapDomSnapshot = {
  container: true,
  mapState: 'loading',
  loading: true,
  errorOverlay: false,
  fatal: null,
  now: 500,
};

/** A page that replays `events` on goto and then shows `snapshots` (the last repeats). */
class FakePage {
  private readonly handlers = new Map<string, Set<Handler>>();
  private calls = 0;
  gotoUrl: string | null = null;

  constructor(
    private readonly events: [string, unknown][],
    private readonly snapshots: MapDomSnapshot[],
    private readonly gotoError?: Error
  ) {}

  on(event: string, handler: Handler) {
    let set = this.handlers.get(event);
    if (!set) {
      set = new Set();
      this.handlers.set(event, set);
    }
    set.add(handler);
    return this;
  }

  off(event: string, handler: Handler) {
    this.handlers.get(event)?.delete(handler);
    return this;
  }

  emit(event: string, arg: unknown) {
    for (const handler of this.handlers.get(event) ?? []) handler(arg);
  }

  listenerCount(): number {
    return [...this.handlers.values()].reduce((sum, set) => sum + set.size, 0);
  }

  goto(url: string) {
    this.gotoUrl = url;
    if (this.gotoError) return Promise.reject(this.gotoError);
    for (const [event, arg] of this.events) this.emit(event, arg);
    return Promise.resolve(null);
  }

  evaluate() {
    const snapshot = this.snapshots[Math.min(this.calls, this.snapshots.length - 1)];
    this.calls += 1;
    return Promise.resolve(snapshot);
  }
}

const OPTIONS: MapHealthOptions = { baseUrl: SITE, pollIntervalMs: 1, readyTimeoutMs: 300 };

function run(page: FakePage, options: Partial<MapHealthOptions> = {}) {
  return checkMapHealth(page as unknown as Page, { ...OPTIONS, ...options });
}

/** The API answers the app needs before the fallback mode calls the map ready. */
const API_OK: [string, unknown][] = [
  ['response', response(`${API}/metadata?type=g&f=provinces,ruler`, 200, 'application/json')],
  ['response', response(`${API}/areas/1000`, 200, 'application/json; charset=utf-8')],
];

const fallback = (patch: Partial<MapDomSnapshot> = {}): MapDomSnapshot => ({
  ...LOADING,
  mapState: null,
  ...patch,
});

describe('host lists', () => {
  it('match the basemap hosts the app allows', () => {
    expect([...PROVIDER_HOSTS].sort()).toEqual(
      BASEMAP_ORIGINS.map((o) => new URL(o).hostname).sort()
    );
  });

  it('match the API hosts of the Content-Security-Policy and the production build', () => {
    const csp = (CSP_DIRECTIVES as Record<string, string[]>)['connect-src'] ?? [];
    for (const host of API_HOSTS) expect(csp).toContain(`https://${host}`);
    const env = readFileSync(join(import.meta.dirname, '../../.env.production'), 'utf8');
    const apiUrl = /^VITE_API_BASE_URL=(.+)$/m.exec(env)?.[1]?.trim() ?? '';
    expect(API_HOSTS).toContain(new URL(apiUrl).hostname);
  });
});

describe('classifyUrl', () => {
  it('sorts our origin, the API, the providers and other sites', () => {
    expect(classifyUrl(`${SITE}/styles/liberty.json`, CONTEXT)).toBe('own');
    expect(classifyUrl('https://api.chronas.org/v1/health', CONTEXT)).toBe('api');
    expect(classifyUrl(`${API}/areas/1000`, CONTEXT)).toBe('api');
    expect(classifyUrl(`${OFM}/planet/x/0/0/0.pbf`, CONTEXT)).toBe('provider');
    expect(classifyUrl('https://tiles.maps.eox.at/wmts/x.jpg', CONTEXT)).toBe('provider');
    expect(classifyUrl('https://www.googletagmanager.com/gtag/js', CONTEXT)).toBe('other');
    expect(classifyUrl('blob:https://chronas.org/1234', CONTEXT)).toBe('other');
    expect(classifyUrl('not a url', CONTEXT)).toBe('other');
  });
});

describe('classifyConsoleError', () => {
  it('fails on matching errors of our origin or the API', () => {
    expect(
      classifyConsoleError(
        'AJAXError: Forbidden (403): https://chronas.org/fonts/x/0-255.pbf',
        '',
        CONTEXT
      )
    ).toBe('hard');
    expect(
      classifyConsoleError(
        'Failed to load resource: net::ERR_BLOCKED_BY_CLIENT',
        `${API}/areas/1000`,
        CONTEXT
      )
    ).toBe('hard');
    expect(
      classifyConsoleError('WebGL: CONTEXT_LOST_WEBGL', `${SITE}/assets/index.js`, CONTEXT)
    ).toBe('hard');
  });

  it('warns on provider errors', () => {
    expect(
      classifyConsoleError(
        `AJAXError: Failed to fetch (0): ${OFM}/planet/0/0/0.pbf`,
        `${SITE}/assets/index.js`,
        CONTEXT
      )
    ).toBe('provider');
    expect(
      classifyConsoleError(
        'Failed to load resource: the server responded with a status of 502',
        `${OFM}/planet/1/0/0.pbf`,
        CONTEXT
      )
    ).toBe('provider');
  });

  it('ignores other errors and other sites', () => {
    expect(
      classifyConsoleError('[MapView] something unrelated', `${SITE}/assets/index.js`, CONTEXT)
    ).toBe('ignore');
    expect(
      classifyConsoleError(
        'Failed to load resource: 404',
        'https://www.googletagmanager.com/x',
        CONTEXT
      )
    ).toBe('ignore');
    expect(
      classifyConsoleError(
        'Failed to load https://en.wikipedia.org/x',
        `${SITE}/assets/index.js`,
        CONTEXT
      )
    ).toBe('ignore');
  });
});

describe('checkMapHealth with data-map-state', () => {
  it('passes once the container reports ready, and reports the time from navigation', async () => {
    const page = new FakePage(
      [],
      [LOADING, LOADING, { ...LOADING, mapState: 'ready', loading: false, now: 2345.6 }]
    );
    const report = await run(page);
    expect(page.gotoUrl).toBe('https://chronas.org/?year=1000');
    expect(report).toEqual({
      ok: true,
      mode: 'data-map-state',
      outcome: 'ready',
      timeToReadyMs: 2346,
      hardFailures: [],
      providerWarnings: [],
    });
  });

  it('does not need the API answers the fallback waits for', async () => {
    const page = new FakePage([], [{ ...LOADING, mapState: 'ready' }]);
    expect((await run(page)).ok).toBe(true);
  });

  it('fails on data-map-state="error"', async () => {
    const page = new FakePage([], [LOADING, { ...LOADING, mapState: 'error' }]);
    const report = await run(page);
    expect(report.ok).toBe(false);
    expect(report.outcome).toBe('error');
    expect(report.hardFailures).toEqual(['the map container reports data-map-state="error"']);
  });

  it('fails when ready is not reached in time', async () => {
    const report = await run(new FakePage([], [LOADING]), { readyTimeoutMs: 30 });
    expect(report.outcome).toBe('timeout');
    expect(report.timeToReadyMs).toBeNull();
    expect(report.hardFailures).toEqual([
      'the map was not ready after 30 ms (data-map-state: data-map-state="loading")',
    ]);
  });
});

describe('checkMapHealth without data-map-state (the fallback for older builds)', () => {
  it('passes when the overlay is gone and /v1/areas and /v1/metadata answered JSON', async () => {
    const page = new FakePage(API_OK, [fallback(), fallback({ loading: false, now: 4100 })]);
    const report = await run(page);
    expect(report).toMatchObject({
      ok: true,
      mode: 'fallback',
      outcome: 'ready',
      timeToReadyMs: 4100,
    });
  });

  it('waits for both API answers', async () => {
    const page = new FakePage(API_OK.slice(0, 1), [fallback({ loading: false })]);
    const report = await run(page, { readyTimeoutMs: 30 });
    expect(report.ok).toBe(false);
    expect(report.hardFailures[0]).toContain('/v1/areas missing, /v1/metadata ok');
  });

  it('does not take an HTML answer of the API for JSON', async () => {
    const page = new FakePage(
      [API_OK[0]!, ['response', response(`${API}/areas/1000`, 200, 'text/html')]],
      [fallback({ loading: false })]
    );
    expect((await run(page, { readyTimeoutMs: 30 })).outcome).toBe('timeout');
  });

  it('fails on the error overlay', async () => {
    const page = new FakePage([], [fallback({ errorOverlay: true })]);
    const report = await run(page);
    expect(report.outcome).toBe('error');
    expect(report.hardFailures).toEqual(['the map shows "Error Loading Data"']);
  });

  it('fails while the loading overlay stays', async () => {
    const report = await run(new FakePage(API_OK, [fallback()]), { readyTimeoutMs: 30 });
    expect(report.hardFailures[0]).toContain('loading overlay shown');
  });
});

describe('checkMapHealth: hard failures and provider warnings', () => {
  const READY = { ...LOADING, mapState: 'ready', loading: false };

  it('fails on an API status >= 400 and on a blocked API request', async () => {
    const page = new FakePage(
      [
        ['response', response(`${API}/markers?year=1000&limit=3000`, 500, 'application/json')],
        ['requestfailed', request(`${API}/metadata?type=g`, 'xhr', 'net::ERR_BLOCKED_BY_CLIENT')],
        [
          'console',
          consoleError(
            'Failed to load resource: net::ERR_BLOCKED_BY_CLIENT',
            `${API}/metadata?type=g`
          ),
        ],
      ],
      [{ ...LOADING, mapState: 'error' }]
    );
    const report = await run(page);
    expect(report.ok).toBe(false);
    expect(report.hardFailures).toEqual([
      `HTTP 500 GET ${API}/markers?year=1000&limit=3000`,
      `request failed (net::ERR_BLOCKED_BY_CLIENT): ${API}/metadata?type=g`,
      'console error: Failed to load resource: net::ERR_BLOCKED_BY_CLIENT',
      'the map container reports data-map-state="error"',
    ]);
  });

  it('fails on a file of our origin that is missing (403) or served as index.html', async () => {
    const page = new FakePage(
      [
        ['response', response(`${SITE}/styles/liberty.json`, 403, 'application/xml')],
        ['response', response(`${SITE}/vendor/mapbox-gl-rtl-text.js`, 200, 'text/html', 'script')],
        ['response', response(`${SITE}/?year=1000`, 200, 'text/html', 'document')],
      ],
      [READY]
    );
    const report = await run(page);
    expect(report.ok).toBe(false);
    expect(report.hardFailures).toEqual([
      `HTTP 403 GET ${SITE}/styles/liberty.json`,
      `${SITE}/vendor/mapbox-gl-rtl-text.js: a script request answered with text/html (index.html instead of the file)`,
    ]);
  });

  it('only warns when OpenFreeMap is blocked or failing', async () => {
    const tile = `${OFM}/planet/20261122_124456_pt/2/2/1.pbf`;
    const page = new FakePage(
      [
        ['request', request(tile)],
        ['requestfailed', request(tile, 'fetch', 'net::ERR_BLOCKED_BY_CLIENT')],
        ['response', response(`${OFM}/sprites/ofm_f384/ofm.png`, 503, 'text/plain')],
        ['console', consoleError(`AJAXError: Failed to fetch (0): ${tile}`)],
        ['console', consoleError('Failed to load resource: net::ERR_BLOCKED_BY_CLIENT', tile)],
        ['pageerror', new Error(`Failed to load ${OFM}/planet`)],
      ],
      [READY]
    );
    const report = await run(page);
    expect(report.ok).toBe(true);
    expect(report.hardFailures).toEqual([]);
    expect(report.providerWarnings).toEqual([
      `provider request failed (net::ERR_BLOCKED_BY_CLIENT): ${tile}`,
      `provider HTTP 503: ${OFM}/sprites/ofm_f384/ofm.png`,
      `provider console error: AJAXError: Failed to fetch (0): ${tile}`,
      'provider console error: Failed to load resource: net::ERR_BLOCKED_BY_CLIENT',
      `provider page error: Failed to load ${OFM}/planet`,
    ]);
  });

  it('warns on slow provider responses and requests still open after ready', async () => {
    let clock = 0;
    const slow = request(`${OFM}/planet/x/0/0/0.pbf`);
    const stuck = request(
      'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/2/1/2.jpg'
    );
    const page = new FakePage([], [READY]);
    const original = page.goto.bind(page);
    page.goto = (url: string) => {
      page.emit('request', slow);
      page.emit('request', stuck);
      clock = 20_000;
      page.emit('requestfinished', slow);
      return original(url);
    };
    const report = await run(page, {
      now: () => clock,
      providerSlowMs: 15_000,
      readyTimeoutMs: 60_000,
    });
    expect(report.ok).toBe(true);
    expect(report.providerWarnings).toEqual([
      `slow provider response (20000 ms): ${OFM}/planet/x/0/0/0.pbf`,
      'provider request still open after 20000 ms: https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/2/1/2.jpg',
    ]);
  });

  it('ignores a GET the app retried successfully, and requests the page cancelled', async () => {
    const page = new FakePage(
      [
        ['response', response(`${API}/areas/1000`, 503, 'application/json')],
        ['response', response(`${API}/areas/1000`, 200, 'application/json')],
        ['requestfailed', request(`${SITE}/fonts/Cairo/0-255.pbf`, 'fetch', 'net::ERR_ABORTED')],
        ['requestfailed', request(`${OFM}/planet/x/3/1/1.pbf`, 'fetch', 'net::ERR_ABORTED')],
      ],
      [READY]
    );
    const report = await run(page);
    expect(report).toMatchObject({ ok: true, hardFailures: [], providerWarnings: [] });
  });

  it('ignores errors of other sites (analytics, Wikipedia)', async () => {
    const page = new FakePage(
      [
        ['response', response('https://www.google-analytics.com/g/collect', 400, 'text/plain')],
        [
          'requestfailed',
          request('https://www.googletagmanager.com/gtag/js', 'script', 'net::ERR_FAILED'),
        ],
      ],
      [READY]
    );
    expect((await run(page)).ok).toBe(true);
  });

  it('fails on an error page instead of the map', async () => {
    const page = new FakePage([], [{ ...LOADING, container: false, fatal: 'WebGL Not Supported' }]);
    const report = await run(page);
    expect(report).toMatchObject({ ok: false, outcome: 'error', mode: null });
    expect(report.hardFailures).toEqual([
      'the page shows an error instead of the map: "WebGL Not Supported"',
    ]);
  });

  it('fails when the navigation fails', async () => {
    const page = new FakePage([], [READY], new Error('net::ERR_NAME_NOT_RESOLVED'));
    const report = await run(page);
    expect(report.outcome).toBe('error');
    expect(report.hardFailures).toEqual([
      'navigation to https://chronas.org/?year=1000 failed: net::ERR_NAME_NOT_RESOLVED',
    ]);
  });

  it('removes its listeners afterwards', async () => {
    const page = new FakePage([], [READY]);
    await run(page);
    expect(page.listenerCount()).toBe(0);
  });

  it('lists at most 20 failures', async () => {
    const events: [string, unknown][] = Array.from({ length: 30 }, (_, i) => [
      'response',
      response(`${SITE}/images/missing-${String(i)}.png`, 403, 'application/xml'),
    ]);
    const report = await run(new FakePage(events, [READY]));
    expect(report.hardFailures).toHaveLength(21);
    expect(report.hardFailures[20]).toBe('... and 10 more');
  });
});
