/**
 * The canary's steps and metrics with a fake fetch and a mocked
 * checkMapHealth: no network, no browser.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Page } from '@playwright/test';
import type { MapHealthReport } from '../../../tests/monitoring/mapHealth';

const mocks = vi.hoisted(() => ({ checkMapHealth: vi.fn() }));
vi.mock('../../../tests/monitoring/mapHealth', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  checkMapHealth: mocks.checkMapHealth,
}));

import {
  EOX_TILE_URL,
  OPENFREEMAP_STYLE_URL,
  checkApi,
  checkBasemapProvider,
  computeMetrics,
  readCanaryConfig,
  runCanary,
  toMetricData,
  type FetchLike,
  type MetricDatum,
} from '../canary/checks';

const TILE_TEMPLATE = 'https://tiles.openfreemap.org/planet/20261122_124456_pt/{z}/{x}/{y}.pbf';

interface FakeAnswer {
  status?: number;
  type?: string;
  body?: string;
  /** ms the fake clock advances while "downloading". */
  takes?: number;
  error?: Error;
}

function fakeNetwork(overrides: Record<string, FakeAnswer> = {}) {
  let clock = 0;
  const answers: Record<string, FakeAnswer> = {
    'https://api.chronas.org/v1/health': { type: 'text/html; charset=utf-8', body: 'Health OK' },
    'https://api.chronas.org/v1/metadata': { type: 'application/json', body: '[{"_id":"x"}]' },
    'https://api.chronas.org/v1/areas/1000': {
      type: 'application/json',
      body: '{"Aachen":["AAC"]}',
    },
    'https://api.chronas.org/v1/markers?year=1000': { type: 'application/json', body: '[]' },
    [OPENFREEMAP_STYLE_URL]: {
      type: 'application/json',
      body: JSON.stringify({
        sources: { openmaptiles: { url: 'https://tiles.openfreemap.org/planet' } },
      }),
    },
    'https://tiles.openfreemap.org/planet': {
      type: 'application/json',
      body: JSON.stringify({ tiles: [TILE_TEMPLATE] }),
    },
    [TILE_TEMPLATE.replace('{z}', '0').replace('{x}', '0').replace('{y}', '0')]: {
      type: 'application/vnd.mapbox-vector-tile',
      body: 'pbf',
    },
    [EOX_TILE_URL]: { type: 'image/jpeg', body: 'jpg' },
    ...overrides,
  };
  const calls: string[] = [];
  const fetch: FetchLike = (url) => {
    calls.push(url);
    const answer = answers[url];
    if (!answer) return Promise.reject(new Error(`unexpected fetch ${url}`));
    clock += answer.takes ?? 5;
    if (answer.error) return Promise.reject(answer.error);
    const bytes = new TextEncoder().encode(answer.body ?? '');
    return Promise.resolve({
      ok: (answer.status ?? 200) < 400,
      status: answer.status ?? 200,
      headers: { get: (name: string) => (name === 'content-type' ? (answer.type ?? null) : null) },
      text: () => Promise.resolve(answer.body ?? ''),
      arrayBuffer: () => Promise.resolve(bytes.buffer),
    });
  };
  return { fetch, calls, now: () => clock };
}

const config = readCanaryConfig({});
const context = (network: ReturnType<typeof fakeNetwork>, blocked: string[] = []) => ({
  fetch: network.fetch,
  now: network.now,
  blocked,
  log: () => undefined,
});

describe('readCanaryConfig', () => {
  it('defaults to chronas.org, api.chronas.org and no test flag', () => {
    expect(config).toMatchObject({
      siteUrl: 'https://chronas.org',
      apiBaseUrl: 'https://api.chronas.org/v1',
      year: 1000,
      block: [],
    });
  });

  it('reads the environment the stack sets', () => {
    expect(
      readCanaryConfig({
        CHRONAS_SITE_URL: 'https://de.chronas.org',
        CHRONAS_API_BASE_URL: 'https://api.example.org/v1/',
        CHRONAS_CANARY_BLOCK: 'api',
      })
    ).toMatchObject({
      siteUrl: 'https://de.chronas.org',
      apiBaseUrl: 'https://api.example.org/v1',
      block: ['api'],
    });
    expect(() => readCanaryConfig({ CHRONAS_CANARY_BLOCK: 'everything' })).toThrow(/unknown/);
  });
});

