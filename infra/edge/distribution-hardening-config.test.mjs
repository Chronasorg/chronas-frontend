import { describe, expect, it } from 'vitest';

import {
  APP_MARKER,
  BUCKET_ARN,
  CONFIGURABLE_ERROR_CODES,
  CONFIRM_PHRASES,
  LISTING_PROBES,
  LIST_BUCKET_SID,
  REFUSED_REQUESTS,
  SOURCE_ARN,
  appPageProblem,
  confirmPhrase,
  customErrorResponses,
  describeRequest,
  errorResponseDiff,
  errorResponseLines,
  grantsListBucket,
  listingProblem,
  looksLikeListing,
  managedStatements,
  normalizeErrorResponses,
  parseArgs,
  planSteps,
  policyLines,
  refusedMethodProblem,
  renderBucketPolicy,
  restoreBucketPolicy,
  servesApp,
  spaFallbackProblem,
  statementsOf,
} from './distribution-hardening-config.mjs';
import { diffLines, hasChanges } from './diff.mjs';

// The state of E2ZHTJ5XV3DHIV and chronas-frontend-new before the change
// (read 2026-12-11), as the CLI returns it.
const LIVE_ERROR_RESPONSES = {
  Quantity: 2,
  Items: [
    { ErrorCode: 403, ResponsePagePath: '/index.html', ResponseCode: '200', ErrorCachingMinTTL: 0 },
    { ErrorCode: 404, ResponsePagePath: '/index.html', ResponseCode: '200', ErrorCachingMinTTL: 0 },
  ],
};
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
const FOREIGN_STATEMENT = {
  Sid: 'SomethingElse',
  Effect: 'Allow',
  Principal: { Service: 'logging.s3.amazonaws.com' },
  Action: 's3:PutObject',
  Resource: 'arn:aws:s3:::chronas-frontend-new/logs/*',
};

const page = (status, type, body) => ({ status, headers: { 'content-type': type }, body });
const INDEX_HTML = `<!doctype html><html><body>${APP_MARKER}</div></body></html>`;
const LIST = { listBucket: true };
const appRule = (code) => ({
  ErrorCode: code,
  ResponsePagePath: '/index.html',
  ResponseCode: '200',
  ErrorCachingMinTTL: 0,
});

describe('customErrorResponses (default: only the error caching)', () => {
  const { Quantity, Items } = customErrorResponses();

  it('has one entry per configurable status code, sorted', () => {
    expect(Quantity).toBe(Items.length);
    expect(Items.map((i) => i.ErrorCode)).toEqual(CONFIGURABLE_ERROR_CODES);
    expect(CONFIGURABLE_ERROR_CODES).toEqual([
      400, 403, 404, 405, 414, 416, 500, 501, 502, 503, 504,
    ]);
  });

  it('keeps the app for 403 and 404, with 200, as today', () => {
    expect(Items.filter((i) => i.ResponsePagePath)).toEqual([appRule(403), appRule(404)]);
    expect(Items.filter((i) => i.ResponsePagePath)).toEqual(LIVE_ERROR_RESPONSES.Items);
  });

  it('caches no error response', () => {
    expect(Items.every((i) => i.ErrorCachingMinTTL === 0)).toBe(true);
  });

  it('returns a new object each time', () => {
    const first = customErrorResponses();
    first.Items[0].ErrorCachingMinTTL = 99;
    expect(customErrorResponses().Items[0].ErrorCachingMinTTL).toBe(0);
  });
});

describe('customErrorResponses --with-list-bucket', () => {
  const { Items } = customErrorResponses(LIST);

  it('serves the app only for 404, with 200', () => {
    expect(Items.map((i) => i.ErrorCode)).toEqual(CONFIGURABLE_ERROR_CODES);
    expect(Items.filter((i) => i.ResponsePagePath)).toEqual([appRule(404)]);
    expect(Items.find((i) => i.ErrorCode === 403)).toEqual({
      ErrorCode: 403,
      ErrorCachingMinTTL: 0,
    });
  });

  it('caches no error response', () => {
    expect(Items.every((i) => i.ErrorCachingMinTTL === 0)).toBe(true);
  });
});

