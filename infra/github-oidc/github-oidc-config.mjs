/**
 * GitHub Actions OIDC roles for the production account: the CloudFormation
 * template that `github-oidc.mjs` deploys as stack `ChronasGitHubOidc`, and
 * the pure checks of its dry run and `verify`. Unit tested in
 * github-oidc-config.test.mjs.
 *
 * Each deploy workflow gets its own role. GitHub signs a token per job, IAM
 * trusts it only for that repository and branch or environment (the `sub`
 * claim), and the role allows only what that workflow calls. That replaces
 * the access key of an admin user that the workflows held as repository
 * secrets.
 */

import { canonical } from '../edge/diff.mjs';

export const ACCOUNT = '937826731833';
export const REGION = 'eu-west-1';
export const STACK_NAME = 'ChronasGitHubOidc';
export const CONFIRM = 'apply github oidc roles';

export const PROVIDER_HOST = 'token.actions.githubusercontent.com';
export const PROVIDER_URL = `https://${PROVIDER_HOST}`;
export const PROVIDER_ARN = `arn:aws:iam::${ACCOUNT}:oidc-provider/${PROVIDER_HOST}`;
/** The audience configure-aws-credentials asks GitHub for. */
export const AUDIENCE = 'sts.amazonaws.com';

const TAGS = [
  { Key: 'project', Value: 'chronas' },
  { Key: 'component', Value: 'github-oidc' },
];

const FRONTEND_BUCKET = 'chronas-frontend-new';
const FRONTEND_DISTRIBUTION = `arn:aws:cloudfront::${ACCOUNT}:distribution/E2ZHTJ5XV3DHIV`;

// chronas-api: infra/api-edge/constants.sh there.
const API_DISTRIBUTION = `arn:aws:cloudfront::${ACCOUNT}:distribution/E1KTIK2H0W8J2Q`;
const API_FUNCTION = `arn:aws:lambda:${REGION}:${ACCOUNT}:web-function/chronas-api`;
const API_ENDPOINT = `${API_FUNCTION}/endpoint/prod`;
const API_EXECUTION_ROLE = `arn:aws:iam::${ACCOUNT}:role/chronas-api-web-function-role`;
const API_ARTIFACTS = 'arn:aws:s3:::chronas-lambda-web-artifacts/web/*';
const API_EDGE_BACKUPS = 'arn:aws:s3:::chronas-lambda-deployments/infra-backups/api-edge/*';
const API_SECRET = `arn:aws:secretsmanager:${REGION}:${ACCOUNT}:secret:/chronas/secrets-*`;
const ZONE = 'arn:aws:route53:::hostedzone/Z005461139KF8GDMY491N';

/**
 * One entry per role. `subjects` are the exact `sub` claims GitHub puts in
 * the job's token: `repo:<owner>/<repo>:ref:refs/heads/<branch>` for a job
 * without an environment, `repo:<owner>/<repo>:environment:<name>` for a job
 * with one. A job with an environment needs `refs` as well (the `ref`
 * claim): the `sub` then names no branch, and an environment without a
 * deployment branch rule can be used from any branch. `statements` are the
 * role's only permissions.
 */
