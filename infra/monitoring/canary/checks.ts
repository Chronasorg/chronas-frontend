/**
 * The canary's three steps (issue #96) and the metrics they produce. Free of
 * the Synthetics runtime and the AWS SDK, so the unit tests and the local
 * runner (`scripts/run-local.ts`) use the same code as the canary.
 *
 * - `api`: GET /v1/health, /v1/metadata, /v1/areas/<year>, /v1/markers?year=<year>.
 *   A failure is ours: AppFailure.
 * - `basemap-provider`: OpenFreeMap's positron stylesheet, its TileJSON and one
 *   tile, and one EOX tile. A failure or a slow answer: BasemapProviderFailure.
 * - `map`: checkMapHealth on /?year=<year>. Hard failures: AppFailure;
 *   provider warnings: BasemapProviderFailure; the time to ready: TimeToMapReady.
 */

import type { Page } from '@playwright/test';
import {
  checkMapHealth,
  type MapHealthMode,
  type MapHealthReport,
} from '../../../tests/monitoring/mapHealth';
import {
  DEFAULT_API_BASE_URL,
  DEFAULT_SITE_URL,
  ENV_NAMES,
  METRIC_NAMES,
  MODE_DIMENSION,
  blockedHosts,
  parseBlock,
  type BlockTarget,
} from './contract';

export const OPENFREEMAP_STYLE_URL = 'https://tiles.openfreemap.org/styles/positron';
/** z0 of the planet: about 85 kB, small enough to time the provider without testing our bandwidth. */
export const OPENFREEMAP_TILE = { z: 0, x: 0, y: 0 };
/** EOX WMTS is {z}/{y}/{x}; the satellite basemap uses the same mosaic. */
export const EOX_TILE_URL =
  'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/0/0/0.jpg';

export interface CanaryConfig {
  siteUrl: string;
  apiBaseUrl: string;
  year: number;
  block: BlockTarget[];
  /** Per request of the api step. */
  apiTimeoutMs: number;
  /** Per request of the basemap-provider step. */
  providerTimeoutMs: number;
  /** A provider answer slower than this fails the basemap-provider step. */
  providerSlowMs: number;
  /** How long the map step waits for a ready map. */
  readyTimeoutMs: number;
  /** After ready, the map step keeps watching this long for provider errors. */
  settleMs: number;
}

export function readCanaryConfig(env: Record<string, string | undefined>): CanaryConfig {
  return {
    siteUrl: (env[ENV_NAMES.siteUrl] ?? '').trim() || DEFAULT_SITE_URL,
    apiBaseUrl: ((env[ENV_NAMES.apiBaseUrl] ?? '').trim() || DEFAULT_API_BASE_URL).replace(
      /\/+$/,
      ''
    ),
    year: 1000,
    block: parseBlock(env[ENV_NAMES.block]),
    apiTimeoutMs: 10_000,
    providerTimeoutMs: 20_000,
    providerSlowMs: 10_000,
    readyTimeoutMs: 60_000,
    settleMs: 5_000,
  };
}

export interface StepOutcome {
  ok: boolean;
  problems: string[];
}

export type FetchLike = (
  url: string,
  init: { signal: AbortSignal }
) => Promise<{
  ok: boolean;
  status: number;
  headers: { get: (name: string) => string | null };
  text: () => Promise<string>;
  arrayBuffer: () => Promise<ArrayBuffer>;
}>;

interface StepContext {
  fetch: FetchLike;
  blocked: readonly string[];
  log: (line: string) => void;
  now: () => number;
}

type Answer =
  | { ok: true; status: number; contentType: string; body: ArrayBuffer; tookMs: number }
  | { ok: false; problem: string };