describe('normalizeErrorResponses', () => {
  it('drops the empty fields CloudFront returns and sorts by code', () => {
    const read = {
      Quantity: 2,
      Items: [
        {
          ErrorCode: 404,
          ResponsePagePath: '/index.html',
          ResponseCode: '200',
          ErrorCachingMinTTL: 0,
        },
        { ErrorCode: 400, ResponsePagePath: '', ResponseCode: '', ErrorCachingMinTTL: 0 },
      ],
    };
    expect(normalizeErrorResponses(read)).toEqual({
      Quantity: 2,
      Items: [
        { ErrorCode: 400, ErrorCachingMinTTL: 0 },
        {
          ErrorCode: 404,
          ResponsePagePath: '/index.html',
          ResponseCode: '200',
          ErrorCachingMinTTL: 0,
        },
      ],
    });
  });

  it('keeps the target as it is and handles a distribution without entries', () => {
    expect(normalizeErrorResponses(customErrorResponses())).toEqual(customErrorResponses());
    expect(normalizeErrorResponses({ Quantity: 0 })).toEqual({ Quantity: 0, Items: [] });
    expect(normalizeErrorResponses(undefined)).toEqual({ Quantity: 0, Items: [] });
  });
});

describe('errorResponseLines', () => {
  it('describes every configurable code, with the default for codes without an entry', () => {
    const lines = errorResponseLines(LIVE_ERROR_RESPONSES);
    expect(lines).toHaveLength(CONFIGURABLE_ERROR_CODES.length);
    expect(lines).toContain('403: /index.html with 200, ErrorCachingMinTTL 0');
    expect(lines).toContain('404: /index.html with 200, ErrorCachingMinTTL 0');
    expect(lines).toContain(
      '400: no entry (error passed through, ErrorCachingMinTTL 10 by default)'
    );
  });

  it('describes the target of each mode', () => {
    const lines = errorResponseLines(customErrorResponses());
    expect(lines).toContain('403: /index.html with 200, ErrorCachingMinTTL 0');
    expect(lines).toContain('404: /index.html with 200, ErrorCachingMinTTL 0');
    expect(lines).toContain('400: error passed through, ErrorCachingMinTTL 0');
    expect(lines.filter((l) => l.includes('no entry'))).toEqual([]);
    const listing = errorResponseLines(customErrorResponses(LIST));
    expect(listing).toContain('403: error passed through, ErrorCachingMinTTL 0');
    expect(listing).toContain('404: /index.html with 200, ErrorCachingMinTTL 0');
  });
});

describe('renderBucketPolicy (default)', () => {
  it('leaves the live bucket policy as it is', () => {
    expect(renderBucketPolicy(LIVE_POLICY)).toEqual(LIVE_POLICY);
    expect(managedStatements()).toEqual(LIVE_POLICY.Statement);
    expect(grantsListBucket(renderBucketPolicy(LIVE_POLICY))).toBe(false);
  });

  it('takes our listing statement away and keeps the statements of others', () => {
    const hardened = renderBucketPolicy(LIVE_POLICY, LIST);
    const shared = { ...hardened, Statement: [...hardened.Statement, FOREIGN_STATEMENT] };
    const out = renderBucketPolicy(shared);
    expect(statementsOf(out).map((s) => s.Sid)).toEqual([
      'AllowCloudFrontServicePrincipal',
      'SomethingElse',
    ]);
    expect(grantsListBucket(out)).toBe(false);
  });
});

