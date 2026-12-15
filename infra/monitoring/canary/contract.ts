/**
 * Names shared by the canary and the stack that alarms on its metrics, so
 * the two can't drift apart. No dependencies: the canary bundle imports it.
 */

import { API_HOSTS, PROVIDER_HOSTS } from '../../../tests/monitoring/mapHealth';

export const METRIC_NAMESPACE = 'Chronas/Synthetics';

export const METRIC_NAMES = {
  /** ms from the start of the navigation until the map was ready; only sent when it got ready. */
  timeToMapReady: 'TimeToMapReady',
  /** 1 when the basemap-provider step failed or the map step saw provider warnings, else 0. */
  basemapProviderFailure: 'BasemapProviderFailure',
  /** 1 when the api step failed or the map step had a hard failure, else 0. */
  appFailure: 'AppFailure',
  /** Always 1, with dimension Mode: which ready signal the map step used. */
  mapCheckMode: 'MapCheckMode',
} as const;

export const MODE_DIMENSION = 'Mode';

/** Environment variables of the canary (set by the stack). */
export const ENV_NAMES = {
  siteUrl: 'CHRONAS_SITE_URL',
  apiBaseUrl: 'CHRONAS_API_BASE_URL',
  /** Test flag: comma-separated BLOCK_TARGETS keys; empty (the default) blocks nothing. */
  block: 'CHRONAS_CANARY_BLOCK',
} as const;

export const DEFAULT_SITE_URL = 'https://chronas.org';
export const DEFAULT_API_BASE_URL = 'https://api.chronas.org/v1';

/**
 * Hosts the test flag can block, in the browser and in the api and
 * basemap-provider steps. `api` blocks both names of the API: the app calls
 * its CloudFront domain, the api step calls api.chronas.org.
 */
export const BLOCK_TARGETS = {
  openfreemap: PROVIDER_HOSTS.filter((host) => host.includes('openfreemap')),
  eox: PROVIDER_HOSTS.filter((host) => host.includes('eox')),
  api: [...API_HOSTS],
} as const satisfies Record<string, readonly string[]>;

export type BlockTarget = keyof typeof BLOCK_TARGETS;

/** Parses the test flag. Throws on an unknown value, so a typo can't silently block nothing. */
export function parseBlock(value: string | undefined): BlockTarget[] {
  const names = (value ?? '')
    .split(',')
    .map((name) => name.trim().toLowerCase())
    .filter((name) => name !== '');
  const unknown = names.filter((name) => !Object.hasOwn(BLOCK_TARGETS, name));
  if (unknown.length > 0) {
    throw new Error(
      `${ENV_NAMES.block}: unknown value(s) ${unknown.join(', ')}; use ${Object.keys(BLOCK_TARGETS).join(', ')} or nothing`
    );
  }
  return [...new Set(names)] as BlockTarget[];
}

export function blockedHosts(targets: readonly BlockTarget[]): string[] {
  return [...new Set(targets.flatMap((target) => BLOCK_TARGETS[target]))];
}