/** One GET with a timeout; never throws. */
async function get(url: string, timeoutMs: number, context: StepContext): Promise<Answer> {
  const host = new URL(url).hostname;
  if (context.blocked.includes(host)) {
    return { ok: false, problem: `${url}: blocked by ${ENV_NAMES.block}` };
  }
  const started = context.now();
  try {
    const response = await context.fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
    const body = await response.arrayBuffer();
    const tookMs = context.now() - started;
    if (response.status !== 200) {
      return {
        ok: false,
        problem: `${url}: HTTP ${String(response.status)} after ${String(tookMs)} ms`,
      };
    }
    return {
      ok: true,
      status: response.status,
      contentType: response.headers.get('content-type') ?? '',
      body,
      tookMs,
    };
  } catch (error) {
    const tookMs = context.now() - started;
    const name = error instanceof Error ? error.name : '';
    const reason =
      name === 'TimeoutError' || name === 'AbortError'
        ? `no answer within ${String(timeoutMs)} ms`
        : error instanceof Error
          ? error.message
          : String(error);
    return { ok: false, problem: `${url}: ${reason} (after ${String(tookMs)} ms)` };
  }
}

function parseJson(answer: Extract<Answer, { ok: true }>): unknown {
  return JSON.parse(new TextDecoder().decode(answer.body)) as unknown;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

interface ApiEndpoint {
  path: string;
  /** Returns a problem, or null when the body is what the app needs. */
  check: (answer: Extract<Answer, { ok: true }>) => string | null;
}

function jsonCheck(shape: (value: unknown) => boolean, expected: string) {
  return (answer: Extract<Answer, { ok: true }>): string | null => {
    if (!answer.contentType.includes('json'))
      return `content-type "${answer.contentType}", not JSON`;
    let value: unknown;
    try {
      value = parseJson(answer);
    } catch {
      return 'body is not valid JSON';
    }
    return shape(value) ? null : `JSON is not ${expected}`;
  };
}

export function apiEndpoints(year: number): ApiEndpoint[] {
  return [
    // Answers `Health OK` as text/html.
    {
      path: '/health',
      check: (answer) =>
        new TextDecoder().decode(answer.body).includes('OK') ? null : 'body does not say OK',
    },
    {
      path: '/metadata',
      check: jsonCheck((v) => Array.isArray(v) || isRecord(v), 'an array or object'),
    },
    {
      path: `/areas/${String(year)}`,
      check: jsonCheck(
        (v) => isRecord(v) && Object.keys(v).length > 0,
        'a non-empty object of provinces'
      ),
    },
    {
      path: `/markers?year=${String(year)}`,
      check: jsonCheck(Array.isArray, 'an array of markers'),
    },
  ];
}

export async function checkApi(config: CanaryConfig, context: StepContext): Promise<StepOutcome> {
  const problems: string[] = [];
  for (const endpoint of apiEndpoints(config.year)) {
    const url = `${config.apiBaseUrl}${endpoint.path}`;
    const answer = await get(url, config.apiTimeoutMs, context);
    if (!answer.ok) {
      problems.push(answer.problem);
      continue;
    }
    const problem = endpoint.check(answer);
    if (problem !== null) problems.push(`${url}: ${problem}`);
    else context.log(`[api] ${url}: 200 in ${String(answer.tookMs)} ms`);
  }
  return { ok: problems.length === 0, problems };
}

export async function checkBasemapProvider(
  config: CanaryConfig,
  context: StepContext
): Promise<StepOutcome> {
  const problems: string[] = [];
  const timed = async (
    url: string,
    what: string
  ): Promise<Extract<Answer, { ok: true }> | null> => {
    const answer = await get(url, config.providerTimeoutMs, context);
    if (!answer.ok) {
      problems.push(answer.problem);
      return null;
    }
    if (answer.tookMs > config.providerSlowMs) {
      problems.push(
        `${url}: slow, ${String(answer.tookMs)} ms (limit ${String(config.providerSlowMs)} ms)`
      );
    }
    if (answer.body.byteLength === 0) problems.push(`${url}: empty ${what}`);
    context.log(
      `[basemap-provider] ${what} ${url}: ${String(answer.body.byteLength)} bytes in ${String(answer.tookMs)} ms`
    );
    return answer;
  };
  const jsonOf = (
    answer: Extract<Answer, { ok: true }>,
    url: string
  ): Record<string, unknown> | null => {
    try {
      const value = parseJson(answer);
      if (isRecord(value)) return value;
    } catch {
      // reported below
    }
    problems.push(`${url}: not a JSON object`);
    return null;
  };

  // OpenFreeMap: stylesheet -> TileJSON of its vector source -> one tile.
  const styleAnswer = await timed(OPENFREEMAP_STYLE_URL, 'stylesheet');
  const style = styleAnswer ? jsonOf(styleAnswer, OPENFREEMAP_STYLE_URL) : null;
  const sources = style && isRecord(style['sources']) ? style['sources'] : null;
  const vector = sources && isRecord(sources['openmaptiles']) ? sources['openmaptiles'] : null;
  const tileJsonUrl = vector && typeof vector['url'] === 'string' ? vector['url'] : null;
  if (style && tileJsonUrl === null)
    problems.push(`${OPENFREEMAP_STYLE_URL}: no openmaptiles source URL`);

  if (tileJsonUrl !== null) {
    const tileJsonAnswer = await timed(tileJsonUrl, 'TileJSON');
    const tileJson = tileJsonAnswer ? jsonOf(tileJsonAnswer, tileJsonUrl) : null;
    const tiles = tileJson?.['tiles'];
    const template = Array.isArray(tiles) && typeof tiles[0] === 'string' ? tiles[0] : null;
    if (tileJson && template === null) problems.push(`${tileJsonUrl}: no tile URL`);
    if (template !== null) {
      const tileUrl = template
        .replace('{z}', String(OPENFREEMAP_TILE.z))
        .replace('{x}', String(OPENFREEMAP_TILE.x))
        .replace('{y}', String(OPENFREEMAP_TILE.y));
      await timed(tileUrl, 'vector tile');
    }
  }

  // EOX: one satellite tile.
  const eox = await timed(EOX_TILE_URL, 'satellite tile');
  if (eox && !eox.contentType.startsWith('image/')) {
    problems.push(`${EOX_TILE_URL}: content-type "${eox.contentType}", not an image`);
  }

  return { ok: problems.length === 0, problems };
}

export interface CanaryMetrics {
  appFailure: 0 | 1;
  basemapProviderFailure: 0 | 1;
  /** Null when the map never got ready: no TimeToMapReady data point then. */
  timeToMapReadyMs: number | null;
  mode: MapHealthMode | 'none';
}

export function computeMetrics(
  api: StepOutcome,
  provider: StepOutcome,
  map: MapHealthReport | null
): CanaryMetrics {
  const mapFailed = map?.ok !== true;
  return {
    appFailure: !api.ok || mapFailed ? 1 : 0,
    basemapProviderFailure: !provider.ok || (map?.providerWarnings.length ?? 0) > 0 ? 1 : 0,
    timeToMapReadyMs: map?.outcome === 'ready' ? map.timeToReadyMs : null,
    mode: map?.mode ?? 'none',
  };
}

/** PutMetricData's MetricDatum, without importing the SDK. */
export interface MetricDatum {
  MetricName: string;
  Value: number;
  Unit: 'Count' | 'Milliseconds';
  Timestamp: Date;
  Dimensions?: { Name: string; Value: string }[];
}

export function toMetricData(metrics: CanaryMetrics, timestamp: Date): MetricDatum[] {
  const data: MetricDatum[] = [
    {
      MetricName: METRIC_NAMES.appFailure,
      Value: metrics.appFailure,
      Unit: 'Count',
      Timestamp: timestamp,
    },
    {
      MetricName: METRIC_NAMES.basemapProviderFailure,
      Value: metrics.basemapProviderFailure,
      Unit: 'Count',
      Timestamp: timestamp,
    },
    {
      MetricName: METRIC_NAMES.mapCheckMode,
      Value: 1,
      Unit: 'Count',
      Timestamp: timestamp,
      Dimensions: [{ Name: MODE_DIMENSION, Value: metrics.mode }],
    },
  ];
  if (metrics.timeToMapReadyMs !== null) {
    data.push({
      MetricName: METRIC_NAMES.timeToMapReady,
      Value: metrics.timeToMapReadyMs,
      Unit: 'Milliseconds',
      Timestamp: timestamp,
    });
  }
  return data;
}

export interface CanaryDeps {
  config: CanaryConfig;
  page: Page;
  fetch: FetchLike;
  /** Runs one named step: synthetics.executeStep in the canary. May rethrow the step's error. */
  step: (name: string, run: () => Promise<void>) => Promise<unknown>;
  publish: (data: MetricDatum[]) => Promise<void>;
  log: (line: string) => void;
  now?: () => number;
}

export interface CanaryResult {
  metrics: CanaryMetrics;
  failedSteps: string[];
  api: StepOutcome;
  provider: StepOutcome;
  map: MapHealthReport | null;
}

const NOT_RUN: StepOutcome = { ok: false, problems: ['the step did not finish'] };

/**
 * Runs the three steps, then publishes the metrics, also when a step failed.
 * Each step throws when it fails, so Synthetics marks it failed (and takes a
 * screenshot); the result is kept either way.
 */
export async function runCanary(deps: CanaryDeps): Promise<CanaryResult> {
  const { config, log } = deps;
  const now = deps.now ?? Date.now;
  const startedAt = new Date(now());
  const blocked = blockedHosts(config.block);
  const context: StepContext = { fetch: deps.fetch, blocked, log, now };
  const failedSteps: string[] = [];

  if (blocked.length > 0) {
    log(
      `[canary] TEST FLAG ${ENV_NAMES.block}=${config.block.join(',')}: blocking ${blocked.join(', ')}`
    );
    await deps.page.context().route(
      (url) => blocked.includes(url.hostname),
      (route) => route.abort('blockedbyclient')
    );
  }

  const runStep = async (name: string, run: () => Promise<StepOutcome>): Promise<void> => {
    try {
      await deps.step(name, async () => {
        const outcome = await run();
        if (!outcome.ok) throw new Error(`${name} failed:\n  - ${outcome.problems.join('\n  - ')}`);
      });
    } catch (error) {
      log(`[canary] step ${name}: ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  // runStep never throws, so the metrics below are always published.
  let api = NOT_RUN;
  let provider = NOT_RUN;
  let map: MapHealthReport | null = null;
  await runStep('api', async () => (api = await checkApi(config, context)));
  await runStep(
    'basemap-provider',
    async () => (provider = await checkBasemapProvider(config, context))
  );
  await runStep('map', async () => {
    const report = await checkMapHealth(deps.page, {
      baseUrl: config.siteUrl,
      path: `/?year=${String(config.year)}`,
      readyTimeoutMs: config.readyTimeoutMs,
      settleMs: config.settleMs,
      log,
    });
    map = report;
    return {
      ok: report.ok,
      problems: report.hardFailures.length > 0 ? report.hardFailures : [`map ${report.outcome}`],
    };
  });

  const mapReport = map as MapHealthReport | null;
  const metrics = computeMetrics(api, provider, mapReport);
  if (!api.ok) failedSteps.push('api');
  if (!provider.ok) failedSteps.push('basemap-provider');
  if (mapReport?.ok !== true) failedSteps.push('map');
  log(
    `[canary] metrics AppFailure=${String(metrics.appFailure)} BasemapProviderFailure=${String(metrics.basemapProviderFailure)} ` +
      `TimeToMapReady=${String(metrics.timeToMapReadyMs)} Mode=${metrics.mode}`
  );
  log(`[canary] map check mode: ${metrics.mode}`);
  await deps.publish(toMetricData(metrics, startedAt));
  return { metrics, failedSteps, api, provider, map: mapReport };
}
