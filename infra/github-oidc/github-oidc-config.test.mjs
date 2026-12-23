import { describe, expect, it } from 'vitest';

import {
  ACCOUNT,
  AUDIENCE,
  POLICY_NAME,
  PROVIDER_ARN,
  PROVIDER_HOST,
  ROLES,
  normalizePolicy,
  permissionsPolicy,
  planLines,
  renderTemplate,
  roleProblems,
  trustPolicy,
} from './github-oidc-config.mjs';

/** Actions IAM can't scope to a resource; only these may have Resource "*". */
const UNSCOPED_ACTIONS = [
  'cloudfront:ListDistributions',
  'cloudfront:ListCachePolicies',
  'cloudfront:ListResponseHeadersPolicies',
  'logs:DescribeDeliverySources',
  'logs:DescribeDeliveryDestinations',
  'logs:DescribeDeliveries',
  'logs:DescribeLogGroups',
];

const template = renderTemplate();
const role = (name) => ROLES.find((r) => r.name === name);
const statements = (r) => r.statements;
const allows = (r, action, resource) =>
  statements(r).some(
    (s) =>
      s.Effect === 'Allow' &&
      s.Action.includes(action) &&
      s.Resource.some((res) =>
        res.endsWith('*') ? resource.startsWith(res.slice(0, -1)) : res === resource
      )
  );
const denies = (r, action, resource) =>
  statements(r).some(
    (s) =>
      s.Effect === 'Deny' &&
      s.Action.includes(action) &&
      s.Resource.some((res) => resource.startsWith(res.replace(/\*$/, '')))
  );

/** A live role as IAM returns it: documents URL-encoded, single values as strings. */
function liveRole(r, overrides = {}) {
  const trust = trustPolicy(r);
  const condition = trust.Statement[0].Condition.StringEquals;
  if (condition[`${PROVIDER_HOST}:sub`].length === 1)
    condition[`${PROVIDER_HOST}:sub`] = condition[`${PROVIDER_HOST}:sub`][0];
  return {
    role: {
      RoleName: r.name,
      MaxSessionDuration: r.maxSessionSeconds,
      AssumeRolePolicyDocument: encodeURIComponent(JSON.stringify(trust)),
    },
    inlinePolicyNames: [POLICY_NAME],
    attachedPolicyArns: [],
    inlinePolicy: encodeURIComponent(JSON.stringify(permissionsPolicy(r))),
    ...overrides,
  };
}

describe('template', () => {
  it('has the GitHub provider with the STS audience only', () => {
    expect(template.Resources.GitHubOidcProvider).toEqual({
      Type: 'AWS::IAM::OIDCProvider',
      Properties: expect.objectContaining({
        Url: 'https://token.actions.githubusercontent.com',
        ClientIdList: [AUDIENCE],
      }),
    });
    expect(PROVIDER_ARN).toBe(`arn:aws:iam::${ACCOUNT}:oidc-provider/${PROVIDER_HOST}`);
  });

  it('has one role per entry, each with one inline policy and no managed ones', () => {
    const roles = Object.values(template.Resources).filter((r) => r.Type === 'AWS::IAM::Role');
    expect(roles.map((r) => r.Properties.RoleName).sort()).toEqual(ROLES.map((r) => r.name).sort());
    for (const r of roles) {
      expect(r.Properties.Policies).toHaveLength(1);
      expect(r.Properties.ManagedPolicyArns).toBeUndefined();
      expect(r.Properties.AssumeRolePolicyDocument.Statement[0].Principal).toEqual({
        Federated: { Ref: 'GitHubOidcProvider' },
      });
    }
  });

  it('outputs each role ARN', () => {
    for (const r of ROLES)
      expect(template.Outputs[`${r.logicalId}Arn`].Value).toEqual({
        'Fn::GetAtt': [r.logicalId, 'Arn'],
      });
  });
});

