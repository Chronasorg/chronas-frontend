import { describe, expect, it } from 'vitest';

import {
  ALL_METHODS,
  APP_MARKER,
  BUCKET_ARN,
  CONFIGURABLE_ERROR_CODES,
  CONFIRM_PHRASES,
  FUNCTION_ARN,
  FUNCTION_CONFIG,
  FUNCTION_NAME,
  FUNCTION_TESTS,
  LISTING_PROBES,
  LIST_BUCKET_SID,
  MAX_COMPUTE_UTILIZATION,
  READ_METHODS,
  REFUSED_METHODS,
  SOURCE_ARN,
  allowedMethods,
  appHeadProblem,
  appPageProblem,
  appPaths,
  assetPaths,
  bodyRefusedProblem,
  bucketPolicyProblems,
  compressedProblem,
  confirmPhrase,
  coopProblem,
  customErrorResponses,
  errorResponseDiff,
  errorText,
  functionNotLiveProblems,
  functionOutputProblem,
  functionPlanLines,
  functionState,
  grantsListBucket,
  hardenProblems,
  httpsRedirectProblem,
  listingProblem,
  looksLikeListing,
  managedSettings,
  methodNotAllowedProblem,
  missingFileProblem,
  missingFiles,
  normalizeErrorResponses,
  normalizeMethods,
  parseArgs,
  planSteps,
  rangeIgnoredProblem,
  renderSettings,
  runsFunction,
  sameSettings,
  servesApp,
  settingsDiff,
  settingsDriftProblems,
  stageIsCurrent,
  targetProblems,
  testResultProblem,
  withSettings,
  writableErrorResponses,
  WWW_FILE,
  wwwFileProblem,
  wwwPageChecks,
  wwwRedirectProblem,
} from './distribution-hardening-config.mjs';
import { hasChanges } from './diff.mjs';

// The state of E2ZHTJ5XV3DHIV and chronas-frontend-new before the change
// (read 2026-12-12), as the CLI returns it.
const LIVE_CONFIG = {
  CallerReference: 'chronas-frontend-new-1',
  DefaultRootObject: 'index.html',
  Origins: { Quantity: 1, Items: [{ Id: 'S3-chronas-frontend-new' }] },
  DefaultCacheBehavior: {
    TargetOriginId: 'S3-chronas-frontend-new',
    ViewerProtocolPolicy: 'redirect-to-https',
    AllowedMethods: {
      Quantity: 2,
      Items: ['HEAD', 'GET'],
      CachedMethods: { Quantity: 2, Items: ['HEAD', 'GET'] },
    },
    Compress: true,
    LambdaFunctionAssociations: { Quantity: 0 },
    FunctionAssociations: { Quantity: 0 },
    CachePolicyId: '658327ea-f89d-4fab-a63d-7e88639e58f6',
    ResponseHeadersPolicyId: 'e6dcb973-2d94-445a-bd03-3add35a7248c',
  },
  CustomErrorResponses: {
    Quantity: 2,
    Items: [
      {
        ErrorCode: 403,
        ResponsePagePath: '/index.html',
        ResponseCode: '200',
        ErrorCachingMinTTL: 0,
      },
      {
        ErrorCode: 404,
        ResponsePagePath: '/index.html',
        ResponseCode: '200',
        ErrorCachingMinTTL: 0,
      },
    ],
  },
};
const LIVE_SETTINGS = managedSettings(LIVE_CONFIG);
const LIVE_POLICY = {
  Version: '2012-10-17',
  Statement: [
    {
      Sid: 'AllowCloudFrontServicePrincipal',
      Effect: 'Allow',
      Principal: { Service: 'cloudfront.amazonaws.com' },
      Action: 's3:GetObject',
      Resource: 'arn:aws:s3:::chronas-frontend-new/*',
      Condition: {
        StringEquals: {
          'AWS:SourceArn': 'arn:aws:cloudfront::937826731833:distribution/E2ZHTJ5XV3DHIV',
        },
      },
    },
  ],
};
// The statement the removed listing mode of this script added.
const LISTING_STATEMENT = {
  Sid: LIST_BUCKET_SID,
  Effect: 'Allow',
  Principal: { Service: 'cloudfront.amazonaws.com' },
  Action: 's3:ListBucket',
  Resource: 'arn:aws:s3:::chronas-frontend-new',
  Condition: { StringEquals: { 'AWS:SourceArn': SOURCE_ARN } },
};
const LISTING_POLICY = { ...LIVE_POLICY, Statement: [...LIVE_POLICY.Statement, LISTING_STATEMENT] };
const FOREIGN_STATEMENT = {
  Sid: 'SomethingElse',
  Effect: 'Allow',
  Principal: { Service: 'logging.s3.amazonaws.com' },
  Action: 's3:PutObject',
  Resource: 'arn:aws:s3:::chronas-frontend-new/logs/*',
};
const TARGET = renderSettings(LIVE_SETTINGS);
const appRule = (code) => ({
  ErrorCode: code,
  ResponsePagePath: '/index.html',
  ResponseCode: '200',
  ErrorCachingMinTTL: 0,
});
// The target as CloudFront returns it once applied: its own order, "" for unused fields.
const TARGET_AS_READ = {
  AllowedMethods: {
    Quantity: 7,
    Items: ['HEAD', 'DELETE', 'POST', 'GET', 'OPTIONS', 'PUT', 'PATCH'],
    CachedMethods: { Quantity: 2, Items: ['HEAD', 'GET'] },
  },
  FunctionAssociations: {
    Quantity: 1,
    Items: [{ FunctionARN: FUNCTION_ARN, EventType: 'viewer-request' }],
  },
  CustomErrorResponses: {
    Quantity: 11,
    Items: customErrorResponses()
      .Items.map((i) => ({ ResponsePagePath: '', ResponseCode: '', ...i }))
      .reverse(),
  },
};
const CODE = 'function handler(event) { return event.request; }\n';
const stage = (code = CODE, config = FUNCTION_CONFIG) => ({
  etag: 'E1',
  arn: FUNCTION_ARN,
  config: { ...config },
  code,
});