export const ROLES = [
  {
    logicalId: 'FrontendDeployRole',
    name: 'chronas-github-frontend-deploy',
    description:
      'GitHub Actions: chronas-frontend deploy-prod.yml (scripts/deploy.ts production) on main',
    workflow: 'Chronasorg/chronas-frontend .github/workflows/deploy-prod.yml',
    subjects: ['repo:Chronasorg/chronas-frontend:ref:refs/heads/main'],
    maxSessionSeconds: 3600,
    statements: [
      // head-bucket and the listing of `aws s3 sync --delete` and `aws s3 rm --recursive`.
      {
        Sid: 'ListSiteBucket',
        Effect: 'Allow',
        Action: ['s3:ListBucket'],
        Resource: [`arn:aws:s3:::${FRONTEND_BUCKET}`],
      },
      {
        Sid: 'WriteSiteFiles',
        Effect: 'Allow',
        Action: ['s3:PutObject', 's3:DeleteObject', 's3:AbortMultipartUpload'],
        Resource: [`arn:aws:s3:::${FRONTEND_BUCKET}/*`],
      },
      // api/statistics.json in the same bucket belongs to chronas-api; deploy.ts
      // excludes api/* from the sync, and this keeps a change there from
      // deleting it.
      {
        Sid: 'KeepApiFiles',
        Effect: 'Deny',
        Action: ['s3:PutObject', 's3:DeleteObject'],
        Resource: [`arn:aws:s3:::${FRONTEND_BUCKET}/api/*`],
      },
      // deploy.ts finds the distribution by its origin; ListDistributions has
      // no resource-level scope.
      {
        Sid: 'FindDistribution',
        Effect: 'Allow',
        Action: ['cloudfront:ListDistributions'],
        Resource: ['*'],
      },
      {
        Sid: 'InvalidateSite',
        Effect: 'Allow',
        Action: [
          'cloudfront:GetDistribution',
          'cloudfront:CreateInvalidation',
          'cloudfront:GetInvalidation',
        ],
        Resource: [FRONTEND_DISTRIBUTION],
      },
    ],
  },
  {
    logicalId: 'ApiDeployRole',
    name: 'chronas-github-api-deploy',
    description:
      'GitHub Actions: chronas-api deploy-prod.yml (new Lambda Web revision, rollback) on master',
    workflow: 'Chronasorg/chronas-api .github/workflows/deploy-prod.yml',
    subjects: ['repo:Chronasorg/chronas-api:environment:production'],
    refs: ['refs/heads/master'],
    // The waiters of a deploy and of its rollback add up to about an hour.
    maxSessionSeconds: 7200,
    statements: [
      // web-function.sh deploy: the zip, which the new revision reads as the caller.
      {
        Sid: 'UploadRevisionCode',
        Effect: 'Allow',
        Action: ['s3:PutObject', 's3:GetObject', 's3:GetObjectVersion'],
        Resource: [API_ARTIFACTS],
      },
      // A new revision, the prod endpoint moved to it, or back (rollback).
      {
        Sid: 'DeployWebFunction',
        Effect: 'Allow',
        Action: [
          'lambda:CreateWebFunctionRevision',
          'lambda:GetWebFunctionRevision',
          'lambda:GetWebFunctionEndpoint',
          'lambda:UpdateWebFunctionEndpoint',
        ],
        Resource: [API_FUNCTION, `${API_FUNCTION}/revision/*`, API_ENDPOINT],
      },
      // The revision runs as the existing execution role.
      {
        Sid: 'PassExecutionRole',
        Effect: 'Allow',
        Action: ['iam:PassRole'],
        Resource: [API_EXECUTION_ROLE],
      },
      {
        Sid: 'InvalidateApi',
        Effect: 'Allow',
        Action: [
          'cloudfront:CreateInvalidation',
          'cloudfront:GetInvalidation',
          'cloudfront:GetDistributionConfig',
        ],
        Resource: [API_DISTRIBUTION],
      },
      // The rollback's checks of an older target revision (web-function.sh:
      // its secret not scheduled for deletion, the distribution's cache
      // policies). They fail closed, so without these a rollback stops.
      {
        Sid: 'RollbackChecks',
        Effect: 'Allow',
        Action: ['secretsmanager:DescribeSecret'],
        Resource: [API_SECRET],
      },
      {
        Sid: 'ListCachePolicies',
        Effect: 'Allow',
        Action: ['cloudfront:ListCachePolicies'],
        Resource: ['*'],
      },
    ],
  },
  {
    logicalId: 'ApiEdgeRole',
    name: 'chronas-github-api-edge',
    description:
      'GitHub Actions: chronas-api api-edge-prod.yml (reads, and changes to E1KTIK2H0W8J2Q) from master',
    workflow: 'Chronasorg/chronas-api .github/workflows/api-edge-prod.yml',
    // workflow_dispatch without an environment: the sub names the branch it
    // was started from, so only master gets the role.
    subjects: ['repo:Chronasorg/chronas-api:ref:refs/heads/master'],
    // The distribution-deployed waiter alone may take 35 minutes.
    maxSessionSeconds: 7200,
    statements: [
      // snapshot, web-status, dns-status, the dry runs.
      {
        Sid: 'ReadApiEdge',
        Effect: 'Allow',
        Action: ['cloudfront:GetDistribution', 'cloudfront:GetDistributionConfig'],
        Resource: [API_DISTRIBUTION],
      },
      {
        Sid: 'ReadEdgePolicies',
        Effect: 'Allow',
        Action: ['cloudfront:GetCachePolicyConfig', 'cloudfront:GetResponseHeadersPolicyConfig'],
        Resource: [
          `arn:aws:cloudfront::${ACCOUNT}:cache-policy/*`,
          `arn:aws:cloudfront::${ACCOUNT}:response-headers-policy/*`,
        ],
      },
      // List and Describe calls without resource-level scope (policies,
      // test-dist-verify, edge-logs status).
      {
        Sid: 'ListUnscoped',
        Effect: 'Allow',
        Action: [
          'cloudfront:ListCachePolicies',
          'cloudfront:ListResponseHeadersPolicies',
          'cloudfront:ListDistributions',
          'logs:DescribeDeliverySources',
          'logs:DescribeDeliveryDestinations',
          'logs:DescribeDeliveries',
          'logs:DescribeLogGroups',
        ],
        Resource: ['*'],
      },
      {
        Sid: 'ReadDns',
        Effect: 'Allow',
        Action: ['route53:ListResourceRecordSets'],
        Resource: [ZONE],
      },
      {
        Sid: 'ReadWebFunction',
        Effect: 'Allow',
        Action: [
          'lambda:GetWebFunction',
          'lambda:GetWebFunctionEndpoint',
          'lambda:GetResourcePolicy',
        ],
        Resource: [API_FUNCTION, API_ENDPOINT],
      },
      // behaviors, origin, restore with confirm: one update-distribution of
      // the API distribution, then an invalidation. Creating policies,
      // log deliveries or test distributions is not granted: run those
      // locally (infra/README.md in chronas-api).
      {
        Sid: 'ChangeApiEdge',
        Effect: 'Allow',
        Action: [
          'cloudfront:UpdateDistribution',
          'cloudfront:CreateInvalidation',
          'cloudfront:GetInvalidation',
        ],
        Resource: [API_DISTRIBUTION],
      },
      // Keep snapshots, and restore reads one back.
      {
        Sid: 'EdgeBackups',
        Effect: 'Allow',
        Action: ['s3:PutObject', 's3:GetObject'],
        Resource: [API_EDGE_BACKUPS],
      },
    ],
  },
];

