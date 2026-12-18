/**
 * The map-health canary of issue #96 and its alarms.
 *
 * - SNS topic with an email subscription (alarm and OK notifications).
 * - S3 bucket for the canary's artifacts (screenshots, HAR, logs): no public
 *   access, S3-managed encryption, TLS only, deleted after 14 days.
 * - One Synthetics canary (Playwright runtime) every 10 minutes against
 *   chronas.org; it publishes AppFailure, BasemapProviderFailure,
 *   TimeToMapReady and MapCheckMode to Chronas/Synthetics.
 * - Three alarms: map broken, slow load, basemap provider down.
 *
 * Runbook: docs/runbooks/monitoring.md.
 */

import { ArnFormat, Duration, RemovalPolicy, Size, Stack, type StackProps } from 'aws-cdk-lib';
import * as cloudwatch from 'aws-cdk-lib/aws-cloudwatch';
import * as cloudwatchActions from 'aws-cdk-lib/aws-cloudwatch-actions';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as sns from 'aws-cdk-lib/aws-sns';
import * as subscriptions from 'aws-cdk-lib/aws-sns-subscriptions';
import * as synthetics from 'aws-cdk-lib/aws-synthetics';
import type { Construct } from 'constructs';
import {
  DEFAULT_API_BASE_URL,
  DEFAULT_SITE_URL,
  ENV_NAMES,
  METRIC_NAMES,
  METRIC_NAMESPACE,
} from '../canary/contract';
import type { MonitoringConfig } from './config';

export const CANARY_NAME = 'chronas-map-health';
export const ALARM_NAMES = {
  mapBroken: 'chronas-map-broken',
  slowLoad: 'chronas-map-slow-load',
  providerDown: 'chronas-basemap-provider-down',
} as const;
/**
 * The newest Synthetics Playwright runtime (`aws synthetics
 * describe-runtime-versions`). CDK's constants stop at 6.0, which went out of
 * date and raised an account alert, so the version is named here. Raise it
 * when AWS releases a newer one.
 */
export const CANARY_RUNTIME_VERSION = 'syn-nodejs-playwright-9.1';
/** One data point per run. */
export const RUN_INTERVAL = Duration.minutes(10);
export const ARTIFACT_RETENTION_DAYS = 14;
const RUNBOOK =
  'https://github.com/Chronasorg/chronas-frontend/blob/main/docs/runbooks/monitoring.md';

export interface MonitoringStackProps extends StackProps {
  config: MonitoringConfig;
  /** Directory with the bundled canary (index.mjs, synthetics.json). */
  canaryAssetDir: string;
}

export class MonitoringStack extends Stack {
  readonly topic: sns.Topic;
  readonly canary: synthetics.Canary;