describe('api step', () => {
  it('passes when all four endpoints answer what the app needs', async () => {
    const network = fakeNetwork();
    expect(await checkApi(config, context(network))).toEqual({ ok: true, problems: [] });
    expect(network.calls).toEqual([
      'https://api.chronas.org/v1/health',
      'https://api.chronas.org/v1/metadata',
      'https://api.chronas.org/v1/areas/1000',
      'https://api.chronas.org/v1/markers?year=1000',
    ]);
  });

  it('reports HTTP errors, HTML instead of JSON, bad JSON and the wrong shape', async () => {
    const network = fakeNetwork({
      'https://api.chronas.org/v1/health': { status: 503, body: '' },
      'https://api.chronas.org/v1/metadata': { type: 'text/html', body: '<!doctype html>' },
      'https://api.chronas.org/v1/areas/1000': { type: 'application/json', body: '{}' },
      'https://api.chronas.org/v1/markers?year=1000': { type: 'application/json', body: '[1,' },
    });
    const outcome = await checkApi(config, context(network));
    expect(outcome.ok).toBe(false);
    expect(outcome.problems).toEqual([
      'https://api.chronas.org/v1/health: HTTP 503 after 5 ms',
      'https://api.chronas.org/v1/metadata: content-type "text/html", not JSON',
      'https://api.chronas.org/v1/areas/1000: JSON is not a non-empty object of provinces',
      'https://api.chronas.org/v1/markers?year=1000: body is not valid JSON',
    ]);
  });

  it('reports timeouts and network errors', async () => {
    const timeout = Object.assign(new Error('timed out'), { name: 'TimeoutError' });
    const network = fakeNetwork({
      'https://api.chronas.org/v1/health': { error: timeout, takes: 10_000 },
      'https://api.chronas.org/v1/metadata': { error: new Error('getaddrinfo ENOTFOUND') },
    });
    const outcome = await checkApi(config, context(network));
    expect(outcome.problems.slice(0, 2)).toEqual([
      'https://api.chronas.org/v1/health: no answer within 10000 ms (after 10000 ms)',
      'https://api.chronas.org/v1/metadata: getaddrinfo ENOTFOUND (after 5 ms)',
    ]);
  });

  it('fails without a request when the test flag blocks the API', async () => {
    const network = fakeNetwork();
    const outcome = await checkApi(config, context(network, ['api.chronas.org']));
    expect(outcome.ok).toBe(false);
    expect(outcome.problems).toHaveLength(4);
    expect(outcome.problems[0]).toBe(
      'https://api.chronas.org/v1/health: blocked by CHRONAS_CANARY_BLOCK'
    );
    expect(network.calls).toEqual([]);
  });
});

