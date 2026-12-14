# infra/monitoring: map-health canary for chronas.org

Issue [#96](https://github.com/Chronasorg/chronas-frontend/issues/96). A
standalone CDK app with its own dependencies (not part of the frontend
bundle, not in `chronas-cdk`). Alarms and what to do: [docs/runbooks/monitoring.md](../../docs/runbooks/monitoring.md).

Stack `ChronasMapMonitoring` in **eu-west-1** of the account the credentials
belong to:

- Synthetics canary `chronas-map-health` (runtime
  `syn-nodejs-playwright-6.0`, the newest CDK has a constant for), every 10
  minutes, steps `api`, `basemap-provider` and `map`. It publishes
  `AppFailure`, `BasemapProviderFailure`, `TimeToMapReady` and `MapCheckMode`
  (dimension `Mode`: `data-map-state`, `fallback` or `none`) to
  `Chronas/Synthetics`.
- Alarms `chronas-map-broken`, `chronas-map-slow-load`,
  `chronas-basemap-provider-down`, each with an alarm and an OK action to
  the SNS topic `chronas-map-monitoring-alerts` (email subscription).
- Artifacts bucket (screenshots, HAR, logs): no public access, S3-managed
  encryption, TLS only, objects deleted after 14 days; removed with the stack.
- Canary role: `s3:PutObject` under `canary/` in that bucket, its own log
  group `/aws/lambda/cwsyn-chronas-map-health-*`, and `cloudwatch:PutMetricData`
  limited to the namespaces `CloudWatchSynthetics` and `Chronas/Synthetics`.

The canary bundles `tests/monitoring/mapHealth.ts` (`checkMapHealth`), the
same check `tests/e2e/deployment.spec.ts` runs after a deploy, with esbuild
(`scripts/build-canary.ts`, run by every synth) into `build/canary/index.mjs`.

## Commands

First `npm ci` at the repo root (the shared check and its types live there),
then here:

```bash
npm ci
npm run check            # typecheck + unit tests
npm run canary:local     # the canary's steps on this machine, metrics printed, no AWS
npx cdk synth -c alertEmail=<address>
npx cdk deploy -c alertEmail=<address> -c expectedAccount=<account id>
npx cdk destroy -c alertEmail=<address>
```

`canary:local` needs `npx playwright install chromium` at the repo root.
`CHRONAS_SITE_URL=http://localhost:5173` points it at the dev server, and
`CHRONAS_CANARY_BLOCK=openfreemap` sets the test flag.

## Settings (CDK context)

| Context | Default | |
|---|---|---|
| `alertEmail` (or env `ALERT_EMAIL`) | none: synth fails without it | Gets the alarm and OK emails. Not stored in the repo, which is public. Confirm the SNS subscription email after the first deploy. |
| `expectedAccount` | none | Synth refuses other accounts. |
| `block` | empty | Test flag `CHRONAS_CANARY_BLOCK`: `openfreemap`, `eox`, `api`, comma-separated. Blocks those hosts in the browser and the steps. |
| `slowLoadThresholdMs` | `10000` | Threshold of the slow-load alarm. |

Every `cdk deploy` sets all of them, so a deploy without `-c block=…` turns the
test flag off again.

## Cost

About 11 USD a month in eu-west-1: 4,320 runs at 0.0012 USD (5.18), the
canary's Lambda (2 GB, about 30 s a run: about 3.60), 4 custom metrics plus the
`Mode` dimension (about 1.50), 3 alarms (0.30), logs and S3 (cents).
