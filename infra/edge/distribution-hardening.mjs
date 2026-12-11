#!/usr/bin/env node
/**
 * Applies the error handling of distribution-hardening-config.mjs to
 * CloudFront E2ZHTJ5XV3DHIV (chronas.org) and the bucket policy of its S3
 * origin chronas-frontend-new. A dry run unless called with --apply and the
 * confirm phrase of the mode.
 *
 *   node infra/edge/distribution-hardening.mjs harden
 *   node infra/edge/distribution-hardening.mjs harden --apply --confirm "apply chronas.org distribution hardening"
 *   node infra/edge/distribution-hardening.mjs harden --with-list-bucket --apply --confirm "apply chronas.org distribution hardening with bucket listing"
 *   node infra/edge/distribution-hardening.mjs verify [--with-list-bucket]
 *   node infra/edge/distribution-hardening.mjs restore <snapshot.json> --apply --confirm "restore chronas.org distribution hardening"
 *
 * harden (default, adds no cost) sets only the error caching: every error
 * code gets ErrorCachingMinTTL 0, 403 and 404 keep serving the app, and the
 * bucket policy stays without s3:ListBucket (it removes ours if present).
 * --with-list-bucket (opt-in: S3 can bill the 404s it then answers, so it
 * needs the owner's OK) also grants the listing permission and drops the 403
 * rule, so requests CloudFront refuses get its 403 instead of the app.
 * Unknown arguments are an error.
 *
 * Every harden or restore run first saves a snapshot to infra/backups/
 * (gitignored): the distribution config and the bucket policy. Both commands
 * show the diff of the custom error responses and of the bucket policy and,
 * with --apply, change them in an order that keeps every missing file on the
 * app (planSteps). With --with-list-bucket, harden writes the bucket policy
 * first (S3 then answers 404), checks for a minute that no request lists the
 * bucket (if one does, it puts the old policy back and invalidates the
 * cache), then updates the distribution; every apply waits until CloudFront
 * has deployed the change and runs verify.
 *
 * restore puts back the snapshot's custom error responses and our bucket
 * policy statements (MANAGED_SIDS); other statements and the rest of the
 * distribution config stay as they are now. When it takes the listing
 * permission away, it restores the distribution first and waits for it.
 *
 * verify only reads, through https://chronas.org (EDGE_VERIFY_HOST overrides
 * the host): the home page and unknown paths get the app with 200, and no
 * request for the bucket root lists the bucket. With --with-list-bucket it
 * also checks that the requests CloudFront refuses (REFUSED_REQUESTS) get its
 * 403, not the app, over HTTPS and HTTP. It needs no AWS credentials.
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
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

import {
  ACCOUNT,
  BUCKET,
  DISTRIBUTION_ID,
  LISTING_PROBES,
  REFUSED_REQUESTS,
  USAGE,
  appPageProblem,
  confirmPhrase,
  customErrorResponses,
  describeRequest,
  errorResponseDiff,
  listingProblem,
  normalizeErrorResponses,
  parseArgs,
  planSteps,
  policyLines,
  refusedMethodProblem,
  renderBucketPolicy,
  restoreBucketPolicy,
  servesApp,
  spaFallbackProblem,
} from './distribution-hardening-config.mjs';
import { canonical, diffLines, hasChanges } from './diff.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BACKUP_DIR = process.env.EDGE_BACKUP_DIR || path.join(HERE, '..', 'backups');
// Not AWS_PROFILE: a shell's default profile may point at another account.
const PROFILE = process.env.CHRONAS_AWS_PROFILE || 'chronas-prod';
const REGION = 'eu-west-1';
const VERIFY_HOST = process.env.EDGE_VERIFY_HOST || 'chronas.org';
// S3 applies a new bucket policy within seconds; the listing check runs for a minute.
const WATCH_ROUNDS = 6;
const WATCH_INTERVAL_MS = 10_000;

function aws(args) {
  try {
    const out = execFileSync('aws', [...args, '--profile', PROFILE, '--output', 'json'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return out.trim() ? JSON.parse(out) : {};
  } catch (e) {
    const stderr = String(e.stderr ?? '').trim();
    const error = new Error(`aws ${args.slice(0, 2).join(' ')}: ${stderr || e.message}`);
    error.stderr = stderr;
    throw error;
  }
}

function withTempJson(value, fn) {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const dir = fs.mkdtempSync(path.join(BACKUP_DIR, 'tmp-'));
  const file = path.join(dir, 'input.json');
  fs.writeFileSync(file, JSON.stringify(value));
  try {
    return fn(`file://${file}`);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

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

/** Saves the distribution config and the bucket policy; returns them. */
function snapshot() {
  const distribution = readDistribution();
  const bucketPolicy = readBucketPolicy();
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
  };
  fs.writeFileSync(file, JSON.stringify(saved, null, 2));
  return { ...saved, file };
}

