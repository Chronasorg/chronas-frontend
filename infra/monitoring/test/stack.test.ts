/**
 * The synthesized template: alarms, topic, bucket and the canary's role.
 */

import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { App } from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';
import { describe, it, expect } from 'vitest';
import { readMonitoringConfig } from '../lib/config';
import {
  ALARM_NAMES,
  CANARY_NAME,
  CANARY_RUNTIME_VERSION,
  MonitoringStack,
} from '../lib/monitoring-stack';
import { buildCanary } from '../scripts/build-canary';

const EMAIL = 'alerts@example.org';

/** An IAM policy statement as the template has it. */
interface Statement {
  Sid?: string;
  Action?: unknown;
  Resource?: unknown;
  Condition?: unknown;
}

function synth(context: Record<string, unknown> = {}, assetDir?: string): Template {
  const app = new App();
  const config = readMonitoringConfig(
    (key) => ({ alertEmail: EMAIL, ...context })[key],
    {},
    '123456789012'
  );
  let dir = assetDir;
  if (dir === undefined) {
    dir = mkdtempSync(join(tmpdir(), 'canary-'));
    writeFileSync(join(dir, 'index.mjs'), 'export const handler = async () => "ok";');
  }
  const stack = new MonitoringStack(app, 'Test', {
    env: { account: '123456789012', region: 'eu-west-1' },
    config,
    canaryAssetDir: dir,
  });
  return Template.fromStack(stack);
}

const template = synth();

function alarm(name: string): Record<string, unknown> {
  const alarms = template.findResources('AWS::CloudWatch::Alarm', {
    Properties: { AlarmName: name },
  });
  const [resource] = Object.values(alarms) as { Properties: Record<string, unknown> }[];
  if (!resource) throw new Error(`no alarm ${name}`);
  return resource.Properties;
}

