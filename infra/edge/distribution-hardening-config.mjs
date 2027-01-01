/**
 * The edge rules of chronas.org (CloudFront E2ZHTJ5XV3DHIV and its S3 origin
 * chronas-frontend-new), applied by distribution-hardening.mjs. Only pure
 * functions: the renderers, the checks of a target, the plan, the argument
 * parsing and the judges of verify are unit tested in
 * distribution-hardening-config.test.mjs.
 *
 * Added 2026-12 after the retest. The default behavior runs the CloudFront
 * Function of viewer-request.js on the viewer request and gets three settings
 * that only work together with it:
 *
 * - AllowedMethods: all seven, CachedMethods GET and HEAD, so CloudFront
 *   redirects plain HTTP to HTTPS first, for every method, and over HTTPS
 *   the function answers all but GET and HEAD with 405. Never without the
 *   function: CloudFront would then sign those requests (OAC) and pass them
 *   on to S3. The bucket policy lets the distribution only read objects, so
 *   S3 would refuse them, but targetProblems refuses such a config anyway.
 * - FunctionAssociations: viewer-request -> the function (CloudFront runs its
 *   LIVE stage). Associations for other event types stay as they are.
 * - CustomErrorResponses: no error page for any code, ErrorCachingMinTTL 0
 *   for every code (CloudFront's default is 10 s). The function sends the
 *   app for every path without a file extension, so no 403/404 ->
 *   /index.html rule is needed: a missing file gets S3's error, and a
 *   request CloudFront refuses itself (a GET with a body) gets CloudFront's
 *   403 page. With 0, CloudFront keeps an error from S3 for 1 s (its floor
 *   for S3 origins), never caches 416, and caches 400, 403 and 405 only when
 *   the origin sends Cache-Control max-age or s-maxage with them, which S3
 *   error responses don't.
 *
 * The bucket policy stays as it is: harden reads it and saves it in the
 * snapshot, but never writes it (the bucket is shared with chronas-api). It
 * grants no s3:ListBucket, so S3 answers a missing file with 403, and harden
 * refuses to run while a statement lets the distribution list the bucket
 * (bucketPolicyProblems), such as LIST_BUCKET_SID of an earlier version of
 * this script. api/statistics.json (written by chronas-api into the same
 * bucket) has a file extension and is served as before.
 */
import { canonical } from './diff.mjs';
import { DISTRIBUTION_ID } from './security-headers-config.mjs';

export { DISTRIBUTION_ID };
export const ACCOUNT = '937826731833';
export const BUCKET = 'chronas-frontend-new';
export const BUCKET_ARN = `arn:aws:s3:::${BUCKET}`;
export const SOURCE_ARN = `arn:aws:cloudfront::${ACCOUNT}:distribution/${DISTRIBUTION_ID}`;
export const SPA_PAGE = '/index.html';
/** In index.html (and so in every response that serves the app), not in CloudFront's or S3's errors. */
export const APP_MARKER = '<div id="root">';

/** The CloudFront Function, its source (next to this file) and its config. */
export const FUNCTION_NAME = 'chronas-frontend-viewer-request';
export const FUNCTION_FILE = 'viewer-request.js';
export const FUNCTION_ARN = `arn:aws:cloudfront::${ACCOUNT}:function/${FUNCTION_NAME}`;
export const FUNCTION_EVENT_TYPE = 'viewer-request';
export const FUNCTION_CONFIG = {
  Comment: 'chronas.org: only GET and HEAD, no Range, the app for paths without an extension',
  Runtime: 'cloudfront-js-2.0',
};
/**
 * test-function reports how much of the allowed time a run took. CloudFront
 * calls 1-50 comfortable, 51-70 close to the limit, and above that likely to
 * be throttled; this function needs a small fraction of it.
 */
export const MAX_COMPUTE_UTILIZATION = 50;

/** The methods the site serves, and the only larger set CloudFront accepts that has the others. */
export const READ_METHODS = ['GET', 'HEAD'];
export const ALL_METHODS = ['GET', 'HEAD', 'OPTIONS', 'PUT', 'PATCH', 'POST', 'DELETE'];
/** The methods the function answers with 405 (verify sends each over HTTPS and HTTP). */
export const REFUSED_METHODS = ALL_METHODS.filter((method) => !READ_METHODS.includes(method));

/** The status codes CloudFront accepts in CustomErrorResponses. */
export const CONFIGURABLE_ERROR_CODES = [400, 403, 404, 405, 414, 416, 500, 501, 502, 503, 504];
/** ErrorCachingMinTTL of a code without an entry. */
export const DEFAULT_ERROR_CACHING_MIN_TTL = 10;

/**
 * The listing statement an earlier version of this script could add; harden
 * refuses to run while the bucket policy has it.
 */
export const LIST_BUCKET_SID = 'AllowCloudFrontServicePrincipalListBucket';