export function roleArn(role) {
  return `arn:aws:iam::${ACCOUNT}:role/${role.name}`;
}

/**
 * Who may assume the role: GitHub's token for exactly these subjects (and
 * refs, when the role names them) and the STS audience.
 */
export function trustPolicy(role, providerArn = PROVIDER_ARN) {
  const claims = {
    [`${PROVIDER_HOST}:aud`]: AUDIENCE,
    [`${PROVIDER_HOST}:sub`]: role.subjects,
  };
  if (role.refs) claims[`${PROVIDER_HOST}:ref`] = role.refs;
  return {
    Version: '2012-10-17',
    Statement: [
      {
        Effect: 'Allow',
        Principal: { Federated: providerArn },
        Action: 'sts:AssumeRoleWithWebIdentity',
        Condition: { StringEquals: claims },
      },
    ],
  };
}

export function permissionsPolicy(role) {
  return { Version: '2012-10-17', Statement: role.statements };
}

export const POLICY_NAME = 'github-workflow';

/** The CloudFormation template of stack ChronasGitHubOidc. */
export function renderTemplate() {
  const resources = {
    GitHubOidcProvider: {
      Type: 'AWS::IAM::OIDCProvider',
      Properties: { Url: PROVIDER_URL, ClientIdList: [AUDIENCE], Tags: TAGS },
    },
  };
  const outputs = {};
  for (const role of ROLES) {
    resources[role.logicalId] = {
      Type: 'AWS::IAM::Role',
      Properties: {
        RoleName: role.name,
        Description: role.description,
        MaxSessionDuration: role.maxSessionSeconds,
        AssumeRolePolicyDocument: trustPolicy(role, { Ref: 'GitHubOidcProvider' }),
        Policies: [{ PolicyName: POLICY_NAME, PolicyDocument: permissionsPolicy(role) }],
        Tags: TAGS,
      },
    };
    outputs[`${role.logicalId}Arn`] = {
      Description: role.workflow,
      Value: { 'Fn::GetAtt': [role.logicalId, 'Arn'] },
    };
  }
  return {
    AWSTemplateFormatVersion: '2010-09-09',
    Description:
      'GitHub Actions OIDC provider and one deploy role per workflow (chronas-frontend infra/github-oidc)',
    Resources: resources,
    Outputs: outputs,
  };
}

