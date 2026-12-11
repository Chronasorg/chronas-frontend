/**
 * Error handling of chronas.org (CloudFront E2ZHTJ5XV3DHIV and its S3 origin
 * chronas-frontend-new), applied by distribution-hardening.mjs. Only pure
 * functions: the renderers, the diff and the checks of verify are unit tested
 * in distribution-hardening-config.test.mjs.
 *
 * Added 2026-12 after the retest. Two parts:
 *
 * 1. Only a missing file gets the app. The distribution's principal may list
 *    the bucket (s3:ListBucket), so S3 answers a missing key with 404 instead
 *    of 403. The SPA rule 404 -> /index.html (200) stays; the rule
 *    403 -> /index.html goes. A request CloudFront refuses (any method but GET
 *    and HEAD, over HTTP or HTTPS) then gets CloudFront's own 403 instead of
 *    the app with 200, and unknown paths still get the app with 200.
 *
 *    Listing the bucket stays impossible through CloudFront: a listing is a
 *    request for the bucket root itself, and CloudFront sends the default root
 *    object (index.html) for "/", with or without a query string; it forwards
 *    no query strings to S3 (cache policy CachingOptimized, no origin request
 *    policy), so no list parameter reaches it; CloudFront passes the path on
 *    as the viewer sent it (it normalizes it only to pick the cache behavior),
 *    and S3 reads every other spelling of the root ("//", "/./", "/x/..") as
 *    an object key; the listing permissions for versions and uploads aren't
 *    granted; and only this distribution may use the permission
 *    (AWS:SourceArn). Every
 *    object is public through the site anyway. api/statistics.json (written by
 *    chronas-api) is unaffected: the API reaches it through its own role
 *    policy, and the site serves it as before.
 *
 * 2. No error response is shared longer than CloudFront's minimum. Every status
 *    code CloudFront accepts here gets ErrorCachingMinTTL 0 (its default is
 *    10 s), so an error that one request causes isn't served to other visitors
 *    under the same cache key. CloudFront still keeps errors from an S3 origin
 *    for 1 s, never caches 416, and caches 400, 403 and 405 only when the
 *    origin sends Cache-Control max-age or s-maxage with them.
 *
 * Part 2 alone (harden --without-list-bucket) leaves the bucket policy without
 * s3:ListBucket and keeps the 403 rule. Part 1 can add a little S3 request
 * cost: S3 bills a GET answered with 404, but not one answered with
 * AccessDenied (403) when it comes from outside the bucket owner's account
 * (whether CloudFront's requests count as such isn't documented).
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

/** The status codes CloudFront accepts in CustomErrorResponses. */
export const CONFIGURABLE_ERROR_CODES = [400, 403, 404, 405, 414, 416, 500, 501, 502, 503, 504];
/** ErrorCachingMinTTL of a code without an entry. */
export const DEFAULT_ERROR_CACHING_MIN_TTL = 10;

export const GET_OBJECT_SID = 'AllowCloudFrontServicePrincipal';
export const LIST_BUCKET_SID = 'AllowCloudFrontServicePrincipalListBucket';
/** The bucket policy statements this script owns (by Sid); it leaves all others alone. */
export const MANAGED_SIDS = [GET_OBJECT_SID, LIST_BUCKET_SID];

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

/**
 * The target CustomErrorResponses: 404 serves the app, nothing is cached.
 * With listBucket false (part 2 only: the bucket policy stays without
 * s3:ListBucket, so S3 still answers a missing file with 403), 403 keeps
 * serving the app as well.
 */
export function customErrorResponses({ listBucket = true } = {}) {
  const appCodes = listBucket ? [404] : [403, 404];
  const items = CONFIGURABLE_ERROR_CODES.map((code) =>
    appCodes.includes(code)
      ? { ErrorCode: code, ResponsePagePath: SPA_PAGE, ResponseCode: '200', ErrorCachingMinTTL: 0 }
      : { ErrorCode: code, ErrorCachingMinTTL: 0 }
  );
  return { Quantity: items.length, Items: items };
}