/**
 * Request targets that name the bucket root in S3's terms, sent as written.
 * None of them may ever return a bucket listing.
 */
export const LISTING_PROBES = [
  '/',
  '//',
  '///',
  '/%2F',
  '/?list-type=2',
  '/?prefix=&delimiter=%2F',
  '/.',
  '/./',
  '/x/..',
  '/x/../',
  '/%2e/',
  '/index.html/..',
];

/** verify: paths that must get the app with 200 (besides the home page). */
export function appPaths(id) {
  return ['/index.html', `/edge-check/${id}/page`, '/de/', '/?year=1000&x=1'];
}

/** verify: files that aren't in the bucket; they must get S3's error, not the app. */
export function missingFiles(id) {
  return [`/edge-check-${id}.png`, `/assets/edge-check-${id}.js`];
}

// ---------------------------------------------------------------------------
// The target settings
// ---------------------------------------------------------------------------

/** The target AllowedMethods: all of them; only GET and HEAD are cached. */
export function allowedMethods() {
  return {
    Quantity: ALL_METHODS.length,
    Items: [...ALL_METHODS],
    CachedMethods: { Quantity: READ_METHODS.length, Items: [...READ_METHODS] },
  };
}

/** The target CustomErrorResponses: every error as it is (no page), none cached. */
export function customErrorResponses() {
  const items = CONFIGURABLE_ERROR_CODES.map((code) => ({
    ErrorCode: code,
    ErrorCachingMinTTL: 0,
  }));
  return { Quantity: items.length, Items: items };
}

function methodList(value) {
  const rank = (method) =>
    ALL_METHODS.includes(method) ? ALL_METHODS.indexOf(method) : ALL_METHODS.length;
  const items = [...new Set((value?.Items ?? []).map(String))].sort(
    (a, b) => rank(a) - rank(b) || a.localeCompare(b)
  );
  return { Quantity: items.length, Items: items };
}

/** AllowedMethods in one shape (CloudFront returns them in its own order). */
export function normalizeMethods(value) {
  return { ...methodList(value), CachedMethods: methodList(value?.CachedMethods) };
}

/** FunctionAssociations in one shape, sorted by event type. */
export function normalizeAssociations(value) {
  const items = (value?.Items ?? [])
    .map((item) => ({ FunctionARN: item.FunctionARN, EventType: item.EventType }))
    .sort((a, b) => String(a.EventType).localeCompare(String(b.EventType)));
  return { Quantity: items.length, Items: items };
}

/**
 * CustomErrorResponses in one shape, sorted by code: CloudFront returns the
 * fields an entry doesn't use as "" (ResponsePagePath, ResponseCode), so they
 * are dropped for comparing. Writing needs them back: see writableErrorResponses.
 */
export function normalizeErrorResponses(value) {
  const items = (value?.Items ?? [])
    .map((item) => {
      const out = { ErrorCode: Number(item.ErrorCode) };
      if (item.ResponsePagePath) out.ResponsePagePath = item.ResponsePagePath;
      if (item.ResponseCode) out.ResponseCode = String(item.ResponseCode);
      if (item.ErrorCachingMinTTL !== undefined && item.ErrorCachingMinTTL !== null)
        out.ErrorCachingMinTTL = Number(item.ErrorCachingMinTTL);
      return out;
    })
    .sort((a, b) => a.ErrorCode - b.ErrorCode);
  return { Quantity: items.length, Items: items };
}

/** The settings this script manages, in one shape. */
export function normalizeSettings(settings) {
  return {
    AllowedMethods: normalizeMethods(settings?.AllowedMethods),
    FunctionAssociations: normalizeAssociations(settings?.FunctionAssociations),
    CustomErrorResponses: normalizeErrorResponses(settings?.CustomErrorResponses),
  };
}

/** The settings this script manages, read from a distribution config. */
export function managedSettings(config) {
  return normalizeSettings({
    AllowedMethods: config?.DefaultCacheBehavior?.AllowedMethods,
    FunctionAssociations: config?.DefaultCacheBehavior?.FunctionAssociations,
    CustomErrorResponses: config?.CustomErrorResponses,
  });
}

/** Whether two sets of settings are the same, whatever shape CloudFront returned them in. */
export function sameSettings(a, b) {
  return canonical(normalizeSettings(a)) === canonical(normalizeSettings(b));
}

/**
 * The target settings from code: all methods, the function on the viewer
 * request (associations for other event types stay as they are in
 * `current`), and every error passed through uncached.
 */
export function renderSettings(current, functionArn = FUNCTION_ARN) {
  const others = normalizeAssociations(current?.FunctionAssociations).Items.filter(
    (item) => item.EventType !== FUNCTION_EVENT_TYPE
  );
  return normalizeSettings({
    AllowedMethods: allowedMethods(),
    FunctionAssociations: {
      Items: [...others, { FunctionARN: functionArn, EventType: FUNCTION_EVENT_TYPE }],
    },
    CustomErrorResponses: customErrorResponses(),
  });
}