describe('the target settings', () => {
  it('allows every method and caches only GET and HEAD', () => {
    expect(allowedMethods()).toEqual({
      Quantity: 7,
      Items: ['GET', 'HEAD', 'OPTIONS', 'PUT', 'PATCH', 'POST', 'DELETE'],
      CachedMethods: { Quantity: 2, Items: ['GET', 'HEAD'] },
    });
    expect(TARGET.AllowedMethods).toEqual(allowedMethods());
    expect(REFUSED_METHODS).toEqual(['OPTIONS', 'PUT', 'PATCH', 'POST', 'DELETE']);
    expect(READ_METHODS).toEqual(['GET', 'HEAD']);
  });

  it('runs the function on the viewer request, by its ARN', () => {
    expect(FUNCTION_ARN).toBe(
      'arn:aws:cloudfront::937826731833:function/chronas-frontend-viewer-request'
    );
    expect(TARGET.FunctionAssociations).toEqual({
      Quantity: 1,
      Items: [{ FunctionARN: FUNCTION_ARN, EventType: 'viewer-request' }],
    });
    expect(runsFunction(TARGET)).toBe(true);
    expect(runsFunction(LIVE_SETTINGS)).toBe(false);
  });

  it('passes every error through, uncached, with no page for 403 and 404', () => {
    const { Quantity, Items } = TARGET.CustomErrorResponses;
    expect(Quantity).toBe(Items.length);
    expect(Items.map((i) => i.ErrorCode)).toEqual(CONFIGURABLE_ERROR_CODES);
    expect(CONFIGURABLE_ERROR_CODES).toEqual([
      400, 403, 404, 405, 414, 416, 500, 501, 502, 503, 504,
    ]);
    expect(Items.every((i) => i.ErrorCachingMinTTL === 0)).toBe(true);
    expect(Items.filter((i) => 'ResponsePagePath' in i || 'ResponseCode' in i)).toEqual([]);
    expect(servesApp(TARGET.CustomErrorResponses, 403)).toBe(false);
    expect(servesApp(TARGET.CustomErrorResponses, 404)).toBe(false);
  });

  it('keeps a function of another event type and replaces another viewer-request function', () => {
    const viewerResponse = {
      FunctionARN: 'arn:aws:cloudfront::1:function/other',
      EventType: 'viewer-response',
    };
    const current = {
      ...LIVE_SETTINGS,
      FunctionAssociations: {
        Quantity: 2,
        Items: [
          viewerResponse,
          { FunctionARN: 'arn:aws:cloudfront::1:function/old', EventType: 'viewer-request' },
        ],
      },
    };
    expect(renderSettings(current).FunctionAssociations).toEqual({
      Quantity: 2,
      Items: [{ FunctionARN: FUNCTION_ARN, EventType: 'viewer-request' }, viewerResponse],
    });
  });

  it('is the same whatever the current state, and returns new objects', () => {
    expect(renderSettings(TARGET)).toEqual(TARGET);
    expect(renderSettings(undefined)).toEqual(TARGET);
    const first = renderSettings(LIVE_SETTINGS);
    first.CustomErrorResponses.Items[0].ErrorCachingMinTTL = 99;
    first.AllowedMethods.Items.pop();
    expect(renderSettings(LIVE_SETTINGS)).toEqual(TARGET);
  });

  it('keeps the function config within what CloudFront accepts', () => {
    expect(FUNCTION_NAME).toMatch(/^[a-zA-Z0-9-_]{1,64}$/);
    expect(FUNCTION_CONFIG.Runtime).toBe('cloudfront-js-2.0');
    expect(FUNCTION_CONFIG.Comment.length).toBeLessThanOrEqual(128);
  });
});

describe('normalizing what CloudFront returns', () => {
  it('reads the live config in one shape', () => {
    expect(LIVE_SETTINGS).toEqual({
      AllowedMethods: {
        Quantity: 2,
        Items: ['GET', 'HEAD'],
        CachedMethods: { Quantity: 2, Items: ['GET', 'HEAD'] },
      },
      FunctionAssociations: { Quantity: 0, Items: [] },
      CustomErrorResponses: { Quantity: 2, Items: [appRule(403), appRule(404)] },
    });
  });

  it('sorts methods in CloudFront order and drops duplicates', () => {
    expect(normalizeMethods({ Items: ['DELETE', 'GET', 'HEAD', 'GET'] })).toEqual({
      Quantity: 3,
      Items: ['GET', 'HEAD', 'DELETE'],
      CachedMethods: { Quantity: 0, Items: [] },
    });
  });

  it('drops the empty fields CloudFront returns in error responses and sorts by code', () => {
    const read = {
      Quantity: 2,
      Items: [
        appRule(404),
        { ErrorCode: 400, ResponsePagePath: '', ResponseCode: '', ErrorCachingMinTTL: 0 },
      ],
    };
    expect(normalizeErrorResponses(read)).toEqual({
      Quantity: 2,
      Items: [{ ErrorCode: 400, ErrorCachingMinTTL: 0 }, appRule(404)],
    });
    expect(normalizeErrorResponses({ Quantity: 0 })).toEqual({ Quantity: 0, Items: [] });
    expect(normalizeErrorResponses(undefined)).toEqual({ Quantity: 0, Items: [] });
  });

  it('finds no difference between the target and the target as read back', () => {
    expect(sameSettings(TARGET_AS_READ, TARGET)).toBe(true);
    expect(sameSettings(LIVE_SETTINGS, TARGET)).toBe(false);
    expect(hasChanges(settingsDiff(TARGET_AS_READ, TARGET))).toBe(false);
  });
});

