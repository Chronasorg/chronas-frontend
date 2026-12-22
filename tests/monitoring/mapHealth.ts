/**
 * checkMapHealth(page): the map smoke check of issue #95, shared by the
 * post-deploy check (`tests/e2e/deployment.spec.ts`) and the synthetic canary
 * of issue #96 (`infra/monitoring/canary/`, bundled with esbuild). One copy, so
 * the two can't drift apart.
 *
 * It loads `/?year=1000` (by default) and waits until the map is ready.
 *
 * **Hard failures** (our bug; the check fails):
 * - a response with status >= 400 from our origin or the API
 *   (`api.chronas.org`, or the API distribution the app calls), or a request
 *   to them that fails (blocked, DNS, reset). A GET the app retried and that
 *   then succeeded doesn't count (the API client retries 429, 503 and network
 *   errors);
 * - a same-origin request for anything but a page answered with `text/html`:
 *   the CloudFront/S3 fallback serving index.html for a missing file (#52);
 * - a console error matching CONSOLE_ERROR_PATTERN that comes from our origin
 *   or the API;
 * - `data-map-state="error"`, an error overlay or error page, or no ready map
 *   within `readyTimeoutMs`.
 *
 * **Provider warnings** (the check passes): errors and slowness of the basemap
 * providers, OpenFreeMap (`tiles.openfreemap.org`) and EOX
 * (`tiles.maps.eox.at`). Persistent provider failures are the canary's job.
 *
 * **Two modes.** The app marks the map container with `data-map-state`
 * (`loading` / `ready` / `error`, see `src/components/map/MapView/mapState.ts`).
 * A deployed build from before that attribute has none, so without it the check
 * falls back to the signals that build has: the map container is there, the
 * "Loading map..." overlay is gone, no error overlay is shown, and
 * `/v1/areas/<year>` and `/v1/metadata` answered 200 with JSON. The report
 * says which mode was used.
 *
 * Network is only observed, never changed: blocking a host (the canary's test
 * flag) is up to the caller, with `page.route` or `context.route`.
 */

import type { ConsoleMessage, Page, Request, Response } from '@playwright/test';

/** The API: its public name, and the CloudFront distribution the app calls (.env.production). */
export const API_HOSTS: readonly string[] = ['api.chronas.org', 'd24mkpax7rmotx.cloudfront.net'];

/** The basemap providers (BASEMAP_ORIGINS in src/config/basemapGuard.ts). */
export const PROVIDER_HOSTS: readonly string[] = ['tiles.openfreemap.org', 'tiles.maps.eox.at'];

/** Console errors that count when they come from our origin or the API. */
export const CONSOLE_ERROR_PATTERN = /AJAXError|Failed to load|WebGL/i;

export const DEFAULT_MAP_PATH = '/?year=1000';

export type HostKind = 'own' | 'api' | 'provider' | 'other';
export type MapHealthMode = 'data-map-state' | 'fallback';
export type MapHealthOutcome = 'ready' | 'error' | 'timeout';

export interface MapHealthOptions {
  /** The deployed origin, e.g. `https://chronas.org`. */
  baseUrl: string;
  /** Path and query to load. Default `/?year=1000`. */
  path?: string;
  /** How long the map may take to become ready. Default 60 s. */
  readyTimeoutMs?: number;
  /** Timeout of the navigation itself. Default 30 s. */
  navigationTimeoutMs?: number;
  /** After ready, keep watching this long for provider errors. Default 0. */
  settleMs?: number;
  /** A provider request slower than this is a warning. Default 15 s. */
  providerSlowMs?: number;
  /** Default 250 ms. */
  pollIntervalMs?: number;
  apiHosts?: readonly string[];
  providerHosts?: readonly string[];
  /** Progress lines, e.g. `console.log`. */
  log?: (line: string) => void;
  /** Clock for the provider timings. Default `Date.now`. */
  now?: () => number;
}

export interface MapHealthReport {
  /** No hard failure, and the map became ready. */
  ok: boolean;
  /** Which ready signal was used; null when the map container never appeared. */
  mode: MapHealthMode | null;
  outcome: MapHealthOutcome;
  /** Milliseconds from the start of the navigation until the map was ready. */
  timeToReadyMs: number | null;
  hardFailures: string[];
  providerWarnings: string[];
}