/** A list as CloudFront returns it and takes it back: no Items when it is empty. */
function writableList({ Quantity, Items }) {
  return Quantity > 0 ? { Quantity, Items } : { Quantity };
}

/**
 * CustomErrorResponses as update-distribution takes them: an entry without a
 * page has ResponsePagePath and ResponseCode as "", as CloudFront returns it.
 * Without the two fields, update-distribution refuses the list (IllegalUpdate:
 * "The specified list of custom error responses does not exist or is not
 * valid"), though create-distribution takes it (tried on 2026-12-12).
 */
export function writableErrorResponses(errorResponses) {
  const { Quantity, Items } = normalizeErrorResponses(errorResponses);
  return writableList({
    Quantity,
    Items: Items.map((item) => ({
      ...item,
      ResponsePagePath: item.ResponsePagePath ?? '',
      ResponseCode: item.ResponseCode ?? '',
    })),
  });
}

/**
 * The distribution config `config` with these settings; everything else stays
 * as it is. The result can be sent to update-distribution.
 */
export function withSettings(config, settings) {
  const out = structuredClone(config);
  const s = normalizeSettings(settings);
  out.DefaultCacheBehavior.AllowedMethods = s.AllowedMethods;
  out.DefaultCacheBehavior.FunctionAssociations = writableList(s.FunctionAssociations);
  out.CustomErrorResponses = writableErrorResponses(s.CustomErrorResponses);
  return out;
}

// ---------------------------------------------------------------------------
// Checks of a target
// ---------------------------------------------------------------------------

/** Whether these settings run the function on the viewer request. */
export function runsFunction(settings, functionArn = FUNCTION_ARN) {
  return normalizeSettings(settings).FunctionAssociations.Items.some(
    (item) => item.EventType === FUNCTION_EVENT_TYPE && item.FunctionARN === functionArn
  );
}

/** Whether these error responses answer `code` with the app (/index.html with 200). */
export function servesApp(errorResponses, code) {
  return normalizeErrorResponses(errorResponses).Items.some(
    (i) => i.ErrorCode === code && i.ResponsePagePath === SPA_PAGE && i.ResponseCode === '200'
  );
}

function listOf(value) {
  if (value === undefined || value === null) return [];
  return Array.isArray(value) ? value : [value];
}

/** The statements of a policy as an array (a policy may hold a single statement object). */
export function statementsOf(policy) {
  return listOf(policy?.Statement);
}

function sourceArnsOf(statement) {
  const stringEquals = statement.Condition?.StringEquals ?? {};
  const key = Object.keys(stringEquals).find((k) => k.toLowerCase() === 'aws:sourcearn');
  return key ? listOf(stringEquals[key]) : undefined;
}

/**
 * Whether the policy lets this distribution's principal list the bucket. S3
 * then answers a missing key with 404 instead of 403.
 */
export function grantsListBucket(policy) {
  return statementsOf(policy).some((statement) => {
    if (statement.Effect !== 'Allow') return false;
    const actions = listOf(statement.Action).map((a) => String(a).toLowerCase());
    if (!actions.some((a) => a === 's3:listbucket' || a === 's3:*' || a === '*')) return false;
    if (!listOf(statement.Resource).some((r) => r === BUCKET_ARN || r === '*')) return false;
    const services = listOf(statement.Principal?.Service);
    if (!services.some((service) => service === 'cloudfront.amazonaws.com')) return false;
    const sourceArns = sourceArnsOf(statement);
    return sourceArns === undefined || sourceArns.includes(SOURCE_ARN);
  });
}

/**
 * Why harden must not run with this bucket policy, or []. harden never writes
 * the bucket policy (the bucket is shared with chronas-api), and its target
 * lets the distribution only read objects. So each statement that lets the
 * distribution list the bucket, or that has the Sid of the listing statement
 * an earlier version of this script could add (LIST_BUCKET_SID), is a
 * problem, named by its Sid.
 */
export function bucketPolicyProblems(policy) {
  return statementsOf(policy)
    .filter(
      (statement) =>
        statement.Sid === LIST_BUCKET_SID || grantsListBucket({ Statement: [statement] })
    )
    .map((statement) => {
      const name = statement.Sid
        ? `the listing statement ${statement.Sid}`
        : 'a listing statement without a Sid';
      return `the bucket policy of ${BUCKET} has ${name}; harden doesn't write the bucket policy, so it runs only once that statement is gone`;
    });
}