describe('withSettings', () => {
  // The config without the three settings.
  const others = (config) => {
    const out = structuredClone(config);
    delete out.DefaultCacheBehavior.AllowedMethods;
    delete out.DefaultCacheBehavior.FunctionAssociations;
    delete out.CustomErrorResponses;
    return out;
  };

  it('sets the three settings and leaves the rest of the config as it is', () => {
    const before = structuredClone(LIVE_CONFIG);
    const out = withSettings(LIVE_CONFIG, TARGET);
    expect(LIVE_CONFIG).toEqual(before);
    expect(managedSettings(out)).toEqual(TARGET);
    expect(out.DefaultCacheBehavior.AllowedMethods).toEqual(allowedMethods());
    expect(others(out)).toEqual(others(LIVE_CONFIG));
    expect(out.DefaultCacheBehavior.ResponseHeadersPolicyId).toBe(
      'e6dcb973-2d94-445a-bd03-3add35a7248c'
    );
  });

  it('writes "" for the page fields of an entry without a page, as update-distribution needs', () => {
    const { CustomErrorResponses: written } = withSettings(LIVE_CONFIG, TARGET);
    expect(written.Quantity).toBe(CONFIGURABLE_ERROR_CODES.length);
    expect(written.Items).toEqual(
      CONFIGURABLE_ERROR_CODES.map((code) => ({
        ErrorCode: code,
        ResponsePagePath: '',
        ResponseCode: '',
        ErrorCachingMinTTL: 0,
      }))
    );
    expect(writableErrorResponses(TARGET_AS_READ.CustomErrorResponses)).toEqual(written);
  });

  it('writes an entry with a page as it is', () => {
    const out = withSettings(withSettings(LIVE_CONFIG, TARGET), LIVE_SETTINGS);
    expect(out.CustomErrorResponses).toEqual(LIVE_CONFIG.CustomErrorResponses);
    const noTtl = {
      Quantity: 1,
      Items: [{ ErrorCode: 404, ResponsePagePath: '/index.html', ResponseCode: '200' }],
    };
    expect(writableErrorResponses(noTtl)).toEqual(noTtl);
  });

  it('writes an empty list without Items, as CloudFront returns it', () => {
    const out = withSettings(withSettings(LIVE_CONFIG, TARGET), LIVE_SETTINGS);
    expect(out.DefaultCacheBehavior.FunctionAssociations).toEqual({ Quantity: 0 });
    expect(managedSettings(out)).toEqual(LIVE_SETTINGS);
    const noErrors = { ...LIVE_SETTINGS, CustomErrorResponses: { Quantity: 0 } };
    expect(withSettings(LIVE_CONFIG, noErrors).CustomErrorResponses).toEqual({ Quantity: 0 });
  });
});

describe('targetProblems', () => {
  it('accepts the target, and the live state before the change', () => {
    expect(targetProblems(TARGET, LIVE_POLICY)).toEqual([]);
    expect(targetProblems(TARGET, LISTING_POLICY)).toEqual([]);
    expect(targetProblems(LIVE_SETTINGS, LIVE_POLICY)).toEqual([]);
  });

  it('refuses more than GET and HEAD without the function', () => {
    const noFunction = { ...TARGET, FunctionAssociations: { Quantity: 0 } };
    expect(targetProblems(noFunction, LIVE_POLICY).join()).toMatch(
      /allows OPTIONS, PUT, PATCH, POST, DELETE without the viewer-request function/
    );
    const otherFunction = {
      ...TARGET,
      FunctionAssociations: {
        Quantity: 1,
        Items: [
          { FunctionARN: 'arn:aws:cloudfront::1:function/other', EventType: 'viewer-request' },
        ],
      },
    };
    expect(targetProblems(otherFunction, LIVE_POLICY).join()).toMatch(/without the viewer-request/);
    const responseOnly = {
      ...TARGET,
      FunctionAssociations: {
        Quantity: 1,
        Items: [{ FunctionARN: FUNCTION_ARN, EventType: 'viewer-response' }],
      },
    };
    expect(targetProblems(responseOnly, LIVE_POLICY).join()).toMatch(/without the viewer-request/);
    const withOptions = {
      ...LIVE_SETTINGS,
      AllowedMethods: {
        Items: ['GET', 'HEAD', 'OPTIONS'],
        CachedMethods: { Items: ['GET', 'HEAD'] },
      },
    };
    expect(targetProblems(withOptions, LIVE_POLICY).join()).toMatch(/allows OPTIONS without/);
  });

  it('refuses a config without the function whose app paths would get an error', () => {
    const noRules = { ...LIVE_SETTINGS, CustomErrorResponses: customErrorResponses() };
    expect(targetProblems(noRules, LIVE_POLICY).join()).toMatch(
      /needs the rule 403 -> \/index.html/
    );
    // With the listing statement S3 answers 404, so the 404 rule is the one that counts.
    const only404 = {
      ...LIVE_SETTINGS,
      CustomErrorResponses: { Quantity: 1, Items: [appRule(404)] },
    };
    expect(targetProblems(only404, LISTING_POLICY)).toEqual([]);
    expect(targetProblems(only404, LIVE_POLICY).join()).toMatch(/403/);
  });
});

