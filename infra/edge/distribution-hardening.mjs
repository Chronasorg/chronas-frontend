#!/usr/bin/env node
/**
 * Applies the edge rules of distribution-hardening-config.mjs to CloudFront
 * E2ZHTJ5XV3DHIV (chronas.org): the CloudFront Function of viewer-request.js
 * (chronas-frontend-viewer-request) on the viewer request of the default
 * behavior, every method allowed (the function answers all but GET and HEAD
 * with 405) and no error page rules. A dry run unless called with --apply and
 * the confirm phrase.
 *
 *   node infra/edge/distribution-hardening.mjs harden
 *   node infra/edge/distribution-hardening.mjs harden --apply --confirm "apply chronas.org distribution hardening"
 *   node infra/edge/distribution-hardening.mjs verify
 *   node infra/edge/distribution-hardening.mjs restore <snapshot.json> --apply --confirm "restore chronas.org distribution hardening"
 *
 * harden first saves a snapshot to infra/backups/ (gitignored): the
 * distribution config, the bucket policy and, if it exists, the function
 * (both stages, with their code). It shows what would change: the function,
 * the allowed methods, the function association and the error responses. It
 * never writes the bucket policy (the bucket is shared with chronas-api) and
 * refuses to run while the policy lets the distribution list the bucket
 * (hardenProblems). With --apply it creates the function or updates its
 * DEVELOPMENT stage, runs FUNCTION_TESTS through CloudFront (test-function)
 * and stops if a result differs, publishes it to LIVE, changes the three
 * settings in one update-distribution (with the ETag read right before; it
 * stops if they changed since the snapshot), waits until CloudFront has
 * deployed them and runs verify. A run with nothing to change changes
 * nothing.
 *
 * restore puts back the allowed methods, the function associations and the
 * error responses of a snapshot in one update-distribution, waits, and checks
 * that the app's paths still get the app. It leaves the function in place
 * (infra/README.md says how to delete it) and refuses a snapshot that would
 * allow more than GET and HEAD without the function.
 *
 * verify only reads: requests through https://chronas.org and
 * http://chronas.org (EDGE_VERIFY_HOST overrides the host), through
 * https://www.chronas.org (the redirect of its pages; only for chronas.org)
 * and, with AWS credentials, the live config. It sends range requests only when the live
 * config shows the function on the viewer request of the deployed
 * distribution, with the code of the file.
 *
 * Uses the AWS CLI with the chronas-prod profile (CHRONAS_AWS_PROFILE overrides
 * it) and refuses any account but 937826731833.
 */
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  ACCOUNT,
  BUCKET,
  DISTRIBUTION_ID,
  FUNCTION_ARN,
  FUNCTION_CONFIG,
  FUNCTION_FILE,
  FUNCTION_NAME,
  FUNCTION_TESTS,
  LISTING_PROBES,
  REFUSED_METHODS,
  USAGE,
  appHeadProblem,
  appPageProblem,
  appPaths,
  assetPaths,
  bodyRefusedProblem,
  compressedProblem,
  confirmPhrase,
  coopProblem,
  errorText,
  functionNotLiveProblems,
  functionPlanLines,
  functionState,
  hardenProblems,
  httpsRedirectProblem,
  listingProblem,
  managedSettings,
  methodNotAllowedProblem,
  missingFileProblem,
  missingFiles,
  parseArgs,
  planSteps,
  rangeIgnoredProblem,
  renderSettings,
  runsFunction,
  sameSettings,
  settingsDiff,
  settingsDriftProblems,
  targetProblems,
  testResultProblem,
  withSettings,
  WWW_FILE,
  WWW_HOST,
  wwwFileProblem,
  wwwPageChecks,
  wwwRedirectProblem,
} from './distribution-hardening-config.mjs';
import { diffLines, hasChanges } from './diff.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BACKUP_DIR = process.env.EDGE_BACKUP_DIR || path.join(HERE, '..', 'backups');
// Not AWS_PROFILE: a shell's default profile may point at another account.
const PROFILE = process.env.CHRONAS_AWS_PROFILE || 'chronas-prod';
const REGION = 'eu-west-1';
const VERIFY_HOST = process.env.EDGE_VERIFY_HOST || 'chronas.org';
/** The host of E2ZHTJ5XV3DHIV whose live config verify reads. */
const LIVE_CONFIG_HOST = 'chronas.org';
const CODE = fs.readFileSync(path.join(HERE, FUNCTION_FILE), 'utf8');