/**
 * Why these settings must not be applied with this bucket policy, or []:
 *
 * - More methods than GET and HEAD need the function on the viewer request:
 *   it answers them with 405. Without it CloudFront would pass them on to S3.
 * - Without the function, the app's paths get the app only through the error
 *   page rule for the code S3 answers a missing key with (403, or 404 when
 *   the policy lets the distribution list the bucket).
 */
export function targetProblems(settings, policy, functionArn = FUNCTION_ARN) {
  const s = normalizeSettings(settings);
  const withFunction = runsFunction(s, functionArn);
  const problems = [];
  const others = s.AllowedMethods.Items.filter((method) => !READ_METHODS.includes(method));
  if (others.length > 0 && !withFunction)
    problems.push(
      `it allows ${others.join(', ')} without the viewer-request function ${FUNCTION_NAME}, so CloudFront would pass them on to S3`
    );
  if (!withFunction) {
    const code = grantsListBucket(policy) ? 404 : 403;
    if (!servesApp(s.CustomErrorResponses, code))
      problems.push(
        `without the viewer-request function the app needs the rule ${code} -> ${SPA_PAGE} with 200 (S3 answers a missing key with ${code}), and it has none`
      );
  }
  return problems;
}

/**
 * The target check of harden: why it must not apply these settings with this
 * bucket policy, or []. The problems of bucketPolicyProblems, then those of
 * targetProblems. restore checks only targetProblems: a rollback doesn't
 * depend on a listing statement and shouldn't wait for it.
 */
export function hardenProblems(settings, policy, functionArn = FUNCTION_ARN) {
  return [...bucketPolicyProblems(policy), ...targetProblems(settings, policy, functionArn)];
}

// ---------------------------------------------------------------------------
// The function and the plan
// ---------------------------------------------------------------------------

/**
 * Whether a stage of the function (as the script reads it: { code, config })
 * has the code of the file and FUNCTION_CONFIG.
 */
export function stageIsCurrent(stage, code) {
  if (!stage) return false;
  const config = stage.config ?? {};
  return (
    stage.code === code &&
    config.Runtime === FUNCTION_CONFIG.Runtime &&
    config.Comment === FUNCTION_CONFIG.Comment &&
    (config.KeyValueStoreAssociations?.Quantity ?? 0) === 0
  );
}

/** The state of the function as saved in a snapshot ({ development, live }; null stages if missing). */
export function functionState(saved, code) {
  return {
    exists: Boolean(saved?.development),
    developmentCurrent: stageIsCurrent(saved?.development, code),
    liveCurrent: stageIsCurrent(saved?.live, code),
  };
}

/**
 * The steps of a run, in order:
 *
 * 1. The function, only when its LIVE stage (the one CloudFront runs) differs
 *    from the file: create the function, or update its DEVELOPMENT stage if
 *    that differs too, run FUNCTION_TESTS through CloudFront, publish to LIVE.
 * 2. The settings of the distribution, in one update, then wait until
 *    CloudFront has deployed them. When only the function changes (it is
 *    already on the viewer request, so publishing deploys it), just the wait.
 *
 * No step writes the bucket policy. restore passes no functionState: it
 * leaves the function alone.
 */
export function planSteps({ functionState: fn, currentSettings, targetSettings }) {
  const steps = [];
  if (fn && !fn.liveCurrent) {
    if (!fn.exists) steps.push('create-function');
    else if (!fn.developmentCurrent) steps.push('update-function');
    steps.push('test-function', 'publish-function');
  }
  if (!sameSettings(currentSettings, targetSettings)) steps.push('distribution', 'wait');
  else if (steps.includes('publish-function')) steps.push('wait');
  return steps;
}

/** What a run does with each stage of the function, in words (see planSteps). */
export function functionPlanLines(saved, code) {
  const fn = functionState(saved, code);
  if (fn.liveCurrent)
    return [
      `DEVELOPMENT: ${fn.developmentCurrent ? `as in ${FUNCTION_FILE}` : `differs from ${FUNCTION_FILE} (left as it is: LIVE is current)`}`,
      `LIVE: as in ${FUNCTION_FILE}`,
    ];
  const development = !fn.exists
    ? `none -> create from ${FUNCTION_FILE}`
    : fn.developmentCurrent
      ? `as in ${FUNCTION_FILE}`
      : `differs from ${FUNCTION_FILE} -> update`;
  return [
    `DEVELOPMENT: ${development}`,
    `LIVE: ${saved?.live ? 'differs' : 'none'} -> publish after test-function (${FUNCTION_TESTS.length} events)`,
  ];
}

// ---------------------------------------------------------------------------
// The diff of the settings
// ---------------------------------------------------------------------------

