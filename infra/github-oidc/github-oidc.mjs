#!/usr/bin/env node
/**
 * GitHub Actions OIDC provider and deploy roles of the production account,
 * as CloudFormation stack ChronasGitHubOidc (eu-west-1). A dry run unless
 * called with --apply and the confirm phrase.
 *
 *   node infra/github-oidc/github-oidc.mjs           # dry run: the roles and the diff to the live stack
 *   node infra/github-oidc/github-oidc.mjs --apply --confirm "apply github oidc roles"
 *   node infra/github-oidc/github-oidc.mjs verify    # read-only: live roles and provider as in code
 *
 * The template and the checks are in github-oidc-config.mjs. The dry run
 * only reads; first it saves the live stack template, the provider and the
 * roles to infra/backups/. --apply deploys the template with `aws
 * cloudformation deploy` (a change set, executed and waited for) and then
 * runs `verify`.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { diffLines, hasChanges, sortedJsonLines } from '../edge/diff.mjs';
import {
  ACCOUNT,
  AUDIENCE,
  CONFIRM,
  PROVIDER_ARN,
  REGION,
  ROLES,
  STACK_NAME,
  planLines,
  renderTemplate,
  roleProblems,
} from './github-oidc-config.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BACKUP_DIR = process.env.EDGE_BACKUP_DIR || path.join(HERE, '..', 'backups');
// Not AWS_PROFILE: a shell's default profile may point at another account.
const PROFILE = process.env.CHRONAS_AWS_PROFILE || 'chronas-prod';

function aws(args) {
  const out = execFileSync(
    'aws',
    [...args, '--profile', PROFILE, '--region', REGION, '--output', 'json'],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }
  );
  return out.trim() ? JSON.parse(out) : {};
}

/** The result, or null when AWS says the thing doesn't exist. */
function awsIfExists(args) {
  try {
    return aws(args);
  } catch (e) {
    const stderr = String(e.stderr ?? '');
    if (/NoSuchEntity|does not exist/.test(stderr)) return null;
    throw new Error(stderr.trim() || e.message, { cause: e });
  }
}

function readLive() {
  const stack = awsIfExists(['cloudformation', 'describe-stacks', '--stack-name', STACK_NAME])
    ?.Stacks?.[0];
  const template = stack
    ? aws([
        'cloudformation',
        'get-template',
        '--stack-name',
        STACK_NAME,
        '--template-stage',
        'Original',
      ]).TemplateBody
    : null;
  const providers = aws(['iam', 'list-open-id-connect-providers']).OpenIDConnectProviderList ?? [];
  const provider = providers.some((p) => p.Arn === PROVIDER_ARN)
    ? aws(['iam', 'get-open-id-connect-provider', '--open-id-connect-provider-arn', PROVIDER_ARN])
    : null;
  const roles = ROLES.map((role) => {
    const live = awsIfExists(['iam', 'get-role', '--role-name', role.name])?.Role;
    if (!live) return { name: role.name, role: null };
    const inlinePolicyNames = aws([
      'iam',
      'list-role-policies',
      '--role-name',
      role.name,
    ]).PolicyNames;
    const attachedPolicyArns = aws([
      'iam',
      'list-attached-role-policies',
      '--role-name',
      role.name,
    ]).AttachedPolicies.map((p) => p.PolicyArn);
    const inlinePolicy =
      inlinePolicyNames.length === 1
        ? aws([
            'iam',
            'get-role-policy',
            '--role-name',
            role.name,
            '--policy-name',
            inlinePolicyNames[0],
          ]).PolicyDocument
        : null;
    return { name: role.name, role: live, inlinePolicyNames, attachedPolicyArns, inlinePolicy };
  });
  return { stack, template, provider, roles };
}

/** A template as CloudFormation returns it: an object, or JSON/YAML text for a YAML one. */
function templateObject(body) {
  if (body === null || typeof body === 'object') return body;
  return JSON.parse(body);
}

