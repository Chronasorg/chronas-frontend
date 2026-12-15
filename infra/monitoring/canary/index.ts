/**
 * The Synthetics canary handler (runtime syn-nodejs-playwright, handler
 * `index.handler`). The steps live in checks.ts; this file only connects them
 * to the Synthetics runtime and CloudWatch.
 */

import { CloudWatchClient, PutMetricDataCommand } from '@aws-sdk/client-cloudwatch';
import { synthetics } from '@aws/synthetics-playwright';
import { METRIC_NAMESPACE } from './contract';
import { readCanaryConfig, runCanary } from './checks';

const cloudwatch = new CloudWatchClient({});

export const handler = async (): Promise<string> => {
  // An unknown test-flag value throws here: no metrics, so "map broken" alarms.
  const config = readCanaryConfig(process.env);
  try {
    const browser = await synthetics.launch();
    // The map check reads the app's English messages (readDom in mapHealth.ts),
    // and the app takes its language from the browser
    const context = await browser.newContext({ locale: 'en-US' });
    const page = await synthetics.getPage(context);
    const result = await runCanary({
      config,
      page,
      fetch: (url, init) => fetch(url, init),
      step: (name, run) => synthetics.executeStep(name, run),
      publish: async (data) => {
        await cloudwatch.send(
          new PutMetricDataCommand({ Namespace: METRIC_NAMESPACE, MetricData: data })
        );
      },
      log: (line) => {
        console.log(line);
      },
    });
    if (result.failedSteps.length > 0) {
      throw new Error(`failed steps: ${result.failedSteps.join(', ')}`);
    }
    return 'ok';
  } finally {
    await synthetics.close();
  }
};