describe('renderBucketPolicy --with-list-bucket', () => {
  const rendered = renderBucketPolicy(LIVE_POLICY, LIST);

  it('keeps the GetObject statement and adds ListBucket on the bucket for this distribution only', () => {
    expect(statementsOf(rendered)[0]).toEqual(LIVE_POLICY.Statement[0]);
    expect(statementsOf(rendered)[1]).toEqual({
      Sid: LIST_BUCKET_SID,
      Effect: 'Allow',
      Principal: { Service: 'cloudfront.amazonaws.com' },
      Action: 's3:ListBucket',
      Resource: 'arn:aws:s3:::chronas-frontend-new',
      Condition: { StringEquals: { 'AWS:SourceArn': SOURCE_ARN } },
    });
    expect(statementsOf(rendered)).toHaveLength(2);
    expect(rendered.Version).toBe('2012-10-17');
  });

  it('grants no other action and no other principal', () => {
    for (const statement of statementsOf(rendered)) {
      expect(['s3:GetObject', 's3:ListBucket']).toContain(statement.Action);
      expect(statement.Principal).toEqual({ Service: 'cloudfront.amazonaws.com' });
      expect(statement.Condition.StringEquals['AWS:SourceArn']).toBe(SOURCE_ARN);
    }
  });

  it('is idempotent and does not change its input', () => {
    const before = structuredClone(LIVE_POLICY);
    expect(renderBucketPolicy(rendered, LIST)).toEqual(rendered);
    expect(LIVE_POLICY).toEqual(before);
  });

  it('leaves statements of others where they are', () => {
    const shared = { ...LIVE_POLICY, Statement: [FOREIGN_STATEMENT, ...LIVE_POLICY.Statement] };
    const out = renderBucketPolicy(shared, LIST);
    expect(statementsOf(out).map((s) => s.Sid)).toEqual([
      'SomethingElse',
      'AllowCloudFrontServicePrincipal',
      LIST_BUCKET_SID,
    ]);
    expect(statementsOf(out)[0]).toEqual(FOREIGN_STATEMENT);
  });

  it('replaces a drifted statement of ours with the one from code', () => {
    const drifted = structuredClone(LIVE_POLICY);
    drifted.Statement[0].Action = ['s3:GetObject', 's3:PutObject'];
    expect(statementsOf(renderBucketPolicy(drifted, LIST))[0].Action).toBe('s3:GetObject');
    expect(statementsOf(renderBucketPolicy(drifted))[0].Action).toBe('s3:GetObject');
  });

  it('accepts a single statement object and no policy at all', () => {
    const single = { Version: '2012-10-17', Statement: LIVE_POLICY.Statement[0] };
    expect(renderBucketPolicy(single, LIST)).toEqual(rendered);
    expect(statementsOf(renderBucketPolicy(null, LIST)).map((s) => s.Sid)).toEqual([
      'AllowCloudFrontServicePrincipal',
      LIST_BUCKET_SID,
    ]);
  });
});

describe('restoreBucketPolicy', () => {
  it('undoes renderBucketPolicy', () => {
    expect(restoreBucketPolicy(renderBucketPolicy(LIVE_POLICY, LIST), LIVE_POLICY)).toEqual(
      LIVE_POLICY
    );
  });

  it('keeps a statement of others that was added after the snapshot', () => {
    const now = renderBucketPolicy(LIVE_POLICY, LIST);
    now.Statement.push(FOREIGN_STATEMENT);
    const out = restoreBucketPolicy(now, LIVE_POLICY);
    expect(statementsOf(out).map((s) => s.Sid)).toEqual([
      'AllowCloudFrontServicePrincipal',
      'SomethingElse',
    ]);
  });

  it('puts the listing statement back from a hardened snapshot', () => {
    const hardened = renderBucketPolicy(LIVE_POLICY, LIST);
    expect(restoreBucketPolicy(LIVE_POLICY, hardened)).toEqual(hardened);
  });
});

describe('grantsListBucket', () => {
  it('is false before and true after', () => {
    expect(grantsListBucket(LIVE_POLICY)).toBe(false);
    expect(grantsListBucket(renderBucketPolicy(LIVE_POLICY, LIST))).toBe(true);
    expect(grantsListBucket(null)).toBe(false);
  });

  it('only counts an Allow for this distribution on the bucket', () => {
    const listing = statementsOf(renderBucketPolicy(LIVE_POLICY, LIST))[1];
    const variant = (change) => ({ Statement: [{ ...structuredClone(listing), ...change }] });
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
  });
});

describe('servesApp', () => {
  it('tells which codes get the app', () => {
    expect(servesApp(LIVE_ERROR_RESPONSES, 403)).toBe(true);
    expect(servesApp(customErrorResponses(), 403)).toBe(true);
    expect(servesApp(customErrorResponses(LIST), 403)).toBe(false);
    expect(servesApp(customErrorResponses(LIST), 404)).toBe(true);
    expect(servesApp(customErrorResponses(LIST), 400)).toBe(false);
    expect(servesApp(undefined, 404)).toBe(false);
  });
});