/**
 * CustomErrorResponses in one shape, sorted by code: CloudFront returns the
 * fields an entry doesn't use as "" (ResponsePagePath, ResponseCode), and the
 * API doesn't need them, so they are dropped. The result can be written back.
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

/** Every configurable code plus any other code with an entry, sorted. */
function errorCodes(...itemLists) {
  const codes = new Set(CONFIGURABLE_ERROR_CODES);
  for (const items of itemLists) for (const item of items) codes.add(item.ErrorCode);
  return [...codes].sort((a, b) => a - b);
}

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

/** One line per status code (every configurable one, plus any other entry). */
export function errorResponseLines(errorResponses) {
  const { Items } = normalizeErrorResponses(errorResponses);
  return errorCodes(Items).map((code) => describeErrorCode(Items, code));
}

/** The diff of two CustomErrorResponses, code by code ('  ' same, '- ' before, '+ ' after). */
export function errorResponseDiff(before, after) {
  const a = normalizeErrorResponses(before).Items;
  const b = normalizeErrorResponses(after).Items;
  return errorCodes(a, b).flatMap((code) => {
    const was = describeErrorCode(a, code);
    const will = describeErrorCode(b, code);
    return was === will ? [`  ${was}`] : [`- ${was}`, `+ ${will}`];
  });
}

function listOf(value) {
  if (value === undefined || value === null) return [];
  return Array.isArray(value) ? value : [value];
}

/** The statements of a policy as an array (a policy may hold a single statement object). */
export function statementsOf(policy) {
  return listOf(policy?.Statement);
}

function onlyThisDistribution() {
  return { StringEquals: { 'AWS:SourceArn': SOURCE_ARN } };
}

/** The bucket policy statements of this distribution's principal (OAC), from code. */
export function managedStatements({ listBucket = true } = {}) {
  const statements = [
    {
      Sid: GET_OBJECT_SID,
      Effect: 'Allow',
      Principal: { Service: 'cloudfront.amazonaws.com' },
      Action: 's3:GetObject',
      Resource: `${BUCKET_ARN}/*`,
      Condition: onlyThisDistribution(),
    },
  ];
  if (listBucket)
    statements.push({
      // Only so that S3 answers a missing key with 404 instead of 403.
      Sid: LIST_BUCKET_SID,
      Effect: 'Allow',
      Principal: { Service: 'cloudfront.amazonaws.com' },
      Action: 's3:ListBucket',
      Resource: BUCKET_ARN,
      Condition: onlyThisDistribution(),
    });
  return statements;
}

/**
 * `current` with the statements in `wanted` set (in place of the statement
 * with the same Sid, or appended) and the Sids in `remove` dropped; every
 * other statement stays as it is, in its place.
 */
function withStatements(current, wanted, remove = []) {
  const policy = current ? structuredClone(current) : {};
  policy.Version ??= '2012-10-17';
  const bySid = new Map(wanted.map((statement) => [statement.Sid, statement]));
  const placed = new Set();
  const statements = [];
  for (const statement of statementsOf(current)) {
    const sid = statement.Sid;
    if (sid !== undefined && bySid.has(sid)) {
      if (!placed.has(sid)) statements.push(structuredClone(bySid.get(sid)));
      placed.add(sid);
    } else if (sid === undefined || !remove.includes(sid)) {
      statements.push(structuredClone(statement));
    }
  }
  for (const statement of wanted)
    if (!placed.has(statement.Sid)) statements.push(structuredClone(statement));
  policy.Statement = statements;
  return policy;
}

/**
 * The target bucket policy: our statements from code, everything else as it
 * is. With listBucket false, our listing statement is dropped if present.
 */
export function renderBucketPolicy(current, { listBucket = true } = {}) {
  return withStatements(
    current,
    managedStatements({ listBucket }),
    listBucket ? [] : [LIST_BUCKET_SID]
  );
}

/**
 * Undoes renderBucketPolicy: our statements as they were in `snapshotPolicy`
 * (dropped if it didn't have them), every other statement as it is now.
 */
export function restoreBucketPolicy(current, snapshotPolicy) {
  const saved = statementsOf(snapshotPolicy).filter((s) => MANAGED_SIDS.includes(s.Sid));
  const remove = MANAGED_SIDS.filter((sid) => !saved.some((s) => s.Sid === sid));
  return withStatements(current, saved, remove);
}