function describeErrorCode(items, code) {
  const item = items.find((i) => i.ErrorCode === code);
  if (!item)
    return `${code}: no entry (error passed through, ErrorCachingMinTTL ${DEFAULT_ERROR_CACHING_MIN_TTL} by default)`;
  const response = item.ResponsePagePath
    ? `${item.ResponsePagePath} with ${item.ResponseCode}`
    : 'error passed through';
  const ttl = item.ErrorCachingMinTTL ?? `${DEFAULT_ERROR_CACHING_MIN_TTL} by default`;
  return `${code}: ${response}, ErrorCachingMinTTL ${ttl}`;
}

function pair(was, will) {
  return was === will ? [`  ${was}`] : [`- ${was}`, `+ ${will}`];
}

/** The diff of two CustomErrorResponses, code by code ('  ' same, '- ' before, '+ ' after). */
export function errorResponseDiff(before, after) {
  const a = normalizeErrorResponses(before).Items;
  const b = normalizeErrorResponses(after).Items;
  const codes = new Set(CONFIGURABLE_ERROR_CODES);
  for (const item of [...a, ...b]) codes.add(item.ErrorCode);
  return [...codes]
    .sort((x, y) => x - y)
    .flatMap((code) => pair(describeErrorCode(a, code), describeErrorCode(b, code)));
}

function describeAssociation(associations, eventType) {
  const item = associations.Items.find((i) => i.EventType === eventType);
  return `${eventType}: ${item ? item.FunctionARN : 'no function'}`;
}

/** The diff of two sets of settings, line by line ('  ' same, '- ' before, '+ ' after). */
export function settingsDiff(before, after) {
  const a = normalizeSettings(before);
  const b = normalizeSettings(after);
  const methods = (list) => list.Items.join(', ') || 'none';
  const eventTypes = [
    ...new Set([
      FUNCTION_EVENT_TYPE,
      ...a.FunctionAssociations.Items.map((i) => i.EventType),
      ...b.FunctionAssociations.Items.map((i) => i.EventType),
    ]),
  ].sort();
  return [
    ...pair(
      `AllowedMethods: ${methods(a.AllowedMethods)}`,
      `AllowedMethods: ${methods(b.AllowedMethods)}`
    ),
    ...pair(
      `CachedMethods: ${methods(a.AllowedMethods.CachedMethods)}`,
      `CachedMethods: ${methods(b.AllowedMethods.CachedMethods)}`
    ),
    ...eventTypes.flatMap((type) =>
      pair(
        describeAssociation(a.FunctionAssociations, type),
        describeAssociation(b.FunctionAssociations, type)
      )
    ),
    ...errorResponseDiff(a.CustomErrorResponses, b.CustomErrorResponses),
  ];
}

// ---------------------------------------------------------------------------
// test-function
// ---------------------------------------------------------------------------

const HOST = { host: { value: 'chronas.org' } };
const ACCEPT_ENCODING = { 'accept-encoding': { value: 'br, gzip' } };

/** The host whose pages viewer-request.js redirects, and the origin it redirects them to. */
export const WWW_HOST = 'www.chronas.org';
export const APEX_ORIGIN = 'https://chronas.org';

function viewerRequest(request) {
  return {
    version: '1.0',
    context: { eventType: FUNCTION_EVENT_TYPE },
    viewer: { ip: '198.51.100.7' },
    request: { querystring: {}, headers: {}, cookies: {}, ...request },
  };
}

/**
 * The events harden runs through CloudFront (test-function, DEVELOPMENT stage)
 * before it publishes the function, each with the result it must give. The
 * unit tests run the same events through viewer-request.js.
 */