  constructor(scope: Construct, id: string, props: MonitoringStackProps) {
    super(scope, id, props);
    const { config } = props;

    this.topic = new sns.Topic(this, 'AlertTopic', {
      topicName: 'chronas-map-monitoring-alerts',
      displayName: 'Chronas map monitoring',
      enforceSSL: true,
    });
    // With a topic policy (enforceSSL creates one) the account's default
    // policy is gone, and CloudWatch needs its own Allow, or every alarm
    // action fails with "CloudWatch Alarms is not authorized to perform:
    // SNS:Publish". Only this stack's alarms may publish.
    this.topic.addToResourcePolicy(
      new iam.PolicyStatement({
        sid: 'AllowOwnAlarmsToPublish',
        principals: [new iam.ServicePrincipal('cloudwatch.amazonaws.com')],
        actions: ['sns:Publish'],
        resources: [this.topic.topicArn],
        conditions: {
          ArnLike: {
            'aws:SourceArn': Object.values(ALARM_NAMES).map((name) =>
              this.formatArn({
                service: 'cloudwatch',
                resource: 'alarm',
                resourceName: name,
                arnFormat: ArnFormat.COLON_RESOURCE_NAME,
              })
            ),
          },
          StringEquals: { 'aws:SourceAccount': this.account },
        },
      })
    );
    this.topic.addSubscription(new subscriptions.EmailSubscription(config.alertEmail));

    const artifacts = new s3.Bucket(this, 'CanaryArtifacts', {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      encryption: s3.BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      objectOwnership: s3.ObjectOwnership.BUCKET_OWNER_ENFORCED,
      lifecycleRules: [
        {
          id: 'expire-canary-artifacts',
          expiration: Duration.days(ARTIFACT_RETENTION_DAYS),
          abortIncompleteMultipartUploadAfter: Duration.days(1),
        },
      ],
      // Only canary artifacts, all of them disposable: `cdk destroy` removes the bucket.
      removalPolicy: RemovalPolicy.DESTROY,
      autoDeleteObjects: true,
    });

    // Least privilege: what Synthetics needs for this canary's artifacts and
    // logs, plus PutMetricData into its own namespace and ours.
    const role = new iam.Role(this, 'CanaryRole', {
      assumedBy: new iam.ServicePrincipal('lambda.amazonaws.com'),
      description: `Runs the ${CANARY_NAME} Synthetics canary`,
      inlinePolicies: {
        canary: new iam.PolicyDocument({
          statements: [
            new iam.PolicyStatement({
              sid: 'WriteArtifacts',
              actions: ['s3:PutObject'],
              resources: [artifacts.arnForObjects('canary/*')],
            }),
            new iam.PolicyStatement({
              sid: 'FindArtifactsBucket',
              actions: ['s3:GetBucketLocation'],
              resources: [artifacts.bucketArn],
            }),
            // Synthetics lists the buckets before it writes artifacts; this
            // action has no resource-level scope.
            new iam.PolicyStatement({
              sid: 'ListBuckets',
              actions: ['s3:ListAllMyBuckets'],
              resources: ['*'],
            }),
            new iam.PolicyStatement({
              sid: 'WriteOwnLogs',
              actions: ['logs:CreateLogGroup', 'logs:CreateLogStream', 'logs:PutLogEvents'],
              resources: [
                this.formatArn({
                  service: 'logs',
                  resource: 'log-group',
                  resourceName: `/aws/lambda/cwsyn-${CANARY_NAME}-*`,
                  arnFormat: ArnFormat.COLON_RESOURCE_NAME,
                }),
              ],
            }),
            new iam.PolicyStatement({
              sid: 'PutMetrics',
              actions: ['cloudwatch:PutMetricData'],
              // PutMetricData has no resource-level scope; the namespace condition is the limit.
              resources: ['*'],
              conditions: {
                StringEquals: {
                  'cloudwatch:namespace': ['CloudWatchSynthetics', METRIC_NAMESPACE],
                },
              },
            }),
          ],
        }),
      },
    });

    this.canary = new synthetics.Canary(this, 'MapHealthCanary', {
      canaryName: CANARY_NAME,
      role,
      runtime: new synthetics.Runtime(CANARY_RUNTIME_VERSION, synthetics.RuntimeFamily.NODEJS),
      test: synthetics.Test.custom({
        code: synthetics.Code.fromAsset(props.canaryAssetDir),
        handler: 'index.handler',
      }),
      schedule: synthetics.Schedule.rate(RUN_INTERVAL),
      startAfterCreation: true,
      timeout: Duration.minutes(5),
      memory: Size.mebibytes(2048),
      environmentVariables: {
        [ENV_NAMES.siteUrl]: DEFAULT_SITE_URL,
        [ENV_NAMES.apiBaseUrl]: DEFAULT_API_BASE_URL,
        // Test flag for the acceptance checks; empty blocks nothing.
        [ENV_NAMES.block]: config.block.join(','),
      },
      artifactsBucketLocation: { bucket: artifacts, prefix: 'canary' },
      artifactS3EncryptionMode: synthetics.ArtifactsEncryptionMode.S3_MANAGED,
      successRetentionPeriod: Duration.days(ARTIFACT_RETENTION_DAYS),
      failureRetentionPeriod: Duration.days(ARTIFACT_RETENTION_DAYS),
      provisionedResourceCleanup: true,
    });

    const metric = (metricName: string, statistic: string) =>
      new cloudwatch.Metric({
        namespace: METRIC_NAMESPACE,
        metricName,
        statistic,
        period: RUN_INTERVAL,
      });
    const notify = (alarm: cloudwatch.Alarm) => {
      const action = new cloudwatchActions.SnsAction(this.topic);
      alarm.addAlarmAction(action);
      alarm.addOkAction(action);
      return alarm;
    };

    notify(
      new cloudwatch.Alarm(this, 'MapBrokenAlarm', {
        alarmName: ALARM_NAMES.mapBroken,
        alarmDescription:
          'HIGH: chronas.org map broken. AppFailure >= 1 in 2 of the last 3 canary runs (our API, our origin ' +
          'or the map itself), or the canary stopped sending data (missing data counts as breaching). ' +
          `Runbook: ${RUNBOOK}#map-broken`,
        metric: metric(METRIC_NAMES.appFailure, 'Maximum'),
        threshold: 1,
        comparisonOperator: cloudwatch.ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
        evaluationPeriods: 3,
        datapointsToAlarm: 2,
        treatMissingData: cloudwatch.TreatMissingData.BREACHING,
      })
    );

    notify(
      new cloudwatch.Alarm(this, 'SlowLoadAlarm', {
        alarmName: ALARM_NAMES.slowLoad,
        alarmDescription:
          `LOW: chronas.org map slow. TimeToMapReady p90 > ${String(config.slowLoadThresholdMs)} ms in 3 of 3 canary runs. ` +
          `Runbook: ${RUNBOOK}#slow-load`,
        metric: metric(METRIC_NAMES.timeToMapReady, 'p90'),
        threshold: config.slowLoadThresholdMs,
        comparisonOperator: cloudwatch.ComparisonOperator.GREATER_THAN_THRESHOLD,
        evaluationPeriods: 3,
        datapointsToAlarm: 3,
        treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
      })
    );

    notify(
      new cloudwatch.Alarm(this, 'BasemapProviderDownAlarm', {
        alarmName: ALARM_NAMES.providerDown,
        alarmDescription:
          'LOW: basemap provider down or slow (OpenFreeMap or EOX). BasemapProviderFailure >= 1 in 3 of 3 canary runs. ' +
          `Our own map still works unless "${ALARM_NAMES.mapBroken}" fires too. Runbook: ${RUNBOOK}#basemap-provider-down`,
        metric: metric(METRIC_NAMES.basemapProviderFailure, 'Maximum'),
        threshold: 1,
        comparisonOperator: cloudwatch.ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
        evaluationPeriods: 3,
        datapointsToAlarm: 3,
        treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
      })
    );
  }
}