/** What the page shows, read in the browser. */
export interface MapDomSnapshot {
  /** `[data-testid="map-container"]` is in the page. */
  container: boolean;
  /** Its `data-map-state`, or null on a build without the attribute. */
  mapState: string | null;
  /** The "Loading map..." overlay is shown. */
  loading: boolean;
  /** The "Error Loading Data" overlay is shown. */
  errorOverlay: boolean;
  /** The text of an error page instead of the map (error boundary, no WebGL), or null. */
  fatal: string | null;
  /** `performance.now()` in the page: milliseconds since the navigation started. */
  now: number;
}

const URL_PATTERN = /https?:\/\/[^\s"'<>)]+/g;
/** Cancelled by the page itself (MapLibre drops tiles it no longer needs). */
const ABORTED = 'net::ERR_ABORTED';
const MAX_LISTED = 20;

export interface HostContext {
  ownOrigin: string;
  apiHosts: readonly string[];
  providerHosts: readonly string[];
}

export function classifyUrl(url: string, context: HostContext): HostKind {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return 'other';
  }
  // blob: and data: URLs are made by the page itself, not fetched from a host.
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return 'other';
  if (parsed.origin === context.ownOrigin) return 'own';
  if (context.apiHosts.includes(parsed.hostname)) return 'api';
  if (context.providerHosts.includes(parsed.hostname)) return 'provider';
  return 'other';
}

/**
 * Sorts a console error (or an uncaught page error) into a hard failure, a
 * provider warning or neither. `locationUrl` is where the browser says it came
 * from: the script that logged it, or for "Failed to load resource" the
 * resource itself.
 */
export function classifyConsoleError(
  text: string,
  locationUrl: string,
  context: HostContext
): 'hard' | 'provider' | 'ignore' {
  const kinds = (text.match(URL_PATTERN) ?? []).map((url) => classifyUrl(url, context));
  if (kinds.includes('provider')) return 'provider';
  const location: HostKind = locationUrl === '' ? 'own' : classifyUrl(locationUrl, context);
  if (kinds.length === 0 && location === 'provider') return 'provider';
  if (!CONSOLE_ERROR_PATTERN.test(text)) return 'ignore';
  if (kinds.includes('own') || kinds.includes('api')) return 'hard';
  // Only other sites' URLs (analytics, Wikipedia): not ours.
  if (kinds.length > 0) return 'ignore';
  return location === 'own' || location === 'api' ? 'hard' : 'ignore';
}

/**
 * Runs in the browser; must not use anything from this module.
 *
 * The headings and the loading text are the English ones of `en.json`
 * (`map.webglTitle`, `errors.appTitle`, `map.errorTitle`, `map.loading`), so
 * the browser of a check must be English: both Playwright configs and the
 * canary set `locale: 'en-US'`. In another language a broken map still fails
 * the check, but as a timeout of `data-map-state` and not with its message.
 */
function readDom(): MapDomSnapshot {
  const container = document.querySelector('[data-testid="map-container"]');
  const headings = Array.from(document.querySelectorAll('h1, h2, h3')).map((heading) =>
    heading.textContent.trim()
  );
  const appError = document.querySelector('[data-testid="app-error"]');
  const fatal =
    appError !== null
      ? appError.textContent.trim() || 'app error page'
      : (headings.find(
          (text) => text === 'Map could not start' || text === 'WebGL Not Supported' || text === 'Something went wrong'
        ) ?? null);
  const paragraphs = container ? Array.from(container.querySelectorAll('p')) : [];
  return {
    container: container !== null,
    mapState: container?.getAttribute('data-map-state') ?? null,
    loading: paragraphs.some((p) => p.textContent.trim() === 'Loading map...'),
    errorOverlay: headings.includes('Error Loading Data'),
    fatal,
    now: performance.now(),
  };
}

interface Failure {
  message: string;
  /** Dropped when a later request to the same URL succeeded (the app retried). */
  url?: string;
}

function describeUrl(url: string): string {
  return url.length > 160 ? `${url.slice(0, 157)}...` : url;
}

