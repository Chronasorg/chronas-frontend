import { describe, expect, it } from 'vitest';

import {
  POLICY_NAMES,
  cspString,
  policyConfig,
  withResponseHeadersPolicy,
} from './security-headers-config.mjs';

const MODES = ['report-only', 'enforce'];
const header = (config, name) =>
  config.CustomHeadersConfig.Items.find((h) => h.Header.toLowerCase() === name.toLowerCase());

describe('policyConfig', () => {
  it.each(MODES)('sends Cross-Origin-Opener-Policy: same-origin in %s mode', (mode) => {
    expect(header(policyConfig(mode), 'Cross-Origin-Opener-Policy')).toEqual({
      Header: 'Cross-Origin-Opener-Policy',
      Value: 'same-origin',
      Override: true,
    });
  });

  it.each(MODES)('keeps the other headers in %s mode', (mode) => {
    const config = policyConfig(mode);
    expect(config.Name).toBe(POLICY_NAMES[mode]);
    expect(header(config, 'Permissions-Policy')?.Value).toBe(
      'camera=(), microphone=(), geolocation=(), payment=(), usb=()'
    );
    expect(config.SecurityHeadersConfig.FrameOptions).toEqual({
      Override: true,
      FrameOption: 'DENY',
    });
    expect(config.SecurityHeadersConfig.StrictTransportSecurity).toEqual({
      Override: true,
      AccessControlMaxAgeSec: 31536000,
      IncludeSubdomains: true,
      Preload: false,
    });
    expect(config.SecurityHeadersConfig.ContentTypeOptions).toEqual({ Override: true });
    expect(config.SecurityHeadersConfig.ReferrerPolicy).toEqual({
      Override: true,
      ReferrerPolicy: 'strict-origin-when-cross-origin',
    });
  });

  it('sends the CSP as a report-only header or enforced, never both', () => {
    const reportOnly = policyConfig('report-only');
    expect(header(reportOnly, 'Content-Security-Policy-Report-Only')?.Value).toBe(cspString());
    expect(reportOnly.SecurityHeadersConfig.ContentSecurityPolicy).toBeUndefined();

    const enforce = policyConfig('enforce');
    expect(enforce.SecurityHeadersConfig.ContentSecurityPolicy).toEqual({
      Override: true,
      ContentSecurityPolicy: cspString(),
    });
    expect(header(enforce, 'Content-Security-Policy-Report-Only')).toBeUndefined();
  });

  it.each(MODES)('stays within the CloudFront quotas in %s mode', (mode) => {
    const { CustomHeadersConfig } = policyConfig(mode);
    expect(CustomHeadersConfig.Quantity).toBe(CustomHeadersConfig.Items.length);
    // At most 10 custom headers per policy; header values and CSP at most 1,783 characters.
    expect(CustomHeadersConfig.Items.length).toBeLessThanOrEqual(10);
    const names = CustomHeadersConfig.Items.map((h) => h.Header.toLowerCase());
    expect(new Set(names).size).toBe(names.length);
    for (const { Value } of CustomHeadersConfig.Items)
      expect(Value.length).toBeLessThanOrEqual(1783);
    expect(cspString().length).toBeLessThanOrEqual(1783);
  });

  it('refuses an unknown mode', () => {
    expect(() => policyConfig('off')).toThrow(/report-only or enforce/);
  });
});

describe('withResponseHeadersPolicy (restore)', () => {
  // A distribution config as get-distribution-config returns it, trimmed.
  const config = (policyId, errorResponses) => ({
    Comment: 'chronas.org',
    DefaultCacheBehavior: {
      TargetOriginId: 'S3-chronas-frontend-new',
      CachePolicyId: '658327ea-f89d-4fab-a63d-7e88639e58f6',
      ...(policyId ? { ResponseHeadersPolicyId: policyId } : {}),
    },
    CustomErrorResponses: errorResponses,
  });
  const before = { Quantity: 1, Items: [{ ErrorCode: 403, ErrorCachingMinTTL: 0 }] };
  const now = { Quantity: 2, Items: [{ ErrorCode: 400, ErrorCachingMinTTL: 0 }, ...before.Items] };

  it('puts back only the attached policy and keeps the rest of the config as it is now', () => {
    const out = withResponseHeadersPolicy(config('enforce-id', now), config('report-id', before));
    expect(out).toEqual(config('report-id', now));
  });

  it('removes the attachment when the snapshot had none', () => {
    const out = withResponseHeadersPolicy(config('enforce-id', now), config(undefined, before));
    expect(out.DefaultCacheBehavior).not.toHaveProperty('ResponseHeadersPolicyId');
    expect(out.CustomErrorResponses).toEqual(now);
  });

  it('does not change its inputs', () => {
    const current = config('enforce-id', now);
    const copy = structuredClone(current);
    withResponseHeadersPolicy(current, config('report-id', before));
    expect(current).toEqual(copy);
  });
});