export const FUNCTION_TESTS = [
  ...['/atlas', '/atlas/roman-empire-117', '/s/en/ROM-117-v2', '/s/BYZ-1025-v1'].map((uri) => ({
    name: 'Canonical static path ' + uri,
    event: viewerRequest({
      method: 'GET',
      uri: uri + '/',
      headers: { ...HOST },
      querystring: { year: { value: '117' } },
    }),
    expected: {
      response: {
        statusCode: 301,
        headers: {
          location: { value: uri + '.html?year=117' },
          'cache-control': { value: 'max-age=300' },
        },
      },
    },
  })),
  ...['/', '/index.html'].map((uri) => {
    const headers = { host: { value: 'de.chronas.org' } };
    return {
      name: 'German home ' + uri,
      event: viewerRequest({ method: 'GET', uri, headers }),
      expected: { request: { method: 'GET', uri: '/index.de.html', headers, querystring: {} } },
    };
  }),
  ...['/atlas/missing.html', '/s/en/missing.html', '/atlas/missing', '/s/en/missing/'].map(
    (uri) => ({
      name: 'Unknown static page ' + uri,
      event: viewerRequest({ method: 'GET', uri, headers: { ...HOST } }),
      expected: {
        response: {
          statusCode: 404,
          headers: { 'cache-control': { value: 'no-store' }, 'x-robots-tag': { value: 'noindex' } },
        },
      },
    })
  ),
  {
    name: 'GET of an app path with a query string',
    event: viewerRequest({
      method: 'GET',
      uri: '/some/spa/path',
      querystring: { year: { value: '1000' }, x: { value: '1' } },
      headers: { ...HOST, ...ACCEPT_ENCODING },
    }),
    expected: {
      request: {
        method: 'GET',
        uri: SPA_PAGE,
        querystring: { year: { value: '1000' }, x: { value: '1' } },
        headers: { ...HOST, ...ACCEPT_ENCODING },
      },
    },
  },
  {
    name: 'POST',
    event: viewerRequest({ method: 'POST', uri: '/', headers: { ...HOST } }),
    expected: {
      response: {
        statusCode: 405,
        headers: { allow: { value: 'GET, HEAD' }, 'cache-control': { value: 'no-store' } },
      },
    },
  },
  {
    name: 'GET of a file with Range and If-Range',
    event: viewerRequest({
      method: 'GET',
      uri: '/assets/index-0a1b2c3d.js',
      headers: {
        ...HOST,
        ...ACCEPT_ENCODING,
        range: { value: 'bytes=0-99' },
        'x-amz-checksum-mode': { value: 'ENABLED' },
        'x-amz-transfer-encoding': { value: 'test' },
        'if-range': { value: '"0a1b2c3d"' },
      },
    }),
    expected: {
      request: {
        method: 'GET',
        uri: '/assets/index-0a1b2c3d.js',
        querystring: {},
        headers: { ...HOST, ...ACCEPT_ENCODING },
      },
    },
  },
  {
    name: 'GET of a page of www.chronas.org with a query string',
    event: viewerRequest({
      method: 'GET',
      uri: '/',
      querystring: {
        year: { value: '1789' },
        value: { value: 'Holy%20Roman%20Empire' },
        a: { value: '1', multiValue: [{ value: '1' }, { value: '2' }] },
      },
      headers: { host: { value: WWW_HOST }, ...ACCEPT_ENCODING },
    }),
    expected: {
      response: {
        statusCode: 301,
        headers: {
          location: { value: `${APEX_ORIGIN}/?a=1&a=2&value=Holy%20Roman%20Empire&year=1789` },
          'cache-control': { value: 'max-age=86400' },
        },
      },
    },
  },
  {
    // A page opened on www before the redirect still loads its chunks there.
    name: 'GET of a file of www.chronas.org',
    event: viewerRequest({
      method: 'GET',
      uri: '/assets/de-0a1b2c3d.js',
      headers: { host: { value: WWW_HOST }, ...ACCEPT_ENCODING },
    }),
    expected: {
      request: {
        method: 'GET',
        uri: '/assets/de-0a1b2c3d.js',
        querystring: {},
        headers: { host: { value: WWW_HOST }, ...ACCEPT_ENCODING },
      },
    },
  },
];

function brief(value) {
  const text = JSON.stringify(value) ?? String(value);
  return text.length > 200 ? `${text.slice(0, 200)}...` : text;
}

/**
 * Why a result of the function differs from `expected`, or null. `output` is
 * the object FunctionOutput holds: { request } when the function passed the
 * request on, { response } when it answered. A request must match in method,
 * uri, query string and headers; an answer in its status code and headers.
 * Cookies aren't compared (the function doesn't touch them).
 */
export function functionOutputProblem(expected, output) {
  if (expected.request) {
    const got = output?.request;
    if (!got) return `expected the request to be passed on, got ${brief(output)}`;
    for (const key of ['method', 'uri', 'querystring', 'headers'])
      if (canonical(got[key]) !== canonical(expected.request[key]))
        return `${key} is ${brief(got[key])}, expected ${brief(expected.request[key])}`;
    return null;
  }
  const got = output?.response;
  if (!got) return `expected the answer ${expected.response.statusCode}, got ${brief(output)}`;
  for (const key of ['statusCode', 'headers'])
    if (canonical(got[key]) !== canonical(expected.response[key]))
      return `${key} is ${brief(got[key])}, expected ${brief(expected.response[key])}`;
  return null;
}

/** Why a TestResult of test-function is not the expected one, or null. */
export function testResultProblem(expected, result) {
  if (result?.FunctionErrorMessage) return `the function failed: ${result.FunctionErrorMessage}`;
  const utilization = Number(result?.ComputeUtilization);
  if (!(utilization <= MAX_COMPUTE_UTILIZATION))
    return `compute utilization ${String(result?.ComputeUtilization)}, more than ${MAX_COMPUTE_UTILIZATION}`;
  let output;
  try {
    output = JSON.parse(result.FunctionOutput);
  } catch {
    return `FunctionOutput is not JSON: ${brief(result?.FunctionOutput)}`;
  }
  return functionOutputProblem(expected, output);
}

// ---------------------------------------------------------------------------
// verify
// ---------------------------------------------------------------------------

