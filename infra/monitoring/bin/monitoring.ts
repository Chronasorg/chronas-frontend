/**
 * CDK app: the map-health canary stack (issue #96), in eu-west-1 of the
 * account the credentials belong to.
 *
 *   npx cdk deploy -c alertEmail=<address> -c expectedAccount=<account id>
 *
 * See README.md for the test flag and the other settings.
 */

import { App } from 'aws-cdk-lib';
import { readMonitoringConfig } from '../lib/config';
import { MonitoringStack } from '../lib/monitoring-stack';
import { buildCanary } from '../scripts/build-canary';

const app = new App();
const account = process.env['CDK_DEFAULT_ACCOUNT'];
const config = readMonitoringConfig((key) => app.node.tryGetContext(key), process.env, account);

new MonitoringStack(app, 'ChronasMapMonitoring', {
  env: { account, region: 'eu-west-1' },
  description:
    'Chronas map-health canary and alarms (chronas-frontend issue #96, infra/monitoring)',
  config,
  canaryAssetDir: buildCanary(),
  tags: { project: 'chronas', component: 'map-monitoring' },
});