function aws(args) {
  try {
    const out = execFileSync('aws', [...args, '--profile', PROFILE, '--output', 'json'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return out.trim() ? JSON.parse(out) : {};
  } catch (e) {
    const stderr = String(e.stderr ?? '').trim();
    const error = new Error(`aws ${args.slice(0, 2).join(' ')}: ${stderr || errorText(e)}`);
    error.stderr = stderr;
    throw error;
  }
}

/** Runs fn with the path of a temporary file in BACKUP_DIR (holding `content`, if given). */
function withTempFile(content, fn) {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const dir = fs.mkdtempSync(path.join(BACKUP_DIR, 'tmp-'));
  const file = path.join(dir, 'file');
  if (content !== undefined) fs.writeFileSync(file, content);
  try {
    return fn(file);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// A JSON parameter of the CLI is passed as file://; a blob parameter (the
// function code, a test event) as fileb://, so the CLI sends the bytes as
// they are.
const jsonParam = (value, fn) => withTempFile(JSON.stringify(value), (f) => fn(`file://${f}`));
const blobParam = (content, fn) => withTempFile(content, (f) => fn(`fileb://${f}`));

function checkAccount() {
  const { Account } = aws(['sts', 'get-caller-identity']);
  if (Account !== ACCOUNT)
    throw new Error(`profile ${PROFILE} is account ${Account}, not ${ACCOUNT}`);
}

const rel = (file) => path.relative(process.cwd(), file);

function readDistribution() {
  return aws(['cloudfront', 'get-distribution-config', '--id', DISTRIBUTION_ID]);
}

function readBucketPolicy() {
  try {
    const { Policy } = aws([
      's3api',
      'get-bucket-policy',
      '--bucket',
      BUCKET,
      '--expected-bucket-owner',
      ACCOUNT,
      '--region',
      REGION,
    ]);
    return JSON.parse(Policy);
  } catch (e) {
    if (/NoSuchBucketPolicy/.test(e.stderr ?? '')) return null;
    throw e;
  }
}

/** One stage of the function with its code ({ etag, status, arn, config, code }), or null. */
function readFunctionStage(stage) {
  let described;
  try {
    described = aws(['cloudfront', 'describe-function', '--name', FUNCTION_NAME, '--stage', stage]);
  } catch (e) {
    if (/NoSuchFunctionExists/.test(e.stderr ?? '')) return null;
    throw e;
  }
  const code = withTempFile(undefined, (file) => {
    aws(['cloudfront', 'get-function', '--name', FUNCTION_NAME, '--stage', stage, file]);
    return fs.readFileSync(file, 'utf8');
  });
  const summary = described.FunctionSummary;
  return {
    etag: described.ETag,
    status: summary.Status,
    arn: summary.FunctionMetadata.FunctionARN,
    config: summary.FunctionConfig,
    code,
  };
}

/** Both stages of the function (null where there is none; LIVE exists only after a publish). */
function readFunction() {
  const development = readFunctionStage('DEVELOPMENT');
  return { name: FUNCTION_NAME, development, live: development ? readFunctionStage('LIVE') : null };
}

/** Saves the distribution config, the bucket policy and the function; returns them. */
function snapshot() {
  const distribution = readDistribution();
  const bucketPolicy = readBucketPolicy();
  const fn = readFunction();
  const takenAt = new Date().toISOString();
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const file = path.join(
    BACKUP_DIR,
    `${takenAt.replace(/[:.]/g, '-')}-${DISTRIBUTION_ID}-distribution-hardening.json`
  );
  const saved = {
    takenAt,
    distributionId: DISTRIBUTION_ID,
    bucket: BUCKET,
    distribution,
    bucketPolicy,
    function: fn,
  };
  fs.writeFileSync(file, JSON.stringify(saved, null, 2));
  return { ...saved, file };
}

// Changes only the allowed methods, the function associations and the error
// responses, on the config as it is right now (with its ETag), so a change
// elsewhere in the distribution since the snapshot stays; stops if these
// settings themselves changed since the snapshot.
function writeSettings(expected, settings) {
  const { ETag, DistributionConfig: config } = readDistribution();
  if (!sameSettings(managedSettings(config), expected))
    throw new Error(
      `the allowed methods, function associations or error responses of ${DISTRIBUTION_ID} changed since the snapshot; run again`
    );
  jsonParam(withSettings(config, settings), (input) =>
    aws([
      'cloudfront',
      'update-distribution',
      '--id',
      DISTRIBUTION_ID,
      '--if-match',
      ETag,
      '--distribution-config',
      input,
    ])
  );
}

/** Creates the function (DEVELOPMENT stage) from the file; returns its ETag. */
function createFunction() {
  const created = jsonParam(FUNCTION_CONFIG, (config) =>
    blobParam(CODE, (code) =>
      aws([
        'cloudfront',
        'create-function',
        '--name',
        FUNCTION_NAME,
        '--function-config',
        config,
        '--function-code',
        code,
      ])
    )
  );
  return created.ETag;
}

// --if-match is the ETag of the DEVELOPMENT stage in the snapshot, so
// CloudFront refuses the update if the function changed since then.
function updateFunction(etag) {
  const updated = jsonParam(FUNCTION_CONFIG, (config) =>
    blobParam(CODE, (code) =>
      aws([
        'cloudfront',
        'update-function',
        '--name',
        FUNCTION_NAME,
        '--if-match',
        etag,
        '--function-config',
        config,
        '--function-code',
        code,
      ])
    )
  );
  return updated.ETag;
}

/** Runs FUNCTION_TESTS on the DEVELOPMENT stage through CloudFront; returns the names that failed. */
function testFunction(etag) {
  const failed = [];
  for (const test of FUNCTION_TESTS) {
    const { TestResult: result } = blobParam(JSON.stringify(test.event), (event) =>
      aws([
        'cloudfront',
        'test-function',
        '--name',
        FUNCTION_NAME,
        '--if-match',
        etag,
        '--stage',
        'DEVELOPMENT',
        '--event-object',
        event,
      ])
    );
    const problem = testResultProblem(test.expected, result);
    console.log(
      `  ${problem ? 'FAIL' : 'ok  '} ${test.name} (compute utilization ${result?.ComputeUtilization ?? '?'})${problem ? `: ${problem}` : ''}`
    );
    if (problem) failed.push(test.name);
  }
  return failed;
}

/** Publishes the DEVELOPMENT stage to LIVE and checks that LIVE has the code of the file. */
function publishFunction(etag) {
  aws(['cloudfront', 'publish-function', '--name', FUNCTION_NAME, '--if-match', etag]);
  const live = readFunctionStage('LIVE');
  if (live?.code !== CODE)
    throw new Error(
      `the LIVE stage of ${FUNCTION_NAME} doesn't have the code of ${FUNCTION_FILE} after publishing; the distribution config is unchanged`
    );
  if (live.arn !== FUNCTION_ARN)
    throw new Error(
      `${FUNCTION_NAME} has the ARN ${live.arn}, not ${FUNCTION_ARN}; the distribution config is unchanged`
    );
}

/**
 * One request to VERIFY_HOST (or `host`), sent as written (no path
 * normalization), with optional headers and a small body; keeps the first
 * 64 KB of the response body (not decompressed: send accept-encoding only
 * where the headers are what counts).
 */
function request({
  scheme = 'https',
  host = VERIFY_HOST,
  method = 'GET',
  target,
  body,
  headers: extra = {},
}) {
  const client = scheme === 'http' ? http : https;
  const headers = { 'user-agent': 'chronas-edge-verify', ...extra };
  if (body !== undefined) {
    headers['content-type'] = 'text/plain';
    headers['content-length'] = String(Buffer.byteLength(body));
  } else if (method !== 'GET' && method !== 'HEAD') headers['content-length'] = '0';
  return new Promise((resolve, reject) => {
    const req = client.request({ host, method, path: target, headers, timeout: 15_000 }, (res) => {
      const chunks = [];
      let size = 0;
      res.on('data', (chunk) => {
        if (size < 65_536) chunks.push(chunk);
        size += chunk.length;
      });
      res.on('end', () =>
        resolve({
          status: res.statusCode,
          headers: res.headers,
          body: Buffer.concat(chunks).toString('utf8'),
        })
      );
      res.on('error', reject);
    });
    req.on('timeout', () =>
      req.destroy(new Error(`${method} ${host}${target}: no answer in 15 s`))
    );
    req.on('error', reject);
    req.end(body);
  });
}

/** The live state verify needs, or { error } when it can't be read (no credentials, say). */
function readLive() {
  try {
    checkAccount();
    const { Distribution: distribution } = aws([
      'cloudfront',
      'get-distribution',
      '--id',
      DISTRIBUTION_ID,
    ]);
    return { distribution, liveCode: readFunctionStage('LIVE')?.code };
  } catch (e) {
    return { error: errorText(e) };
  }
}

/**
 * The checks through VERIFY_HOST over HTTPS and plain HTTP, and of the live
 * config. With appOnly (after a restore) only that the app's paths get the
 * app. Returns whether every check that ran passed.
 */
async function verify({ appOnly = false } = {}) {
  const host = VERIFY_HOST;
  const id = randomUUID();
  const results = [];
  const record = (name, problem) => results.push({ name, ok: !problem, detail: problem });
  const skip = (name, reason) => results.push({ name, ok: true, skipped: true, detail: reason });
  async function check(name, req, judge) {
    try {
      record(name, judge(await request(req)));
    } catch (e) {
      record(name, errorText(e));
    }
  }

  let rangeBlocked;
  if (!appOnly) {
    const live =
      host === LIVE_CONFIG_HOST
        ? readLive()
        : { error: `it is read for ${LIVE_CONFIG_HOST} only, and EDGE_VERIFY_HOST is ${host}` };
    if (live.error) {
      rangeBlocked = `the live config was not read (${live.error}); they need it to show ${FUNCTION_NAME} on every edge`;
      skip('live config', `not read: ${live.error}`);
    } else {
      const notLive = functionNotLiveProblems({
        distribution: live.distribution,
        liveCode: live.liveCode,
        code: CODE,
      });
      record(`live config: ${FUNCTION_NAME} runs on every edge`, notLive.join('; '));
      record(
        'live config: methods, function association and error responses as in code',
        settingsDriftProblems(live.distribution.DistributionConfig).join('; ')
      );
      if (notLive.length > 0) rangeBlocked = `${FUNCTION_NAME} doesn't run on every edge yet`;
    }
  }

  await check('home page: the app', { target: '/' }, appPageProblem);
  for (const target of appPaths(id)) await check(`${target}: the app`, { target }, appPageProblem);
  await check(
    'HEAD of an app path: the app',
    { method: 'HEAD', target: `/edge-check/${id}` },
    appHeadProblem
  );

  if (!appOnly) {
    const redirect = (response) => httpsRedirectProblem(response, host);
    await check('Cross-Origin-Opener-Policy on /', { target: '/' }, coopProblem);
    await check('GET over http: redirect to https', { scheme: 'http', target: '/' }, redirect);
    for (const method of REFUSED_METHODS) {
      await check(`${method} over https: 405`, { method, target: '/' }, methodNotAllowedProblem);
      await check(
        `${method} over http: redirect to https`,
        { scheme: 'http', method, target: '/' },
        redirect
      );
    }
    for (const scheme of ['https', 'http'])
      await check(
        `GET with a body over ${scheme}: CloudFront's 403`,
        { scheme, body: 'edge-check', target: '/' },
        (response) => bodyRefusedProblem(response, host)
      );
    for (const target of missingFiles(id))
      await check(`${target}: S3's error, not the app`, { target }, missingFileProblem);

    // www.chronas.org is served by the same distribution: its pages are
    // redirected to chronas.org, its files are not.
    if (host === LIVE_CONFIG_HOST) {
      const www = { host: WWW_HOST };
      const pages = wwwPageChecks(id);
      for (const { target, location } of pages)
        await check(`${WWW_HOST}${target}: 301 to ${location}`, { ...www, target }, (response) =>
          wwwRedirectProblem(response, location)
        );
      await check(
        `HEAD of ${WWW_HOST}${pages[0].target}: 301 to ${pages[0].location}`,
        { ...www, method: 'HEAD', target: pages[0].target },
        (response) => wwwRedirectProblem(response, pages[0].location)
      );
      await check(
        `${WWW_HOST}${WWW_FILE}: the file, not redirected`,
        { ...www, target: WWW_FILE },
        wwwFileProblem
      );
      await check(
        `POST to ${WWW_HOST}: 405`,
        { ...www, method: 'POST', target: '/' },
        methodNotAllowedProblem
      );
    } else
      skip(
        `${WWW_HOST}`,
        `checked only through ${LIVE_CONFIG_HOST}, and EDGE_VERIFY_HOST is ${host}`
      );

    // The files of index.html come compressed. Range requests only once the
    // function runs on every edge (see functionNotLiveProblems).
    let assets = [];
    try {
      assets = assetPaths((await request({ target: '/' })).body);
      if (assets.length === 0)
        record('files of index.html', 'no /assets/ script or stylesheet found');
    } catch (e) {
      record('files of index.html', errorText(e));
    }
    const accept = { 'accept-encoding': 'br, gzip' };
    for (const asset of assets)
      await check(`${asset}: compressed`, { target: asset, headers: accept }, compressedProblem);
    if (rangeBlocked) skip('range requests', `not sent: ${rangeBlocked}`);
    else
      for (const asset of assets) {
        await check(
          `${asset} with Range: the whole file, compressed`,
          { target: asset, headers: { ...accept, range: 'bytes=0-99' } },
          rangeIgnoredProblem
        );
        await check(
          `${asset} after the range request: compressed`,
          { target: asset, headers: accept },
          compressedProblem
        );
      }

    for (const target of LISTING_PROBES)
      await check(`no listing for ${target}`, { target }, listingProblem);
  }

  console.log(`\nVerify through ${host}${appOnly ? ' (the app only)' : ''}:`);
  for (const { name, ok, skipped, detail } of results)
    console.log(
      `  ${skipped ? 'skip' : ok ? 'ok  ' : 'FAIL'} ${name}${skipped || !ok ? `: ${detail}` : ''}`
    );
  const failed = results.filter((r) => !r.ok).length;
  const skipped = results.filter((r) => r.skipped).length;
  console.log(`${results.length - failed - skipped} ok, ${failed} failed, ${skipped} skipped`);
  return failed === 0;
}

function printDiff(title, lines) {
  console.log(`\n${title}${hasChanges(lines) ? '' : ' (no change)'}:`);
  for (const line of lines) console.log(`  ${line}`);
}

function waitForDeployment() {
  console.log('Waiting until CloudFront has deployed the change (usually a few minutes)...');
  aws(['cloudfront', 'wait', 'distribution-deployed', '--id', DISTRIBUTION_ID]);
}

async function harden({ apply, confirm }) {
  const saved = snapshot();
  console.log(`Snapshot ${rel(saved.file)}`);
  if (!saved.bucketPolicy)
    throw new Error(`${BUCKET} has no bucket policy; expected the statement for CloudFront`);
  const fn = saved.function;
  for (const stage of [fn.development, fn.live])
    if (stage && stage.arn !== FUNCTION_ARN)
      throw new Error(`${FUNCTION_NAME} has the ARN ${stage.arn}, expected ${FUNCTION_ARN}`);

  console.log(
    `\nCloudFront Function ${FUNCTION_NAME} (${FUNCTION_CONFIG.Runtime}, infra/edge/${FUNCTION_FILE}, ${Buffer.byteLength(CODE)} bytes):`
  );
  for (const line of functionPlanLines(fn, CODE)) console.log(`  ${line}`);
  if (fn.live && fn.live.code !== CODE)
    printDiff(
      `Code of the LIVE stage -> ${FUNCTION_FILE}`,
      diffLines(fn.live.code.split('\n'), CODE.split('\n'))
    );

  const currentSettings = managedSettings(saved.distribution.DistributionConfig);
  const targetSettings = renderSettings(currentSettings);
  printDiff(
    `Default behavior and error responses of ${DISTRIBUTION_ID}`,
    settingsDiff(currentSettings, targetSettings)
  );
  console.log(`\nBucket policy of ${BUCKET}: saved in the snapshot; harden doesn't change it.`);

  const problems = hardenProblems(targetSettings, saved.bucketPolicy);
  if (problems.length > 0) throw new Error(`refusing this target: ${problems.join('; ')}`);
  const steps = planSteps({
    functionState: functionState(fn, CODE),
    currentSettings,
    targetSettings,
  });
  if (steps.length === 0) {
    console.log('\nNothing to change.');
    return;
  }
  console.log(`\nSteps: ${steps.join(' -> ')}`);
  const phrase = confirmPhrase('harden');
  if (!apply) {
    console.log(`\nDry run. To apply: --apply --confirm "${phrase}"`);
    return;
  }
  if (confirm !== phrase) throw new Error(`--confirm must be "${phrase}"`);

  let etag = fn.development?.etag;
  for (const step of steps) {
    if (step === 'create-function') {
      etag = createFunction();
      console.log(`Created ${FUNCTION_NAME} (DEVELOPMENT stage)`);
    } else if (step === 'update-function') {
      etag = updateFunction(etag);
      console.log(`Updated the DEVELOPMENT stage of ${FUNCTION_NAME}`);
    } else if (step === 'test-function') {
      console.log(`Testing the DEVELOPMENT stage of ${FUNCTION_NAME} with CloudFront:`);
      const failed = testFunction(etag);
      if (failed.length > 0)
        throw new Error(
          `test-function: ${failed.length} of ${FUNCTION_TESTS.length} results differ (${failed.join(', ')}). Stopped before publishing: the LIVE stage and the distribution are unchanged.`
        );
    } else if (step === 'publish-function') {
      publishFunction(etag);
      console.log(`Published ${FUNCTION_NAME} to LIVE`);
    } else if (step === 'distribution') {
      writeSettings(currentSettings, targetSettings);
      console.log(
        `Updated the allowed methods, the function association and the error responses of ${DISTRIBUTION_ID}`
      );
    } else if (step === 'wait') {
      waitForDeployment();
    }
  }

  if (!(await verify())) {
    process.exitCode = 1;
    console.error(
      `\nVerify failed. To go back: node infra/edge/distribution-hardening.mjs restore ${rel(saved.file)} --apply --confirm "${confirmPhrase('restore')}"`
    );
  }
}

async function restore(backupFile, { apply, confirm }) {
  const backup = JSON.parse(fs.readFileSync(backupFile, 'utf8'));
  const config = backup.distribution?.DistributionConfig;
  if (!config?.DefaultCacheBehavior?.AllowedMethods || !config.CustomErrorResponses)
    throw new Error(`${backupFile} is not a distribution hardening snapshot`);
  const saved = snapshot();
  console.log(`Restore from ${backupFile} (current state saved to ${rel(saved.file)})`);
  const current = managedSettings(saved.distribution.DistributionConfig);
  const target = managedSettings(config);
  printDiff(
    `Default behavior and error responses of ${DISTRIBUTION_ID}`,
    settingsDiff(current, target)
  );
  console.log(
    `\n${FUNCTION_NAME}, the bucket policy and the rest of the distribution config stay as they are now.`
  );

  const problems = targetProblems(target, saved.bucketPolicy);
  if (problems.length > 0)
    throw new Error(`refusing to restore this snapshot: ${problems.join('; ')}`);
  if (sameSettings(current, target)) {
    console.log('\nNothing to change.');
    return;
  }
  console.log('\nSteps: distribution -> wait');
  const phrase = confirmPhrase('restore');
  if (!apply) {
    console.log(`\nDry run. To restore: --apply --confirm "${phrase}"`);
    return;
  }
  if (confirm !== phrase) throw new Error(`--confirm must be "${phrase}"`);

  writeSettings(current, target);
  console.log(
    `Restored the allowed methods, the function associations and the error responses of ${DISTRIBUTION_ID}`
  );
  waitForDeployment();
  if (!(await verify({ appOnly: true }))) process.exitCode = 1;
  if (!runsFunction(target) && saved.function.development)
    console.log(
      `\n${FUNCTION_NAME} is no longer on the viewer request; infra/README.md says how to delete it.`
    );
}

let args;
try {
  args = parseArgs(process.argv.slice(2));
} catch (e) {
  console.error(`${e.message}\n${USAGE}`);
  process.exitCode = 2;
}
if (args) {
  try {
    if (args.command === 'harden' || args.command === 'restore') checkAccount();
    if (args.command === 'harden') await harden(args);
    else if (args.command === 'restore') await restore(args.file, args);
    else if (!(await verify())) process.exitCode = 1;
  } catch (e) {
    console.error(errorText(e));
    process.exitCode = 1;
  }
}