describe('every role', () => {
  it.each(ROLES.map((r) => [r.name, r]))(
    '%s trusts only exact subjects of Chronasorg and the STS audience',
    (_name, r) => {
      const [statement] = trustPolicy(r).Statement;
      expect(statement.Action).toBe('sts:AssumeRoleWithWebIdentity');
      // StringEquals, never StringLike: a wildcard would let other branches,
      // pull requests or forks in.
      expect(Object.keys(statement.Condition)).toEqual(['StringEquals']);
      expect(statement.Condition.StringEquals[`${PROVIDER_HOST}:aud`]).toBe(AUDIENCE);
      expect(r.subjects.length).toBeGreaterThan(0);
      for (const subject of r.subjects) {
        expect(subject).toMatch(
          /^repo:Chronasorg\/[a-z-]+:(ref:refs\/heads\/[a-z]+|environment:[a-z-]+)$/
        );
        expect(subject).not.toMatch(/[*?]/);
      }
      // An environment's sub names no branch: the ref claim has to.
      if (r.subjects.some((s) => s.includes(':environment:'))) {
        expect(r.refs?.length).toBeGreaterThan(0);
        for (const ref of r.refs) expect(ref).toMatch(/^refs\/heads\/[a-z]+$/);
        expect(statement.Condition.StringEquals[`${PROVIDER_HOST}:ref`]).toEqual(r.refs);
      }
    }
  );

  it.each(ROLES.map((r) => [r.name, r]))(
    '%s has no wildcard actions and no IAM/STS beyond passing one named role',
    (_name, r) => {
      for (const s of statements(r)) {
        for (const action of s.Action) {
          expect(action).not.toContain('*');
          if (action === 'iam:PassRole') {
            expect(s.Action).toEqual(['iam:PassRole']);
            for (const res of s.Resource)
              expect(res).toMatch(new RegExp(`^arn:aws:iam::${ACCOUNT}:role/[a-z-]+$`));
          } else {
            expect(action).not.toMatch(/^(iam|sts|organizations):/);
          }
        }
        if (s.Effect === 'Allow' && s.Resource.includes('*')) {
          expect(s.Resource).toEqual(['*']);
          expect(UNSCOPED_ACTIONS).toEqual(expect.arrayContaining(s.Action));
        }
      }
    }
  );

  it.each(ROLES.map((r) => [r.name, r]))(
    '%s keeps the session between 15 minutes and 2 hours',
    (_name, r) => {
      expect(r.maxSessionSeconds).toBeGreaterThanOrEqual(900);
      expect(r.maxSessionSeconds).toBeLessThanOrEqual(7200);
    }
  );

  it('gives no two roles the same subject', () => {
    const subjects = ROLES.flatMap((r) => r.subjects);
    expect(new Set(subjects).size).toBe(subjects.length);
  });

  it('has unique names, logical ids and statement ids', () => {
    expect(new Set(ROLES.map((r) => r.name)).size).toBe(ROLES.length);
    expect(new Set(ROLES.map((r) => r.logicalId)).size).toBe(ROLES.length);
    for (const r of ROLES) {
      const sids = statements(r).map((s) => s.Sid);
      expect(new Set(sids).size).toBe(sids.length);
    }
  });
});