// Reads the policy again right before writing and stops if it changed since
// the snapshot: the bucket is shared with chronas-api.
function writeBucketPolicy(expected, policy) {
  if (canonical(readBucketPolicy()) !== canonical(expected))
    throw new Error(`the bucket policy of ${BUCKET} changed since the snapshot; run again`);
  putBucketPolicy(policy);
}

function putBucketPolicy(policy) {
  withTempJson(policy, (input) =>
    aws([
      's3api',
      'put-bucket-policy',
      '--bucket',
      BUCKET,
      '--expected-bucket-owner',
      ACCOUNT,
      '--region',
      REGION,
      '--policy',
      input,
    ])
  );
}

// Changes only CustomErrorResponses, on the config as it is right now (with
// its ETag), so a change elsewhere in the distribution since the snapshot
// stays; stops if the error responses themselves changed since the snapshot.
function writeErrorResponses(expected, errorResponses) {
  const { ETag, DistributionConfig: config } = readDistribution();
  if (
    canonical(normalizeErrorResponses(config.CustomErrorResponses)) !==
    canonical(normalizeErrorResponses(expected))
  )
    throw new Error(
      `the custom error responses of ${DISTRIBUTION_ID} changed since the snapshot; run again`
    );
  config.CustomErrorResponses = normalizeErrorResponses(errorResponses);
  withTempJson(config, (input) =>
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

/**
 * One request, sent as written (no path normalization), with an optional
 * small body; keeps the first 64 KB of the response body.
 */
function request({ scheme = 'https', method = 'GET', target, body }) {
  const client = scheme === 'http' ? http : https;
  const headers = { 'user-agent': 'chronas-edge-verify' };
  if (body !== undefined) {
    headers['content-type'] = 'text/plain';
    headers['content-length'] = String(Buffer.byteLength(body));
  } else if (method !== 'GET' && method !== 'HEAD') headers['content-length'] = '0';
  return new Promise((resolve, reject) => {
    const req = client.request(
      { host: VERIFY_HOST, method, path: target, headers, timeout: 15_000 },
      (res) => {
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
      }
    );
    req.on('timeout', () => req.destroy(new Error(`${method} ${target}: no answer in 15 s`)));
    req.on('error', reject);
    req.end(body);
  });
}

// Refused requests get CloudFront's 403 only once the 403 rule is gone
// (--with-list-bucket); while it is there, it answers them with the app.
async function verify({ refused }) {
  const id = randomUUID();
  const checks = [
    ['home page', { target: '/' }, appPageProblem],
    ['unknown path', { target: `/edge-check-${id}` }, appPageProblem],
    ['unknown nested path', { target: `/edge-check/${id}/page` }, appPageProblem],
  ];
  if (refused) {
    for (const req of REFUSED_REQUESTS)
      checks.push([describeRequest(req), { ...req, target: '/' }, refusedMethodProblem]);
  }
  for (const target of LISTING_PROBES)
    checks.push([`no listing for ${target}`, { target }, listingProblem]);

  const results = [];
  for (const [name, req, judge] of checks) {
    try {
      const problem = judge(await request(req));
      results.push({ name, ok: !problem, detail: problem ?? 'ok' });
    } catch (e) {
      results.push({ name, ok: false, detail: e.message });
    }
  }
  console.log(
    `\nVerify through ${VERIFY_HOST}${refused ? ' (no 403 rule: refused requests included)' : ''}:`
  );
  for (const { name, ok, detail } of results)
    console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : `: ${detail}`}`);
  return results.every((r) => r.ok);
}

/**
 * After the policy grants s3:ListBucket: checks, while the policy settles, that
 * no request for the bucket root lists the bucket. Returns a problem or null.
 */
async function watchForListing() {
  for (let round = 1; round <= WATCH_ROUNDS; round++) {
    for (const target of LISTING_PROBES) {
      let response;
      try {
        response = await request({ target });
      } catch (e) {
        return `could not check ${target}: ${e.message}`;
      }
      const problem = listingProblem(response);
      if (problem) return `${target} ${problem}`;
    }
    console.log(`  round ${round}/${WATCH_ROUNDS}: no listing`);
    if (round < WATCH_ROUNDS) await sleep(WATCH_INTERVAL_MS);
  }
  return null;
}

function printDiff(title, lines) {
  console.log(`\n${title}${hasChanges(lines) ? '' : ' (no change)'}:`);
  for (const line of lines) console.log(`  ${line}`);
}

async function change({ saved, target, apply, confirm, phrase }) {
  const current = {
    errorResponses: saved.distribution.DistributionConfig.CustomErrorResponses,
    policy: saved.bucketPolicy,
  };
  printDiff(
    `Custom error responses of ${DISTRIBUTION_ID}`,
    errorResponseDiff(current.errorResponses, target.errorResponses)
  );
  printDiff(
    `Bucket policy of ${BUCKET}`,
    diffLines(policyLines(current.policy), policyLines(target.policy))
  );

  const problem = spaFallbackProblem(target.errorResponses, target.policy);
  if (problem) throw new Error(`refusing this target: ${problem}`);
  const steps = planSteps({
    currentErrorResponses: current.errorResponses,
    targetErrorResponses: target.errorResponses,
    currentPolicy: current.policy,
    targetPolicy: target.policy,
  });
  if (steps.length === 0) {
    console.log('\nNothing to change.');
    return;
  }
  console.log(`\nSteps: ${steps.join(' -> ')}`);
  if (!apply) {
    console.log(`\nDry run. To apply: --apply --confirm "${phrase}"`);
    return;
  }
  if (confirm !== phrase) throw new Error(`--confirm must be "${phrase}"`);

  for (const step of steps) {
    if (step === 'policy') {
      writeBucketPolicy(current.policy, target.policy);
      console.log(`Updated the bucket policy of ${BUCKET}`);
    } else if (step === 'watch-listing') {
      console.log('Checking that no request lists the bucket while the policy settles:');
      const listing = await watchForListing();
      if (listing) {
        // No freshness check here: a read right after the write may still
        // return the old policy, and this must not fail.
        putBucketPolicy(current.policy);
        aws([
          'cloudfront',
          'create-invalidation',
          '--distribution-id',
          DISTRIBUTION_ID,
          '--paths',
          '/*',
        ]);
        throw new Error(
          `${listing}. Put the previous bucket policy back and invalidated /*; the distribution is unchanged.`
        );
      }
    } else if (step === 'distribution') {
      writeErrorResponses(current.errorResponses, target.errorResponses);
      console.log(`Updated the custom error responses of ${DISTRIBUTION_ID}`);
    } else if (step === 'wait') {
      console.log('Waiting until CloudFront has deployed the change (usually a few minutes)...');
      aws(['cloudfront', 'wait', 'distribution-deployed', '--id', DISTRIBUTION_ID]);
    }
  }

  if (!(await verify({ refused: !servesApp(target.errorResponses, 403) }))) {
    process.exitCode = 1;
    console.error(
      `\nVerify failed. To go back: node infra/edge/distribution-hardening.mjs restore ${rel(saved.file)} --apply --confirm "${confirmPhrase({ command: 'restore' })}"`
    );
  }
}

async function harden({ apply, confirm, listBucket }) {
  const saved = snapshot();
  console.log(`Snapshot ${rel(saved.file)}`);
  if (!saved.bucketPolicy)
    throw new Error(`${BUCKET} has no bucket policy; expected the statement for CloudFront`);
  console.log(
    listBucket
      ? "Mode --with-list-bucket: the error caching, s3:ListBucket for the distribution and no 403 rule. S3 can bill the 404s it then answers; apply only with the owner's OK."
      : 'Mode default: only the error caching (adds no cost). 403 and 404 keep serving the app; no s3:ListBucket.'
  );
  const target = {
    errorResponses: customErrorResponses({ listBucket }),
    policy: renderBucketPolicy(saved.bucketPolicy, { listBucket }),
  };
  await change({
    saved,
    target,
    apply,
    confirm,
    phrase: confirmPhrase({ command: 'harden', listBucket }),
  });
}

async function restore(backupFile, { apply, confirm }) {
  const backup = JSON.parse(fs.readFileSync(backupFile, 'utf8'));
  if (!backup.distribution?.DistributionConfig?.CustomErrorResponses || !('bucketPolicy' in backup))
    throw new Error(`${backupFile} is not a distribution hardening snapshot`);
  if (!backup.bucketPolicy)
    throw new Error(`${backupFile} has no bucket policy; restoring it would lock CloudFront out`);
  const saved = snapshot();
  console.log(`Restore from ${backupFile} (current state saved to ${rel(saved.file)})`);
  const target = {
    errorResponses: normalizeErrorResponses(
      backup.distribution.DistributionConfig.CustomErrorResponses
    ),
    policy: restoreBucketPolicy(saved.bucketPolicy, backup.bucketPolicy),
  };
  await change({ saved, target, apply, confirm, phrase: confirmPhrase({ command: 'restore' }) });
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
    else if (!(await verify({ refused: args.listBucket }))) process.exitCode = 1;
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  }
}