function sourceArnsOf(statement) {
  const stringEquals = statement.Condition?.StringEquals ?? {};
  const key = Object.keys(stringEquals).find((k) => k.toLowerCase() === 'aws:sourcearn');
  return key ? listOf(stringEquals[key]) : undefined;
}

/** Whether the policy lets this distribution's principal list the bucket. */
export function grantsListBucket(policy) {
  return statementsOf(policy).some((statement) => {
    if (statement.Effect !== 'Allow') return false;
    const actions = listOf(statement.Action).map((a) => String(a).toLowerCase());
    if (!actions.some((a) => a === 's3:listbucket' || a === 's3:*' || a === '*')) return false;
    if (!listOf(statement.Resource).some((r) => r === BUCKET_ARN || r === '*')) return false;
    if (!listOf(statement.Principal?.Service).includes('cloudfront.amazonaws.com')) return false;
    const sourceArns = sourceArnsOf(statement);
    return sourceArns === undefined || sourceArns.includes(SOURCE_ARN);
  });
}

/**
 * Why a missing file would not get the app with these error responses and
 * this bucket policy, or null if it would. S3 answers a missing key with 404
 * when the principal may list the bucket and with 403 otherwise; that code
 * needs the rule that sends /index.html with 200.
 */
export function spaFallbackProblem(errorResponses, policy) {
  const { Items } = normalizeErrorResponses(errorResponses);
  const servesApp = (code) =>
    Items.some(
      (i) => i.ErrorCode === code && i.ResponsePagePath === SPA_PAGE && i.ResponseCode === '200'
    );
  const code = grantsListBucket(policy) ? 404 : 403;
  if (servesApp(code)) return null;
  return `S3 answers a missing file with ${code} ${
    code === 404 ? '(the policy grants s3:ListBucket)' : '(the policy grants no s3:ListBucket)'
  }, and ${code} has no rule that sends ${SPA_PAGE} with 200`;
}

/**
 * The changes from `current` to `target`, in an order that never lets S3
 * answer 403 for a missing file at an edge that has no 403 rule:
 *
 * - The listing permission goes away (a restore): first the distribution,
 *   then wait until every edge has the 403 rule back, then the policy.
 * - Otherwise: first the policy (when it adds the permission, watch that no
 *   request lists the bucket while it settles), then the distribution.
 *
 * Ends with 'wait' when the distribution changes, so verify sees the result.
 */
export function planSteps({
  currentErrorResponses,
  targetErrorResponses,
  currentPolicy,
  targetPolicy,
}) {
  const distribution =
    canonical(normalizeErrorResponses(currentErrorResponses)) !==
    canonical(normalizeErrorResponses(targetErrorResponses));
  const policy = canonical(currentPolicy) !== canonical(targetPolicy);
  const before = grantsListBucket(currentPolicy);
  const after = grantsListBucket(targetPolicy);
  const steps = [];
  if (before && !after) {
    if (distribution) steps.push('distribution', 'wait');
    if (policy) steps.push('policy');
  } else {
    if (policy) steps.push('policy');
    if (policy && after && !before) steps.push('watch-listing');
    if (distribution) steps.push('distribution', 'wait');
  }
  return steps;
}

/** A bucket policy as diffable lines. */
export function policyLines(policy) {
  return policy ? JSON.stringify(policy, null, 2).split('\n') : ['(no bucket policy)'];
}

function describe({ status, headers, body }) {
  const type = headers?.['content-type'] ?? 'no content-type';
  return `${status} (${type}, ${Buffer.byteLength(body ?? '')} bytes${
    (body ?? '').includes(APP_MARKER) ? ', the app' : ''
  })`;
}

/** verify: the response must be the app with 200 (a page of the site or the SPA fallback). */
export function appPageProblem(response) {
  const type = String(response.headers?.['content-type'] ?? '');
  const ok =
    response.status === 200 && type.includes('text/html') && response.body.includes(APP_MARKER);
  return ok ? null : `expected the app with 200, got ${describe(response)}`;
}

/**
 * verify: a method CloudFront doesn't allow must be refused (CloudFront sends
 * 403; a redirect to HTTPS would do as well), never answered with the app.
 */
export function refusedMethodProblem(response) {
  const ok = [301, 403, 405].includes(response.status) && !response.body.includes(APP_MARKER);
  return ok ? null : `expected CloudFront's refusal (403), got ${describe(response)}`;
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