describe('spaFallbackProblem', () => {
  const hardenedPolicy = renderBucketPolicy(LIVE_POLICY, LIST);

  it('accepts the state before and the target of each mode', () => {
    expect(spaFallbackProblem(LIVE_ERROR_RESPONSES, LIVE_POLICY)).toBeNull();
    expect(spaFallbackProblem(customErrorResponses(), LIVE_POLICY)).toBeNull();
    expect(spaFallbackProblem(customErrorResponses(LIST), hardenedPolicy)).toBeNull();
    // Halfway through harden (policy first) and halfway through a restore (distribution first).
    expect(spaFallbackProblem(LIVE_ERROR_RESPONSES, hardenedPolicy)).toBeNull();
    expect(spaFallbackProblem(customErrorResponses(), hardenedPolicy)).toBeNull();
  });

  it('refuses dropping the 403 rule while S3 still answers 403', () => {
    expect(spaFallbackProblem(customErrorResponses(LIST), LIVE_POLICY)).toMatch(/403/);
  });

  it('refuses a listing permission without the 404 rule', () => {
    const no404 = { Quantity: 1, Items: [LIVE_ERROR_RESPONSES.Items[0]] };
    expect(spaFallbackProblem(no404, hardenedPolicy)).toMatch(/404/);
  });
});

describe('planSteps', () => {
  const hardenedPolicy = renderBucketPolicy(LIVE_POLICY, LIST);

  it('default: changes only the distribution, then waits', () => {
    expect(
      planSteps({
        currentErrorResponses: LIVE_ERROR_RESPONSES,
        targetErrorResponses: customErrorResponses(),
        currentPolicy: LIVE_POLICY,
        targetPolicy: renderBucketPolicy(LIVE_POLICY),
      })
    ).toEqual(['distribution', 'wait']);
  });

  it('default after --with-list-bucket: the 403 rule first, then the permission goes', () => {
    expect(
      planSteps({
        currentErrorResponses: customErrorResponses(LIST),
        targetErrorResponses: customErrorResponses(),
        currentPolicy: hardenedPolicy,
        targetPolicy: renderBucketPolicy(hardenedPolicy),
      })
    ).toEqual(['distribution', 'wait', 'policy']);
  });

  it('--with-list-bucket: the policy first, watches for a listing, then the distribution', () => {
    expect(
      planSteps({
        currentErrorResponses: LIVE_ERROR_RESPONSES,
        targetErrorResponses: customErrorResponses(LIST),
        currentPolicy: LIVE_POLICY,
        targetPolicy: hardenedPolicy,
      })
    ).toEqual(['policy', 'watch-listing', 'distribution', 'wait']);
  });

  it('restores the distribution first and waits before taking the permission away', () => {
    expect(
      planSteps({
        currentErrorResponses: customErrorResponses(LIST),
        targetErrorResponses: LIVE_ERROR_RESPONSES,
        currentPolicy: hardenedPolicy,
        targetPolicy: LIVE_POLICY,
      })
    ).toEqual(['distribution', 'wait', 'policy']);
  });

  it.each([
    ['default', {}],
    ['--with-list-bucket', LIST],
  ])(
    '%s: has nothing to do when the target is live, whatever the key order or empty fields',
    (_, mode) => {
      const read = {
        Quantity: 11,
        Items: customErrorResponses(mode)
          .Items.map((i) => ({
            ResponsePagePath: '',
            ResponseCode: '',
            ...i,
          }))
          .reverse(),
      };
      const policy = renderBucketPolicy(LIVE_POLICY, mode);
      expect(
        planSteps({
          currentErrorResponses: read,
          targetErrorResponses: customErrorResponses(mode),
          currentPolicy: JSON.parse(JSON.stringify(policy)),
          targetPolicy: policy,
        })
      ).toEqual([]);
    }
  );

  it('only changes what differs', () => {
    expect(
      planSteps({
        currentErrorResponses: LIVE_ERROR_RESPONSES,
        targetErrorResponses: customErrorResponses(LIST),
        currentPolicy: hardenedPolicy,
        targetPolicy: hardenedPolicy,
      })
    ).toEqual(['distribution', 'wait']);
  });
});

