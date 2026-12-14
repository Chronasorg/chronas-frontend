import { describe, it, expect } from 'vitest';
import { DEFAULT_SLOW_LOAD_THRESHOLD_MS, readMonitoringConfig } from '../lib/config';
import { BLOCK_TARGETS, blockedHosts, parseBlock } from '../canary/contract';

const context = (values: Record<string, unknown>) => (key: string) => values[key];

describe('readMonitoringConfig', () => {
  it('fails without an alert address', () => {
    expect(() => readMonitoringConfig(context({}), {}, '111111111111')).toThrow(
      /alert address is missing: pass -c alertEmail=<address> or set ALERT_EMAIL/
    );
    expect(() => readMonitoringConfig(context({ alertEmail: '  ' }), {}, undefined)).toThrow(
      /missing/
    );
  });

  it('rejects something that is not an address', () => {
    expect(() => readMonitoringConfig(context({ alertEmail: 'nobody' }), {}, undefined)).toThrow(
      /not an email address/
    );
  });

  it('takes the address from context or ALERT_EMAIL, context first', () => {
    expect(
      readMonitoringConfig(context({}), { ALERT_EMAIL: 'env@example.org' }, undefined).alertEmail
    ).toBe('env@example.org');
    expect(
      readMonitoringConfig(
        context({ alertEmail: 'ctx@example.org' }),
        { ALERT_EMAIL: 'env@example.org' },
        undefined
      ).alertEmail
    ).toBe('ctx@example.org');
  });

  it('defaults to no test flag and a 10 s slow-load threshold', () => {
    const config = readMonitoringConfig(context({ alertEmail: 'a@example.org' }), {}, undefined);
    expect(config.block).toEqual([]);
    expect(config.slowLoadThresholdMs).toBe(DEFAULT_SLOW_LOAD_THRESHOLD_MS);
    expect(DEFAULT_SLOW_LOAD_THRESHOLD_MS).toBe(10_000);
  });

  it('reads the test flag and a lowered threshold from context', () => {
    const config = readMonitoringConfig(
      context({ alertEmail: 'a@example.org', block: 'openfreemap', slowLoadThresholdMs: '500' }),
      {},
      undefined
    );
    expect(config.block).toEqual(['openfreemap']);
    expect(config.slowLoadThresholdMs).toBe(500);
  });

  it('rejects a bad threshold and an unknown test flag', () => {
    const base = { alertEmail: 'a@example.org' };
    expect(() =>
      readMonitoringConfig(context({ ...base, slowLoadThresholdMs: 'fast' }), {}, undefined)
    ).toThrow(/slowLoadThresholdMs/);
    expect(() =>
      readMonitoringConfig(context({ ...base, block: 'mapbox' }), {}, undefined)
    ).toThrow(/unknown value\(s\) mapbox/);
  });

  it('refuses another account than expectedAccount', () => {
    const values = { alertEmail: 'a@example.org', expectedAccount: '111122223333' };
    expect(() => readMonitoringConfig(context(values), {}, '444455556666')).toThrow(
      /expectedAccount is 111122223333, but the credentials are for account 444455556666/
    );
    expect(readMonitoringConfig(context(values), {}, '111122223333').expectedAccount).toBe(
      '111122223333'
    );
  });
});

describe('the test flag', () => {
  it('blocks the provider and both API names', () => {
    expect(BLOCK_TARGETS.openfreemap).toEqual(['tiles.openfreemap.org']);
    expect(BLOCK_TARGETS.eox).toEqual(['tiles.maps.eox.at']);
    expect(BLOCK_TARGETS.api).toEqual(['api.chronas.org', 'd24mkpax7rmotx.cloudfront.net']);
  });

  it('parses comma lists, ignores case and blanks, and rejects unknown names', () => {
    expect(parseBlock(undefined)).toEqual([]);
    expect(parseBlock('')).toEqual([]);
    expect(parseBlock(' OpenFreeMap , api,api ')).toEqual(['openfreemap', 'api']);
    expect(() => parseBlock('toString')).toThrow(/unknown/);
    expect(blockedHosts(['openfreemap', 'api'])).toEqual([
      'tiles.openfreemap.org',
      'api.chronas.org',
      'd24mkpax7rmotx.cloudfront.net',
    ]);
  });
});