describe('basemap-provider step', () => {
  it('fetches the positron stylesheet, its TileJSON, tile 0/0/0 and one EOX tile', async () => {
    const network = fakeNetwork();
    expect(await checkBasemapProvider(config, context(network))).toEqual({
      ok: true,
      problems: [],
    });
    expect(network.calls).toEqual([
      OPENFREEMAP_STYLE_URL,
      'https://tiles.openfreemap.org/planet',
      'https://tiles.openfreemap.org/planet/20261122_124456_pt/0/0/0.pbf',
      EOX_TILE_URL,
    ]);
  });

  it('fails on a slow answer', async () => {
    const network = fakeNetwork({
      [EOX_TILE_URL]: { type: 'image/jpeg', body: 'jpg', takes: 12_000 },
    });
    const outcome = await checkBasemapProvider(config, context(network));
    expect(outcome.problems).toEqual([`${EOX_TILE_URL}: slow, 12000 ms (limit 10000 ms)`]);
  });

  it('fails on errors, a stylesheet without the vector source and a non-image tile', async () => {
    const network = fakeNetwork({
      [OPENFREEMAP_STYLE_URL]: { type: 'application/json', body: '{"sources":{}}' },
      [EOX_TILE_URL]: { type: 'text/html', body: '<html>' },
    });
    const outcome = await checkBasemapProvider(config, context(network));
    expect(outcome.problems).toEqual([
      `${OPENFREEMAP_STYLE_URL}: no openmaptiles source URL`,
      `${EOX_TILE_URL}: content-type "text/html", not an image`,
    ]);
  });

  it('fails on a 502 of the tile and a TileJSON without tiles', async () => {
    const network = fakeNetwork({
      'https://tiles.openfreemap.org/planet': { type: 'application/json', body: '{"tiles":[]}' },
      [EOX_TILE_URL]: { status: 502 },
    });
    const outcome = await checkBasemapProvider(config, context(network));
    expect(outcome.problems).toEqual([
      'https://tiles.openfreemap.org/planet: no tile URL',
      `${EOX_TILE_URL}: HTTP 502 after 5 ms`,
    ]);
  });

  it('fails when the test flag blocks OpenFreeMap, and still checks EOX', async () => {
    const network = fakeNetwork();
    const outcome = await checkBasemapProvider(config, context(network, ['tiles.openfreemap.org']));
    expect(outcome.problems).toEqual([`${OPENFREEMAP_STYLE_URL}: blocked by CHRONAS_CANARY_BLOCK`]);
    expect(network.calls).toEqual([EOX_TILE_URL]);
  });
});

const report = (patch: Partial<MapHealthReport> = {}): MapHealthReport => ({
  ok: true,
  mode: 'fallback',
  outcome: 'ready',
  timeToReadyMs: 1234,
  hardFailures: [],
  providerWarnings: [],
  ...patch,
});
const OK = { ok: true, problems: [] };
const FAILED = { ok: false, problems: ['x'] };

describe('computeMetrics', () => {
  it('is all clear on a healthy run', () => {
    expect(computeMetrics(OK, OK, report())).toEqual({
      appFailure: 0,
      basemapProviderFailure: 0,
      timeToMapReadyMs: 1234,
      mode: 'fallback',
    });
  });

  it('counts provider trouble as BasemapProviderFailure only', () => {
    expect(computeMetrics(OK, FAILED, report())).toMatchObject({
      appFailure: 0,
      basemapProviderFailure: 1,
    });
    expect(computeMetrics(OK, OK, report({ providerWarnings: ['tile failed'] }))).toMatchObject({
      appFailure: 0,
      basemapProviderFailure: 1,
    });
  });

  it('counts api and map failures as AppFailure', () => {
    expect(computeMetrics(FAILED, OK, report())).toMatchObject({ appFailure: 1 });
    expect(
      computeMetrics(
        OK,
        OK,
        report({ ok: false, outcome: 'error', timeToReadyMs: null, hardFailures: ['HTTP 500'] })
      )
    ).toMatchObject({ appFailure: 1, timeToMapReadyMs: null });
    expect(computeMetrics(OK, OK, null)).toMatchObject({
      appFailure: 1,
      mode: 'none',
      timeToMapReadyMs: null,
    });
  });
});

describe('toMetricData', () => {
  const at = new Date('2026-12-14T10:00:00Z');

  it('sends the three alarm metrics without dimensions and the mode as a dimension', () => {
    expect(toMetricData(computeMetrics(OK, OK, report({ mode: 'data-map-state' })), at)).toEqual([
      { MetricName: 'AppFailure', Value: 0, Unit: 'Count', Timestamp: at },
      { MetricName: 'BasemapProviderFailure', Value: 0, Unit: 'Count', Timestamp: at },
      {
        MetricName: 'MapCheckMode',
        Value: 1,
        Unit: 'Count',
        Timestamp: at,
        Dimensions: [{ Name: 'Mode', Value: 'data-map-state' }],
      },
      { MetricName: 'TimeToMapReady', Value: 1234, Unit: 'Milliseconds', Timestamp: at },
    ]);
  });

  it('sends no TimeToMapReady when the map never got ready', () => {
    const names = toMetricData(computeMetrics(OK, OK, null), at).map((datum) => datum.MetricName);
    expect(names).toEqual(['AppFailure', 'BasemapProviderFailure', 'MapCheckMode']);
  });
});

