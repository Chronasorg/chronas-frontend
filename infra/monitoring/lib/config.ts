/**
 * Deploy-time settings of the monitoring stack, from CDK context (`-c key=value`)
 * or the environment. The alert address is never committed: the repository is
 * public, so it is passed at deploy time and synth fails without it.
 */

import { ENV_NAMES, parseBlock, type BlockTarget } from '../canary/contract';

export interface MonitoringConfig {
  /** Gets the alarm and OK emails (SNS email subscription). */
  alertEmail: string;
  /** The canary's test flag (CHRONAS_CANARY_BLOCK); empty in normal operation. */
  block: BlockTarget[];
  /** "Slow load" fires when TimeToMapReady p90 is above this in 3 of 3 runs. */
  slowLoadThresholdMs: number;
  /** When set, synth refuses any other target account. */
  expectedAccount: string | undefined;
}

/**
 * With `data-map-state`, TimeToMapReady ends when the provinces are drawn. The
 * canary's browser has no GPU, so drawing alone takes several seconds: measured
 * 7.3-17.8 s, p90 about 15-16 s (2026-12-14/15), against about 2 s on a laptop.
 * 10 s, set from the fallback mode's ~4 s, fired all night with the map healthy.
 */
export const DEFAULT_SLOW_LOAD_THRESHOLD_MS = 25_000;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type Lookup = (key: string) => unknown;

function text(value: unknown): string | undefined {
  if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean') {
    return undefined;
  }
  const result = String(value).trim();
  return result === '' ? undefined : result;
}

export function readMonitoringConfig(
  context: Lookup,
  env: Record<string, string | undefined>,
  account: string | undefined
): MonitoringConfig {
  const alertEmail = text(context('alertEmail')) ?? text(env['ALERT_EMAIL']);
  if (alertEmail === undefined) {
    throw new Error(
      'The alert address is missing: pass -c alertEmail=<address> or set ALERT_EMAIL. ' +
        'It is not stored in the repository, which is public.'
    );
  }
  if (!EMAIL.test(alertEmail)) throw new Error(`alertEmail is not an email address: ${alertEmail}`);

  const thresholdText = text(context('slowLoadThresholdMs'));
  const slowLoadThresholdMs =
    thresholdText === undefined ? DEFAULT_SLOW_LOAD_THRESHOLD_MS : Number(thresholdText);
  if (!Number.isInteger(slowLoadThresholdMs) || slowLoadThresholdMs <= 0) {
    throw new Error(
      `slowLoadThresholdMs must be a positive whole number of ms: ${String(thresholdText)}`
    );
  }

  const expectedAccount = text(context('expectedAccount'));
  if (expectedAccount !== undefined && account !== expectedAccount) {
    throw new Error(
      `expectedAccount is ${expectedAccount}, but the credentials are for account ${account ?? 'unknown'}`
    );
  }

  return {
    alertEmail,
    // Context `block`, the canary's ENV_NAMES.block.
    block: parseBlock(text(context('block')) ?? text(env[ENV_NAMES.block])),
    slowLoadThresholdMs,
    expectedAccount,
  };
}