describe('MonitoringStack', () => {
  it('has one canary on the pinned Playwright runtime, every 10 minutes, with the test flag off', () => {
    expect(CANARY_RUNTIME_VERSION).toBe('syn-nodejs-playwright-9.1');
    template.resourceCountIs('AWS::Synthetics::Canary', 1);
    template.hasResourceProperties('AWS::Synthetics::Canary', {
      Name: CANARY_NAME,
      RuntimeVersion: CANARY_RUNTIME_VERSION,
      Schedule: { Expression: 'rate(10 minutes)' },
      StartCanaryAfterCreation: true,
      Code: Match.objectLike({ Handler: 'index.handler' }),
      RunConfig: Match.objectLike({
        MemoryInMB: 2048,
        EnvironmentVariables: {
          CHRONAS_SITE_URL: 'https://chronas.org',
          CHRONAS_API_BASE_URL: 'https://api.chronas.org/v1',
          CHRONAS_CANARY_BLOCK: '',
        },
      }),
      SuccessRetentionPeriod: 14,
      FailureRetentionPeriod: 14,
    });
  });

  it('passes the test flag to the canary', () => {
    synth({ block: 'openfreemap,api' }).hasResourceProperties('AWS::Synthetics::Canary', {
      RunConfig: Match.objectLike({
        EnvironmentVariables: Match.objectLike({ CHRONAS_CANARY_BLOCK: 'openfreemap,api' }),
      }),
    });
  });

  it('subscribes the alert address to a new topic that only takes TLS', () => {
    template.resourceCountIs('AWS::SNS::Topic', 1);
    template.hasResourceProperties('AWS::SNS::Subscription', {
      Protocol: 'email',
      Endpoint: EMAIL,
    });
    template.hasResourceProperties('AWS::SNS::TopicPolicy', {
      PolicyDocument: {
        Statement: Match.arrayWith([
          Match.objectLike({
            Effect: 'Deny',
            Condition: { Bool: { 'aws:SecureTransport': 'false' } },
          }),
        ]),
      },
    });
  });

  it('lets only its own alarms publish to the topic (the TLS policy replaces the default one)', () => {
    const alarmArns = Object.values(ALARM_NAMES).map((name) => ({
      'Fn::Join': [
        '',
        ['arn:', { Ref: 'AWS::Partition' }, `:cloudwatch:eu-west-1:123456789012:alarm:${name}`],
      ],
    }));
    template.hasResourceProperties('AWS::SNS::TopicPolicy', {
      PolicyDocument: {
        Statement: Match.arrayWith([
          Match.objectLike({
            Sid: 'AllowOwnAlarmsToPublish',
            Effect: 'Allow',
            Principal: { Service: 'cloudwatch.amazonaws.com' },
            Action: 'sns:Publish',
            Resource: { Ref: Match.stringLikeRegexp('^AlertTopic') },
            Condition: {
              ArnLike: { 'aws:SourceArn': alarmArns },
              StringEquals: { 'aws:SourceAccount': '123456789012' },
            },
          }),
        ]),
      },
    });
  });

  it('has the three alarms of issue #96, each with an alarm and an OK action', () => {
    template.resourceCountIs('AWS::CloudWatch::Alarm', 3);
    const topicRef = { Ref: Match.stringLikeRegexp('^AlertTopic') };
    for (const name of Object.values(ALARM_NAMES)) {
      template.hasResourceProperties('AWS::CloudWatch::Alarm', {
        AlarmName: name,
        Namespace: 'Chronas/Synthetics',
        Period: 600,
        AlarmActions: [topicRef],
        OKActions: [topicRef],
      });
    }
  });

  it('map broken: AppFailure >= 1 in 2 of 3 runs, missing data breaching', () => {
    expect(alarm(ALARM_NAMES.mapBroken)).toMatchObject({
      MetricName: 'AppFailure',
      Statistic: 'Maximum',
      Threshold: 1,
      ComparisonOperator: 'GreaterThanOrEqualToThreshold',
      EvaluationPeriods: 3,
      DatapointsToAlarm: 2,
      TreatMissingData: 'breaching',
    });
  });

  it('slow load: TimeToMapReady p90 > 25 s in 3 of 3 runs; the threshold can be lowered', () => {
    expect(alarm(ALARM_NAMES.slowLoad)).toMatchObject({
      MetricName: 'TimeToMapReady',
      ExtendedStatistic: 'p90',
      Threshold: 25_000,
      ComparisonOperator: 'GreaterThanThreshold',
      EvaluationPeriods: 3,
      DatapointsToAlarm: 3,
      TreatMissingData: 'notBreaching',
    });
    synth({ slowLoadThresholdMs: '500' }).hasResourceProperties('AWS::CloudWatch::Alarm', {
      AlarmName: ALARM_NAMES.slowLoad,
      Threshold: 500,
    });
  });

  it('basemap provider down: BasemapProviderFailure >= 1 in 3 of 3 runs', () => {
    expect(alarm(ALARM_NAMES.providerDown)).toMatchObject({
      MetricName: 'BasemapProviderFailure',
      Statistic: 'Maximum',
      Threshold: 1,
      ComparisonOperator: 'GreaterThanOrEqualToThreshold',
      EvaluationPeriods: 3,
      DatapointsToAlarm: 3,
      TreatMissingData: 'notBreaching',
    });
  });

  it('keeps artifacts private, encrypted, TLS-only and for 14 days', () => {
    template.hasResourceProperties('AWS::S3::Bucket', {
      PublicAccessBlockConfiguration: {
        BlockPublicAcls: true,
        BlockPublicPolicy: true,
        IgnorePublicAcls: true,
        RestrictPublicBuckets: true,
      },
      BucketEncryption: {
        ServerSideEncryptionConfiguration: [
          { ServerSideEncryptionByDefault: { SSEAlgorithm: 'AES256' } },
        ],
      },
      LifecycleConfiguration: {
        Rules: [Match.objectLike({ ExpirationInDays: 14, Status: 'Enabled' })],
      },
    });
    template.hasResourceProperties('AWS::S3::BucketPolicy', {
      PolicyDocument: {
        Statement: Match.arrayWith([
          Match.objectLike({
            Effect: 'Deny',
            Condition: { Bool: { 'aws:SecureTransport': 'false' } },
          }),
        ]),
      },
    });
  });

  it('gives the canary its own least-privilege role', () => {
    const canary = Object.values(template.findResources('AWS::Synthetics::Canary'))[0] as {
      Properties: { ExecutionRoleArn: { 'Fn::GetAtt': string[] } };
    };
    const roleId = canary.Properties.ExecutionRoleArn['Fn::GetAtt'][0] ?? '';
    expect(roleId).toMatch(/^CanaryRole/);
    const role = template.findResources('AWS::IAM::Role')[roleId] as {
      Properties: {
        ManagedPolicyArns?: unknown;
        Policies: { PolicyDocument: { Statement: Statement[] } }[];
      };
    };
    expect(role.Properties.ManagedPolicyArns).toBeUndefined();
    const statements = role.Properties.Policies.flatMap(
      (policy) => policy.PolicyDocument.Statement
    );
    const statement = (sid: string) => statements.find((s) => s.Sid === sid) ?? {};
    expect(statements.map((s) => s.Sid).sort()).toEqual(
      ['FindArtifactsBucket', 'ListBuckets', 'PutMetrics', 'WriteArtifacts', 'WriteOwnLogs'].sort()
    );
    expect(JSON.stringify(statement('WriteArtifacts').Resource)).toContain('/canary/*');
    expect(JSON.stringify(statement('WriteOwnLogs').Resource)).toContain(
      'log-group:/aws/lambda/cwsyn-chronas-map-health-*'
    );
    expect(statement('PutMetrics').Condition).toEqual({
      StringEquals: { 'cloudwatch:namespace': ['CloudWatchSynthetics', 'Chronas/Synthetics'] },
    });
  });

  it('lets the canary put metrics only into its two namespaces', () => {
    const roles = template.findResources('AWS::IAM::Role');
    const policies = template.findResources('AWS::IAM::Policy');
    const statements = [
      ...Object.values(policies).flatMap(
        (policy) =>
          (policy as { Properties: { PolicyDocument: { Statement: Statement[] } } }).Properties
            .PolicyDocument.Statement
      ),
      ...Object.values(roles).flatMap((role) =>
        (
          (role as { Properties: { Policies?: { PolicyDocument: { Statement: Statement[] } }[] } })
            .Properties.Policies ?? []
        ).flatMap((policy) => policy.PolicyDocument.Statement)
      ),
    ];
    const putMetric = statements.filter((s) => {
      const actions = ([] as unknown[]).concat(s.Action);
      return actions.includes('cloudwatch:PutMetricData');
    });
    expect(putMetric.length).toBeGreaterThan(0);
    for (const statement of putMetric) {
      expect(statement.Condition).toBeDefined();
      expect(JSON.stringify(statement.Condition)).toMatch(/cloudwatch:namespace/);
    }
    expect(JSON.stringify(putMetric)).toContain('Chronas/Synthetics');
    // No wildcard actions anywhere in the stack's own policies.
    for (const statement of statements) {
      for (const action of ([] as unknown[]).concat(statement.Action)) {
        expect(String(action)).not.toBe('*');
        expect(String(action)).not.toMatch(/^[a-z0-9]+:\*$/);
      }
    }
  });

  it('accepts the real canary bundle', () => {
    expect(() =>
      synth({}, buildCanary(mkdtempSync(join(tmpdir(), 'canary-bundle-'))))
    ).not.toThrow();
  });
});