describe('runCanary', () => {
  const route = vi.fn(() => Promise.resolve());
  const page = { context: () => ({ route }) } as unknown as Page;

  beforeEach(() => {
    mocks.checkMapHealth.mockReset();
    route.mockClear();
  });

  async function run(
    env: Record<string, string> = {},
    network = fakeNetwork(),
    step?: (name: string, fn: () => Promise<void>) => Promise<unknown>
  ) {
    const published: MetricDatum[][] = [];
    const steps: string[] = [];
    const result = await runCanary({
      config: readCanaryConfig(env),
      page,
      fetch: network.fetch,
      step:
        step ??
        (async (name, fn) => {
          steps.push(name);
          await fn();
        }),
      publish: (data) => {
        published.push(data);
        return Promise.resolve();
      },
      log: () => undefined,
      now: () => Date.parse('2026-12-14T10:00:00Z'),
    });
    return { result, published, steps };
  }

  it('runs api, basemap-provider and map, then publishes once', async () => {
    mocks.checkMapHealth.mockResolvedValue(report());
    const { result, published, steps } = await run();
    expect(steps).toEqual(['api', 'basemap-provider', 'map']);
    expect(result.failedSteps).toEqual([]);
    expect(published).toHaveLength(1);
    expect(mocks.checkMapHealth).toHaveBeenCalledWith(
      page,
      expect.objectContaining({
        baseUrl: 'https://chronas.org',
        path: '/?year=1000',
        readyTimeoutMs: 60_000,
      })
    );
    expect(route).not.toHaveBeenCalled();
  });

  it('publishes the metrics also when the steps fail, and names the failed steps', async () => {
    mocks.checkMapHealth.mockResolvedValue(
      report({ ok: false, outcome: 'timeout', timeToReadyMs: null, hardFailures: ['not ready'] })
    );
    const network = fakeNetwork({ 'https://api.chronas.org/v1/health': { status: 500 } });
    const { result, published } = await run({}, network);
    expect(result.failedSteps).toEqual(['api', 'map']);
    expect(published[0]?.find((d) => d.MetricName === 'AppFailure')?.Value).toBe(1);
  });

  it('marks a failed step failed in Synthetics by throwing inside the step', async () => {
    mocks.checkMapHealth.mockResolvedValue(report());
    const network = fakeNetwork({ [EOX_TILE_URL]: { status: 503 } });
    const thrown: string[] = [];
    await run({}, network, async (name, fn) => {
      try {
        await fn();
      } catch (error) {
        thrown.push(name);
        throw error; // what executeStep does
      }
    });
    expect(thrown).toEqual(['basemap-provider']);
  });

  it('survives a map check that throws: AppFailure, no TimeToMapReady', async () => {
    mocks.checkMapHealth.mockRejectedValue(new Error('browser crashed'));
    const { result, published } = await run();
    expect(result.metrics).toMatchObject({ appFailure: 1, timeToMapReadyMs: null, mode: 'none' });
    expect(published[0]?.map((d) => d.MetricName)).not.toContain('TimeToMapReady');
  });

  it('blocks the flagged hosts in the browser with the test flag', async () => {
    mocks.checkMapHealth.mockResolvedValue(report({ providerWarnings: ['blocked'] }));
    const { result } = await run({ CHRONAS_CANARY_BLOCK: 'openfreemap' });
    expect(route).toHaveBeenCalledTimes(1);
    const [matcher, handler] = route.mock.calls[0] as unknown as [
      (url: URL) => boolean,
      (r: { abort: (c: string) => Promise<void> }) => Promise<void>,
    ];
    expect(matcher(new URL('https://tiles.openfreemap.org/planet'))).toBe(true);
    expect(matcher(new URL('https://chronas.org/'))).toBe(false);
    const abort = vi.fn(() => Promise.resolve());
    await handler({ abort });
    expect(abort).toHaveBeenCalledWith('blockedbyclient');
    expect(result.metrics).toMatchObject({ appFailure: 0, basemapProviderFailure: 1 });
  });
});