function verify(live) {
  const problems = [];
  if (!live.provider) problems.push(`no OIDC provider ${PROVIDER_ARN}`);
  else if (live.provider.ClientIDList?.join(',') !== AUDIENCE)
    problems.push(
      `provider audiences [${live.provider.ClientIDList?.join(', ')}], code [${AUDIENCE}]`
    );
  ROLES.forEach((role, i) => problems.push(...roleProblems(role, live.roles[i])));
  if (problems.length) {
    for (const p of problems) console.log(`FAIL ${p}`);
    return false;
  }
  console.log(`OK   provider and ${ROLES.length} role(s) as in code`);
  return true;
}

const argv = process.argv.slice(2);
const command = argv[0] === 'verify' ? 'verify' : argv.includes('--apply') ? 'apply' : 'plan';
const confirmAt = argv.indexOf('--confirm');
const confirm = confirmAt === -1 ? undefined : argv[confirmAt + 1];

try {
  const unknown = argv.filter(
    (arg, i) =>
      !(i === 0 && arg === 'verify') &&
      arg !== '--apply' &&
      arg !== '--confirm' &&
      !(confirmAt !== -1 && i === confirmAt + 1)
  );
  if (unknown.length) throw new Error(`unknown arguments: ${unknown.join(' ')}`);
  if (command === 'verify' && argv.length > 1) throw new Error('verify takes no options');
  if (command === 'apply' && confirm !== CONFIRM)
    throw new Error(`--apply needs --confirm "${CONFIRM}"`);

  const { Account } = aws(['sts', 'get-caller-identity']);
  if (Account !== ACCOUNT)
    throw new Error(`profile ${PROFILE} is account ${Account}, not ${ACCOUNT}`);

  const live = readLive();
  if (command === 'verify') {
    if (!verify(live)) process.exitCode = 1;
  } else {
    fs.mkdirSync(BACKUP_DIR, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const backup = path.join(BACKUP_DIR, `${stamp}-${STACK_NAME}.json`);
    fs.writeFileSync(backup, JSON.stringify(live, null, 2));

    for (const line of planLines()) console.log(line);
    const target = renderTemplate();
    console.log('');
    if (live.stack) {
      console.log(`Stack ${STACK_NAME}: ${live.stack.StackStatus}`);
      const diff = diffLines(
        sortedJsonLines(templateObject(live.template)),
        sortedJsonLines(target)
      );
      if (hasChanges(diff))
        for (const line of diff.filter((l) => !l.startsWith('  '))) console.log(line);
      else console.log('The template is as in code.');
    } else {
      // CloudFormation can't take over a provider made by hand: creating the
      // stack would fail on it, after the roles.
      if (live.provider)
        throw new Error(`${PROVIDER_ARN} exists outside the stack; import or delete it first`);
      const taken = live.roles.filter((r) => r.role).map((r) => r.name);
      if (taken.length) throw new Error(`roles exist outside the stack: ${taken.join(', ')}`);
      console.log(`Stack ${STACK_NAME} doesn't exist: apply creates it.`);
    }

    if (command === 'plan') {
      console.log(
        `\nDry run (backup ${path.relative(process.cwd(), backup)}). To apply: --apply --confirm "${CONFIRM}"`
      );
    } else {
      const file = path.join(BACKUP_DIR, `${STACK_NAME}.tmp.json`);
      fs.writeFileSync(file, JSON.stringify(target, null, 2));
      try {
        execFileSync(
          'aws',
          [
            'cloudformation',
            'deploy',
            '--stack-name',
            STACK_NAME,
            '--template-file',
            file,
            '--capabilities',
            'CAPABILITY_NAMED_IAM',
            '--no-fail-on-empty-changeset',
            '--tags',
            'project=chronas',
            'component=github-oidc',
            '--profile',
            PROFILE,
            '--region',
            REGION,
          ],
          { stdio: 'inherit' }
        );
      } finally {
        fs.rmSync(file, { force: true });
      }
      if (!verify(readLive())) process.exitCode = 1;
    }
  }
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
}