describe('bucketPolicyProblems (harden reads the bucket policy, never writes it)', () => {
  const LISTING_PROBLEM =
    "the bucket policy of chronas-frontend-new has the listing statement AllowCloudFrontServicePrincipalListBucket; harden doesn't write the bucket policy, so it runs only once that statement is gone";

  it('accepts the production policy: one s3:GetObject statement for this distribution', () => {
    expect(bucketPolicyProblems(LIVE_POLICY)).toEqual([]);
    expect(grantsListBucket(LIVE_POLICY)).toBe(false);
    // The same statement as a single object, and next to a statement for another service.
    const single = { ...LIVE_POLICY, Statement: LIVE_POLICY.Statement[0] };
    expect(bucketPolicyProblems(single)).toEqual([]);
    const shared = { ...LIVE_POLICY, Statement: [FOREIGN_STATEMENT, ...LIVE_POLICY.Statement] };
    expect(bucketPolicyProblems(shared)).toEqual([]);
    expect(bucketPolicyProblems(null)).toEqual([]);
  });

  it('names the listing statement of the earlier listing mode, wherever it is', () => {
    expect(bucketPolicyProblems(LISTING_POLICY)).toEqual([LISTING_PROBLEM]);
    const first = {
      ...LIVE_POLICY,
      Statement: [LISTING_STATEMENT, FOREIGN_STATEMENT, ...LIVE_POLICY.Statement],
    };
    expect(bucketPolicyProblems(first)).toEqual([LISTING_PROBLEM]);
    expect(bucketPolicyProblems({ ...LIVE_POLICY, Statement: LISTING_STATEMENT })).toEqual([
      LISTING_PROBLEM,
    ]);
    // By its Sid, also once it no longer grants s3:ListBucket.
    const edited = { ...LISTING_STATEMENT, Action: 's3:GetObject', Resource: `${BUCKET_ARN}/*` };
    expect(bucketPolicyProblems({ Statement: [edited] })).toEqual([LISTING_PROBLEM]);
  });

  it('names any other statement that lets the distribution list the bucket', () => {
    const other = { ...LISTING_STATEMENT, Sid: 'Other', Action: ['s3:GetObject', 's3:ListBucket'] };
    expect(bucketPolicyProblems({ Statement: [...LIVE_POLICY.Statement, other] })).toEqual([
      expect.stringContaining('has the listing statement Other;'),
    ]);
    const unnamed = structuredClone(LISTING_STATEMENT);
    delete unnamed.Sid;
    expect(bucketPolicyProblems({ Statement: [unnamed] })).toEqual([
      expect.stringContaining('has a listing statement without a Sid;'),
    ]);
    // Not a Deny, nor a listing for another distribution or another service.
    for (const change of [
      { Effect: 'Deny' },
      {
        Condition: {
          StringEquals: {
            'AWS:SourceArn': 'arn:aws:cloudfront::937826731833:distribution/EOTHER',
          },
        },
      },
      { Principal: { Service: 'logging.s3.amazonaws.com' } },
    ])
      expect(
        bucketPolicyProblems({ Statement: [{ ...LISTING_STATEMENT, Sid: 'Other', ...change }] })
      ).toEqual([]);
  });
});

describe('hardenProblems (the target check of harden)', () => {
  it('accepts the target with the production bucket policy', () => {
    expect(hardenProblems(TARGET, LIVE_POLICY)).toEqual([]);
  });

  it('refuses the target while the bucket policy has the listing statement, and names it', () => {
    expect(hardenProblems(TARGET, LISTING_POLICY)).toEqual([
      expect.stringContaining('the listing statement AllowCloudFrontServicePrincipalListBucket'),
    ]);
    // The check of restore (targetProblems) doesn't depend on the statement.
    expect(targetProblems(TARGET, LISTING_POLICY)).toEqual([]);
  });

  it('refuses what targetProblems refuses, after the bucket policy problems', () => {
    const noFunction = { ...TARGET, FunctionAssociations: { Quantity: 0 } };
    expect(hardenProblems(noFunction, LIVE_POLICY)).toEqual(
      targetProblems(noFunction, LIVE_POLICY)
    );
    expect(hardenProblems(noFunction, LIVE_POLICY).join()).toMatch(
      /without the viewer-request function/
    );
    expect(hardenProblems(noFunction, LISTING_POLICY)).toEqual([
      ...bucketPolicyProblems(LISTING_POLICY),
      ...targetProblems(noFunction, LISTING_POLICY),
    ]);
  });
});

describe('grantsListBucket', () => {
  it('only counts an Allow of s3:ListBucket on the bucket for this distribution', () => {
    expect(grantsListBucket(LISTING_POLICY)).toBe(true);
    const variant = (change) => ({
      Statement: [{ ...structuredClone(LISTING_STATEMENT), ...change }],
    });
    expect(grantsListBucket(variant({ Effect: 'Deny' }))).toBe(false);
    expect(grantsListBucket(variant({ Resource: `${BUCKET_ARN}/*` }))).toBe(false);
    expect(grantsListBucket(variant({ Principal: { Service: 'logging.s3.amazonaws.com' } }))).toBe(
      false
    );
    expect(
      grantsListBucket(
        variant({
          Condition: {
            StringEquals: {
              'AWS:SourceArn': 'arn:aws:cloudfront::937826731833:distribution/EOTHER',
            },
          },
        })
      )
    ).toBe(false);
    expect(grantsListBucket(variant({ Action: ['s3:GetObject', 's3:ListBucket'] }))).toBe(true);
    expect(grantsListBucket(variant({ Action: 's3:*' }))).toBe(true);
    expect(grantsListBucket(null)).toBe(false);
  });
});