/**
 * The text of a thrown value for a report, never empty (verify counts an
 * empty problem as a pass). A connection that fails for every address of a
 * host is an AggregateError with an empty message and the reasons in errors.
 */
export function errorText(error) {
  if (!(error instanceof Error)) return String(error ?? '') || 'unknown error';
  const inner = Array.isArray(error.errors) ? error.errors.map(errorText) : [];
  const text = [error.message, ...inner].filter(Boolean).join('; ');
  return text || error.code || error.name || 'unknown error';
}

function describe({ status, headers, body }) {
  const type = headers?.['content-type'] ?? 'no content-type';
  return `${status} (${type}, ${Buffer.byteLength(body ?? '')} bytes${
    (body ?? '').includes(APP_MARKER) ? ', the app' : ''
  })`;
}

const isApp = (response) => (response.body ?? '').includes(APP_MARKER);

/** verify: the response must be the app with 200 (a page of the site). */
export function appPageProblem(response) {
  const type = String(response.headers?.['content-type'] ?? '');
  const ok = response.status === 200 && type.includes('text/html') && isApp(response);
  return ok ? null : `expected the app with 200, got ${describe(response)}`;
}

/** verify: a HEAD of an app path gets the headers of the app. */
export function appHeadProblem(response) {
  const type = String(response.headers?.['content-type'] ?? '');
  return response.status === 200 && type.includes('text/html')
    ? null
    : `expected 200 with text/html, got ${describe(response)}`;
}

/** verify: over HTTPS, a method the site doesn't serve gets the function's 405. */
export function methodNotAllowedProblem(response) {
  const allow = response.headers?.allow;
  const ok = response.status === 405 && allow === 'GET, HEAD' && !isApp(response);
  return ok
    ? null
    : `expected 405 with Allow: GET, HEAD, got ${describe(response)}${allow ? `, Allow: ${allow}` : ''}`;
}

/** The status codes of CloudFront's redirect to HTTPS (301 for GET and HEAD, 307 for the others). */
export const REDIRECT_CODES = [301, 307, 308];

/** verify: over plain HTTP, any request gets a redirect to the same host over HTTPS. */
export function httpsRedirectProblem(response, host) {
  const location = String(response.headers?.location ?? '');
  const ok =
    REDIRECT_CODES.includes(response.status) &&
    location.startsWith(`https://${host}/`) &&
    !isApp(response);
  return ok
    ? null
    : `expected a redirect to https://${host}/, got ${describe(response)}${location ? ` to ${location}` : ''}`;
}

/**
 * The pages of www.chronas.org verify requests, each with the Location it
 * must get: the same path on chronas.org and the query string as sent, its
 * keys sorted (viewer-request.js).
 */
export function wwwPageChecks(id) {
  return [
    { target: '/', location: `${APEX_ORIGIN}/` },
    {
      // Sent unsorted, so the check sees the function sort the keys of a real request.
      target: `/edge-check/${id}?year=1789&value=Holy%20Roman%20Empire&markersOff=&a=1&a=2`,
      location: `${APEX_ORIGIN}/edge-check/${id}?a=1&a=2&markersOff=&value=Holy%20Roman%20Empire&year=1789`,
    },
    { target: '/index.html', location: `${APEX_ORIGIN}/index.html` },
  ];
}

/** A file verify requests on www.chronas.org: files are served there, not redirected. */
export const WWW_FILE = '/favicon.svg';

/** verify: a page of www.chronas.org gets a 301 to `expected` (a location of wwwPageChecks). */
export function wwwRedirectProblem(response, expected) {
  const location = response.headers?.location;
  return response.status === 301 && location === expected && !isApp(response)
    ? null
    : `expected 301 to ${expected}, got ${describe(response)}${location ? ` to ${location}` : ''}`;
}

/** verify: a file of www.chronas.org is served there with 200, not redirected. */
export function wwwFileProblem(response) {
  const location = response.headers?.location;
  return response.status === 200 && !location && !isApp(response)
    ? null
    : `expected the file with 200, got ${describe(response)}${location ? ` to ${location}` : ''}`;
}

/**
 * verify: CloudFront answers a GET with a body itself. It must get
 * CloudFront's 403 (a redirect to HTTPS would do as well), never the app.
 */
export function bodyRefusedProblem(response, host) {
  if (!isApp(response) && (response.status === 403 || !httpsRedirectProblem(response, host)))
    return null;
  return `expected CloudFront's 403, got ${describe(response)}`;
}

/** verify: a file that isn't in the bucket gets S3's error (403), not the app. */
export function missingFileProblem(response) {
  const ok = [403, 404].includes(response.status) && !isApp(response);
  return ok ? null : `expected S3's error (403), got ${describe(response)}`;
}