describe('harden (default) from the live state', () => {
  const errors = customErrorResponses();

  it('keeps every missing file on the app, before and after', () => {
    expect(spaFallbackProblem(errors, LIVE_POLICY)).toBeNull();
    expect(spaFallbackProblem(errors, renderBucketPolicy(LIVE_POLICY))).toBeNull();
  });

  it('keeps 403 and 404 and sets the nine other codes to 0 in the diff', () => {
    const lines = errorResponseDiff(LIVE_ERROR_RESPONSES, errors);
    expect(lines.filter((l) => l.startsWith('  '))).toEqual([
      '  403: /index.html with 200, ErrorCachingMinTTL 0',
      '  404: /index.html with 200, ErrorCachingMinTTL 0',
    ]);
    expect(lines.filter((l) => l.startsWith('- '))).toHaveLength(9);
    expect(lines.filter((l) => l.startsWith('+ '))).toHaveLength(9);
    expect(lines.filter((l) => l.startsWith('+ ')).every((l) => l.endsWith('TTL 0'))).toBe(true);
  });

  it('shows no bucket policy change', () => {
    const lines = diffLines(policyLines(LIVE_POLICY), policyLines(renderBucketPolicy(LIVE_POLICY)));
    expect(hasChanges(lines)).toBe(false);
  });
});

describe('diffs of the configs', () => {
  it('--with-list-bucket: a line diff of the error responses keeps 404 and changes the other ten codes', () => {
    const lines = diffLines(
      errorResponseLines(LIVE_ERROR_RESPONSES),
      errorResponseLines(customErrorResponses(LIST))
    );
    expect(lines.filter((l) => l.startsWith('  '))).toEqual([
      '  404: /index.html with 200, ErrorCachingMinTTL 0',
    ]);
    expect(lines.filter((l) => l.startsWith('+ '))).toHaveLength(10);
    expect(lines).toContain('- 403: /index.html with 200, ErrorCachingMinTTL 0');
  });
});

describe('errorResponseDiff', () => {
  it('pairs the before and after line of each changed code', () => {
    const lines = errorResponseDiff(LIVE_ERROR_RESPONSES, customErrorResponses(LIST));
    expect(lines.slice(0, 5)).toEqual([
      '- 400: no entry (error passed through, ErrorCachingMinTTL 10 by default)',
      '+ 400: error passed through, ErrorCachingMinTTL 0',
      '- 403: /index.html with 200, ErrorCachingMinTTL 0',
      '+ 403: error passed through, ErrorCachingMinTTL 0',
      '  404: /index.html with 200, ErrorCachingMinTTL 0',
    ]);
    expect(lines.filter((l) => l.startsWith('- '))).toHaveLength(10);
    expect(lines.filter((l) => l.startsWith('+ '))).toHaveLength(10);
  });

  it('has no change once applied, whatever shape CloudFront returns it in', () => {
    for (const mode of [{}, LIST]) {
      const read = {
        Quantity: 11,
        Items: customErrorResponses(mode)
          .Items.map((i) => ({ ResponsePagePath: '', ResponseCode: '', ...i }))
          .reverse(),
      };
      expect(hasChanges(errorResponseDiff(read, customErrorResponses(mode)))).toBe(false);
    }
  });

  it('--with-list-bucket: shows the bucket policy change as added lines only', () => {
    const lines = diffLines(
      policyLines(LIVE_POLICY),
      policyLines(renderBucketPolicy(LIVE_POLICY, LIST))
    );
    expect(lines.filter((l) => l.startsWith('- '))).toEqual([]);
    expect(lines.some((l) => l.includes('s3:ListBucket'))).toBe(true);
    expect(policyLines(null)).toEqual(['(no bucket policy)']);
  });
});