describe('chronas-github-frontend-deploy', () => {
  const frontend = role('chronas-github-frontend-deploy');
  const bucket = 'arn:aws:s3:::chronas-frontend-new';
  const distribution = `arn:aws:cloudfront::${ACCOUNT}:distribution/E2ZHTJ5XV3DHIV`;

  it('is for the deploy workflow on main only', () => {
    expect(frontend.subjects).toEqual(['repo:Chronasorg/chronas-frontend:ref:refs/heads/main']);
  });

  it('may do what scripts/deploy.ts production does', () => {
    expect(allows(frontend, 's3:ListBucket', bucket)).toBe(true);
    for (const action of ['s3:PutObject', 's3:DeleteObject'])
      expect(allows(frontend, action, `${bucket}/assets/index-abc.js`)).toBe(true);
    expect(allows(frontend, 'cloudfront:ListDistributions', '*')).toBe(true);
    for (const action of ['cloudfront:GetDistribution', 'cloudfront:CreateInvalidation'])
      expect(allows(frontend, action, distribution)).toBe(true);
  });

  it("may not touch chronas-api's files in the bucket", () => {
    expect(denies(frontend, 's3:DeleteObject', `${bucket}/api/statistics.json`)).toBe(true);
    expect(denies(frontend, 's3:PutObject', `${bucket}/api/statistics.json`)).toBe(true);
  });

  it('may not reach other buckets, distributions or the bucket policy', () => {
    expect(allows(frontend, 's3:PutObject', 'arn:aws:s3:::chronas-lambda-web-artifacts/x')).toBe(
      false
    );
    expect(
      allows(
        frontend,
        'cloudfront:CreateInvalidation',
        `arn:aws:cloudfront::${ACCOUNT}:distribution/E1KTIK2H0W8J2Q`
      )
    ).toBe(false);
    expect(allows(frontend, 's3:PutBucketPolicy', bucket)).toBe(false);
    expect(allows(frontend, 'cloudfront:UpdateDistribution', distribution)).toBe(false);
  });
});

describe('chronas-github-api-deploy', () => {
  const api = role('chronas-github-api-deploy');
  const fn = `arn:aws:lambda:eu-west-1:${ACCOUNT}:web-function/chronas-api`;
  const distribution = `arn:aws:cloudfront::${ACCOUNT}:distribution/E1KTIK2H0W8J2Q`;

  it("is for the production environment's job, started from master only", () => {
    expect(api.subjects).toEqual(['repo:Chronasorg/chronas-api:environment:production']);
    expect(api.refs).toEqual(['refs/heads/master']);
  });

  it('may deploy a revision, move the endpoint and invalidate the API distribution', () => {
    expect(
      allows(
        api,
        's3:PutObject',
        'arn:aws:s3:::chronas-lambda-web-artifacts/web/chronas-api-abc.zip'
      )
    ).toBe(true);
    expect(allows(api, 'lambda:CreateWebFunctionRevision', fn)).toBe(true);
    expect(allows(api, 'lambda:GetWebFunctionRevision', `${fn}/revision/rev-ikdhz`)).toBe(true);
    expect(allows(api, 'lambda:UpdateWebFunctionEndpoint', `${fn}/endpoint/prod`)).toBe(true);
    expect(
      allows(api, 'iam:PassRole', `arn:aws:iam::${ACCOUNT}:role/chronas-api-web-function-role`)
    ).toBe(true);
    expect(allows(api, 'cloudfront:CreateInvalidation', distribution)).toBe(true);
  });

  it('may not change the distribution, read secrets or touch the frontend', () => {
    expect(allows(api, 'cloudfront:UpdateDistribution', distribution)).toBe(false);
    expect(
      allows(
        api,
        'secretsmanager:GetSecretValue',
        `arn:aws:secretsmanager:eu-west-1:${ACCOUNT}:secret:/chronas/secrets-YDUZQG`
      )
    ).toBe(false);
    expect(allows(api, 's3:PutObject', 'arn:aws:s3:::chronas-frontend-new/index.html')).toBe(false);
    expect(
      allows(api, 'iam:PassRole', `arn:aws:iam::${ACCOUNT}:role/OrganizationAccountAccessRole`)
    ).toBe(false);
  });
});