function capped(lines: string[]): string[] {
  const unique = [...new Set(lines)];
  if (unique.length <= MAX_LISTED) return unique;
  return [...unique.slice(0, MAX_LISTED), `... and ${String(unique.length - MAX_LISTED)} more`];
}

const sleep = (ms: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });

export async function checkMapHealth(
  page: Page,
  options: MapHealthOptions
): Promise<MapHealthReport> {
  const readyTimeoutMs = options.readyTimeoutMs ?? 60_000;
  const navigationTimeoutMs = options.navigationTimeoutMs ?? 30_000;
  const settleMs = options.settleMs ?? 0;
  const providerSlowMs = options.providerSlowMs ?? 15_000;
  const pollIntervalMs = options.pollIntervalMs ?? 250;
  const now = options.now ?? Date.now;
  const log = options.log ?? (() => undefined);
  const target = new URL(options.path ?? DEFAULT_MAP_PATH, options.baseUrl);
  const context: HostContext = {
    ownOrigin: target.origin,
    apiHosts: options.apiHosts ?? API_HOSTS,
    providerHosts: options.providerHosts ?? PROVIDER_HOSTS,
  };
  const kindOf = (url: string) => classifyUrl(url, context);

  const failures: Failure[] = [];
  const warnings: string[] = [];
  const succeeded = new Set<string>();
  const providerStarted = new Map<Request, number>();
  const apiAnswered = { areas: false, metadata: false };

  const onRequest = (request: Request) => {
    if (kindOf(request.url()) === 'provider') providerStarted.set(request, now());
  };

  const onRequestFinished = (request: Request) => {
    const started = providerStarted.get(request);
    if (started === undefined) return;
    providerStarted.delete(request);
    const took = now() - started;
    if (took > providerSlowMs) {
      warnings.push(`slow provider response (${String(took)} ms): ${describeUrl(request.url())}`);
    }
  };

  const onResponse = (response: Response) => {
    const url = response.url();
    const kind = kindOf(url);
    const status = response.status();
    const request = response.request();
    const contentType = response.headers()['content-type'] ?? '';
    if (status < 400) succeeded.add(url);

    if (kind === 'provider') {
      if (status >= 400) warnings.push(`provider HTTP ${String(status)}: ${describeUrl(url)}`);
      return;
    }
    if (kind !== 'own' && kind !== 'api') return;

    if (status >= 400) {
      failures.push({
        message: `HTTP ${String(status)} ${request.method()} ${describeUrl(url)}`,
        url,
      });
      return;
    }
    if (
      kind === 'own' &&
      request.resourceType() !== 'document' &&
      contentType.includes('text/html')
    ) {
      failures.push({
        message: `${describeUrl(url)}: a ${request.resourceType()} request answered with text/html (index.html instead of the file)`,
      });
    }
    if (kind === 'api' && status === 200 && contentType.includes('json')) {
      const path = new URL(url).pathname;
      if (/\/v1\/areas\/[^/]+$/.test(path)) apiAnswered.areas = true;
      if (path.endsWith('/v1/metadata')) apiAnswered.metadata = true;
    }
  };

  const onRequestFailed = (request: Request) => {
    providerStarted.delete(request);
    const url = request.url();
    const errorText = request.failure()?.errorText ?? 'request failed';
    if (errorText === ABORTED) return;
    const kind = kindOf(url);
    if (kind === 'provider') {
      warnings.push(`provider request failed (${errorText}): ${describeUrl(url)}`);
    } else if (kind === 'own' || kind === 'api') {
      failures.push({ message: `request failed (${errorText}): ${describeUrl(url)}`, url });
    }
  };

  const onConsole = (message: ConsoleMessage) => {
    if (message.type() !== 'error') return;
    const text = message.text();
    const verdict = classifyConsoleError(text, message.location().url, context);
    if (verdict === 'hard') failures.push({ message: `console error: ${describeUrl(text)}` });
    if (verdict === 'provider') warnings.push(`provider console error: ${describeUrl(text)}`);
  };

  const onPageError = (error: Error) => {
    const verdict = classifyConsoleError(error.message, '', context);
    if (verdict === 'hard')
      failures.push({ message: `uncaught error: ${describeUrl(error.message)}` });
    if (verdict === 'provider') warnings.push(`provider page error: ${describeUrl(error.message)}`);
  };

  page.on('request', onRequest);
  page.on('requestfinished', onRequestFinished);
  page.on('response', onResponse);
  page.on('requestfailed', onRequestFailed);
  page.on('console', onConsole);
  page.on('pageerror', onPageError);

  let mode: MapHealthMode | null = null;
  let outcome: MapHealthOutcome = 'timeout';
  let timeToReadyMs: number | null = null;
  let last: MapDomSnapshot | null = null;
  const startedAt = now();

  try {
    log(`[map-health] loading ${target.href}`);
    try {
      await page.goto(target.href, { waitUntil: 'domcontentloaded', timeout: navigationTimeoutMs });
    } catch (error) {
      failures.push({
        message: `navigation to ${target.href} failed: ${error instanceof Error ? error.message : String(error)}`,
      });
      outcome = 'error';
    }

    const deadline = now() + readyTimeoutMs;
    while (outcome === 'timeout' && now() < deadline) {
      const snapshot = await page.evaluate(readDom).catch(() => null);
      if (snapshot !== null) {
        last = snapshot;
        if (snapshot.fatal !== null) {
          failures.push({
            message: `the page shows an error instead of the map: "${snapshot.fatal}"`,
          });
          outcome = 'error';
          break;
        }
        if (snapshot.container) {
          mode ??= snapshot.mapState !== null ? 'data-map-state' : 'fallback';
          if (mode === 'data-map-state') {
            if (snapshot.mapState === 'error') {
              failures.push({ message: 'the map container reports data-map-state="error"' });
              outcome = 'error';
              break;
            }
            if (snapshot.mapState === 'ready') outcome = 'ready';
          } else {
            if (snapshot.errorOverlay) {
              failures.push({ message: 'the map shows "Error Loading Data"' });
              outcome = 'error';
              break;
            }
            if (!snapshot.loading && apiAnswered.areas && apiAnswered.metadata) outcome = 'ready';
          }
          if (outcome === 'ready') {
            timeToReadyMs = Math.round(snapshot.now);
            break;
          }
        }
      }
      await sleep(pollIntervalMs);
    }

    if (outcome === 'timeout') {
      const seen =
        last === null
          ? 'the page never answered'
          : !last.container
            ? 'no map container'
            : mode === 'data-map-state'
              ? `data-map-state="${last.mapState ?? ''}"`
              : `loading overlay ${last.loading ? 'shown' : 'gone'}, /v1/areas ${apiAnswered.areas ? 'ok' : 'missing'}, /v1/metadata ${apiAnswered.metadata ? 'ok' : 'missing'}`;
      failures.push({
        message: `the map was not ready after ${String(readyTimeoutMs)} ms (${mode ?? 'no mode'}: ${seen})`,
      });
    }

    if (outcome === 'ready' && settleMs > 0) await sleep(settleMs);
    for (const [request, started] of providerStarted) {
      const pending = now() - started;
      if (pending > providerSlowMs) {
        warnings.push(
          `provider request still open after ${String(pending)} ms: ${describeUrl(request.url())}`
        );
      }
    }
  } finally {
    page.off('request', onRequest);
    page.off('requestfinished', onRequestFinished);
    page.off('response', onResponse);
    page.off('requestfailed', onRequestFailed);
    page.off('console', onConsole);
    page.off('pageerror', onPageError);
  }

  const hardFailures = capped(
    failures
      .filter((failure) => failure.url === undefined || !succeeded.has(failure.url))
      .map((failure) => failure.message)
  );
  const providerWarnings = capped(warnings);
  const report: MapHealthReport = {
    ok: hardFailures.length === 0 && outcome === 'ready',
    mode,
    outcome,
    timeToReadyMs,
    hardFailures,
    providerWarnings,
  };
  log(
    `[map-health] mode=${mode ?? 'none'} outcome=${outcome} timeToReadyMs=${String(timeToReadyMs)} ` +
      `hardFailures=${String(hardFailures.length)} providerWarnings=${String(providerWarnings.length)} ` +
      `(${String(now() - startedAt)} ms)`
  );
  for (const line of hardFailures) log(`[map-health] HARD ${line}`);
  for (const line of providerWarnings) log(`[map-health] PROVIDER ${line}`);
  return report;
}