describe('verify checks', () => {
  it('appPageProblem accepts only the app with 200', () => {
    expect(appPageProblem(page(200, 'text/html', INDEX_HTML))).toBeNull();
    expect(appPageProblem(page(403, 'text/html', INDEX_HTML))).toMatch(/expected the app/);
    expect(appPageProblem(page(200, 'application/xml', '<Error/>'))).toMatch(/expected the app/);
  });

  it('refusedMethodProblem wants a refusal without the app', () => {
    const cloudFront403 = page(403, 'text/html', '<H1>403 ERROR</H1>');
    expect(refusedMethodProblem(cloudFront403)).toBeNull();
    expect(refusedMethodProblem(page(301, 'text/html', ''))).toBeNull();
    // What a refused method got before: the 403 rule turned it into the app.
    expect(refusedMethodProblem(page(200, 'text/html', INDEX_HTML))).toMatch(/403/);
    expect(refusedMethodProblem(page(403, 'text/html', INDEX_HTML))).toMatch(/403/);
  });

  it('listingProblem detects an S3 listing and nothing else', () => {
    const listing =
      '<?xml version="1.0" encoding="UTF-8"?>\n<ListBucketResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><Name>b</Name></ListBucketResult>';
    expect(looksLikeListing(listing)).toBe(true);
    expect(listingProblem(page(200, 'application/xml', listing))).toMatch(/listing/);
    expect(listingProblem(page(200, 'text/html', INDEX_HTML))).toBeNull();
    expect(looksLikeListing('<Error><Code>NoSuchKey</Code></Error>')).toBe(false);
    expect(looksLikeListing(undefined)).toBe(false);
  });

  it('probes the bucket root in several spellings', () => {
    expect(LISTING_PROBES).toContain('/');
    expect(LISTING_PROBES).toContain('//');
    expect(LISTING_PROBES.every((p) => p.startsWith('/'))).toBe(true);
  });

  it('sends every refused request over HTTPS and HTTP, a GET with a body among them', () => {
    expect(REFUSED_REQUESTS.map(describeRequest)).toEqual([
      'POST over https',
      'PUT over https',
      'DELETE over https',
      'PATCH over https',
      'OPTIONS over https',
      'GET with a body over https',
      'POST over http',
      'PUT over http',
      'DELETE over http',
      'PATCH over http',
      'OPTIONS over http',
      'GET with a body over http',
    ]);
    // The behavior allows only GET and HEAD; a GET is refused only because of its body.
    for (const { method, body } of REFUSED_REQUESTS)
      expect(method === 'GET' ? body : method).not.toMatch(/^(GET|HEAD)$/);
  });
});

describe('parseArgs', () => {
  it('reads each command with its flags; the listing permission is off unless asked for', () => {
    expect(parseArgs(['harden'])).toEqual({
      command: 'harden',
      file: undefined,
      apply: false,
      confirm: undefined,
      listBucket: false,
    });
    expect(
      parseArgs(['harden', '--with-list-bucket', '--apply', '--confirm', 'a phrase'])
    ).toMatchObject({ command: 'harden', apply: true, confirm: 'a phrase', listBucket: true });
    expect(parseArgs(['verify', '--with-list-bucket'])).toMatchObject({
      command: 'verify',
      listBucket: true,
    });
    expect(parseArgs(['restore', 'snap.json', '--apply', '--confirm', 'x'])).toMatchObject({
      command: 'restore',
      file: 'snap.json',
      apply: true,
      confirm: 'x',
    });
  });

  it('refuses anything it does not know, so a mistyped flag stops the run', () => {
    expect(() => parseArgs(['harden', '--with-listbucket', '--apply'])).toThrow(
      /unknown argument: --with-listbucket/
    );
    expect(() => parseArgs(['harden', '--without-list-bucket'])).toThrow(/unknown argument/);
    expect(() => parseArgs(['harden', 'extra'])).toThrow(/unknown argument: extra/);
    expect(() => parseArgs(['restore', 'a.json', 'b.json'])).toThrow(/unknown argument: b.json/);
    expect(() => parseArgs(['harden', '--confirm'])).toThrow(/needs the phrase/);
    expect(() => parseArgs(['hardn'])).toThrow(/unknown command: hardn/);
    expect(() => parseArgs([])).toThrow(/unknown command/);
  });

  it('refuses flags that do not fit the command', () => {
    expect(() => parseArgs(['restore'])).toThrow(/snapshot file/);
    expect(() => parseArgs(['restore', 'a.json', '--with-list-bucket'])).toThrow(
      /no --with-list-bucket/
    );
    expect(() => parseArgs(['verify', '--apply'])).toThrow(/only reads/);
    expect(() => parseArgs(['verify', '--confirm', 'x'])).toThrow(/only reads/);
  });
});

describe('confirmPhrase', () => {
  it('has a phrase of its own for the listing permission', () => {
    expect(confirmPhrase({ command: 'harden' })).toBe('apply chronas.org distribution hardening');
    expect(confirmPhrase({ command: 'harden', listBucket: true })).toBe(
      'apply chronas.org distribution hardening with bucket listing'
    );
    expect(confirmPhrase({ command: 'restore' })).toBe(
      'restore chronas.org distribution hardening'
    );
    expect(new Set(Object.values(CONFIRM_PHRASES)).size).toBe(3);
  });
});