describe('the function and the plan', () => {
  const none = { development: null, live: null };
  const current = { development: stage(), live: stage() };

  it('tells whether a stage has the code and the config of the file', () => {
    expect(stageIsCurrent(stage(), CODE)).toBe(true);
    expect(stageIsCurrent(stage(`${CODE}// changed\n`), CODE)).toBe(false);
    expect(
      stageIsCurrent(stage(CODE, { ...FUNCTION_CONFIG, Runtime: 'cloudfront-js-1.0' }), CODE)
    ).toBe(false);
    expect(stageIsCurrent(stage(CODE, { ...FUNCTION_CONFIG, Comment: 'edited' }), CODE)).toBe(
      false
    );
    const withStore = stage(CODE, {
      ...FUNCTION_CONFIG,
      KeyValueStoreAssociations: { Quantity: 1 },
    });
    expect(stageIsCurrent(withStore, CODE)).toBe(false);
    expect(stageIsCurrent(null, CODE)).toBe(false);
  });

  it('from the live state: create, test, publish, then the distribution in one update, then wait', () => {
    const steps = planSteps({
      functionState: functionState(none, CODE),
      currentSettings: LIVE_SETTINGS,
      targetSettings: TARGET,
    });
    expect(steps).toEqual([
      'create-function',
      'test-function',
      'publish-function',
      'distribution',
      'wait',
    ]);
    expect(functionPlanLines(none, CODE)).toEqual([
      'DEVELOPMENT: none -> create from viewer-request.js',
      `LIVE: none -> publish after test-function (${FUNCTION_TESTS.length} events)`,
    ]);
  });

  it('has nothing to do once applied', () => {
    expect(
      planSteps({
        functionState: functionState(current, CODE),
        currentSettings: TARGET_AS_READ,
        targetSettings: renderSettings(TARGET_AS_READ),
      })
    ).toEqual([]);
    expect(functionPlanLines(current, CODE)).toEqual([
      'DEVELOPMENT: as in viewer-request.js',
      'LIVE: as in viewer-request.js',
    ]);
  });

  it('updates, tests and publishes a changed function, then waits for it to deploy', () => {
    const changed = { development: stage('old'), live: stage('old') };
    expect(
      planSteps({
        functionState: functionState(changed, CODE),
        currentSettings: TARGET,
        targetSettings: TARGET,
      })
    ).toEqual(['update-function', 'test-function', 'publish-function', 'wait']);
    expect(functionPlanLines(changed, CODE)[0]).toMatch(/differs .* -> update/);
  });

  it('only tests and publishes when DEVELOPMENT already has the code', () => {
    const unpublished = { development: stage(), live: null };
    expect(
      planSteps({
        functionState: functionState(unpublished, CODE),
        currentSettings: LIVE_SETTINGS,
        targetSettings: TARGET,
      })
    ).toEqual(['test-function', 'publish-function', 'distribution', 'wait']);
  });

  it('leaves an edited DEVELOPMENT stage alone while LIVE has the code', () => {
    const edited = { development: stage('edited'), live: stage() };
    expect(functionState(edited, CODE)).toEqual({
      exists: true,
      developmentCurrent: false,
      liveCurrent: true,
    });
    expect(
      planSteps({
        functionState: functionState(edited, CODE),
        currentSettings: TARGET,
        targetSettings: TARGET,
      })
    ).toEqual([]);
    expect(functionPlanLines(edited, CODE)[0]).toMatch(/left as it is/);
  });

  it('never plans a bucket policy step, whatever the policy', () => {
    // currentPolicy and targetPolicy are what an earlier version planned its
    // bucket policy step from; planSteps takes neither.
    expect(
      planSteps({
        functionState: functionState(current, CODE),
        currentSettings: LIVE_SETTINGS,
        targetSettings: TARGET,
        currentPolicy: LISTING_POLICY,
        targetPolicy: LIVE_POLICY,
      })
    ).toEqual(['distribution', 'wait']);
  });

  it('restore (no functionState): only the distribution, then wait', () => {
    expect(
      planSteps({
        currentSettings: TARGET,
        targetSettings: LIVE_SETTINGS,
      })
    ).toEqual(['distribution', 'wait']);
  });
});

describe('settingsDiff', () => {
  it('shows each change from the live state to the target', () => {
    const lines = settingsDiff(LIVE_SETTINGS, TARGET);
    expect(lines.slice(0, 5)).toEqual([
      '- AllowedMethods: GET, HEAD',
      '+ AllowedMethods: GET, HEAD, OPTIONS, PUT, PATCH, POST, DELETE',
      '  CachedMethods: GET, HEAD',
      '- viewer-request: no function',
      `+ viewer-request: ${FUNCTION_ARN}`,
    ]);
    expect(lines).toContain('- 403: /index.html with 200, ErrorCachingMinTTL 0');
    expect(lines).toContain('+ 403: error passed through, ErrorCachingMinTTL 0');
    expect(lines).toContain('- 404: /index.html with 200, ErrorCachingMinTTL 0');
    expect(lines).toContain('+ 404: error passed through, ErrorCachingMinTTL 0');
    expect(lines).toContain(
      '- 400: no entry (error passed through, ErrorCachingMinTTL 10 by default)'
    );
    expect(lines.filter((l) => l.startsWith('+ ')).length).toBe(2 + 11);
  });

  it('pairs the before and after line of each error code', () => {
    const lines = errorResponseDiff(
      LIVE_SETTINGS.CustomErrorResponses,
      TARGET.CustomErrorResponses
    );
    expect(lines).toHaveLength(22);
    expect(lines.slice(0, 2)).toEqual([
      '- 400: no entry (error passed through, ErrorCachingMinTTL 10 by default)',
      '+ 400: error passed through, ErrorCachingMinTTL 0',
    ]);
  });
});