/** Lines for the dry run: each role, who may assume it and what it may do. */
export function planLines() {
  const lines = [`OIDC provider ${PROVIDER_URL} (audience ${AUDIENCE})`];
  for (const role of ROLES) {
    lines.push('', `Role ${role.name} (max session ${role.maxSessionSeconds / 60} min)`);
    lines.push(`  for ${role.workflow}`);
    for (const subject of role.subjects) lines.push(`  trusts ${subject}`);
    for (const ref of role.refs ?? []) lines.push(`  only from ${ref}`);
    for (const s of role.statements)
      lines.push(`  ${s.Effect.padEnd(5)} ${s.Action.join(', ')} on ${s.Resource.join(', ')}`);
  }
  return lines;
}

/**
 * IAM returns policy documents URL-encoded (get-role, get-role-policy) or as
 * objects (the CLI decodes some). Either way, as an object.
 */
export function policyDocument(value) {
  if (typeof value === 'string') return JSON.parse(decodeURIComponent(value));
  return value;
}

/** IAM may return a single action, resource or condition value as a string, not a list. */
function asList(value) {
  return Array.isArray(value) ? [...value].sort() : [value];
}

/** A policy with every list sorted and single values as lists, for comparing by content. */
export function normalizePolicy(doc) {
  return {
    Version: doc.Version,
    Statement: asList(doc.Statement)
      .map((s) => {
        const out = { Effect: s.Effect };
        if (s.Sid) out.Sid = s.Sid;
        if (s.Principal) out.Principal = s.Principal;
        if (s.Action) out.Action = asList(s.Action);
        if (s.Resource) out.Resource = asList(s.Resource);
        if (s.Condition)
          out.Condition = Object.fromEntries(
            Object.entries(s.Condition).map(([op, keys]) => [
              op,
              Object.fromEntries(Object.entries(keys).map(([k, v]) => [k, asList(v)])),
            ])
          );
        return out;
      })
      .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))),
  };
}

/**
 * What differs between a live role and the code: trust policy, permissions,
 * extra policies, session length. Empty when the role is as in code.
 */
export function roleProblems(role, live) {
  const problems = [];
  if (!live.role) return [`role ${role.name} does not exist`];
  const trust = normalizePolicy(policyDocument(live.role.AssumeRolePolicyDocument));
  if (canonical(trust) !== canonical(normalizePolicy(trustPolicy(role))))
    problems.push(`${role.name}: the trust policy differs from the code`);
  if (live.role.MaxSessionDuration !== role.maxSessionSeconds)
    problems.push(
      `${role.name}: max session ${live.role.MaxSessionDuration} s, code ${role.maxSessionSeconds} s`
    );
  const inline = live.inlinePolicyNames ?? [];
  if (inline.length !== 1 || inline[0] !== POLICY_NAME)
    problems.push(`${role.name}: inline policies [${inline.join(', ')}], code [${POLICY_NAME}]`);
  else if (
    canonical(normalizePolicy(policyDocument(live.inlinePolicy))) !==
    canonical(normalizePolicy(permissionsPolicy(role)))
  )
    problems.push(`${role.name}: the permissions differ from the code`);
  const attached = live.attachedPolicyArns ?? [];
  if (attached.length) problems.push(`${role.name}: attached policies ${attached.join(', ')}`);
  return problems;
}