/** verify: a file is sent whole and compressed (the request accepts br and gzip). */
export function compressedProblem(response) {
  const encoding = response.headers?.['content-encoding'];
  const ok = response.status === 200 && ['br', 'gzip'].includes(encoding);
  return ok
    ? null
    : `expected 200 compressed with br or gzip, got ${response.status} with ${encoding ? `content-encoding ${encoding}` : 'no content-encoding'}`;
}

/** verify: a range request gets the whole file, compressed, because the function drops Range. */
export function rangeIgnoredProblem(response) {
  const range = response.headers?.['content-range'];
  if (response.status === 206 || range)
    return `got part of the file (${response.status}${range ? `, content-range ${range}` : ''}): the Range header was not dropped`;
  return compressedProblem(response);
}

/** verify: the page carries Cross-Origin-Opener-Policy: same-origin (security-headers.mjs). */
export function coopProblem(response) {
  const value = response.headers?.['cross-origin-opener-policy'];
  return value === 'same-origin'
    ? null
    : `Cross-Origin-Opener-Policy is ${value ?? 'missing'}, not same-origin`;
}

/** Whether a response body is an S3 listing. */
export function looksLikeListing(body) {
  return /<(ListBucketResult|ListVersionsResult|ListMultipartUploadsResult|ListAllMyBucketsResult)\b/.test(
    body ?? ''
  );
}

/** verify: a request for the bucket root must not list the bucket. */
export function listingProblem(response) {
  return looksLikeListing(response.body)
    ? `returned a bucket listing: ${describe(response)}`
    : null;
}

/** The first script and the first stylesheet under /assets/ that index.html loads. */
export function assetPaths(indexHtml) {
  const paths = [
    ...(indexHtml ?? '').matchAll(/(?:src|href)="(\/assets\/[^"?#]+\.(?:js|css))"/g),
  ].map((match) => match[1]);
  return ['.js', '.css'].map((ext) => paths.find((p) => p.endsWith(ext))).filter(Boolean);
}

/**
 * Why the function doesn't run on every edge yet, from the live state, or []:
 * the distribution (get-distribution) must be Deployed and run the function
 * on the viewer request, and the function's LIVE stage must have the code of
 * the file. verify sends range requests only when this is empty.
 */
export function functionNotLiveProblems({ distribution, liveCode, code }) {
  const problems = [];
  if (distribution?.Status !== 'Deployed')
    problems.push(`the distribution is ${distribution?.Status ?? 'unknown'}, not Deployed`);
  if (!runsFunction(managedSettings(distribution?.DistributionConfig)))
    problems.push(`${FUNCTION_NAME} is not on the viewer request`);
  if (liveCode === undefined || liveCode === null)
    problems.push(`${FUNCTION_NAME} has no LIVE stage`);
  else if (liveCode !== code)
    problems.push(`the LIVE stage of ${FUNCTION_NAME} differs from ${FUNCTION_FILE}`);
  return problems;
}

/** Why the live settings of the distribution differ from the target, or []. */
export function settingsDriftProblems(distributionConfig) {
  const live = managedSettings(distributionConfig);
  return sameSettings(live, renderSettings(live))
    ? []
    : [
        'the allowed methods, the function association or the error responses differ from the target (harden shows the diff)',
      ];
}

// ---------------------------------------------------------------------------
// The command line
// ---------------------------------------------------------------------------

export const COMMANDS = ['harden', 'verify', 'restore'];

export const CONFIRM_PHRASES = {
  harden: 'apply chronas.org distribution hardening',
  restore: 'restore chronas.org distribution hardening',
};

export function confirmPhrase(command) {
  return CONFIRM_PHRASES[command];
}

export const USAGE = [
  'Usage:',
  '  distribution-hardening.mjs harden [--apply --confirm "<phrase>"]',
  '  distribution-hardening.mjs verify',
  '  distribution-hardening.mjs restore <snapshot.json> [--apply --confirm "<phrase>"]',
].join('\n');

/**
 * The command line. Anything it doesn't know is an error, so a mistyped flag
 * stops the run instead of being ignored.
 */
export function parseArgs(argv) {
  const [command, ...rest] = argv;
  if (!COMMANDS.includes(command)) throw new Error(`unknown command: ${command ?? '(none)'}`);
  const args = { command, file: undefined, apply: false, confirm: undefined };
  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i];
    if (arg === '--apply') args.apply = true;
    else if (arg === '--confirm') {
      if (i + 1 >= rest.length) throw new Error('--confirm needs the phrase');
      args.confirm = rest[++i];
    } else if (command === 'restore' && args.file === undefined && !arg.startsWith('-'))
      args.file = arg;
    else throw new Error(`unknown argument: ${arg}`);
  }
  if (command === 'restore' && args.file === undefined)
    throw new Error('restore needs a snapshot file');
  if (command === 'verify' && (args.apply || args.confirm !== undefined))
    throw new Error('verify only reads: it takes no --apply or --confirm');
  return args;
}