describe('test-function results', () => {
  const pass = (expected, output) =>
    testResultProblem(expected, {
      FunctionErrorMessage: '',
      ComputeUtilization: '12',
      FunctionOutput: JSON.stringify(output),
    });
  const appPath = FUNCTION_TESTS.find(({ event }) => event.request.uri === '/some/spa/path');
  const post = FUNCTION_TESTS.find(({ event }) => event.request.method === 'POST');
  const range = FUNCTION_TESTS.find(({ event }) => event.request.headers.range);

  it('accepts what the function gives, including the cookies CloudFront adds', () => {
    expect(
      pass(appPath.expected, { request: { ...appPath.expected.request, cookies: {} } })
    ).toBeNull();
    expect(
      pass(post.expected, {
        response: {
          ...post.expected.response,
          statusDescription: 'Method Not Allowed',
          cookies: {},
        },
      })
    ).toBeNull();
  });

  it('refuses a result that differs', () => {
    expect(
      pass(appPath.expected, { request: { ...appPath.expected.request, uri: '/some/spa/path' } })
    ).toMatch(/uri is "\/some\/spa\/path"/);
    expect(
      pass(appPath.expected, { request: { ...appPath.expected.request, querystring: {} } })
    ).toMatch(/querystring/);
    expect(pass(post.expected, { request: post.event.request })).toMatch(/expected the answer 405/);
    expect(pass(post.expected, { response: { statusCode: 403, headers: {} } })).toMatch(
      /statusCode is 403/
    );
    expect(pass(range.expected, { request: range.event.request })).toMatch(/headers/);
    expect(pass(range.expected, { response: { statusCode: 405 } })).toMatch(/passed on/);
  });

  it('refuses an error, a slow run and output that is not JSON', () => {
    expect(
      testResultProblem(post.expected, {
        FunctionErrorMessage: 'TypeError: x',
        ComputeUtilization: '1',
      })
    ).toMatch(/failed: TypeError/);
    expect(
      testResultProblem(post.expected, {
        ComputeUtilization: String(MAX_COMPUTE_UTILIZATION + 1),
        FunctionOutput: '{}',
      })
    ).toMatch(/compute utilization/);
    expect(testResultProblem(post.expected, { FunctionOutput: '{}' })).toMatch(
      /compute utilization/
    );
    expect(
      testResultProblem(post.expected, { ComputeUtilization: '3', FunctionOutput: 'nope' })
    ).toMatch(/not JSON/);
    expect(functionOutputProblem(post.expected, undefined)).toMatch(/expected the answer/);
  });
});