describe('chronas-github-api-edge', () => {
  const edge = role('chronas-github-api-edge');
  const distribution = `arn:aws:cloudfront::${ACCOUNT}:distribution/E1KTIK2H0W8J2Q`;

  it('is for a dispatch from master only', () => {
    expect(edge.subjects).toEqual(['repo:Chronasorg/chronas-api:ref:refs/heads/master']);
  });

  it('may change only the API distribution', () => {
    expect(allows(edge, 'cloudfront:UpdateDistribution', distribution)).toBe(true);
    expect(
      allows(
        edge,
        'cloudfront:UpdateDistribution',
        `arn:aws:cloudfront::${ACCOUNT}:distribution/E2ZHTJ5XV3DHIV`
      )
    ).toBe(false);
  });

  it('may not create or delete distributions, policies or log deliveries', () => {
    for (const action of [
      'cloudfront:CreateDistribution',
      'cloudfront:DeleteDistribution',
      'cloudfront:CreateCachePolicy',
      'cloudfront:CreateResponseHeadersPolicy',
      'logs:CreateDelivery',
      'logs:DeleteLogGroup',
      'lambda:UpdateWebFunctionEndpoint',
    ])
      expect(statements(edge).some((s) => s.Action.includes(action))).toBe(false);
  });
});

describe('roleProblems', () => {
  const r = ROLES[0];

  it('finds nothing for a role as in code, as IAM returns it', () => {
    expect(roleProblems(r, liveRole(r))).toEqual([]);
  });

  it('reports a missing role', () => {
    expect(roleProblems(r, { role: null })).toEqual([`role ${r.name} does not exist`]);
  });

  it('reports a trust policy that lets another subject in', () => {
    const trust = trustPolicy(r);
    trust.Statement[0].Condition.StringEquals[`${PROVIDER_HOST}:sub`] = [
      ...r.subjects,
      'repo:Chronasorg/chronas-frontend:pull_request',
    ];
    const live = liveRole(r);
    live.role.AssumeRolePolicyDocument = encodeURIComponent(JSON.stringify(trust));
    expect(roleProblems(r, live)).toEqual([`${r.name}: the trust policy differs from the code`]);
  });

  it('reports changed permissions, extra policies and a longer session', () => {
    const wider = permissionsPolicy(r);
    wider.Statement = [...wider.Statement, { Effect: 'Allow', Action: 's3:*', Resource: '*' }];
    const live = liveRole(r, {
      inlinePolicy: wider,
      attachedPolicyArns: ['arn:aws:iam::aws:policy/AdministratorAccess'],
    });
    live.role.MaxSessionDuration = 43200;
    expect(roleProblems(r, live)).toEqual([
      `${r.name}: max session 43200 s, code ${r.maxSessionSeconds} s`,
      `${r.name}: the permissions differ from the code`,
      `${r.name}: attached policies arn:aws:iam::aws:policy/AdministratorAccess`,
    ]);
  });

  it('reports a second inline policy', () => {
    expect(roleProblems(r, liveRole(r, { inlinePolicyNames: [POLICY_NAME, 'extra'] }))).toEqual([
      `${r.name}: inline policies [${POLICY_NAME}, extra], code [${POLICY_NAME}]`,
    ]);
  });
});

describe('normalizePolicy', () => {
  it('compares single values and lists alike, in any order', () => {
    expect(
      normalizePolicy({
        Version: '2012-10-17',
        Statement: { Effect: 'Allow', Action: 's3:PutObject', Resource: ['b', 'a'] },
      })
    ).toEqual(
      normalizePolicy({
        Version: '2012-10-17',
        Statement: [{ Effect: 'Allow', Action: ['s3:PutObject'], Resource: ['a', 'b'] }],
      })
    );
  });
});

describe('planLines', () => {
  it('names each role, its subjects and its permissions', () => {
    const text = planLines().join('\n');
    for (const r of ROLES) {
      expect(text).toContain(`Role ${r.name}`);
      for (const subject of r.subjects) expect(text).toContain(`trusts ${subject}`);
    }
    expect(text).toContain(
      'Deny  s3:PutObject, s3:DeleteObject on arn:aws:s3:::chronas-frontend-new/api/*'
    );
  });
});