describe('verify judges', () => {
  const page = (status, headers, body = '') => ({ status, headers, body });
  const INDEX_HTML = `<!doctype html><html><body>${APP_MARKER}</div><script type="module" crossorigin src="/assets/index-0a1b2c3d.js"></script><link rel="stylesheet" crossorigin href="/assets/index-9f8e7d6c.css"></body></html>`;
  const html = { 'content-type': 'text/html' };
  const S3_403 = '<?xml version="1.0" encoding="UTF-8"?>\n<Error><Code>AccessDenied</Code></Error>';

  it('appPageProblem and appHeadProblem accept only the app with 200', () => {
    expect(appPageProblem(page(200, html, INDEX_HTML))).toBeNull();
    expect(appPageProblem(page(403, html, INDEX_HTML))).toMatch(/expected the app/);
    expect(appPageProblem(page(200, { 'content-type': 'application/xml' }, S3_403))).toMatch(
      /expected the app/
    );
    expect(appHeadProblem(page(200, html))).toBeNull();
    expect(appHeadProblem(page(403, { 'content-type': 'application/xml' }))).toMatch(
      /expected 200/
    );
  });

  it("methodNotAllowedProblem wants the function's 405, not the app", () => {
    expect(methodNotAllowedProblem(page(405, { allow: 'GET, HEAD' }))).toBeNull();
    // The app with 200 is not the function's 405.
    expect(methodNotAllowedProblem(page(200, html, INDEX_HTML))).toMatch(/expected 405/);
    expect(methodNotAllowedProblem(page(403, html, '<H1>403 ERROR</H1>'))).toMatch(/expected 405/);
    expect(methodNotAllowedProblem(page(405, {}))).toMatch(/Allow: GET, HEAD/);
  });

  it('httpsRedirectProblem wants a redirect to the same host over HTTPS', () => {
    expect(
      httpsRedirectProblem(page(301, { location: 'https://chronas.org/' }), 'chronas.org')
    ).toBeNull();
    expect(
      httpsRedirectProblem(page(307, { location: 'https://chronas.org/' }), 'chronas.org')
    ).toBeNull();
    expect(
      httpsRedirectProblem(page(301, { location: 'https://evil.example/' }), 'chronas.org')
    ).toMatch(/expected a redirect/);
    expect(
      httpsRedirectProblem(
        page(301, { location: 'https://chronas.org.evil.example/' }),
        'chronas.org'
      )
    ).toMatch(/expected a redirect/);
    // The app with 200 is not a redirect.
    expect(httpsRedirectProblem(page(200, html, INDEX_HTML), 'chronas.org')).toMatch(
      /expected a redirect/
    );
  });

  it('wwwRedirectProblem wants a 301 to exactly the expected location', () => {
    const root = 'https://chronas.org/';
    const expected =
      'https://chronas.org/edge-check/x?a=1&a=2&value=Holy%20Roman%20Empire&year=1789';
    const to = (location) => page(301, { location });
    expect(wwwRedirectProblem(to(expected), expected)).toBeNull();
    expect(wwwRedirectProblem(to(root), root)).toBeNull();
    // Another status, host, path, or a query that lost, moved or re-encoded a value.
    expect(wwwRedirectProblem(page(302, { location: root }), root)).toMatch(
      /expected 301 to https:\/\/chronas\.org\/, got 302/
    );
    expect(wwwRedirectProblem(to('https://www.chronas.org/'), root)).toMatch(/expected 301/);
    expect(wwwRedirectProblem(to('https://chronas.org.evil.example/'), root)).toMatch(
      /expected 301/
    );
    expect(wwwRedirectProblem(to(root), expected)).toMatch(/expected 301/);
    expect(
      wwwRedirectProblem(
        to('https://chronas.org/edge-check/x?year=1789&value=Holy%20Roman%20Empire&a=1&a=2'),
        expected
      )
    ).toMatch(/to https:\/\/chronas\.org\/edge-check\/x\?year=1789&/);
    expect(
      wwwRedirectProblem(
        to('https://chronas.org/edge-check/x?a=1&a=2&value=Holy%2520Roman%2520Empire&year=1789'),
        expected
      )
    ).toMatch(/value=Holy%2520/);
    // The app with 200 is not a redirect.
    expect(wwwRedirectProblem(page(200, html, INDEX_HTML), root)).toMatch(/expected 301/);
  });

  it('wwwFileProblem wants the file with 200, not a redirect', () => {
    expect(wwwFileProblem(page(200, { 'content-type': 'image/svg+xml' }, '<svg/>'))).toBeNull();
    expect(wwwFileProblem(page(301, { location: `https://chronas.org${WWW_FILE}` }))).toMatch(
      /expected the file with 200, got 301 .* to https:\/\/chronas\.org\/favicon\.svg/
    );
    expect(wwwFileProblem(page(403, { 'content-type': 'application/xml' }, S3_403))).toMatch(
      /expected the file/
    );
    // The app with 200 is not the file.
    expect(wwwFileProblem(page(200, html, INDEX_HTML))).toMatch(/expected the file/);
  });

  // viewer-request.test.mjs runs each target through the function and expects its location.
  it('wwwPageChecks are pages that expect their path on chronas.org', () => {
    const checks = wwwPageChecks('123e4567-e89b-12d3-a456-426614174000');
    const targets = checks.map((c) => c.target);
    expect(targets).toContain('/');
    expect(targets).toContain('/index.html');
    for (const { target, location } of checks) {
      const path = target.split('?')[0];
      const last = path.split('/').pop();
      expect(last === 'index.html' || !last.includes('.')).toBe(true);
      expect(location.startsWith(`https://chronas.org${path}`)).toBe(true);
    }
    // One check has a query the function must reorder, a repeated key and a %20.
    const withQuery = checks.find((c) => c.target.includes('?'));
    expect(withQuery.location).not.toBe(`https://chronas.org${withQuery.target}`);
    expect(withQuery.location).toMatch(/a=1&a=2&/);
    expect(withQuery.location).toMatch(/%20/);
    expect(WWW_FILE.split('/').pop()).toContain('.');
  });

  it("bodyRefusedProblem wants CloudFront's 403 (or a redirect), never the app", () => {
    expect(bodyRefusedProblem(page(403, html, '<H1>403 ERROR</H1>'), 'chronas.org')).toBeNull();
    expect(
      bodyRefusedProblem(page(301, { location: 'https://chronas.org/' }), 'chronas.org')
    ).toBeNull();
    expect(bodyRefusedProblem(page(200, html, INDEX_HTML), 'chronas.org')).toMatch(
      /expected CloudFront's 403/
    );
    expect(bodyRefusedProblem(page(403, html, INDEX_HTML), 'chronas.org')).toMatch(
      /expected CloudFront's 403/
    );
  });

  it("missingFileProblem wants S3's error, not the app", () => {
    expect(missingFileProblem(page(403, { 'content-type': 'application/xml' }, S3_403))).toBeNull();
    expect(missingFileProblem(page(200, html, INDEX_HTML))).toMatch(/expected S3's error/);
  });

  it('compressedProblem and rangeIgnoredProblem want the whole file, compressed', () => {
    expect(compressedProblem(page(200, { 'content-encoding': 'br' }))).toBeNull();
    expect(compressedProblem(page(200, { 'content-encoding': 'gzip' }))).toBeNull();
    expect(compressedProblem(page(200, {}))).toMatch(/no content-encoding/);
    expect(rangeIgnoredProblem(page(200, { 'content-encoding': 'br' }))).toBeNull();
    expect(rangeIgnoredProblem(page(206, { 'content-range': 'bytes 0-99/1000' }))).toMatch(
      /part of the file \(206, content-range bytes 0-99\/1000\)/
    );
    expect(rangeIgnoredProblem(page(200, {}))).toMatch(/no content-encoding/);
  });

  it('coopProblem wants Cross-Origin-Opener-Policy: same-origin', () => {
    expect(coopProblem(page(200, { 'cross-origin-opener-policy': 'same-origin' }))).toBeNull();
    expect(coopProblem(page(200, {}))).toMatch(/missing/);
    expect(coopProblem(page(200, { 'cross-origin-opener-policy': 'unsafe-none' }))).toMatch(
      /unsafe-none/
    );
  });

  it('listingProblem detects an S3 listing and nothing else', () => {
    const listing =
      '<?xml version="1.0" encoding="UTF-8"?>\n<ListBucketResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><Name>b</Name></ListBucketResult>';
    expect(looksLikeListing(listing)).toBe(true);
    expect(listingProblem(page(200, { 'content-type': 'application/xml' }, listing))).toMatch(
      /listing/
    );
    expect(listingProblem(page(200, html, INDEX_HTML))).toBeNull();
    expect(looksLikeListing(S3_403)).toBe(false);
    expect(looksLikeListing(undefined)).toBe(false);
  });

  it('assetPaths finds the first script and stylesheet of index.html', () => {
    expect(assetPaths(INDEX_HTML)).toEqual([
      '/assets/index-0a1b2c3d.js',
      '/assets/index-9f8e7d6c.css',
    ]);
    expect(assetPaths('<html></html>')).toEqual([]);
    expect(assetPaths(undefined)).toEqual([]);
  });

  it('probes the paths the function must answer', () => {
    expect(appPaths('id')).toEqual([
      '/index.html',
      '/edge-check/id/page',
      '/de/',
      '/?year=1000&x=1',
    ]);
    expect(missingFiles('id').every((p) => /\.[a-z]+$/.test(p))).toBe(true);
    expect(LISTING_PROBES).toContain('/');
    expect(LISTING_PROBES).toContain('//');
    expect(LISTING_PROBES.every((p) => p.startsWith('/'))).toBe(true);
    expect(ALL_METHODS.filter((m) => !REFUSED_METHODS.includes(m))).toEqual(['GET', 'HEAD']);
  });
});

describe('functionNotLiveProblems (when verify may send range requests)', () => {
  const deployed = (config) => ({ Status: 'Deployed', DistributionConfig: config });
  const applied = withSettings(LIVE_CONFIG, TARGET);

  it("is empty once the deployed distribution runs the file's code", () => {
    expect(
      functionNotLiveProblems({ distribution: deployed(applied), liveCode: CODE, code: CODE })
    ).toEqual([]);
  });

  it('names what is missing before that', () => {
    expect(
      functionNotLiveProblems({
        distribution: deployed(LIVE_CONFIG),
        liveCode: undefined,
        code: CODE,
      })
    ).toEqual([
      `${FUNCTION_NAME} is not on the viewer request`,
      `${FUNCTION_NAME} has no LIVE stage`,
    ]);
    expect(
      functionNotLiveProblems({
        distribution: { Status: 'InProgress', DistributionConfig: applied },
        liveCode: CODE,
        code: CODE,
      })
    ).toEqual(['the distribution is InProgress, not Deployed']);
    expect(
      functionNotLiveProblems({ distribution: deployed(applied), liveCode: 'old', code: CODE })
    ).toEqual([`the LIVE stage of ${FUNCTION_NAME} differs from viewer-request.js`]);
  });

  it('settingsDriftProblems compares the live settings with the target', () => {
    expect(settingsDriftProblems(applied)).toEqual([]);
    expect(settingsDriftProblems(LIVE_CONFIG)).toHaveLength(1);
  });
});

describe('errorText (a failed request is reported, never counted as a pass)', () => {
  const refused = (address) =>
    Object.assign(new Error(`connect ECONNREFUSED ${address}:443`), { code: 'ECONNREFUSED' });

  it('gives the message of an error', () => {
    expect(errorText(new Error('GET /: no answer in 15 s'))).toBe('GET /: no answer in 15 s');
  });

  it('gives the reasons of an AggregateError, whose own message is empty', () => {
    // What Node throws when every address of a host refuses the connection.
    const error = Object.assign(new AggregateError([refused('::1'), refused('127.0.0.1')]), {
      code: 'ECONNREFUSED',
    });
    expect(error.message).toBe('');
    expect(errorText(error)).toBe(
      'connect ECONNREFUSED ::1:443; connect ECONNREFUSED 127.0.0.1:443'
    );
  });

  it('falls back to the code, then the name, and is never empty', () => {
    expect(errorText(Object.assign(new Error(''), { code: 'ECONNRESET' }))).toBe('ECONNRESET');
    expect(errorText(new Error(''))).toBe('Error');
    expect(errorText(new AggregateError([]))).toBe('AggregateError');
    expect(errorText('socket hang up')).toBe('socket hang up');
    for (const value of ['', undefined, null]) expect(errorText(value)).toBe('unknown error');
  });
});

describe('parseArgs', () => {
  it('reads each command with its flags', () => {
    expect(parseArgs(['harden'])).toEqual({
      command: 'harden',
      file: undefined,
      apply: false,
      confirm: undefined,
    });
    expect(parseArgs(['harden', '--apply', '--confirm', 'a phrase'])).toMatchObject({
      command: 'harden',
      apply: true,
      confirm: 'a phrase',
    });
    expect(parseArgs(['verify'])).toMatchObject({ command: 'verify' });
    expect(parseArgs(['restore', 'snap.json', '--apply', '--confirm', 'x'])).toMatchObject({
      command: 'restore',
      file: 'snap.json',
      apply: true,
      confirm: 'x',
    });
  });

  it('refuses anything it does not know, the flag of the removed listing mode too', () => {
    expect(() => parseArgs(['harden', '--with-list-bucket'])).toThrow(
      /unknown argument: --with-list-bucket/
    );
    expect(() => parseArgs(['verify', '--with-list-bucket'])).toThrow(/unknown argument/);
    expect(() => parseArgs(['harden', 'extra'])).toThrow(/unknown argument: extra/);
    expect(() => parseArgs(['restore', 'a.json', 'b.json'])).toThrow(/unknown argument: b.json/);
    expect(() => parseArgs(['harden', '--confirm'])).toThrow(/needs the phrase/);
    expect(() => parseArgs(['hardn'])).toThrow(/unknown command: hardn/);
    expect(() => parseArgs([])).toThrow(/unknown command/);
  });

  it('refuses flags that do not fit the command', () => {
    expect(() => parseArgs(['restore'])).toThrow(/snapshot file/);
    expect(() => parseArgs(['verify', '--apply'])).toThrow(/only reads/);
    expect(() => parseArgs(['verify', '--confirm', 'x'])).toThrow(/only reads/);
  });
});

describe('confirmPhrase', () => {
  it('has one phrase per change', () => {
    expect(confirmPhrase('harden')).toBe('apply chronas.org distribution hardening');
    expect(confirmPhrase('restore')).toBe('restore chronas.org distribution hardening');
    expect(Object.keys(CONFIRM_PHRASES)).toEqual(['harden', 'restore']);
  });
});
