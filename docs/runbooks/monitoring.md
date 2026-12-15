# Runbook: chronas.org monitoring alarms

What each alarm means and what to do first. Issue
[#96](https://github.com/Chronasorg/chronas-frontend/issues/96) (the canary) and
[#48](https://github.com/Chronasorg/chronas-frontend/issues/48) (the plan).

## Where things are

| What | Where |
|---|---|
| Canary `chronas-map-health`, its 3 alarms, SNS topic `chronas-map-monitoring-alerts`, artifacts bucket | Stack `ChronasMapMonitoring`, **eu-west-1**, in the account it was deployed to (see `infra/monitoring/README.md`). Not the Chronas production account. |
| Canary code | `infra/monitoring/canary/` (steps), `tests/monitoring/mapHealth.ts` (the map check it shares with `tests/e2e/deployment.spec.ts`) |
| Metrics | Namespace `Chronas/Synthetics`: `AppFailure`, `BasemapProviderFailure`, `TimeToMapReady`, `MapCheckMode` (dimension `Mode`) |
| Backend and edge alarms | Chronas production account (eu-west-1 and us-east-1), one SNS email topic per region |

## Reading a canary run

1. CloudWatch → Application Signals → Synthetics Canaries → `chronas-map-health`
   (eu-west-1) → the failed run.
2. **Steps**: which of `api`, `basemap-provider` and `map` failed. A failed step
   has a screenshot; every run has a HAR file and its log.
3. **Logs**: the lines that start with `[api]`, `[basemap-provider]`,
   `[map-health]` and `[canary]`. `[map-health] HARD …` lines are failures
   of ours, `[map-health] PROVIDER …` lines are provider warnings.
   `[canary] map check mode:` says whether the map step used `data-map-state`
   or the fallback for builds without it.
4. Reproduce from a laptop, without AWS (needs `npm ci` and
   `npx playwright install chromium` at the repo root, and `npm ci` in
   `infra/monitoring`):
   ```bash
   cd infra/monitoring && npm run canary:local
   ```

What the steps check:

| Step | Checks | Sets |
|---|---|---|
| `api` | `GET https://api.chronas.org/v1/health`, `/v1/metadata`, `/v1/areas/1000`, `/v1/markers?year=1000`: 200, and JSON of the right shape (`/health` answers `Health OK`) | `AppFailure` |
| `basemap-provider` | OpenFreeMap's `positron` stylesheet, its TileJSON and tile 0/0/0; one EOX tile. Each must answer 200 within 10 s | `BasemapProviderFailure` |
| `map` | `checkMapHealth` on `https://chronas.org/?year=1000` (see below) | hard failures: `AppFailure`; provider warnings: `BasemapProviderFailure`; time to ready: `TimeToMapReady` |

`checkMapHealth` waits for `data-map-state="ready"` on the map container: the
style is parsed and the province layer has drawn features. It doesn't wait for
basemap tiles. A build without the attribute is checked by the fallback: the
container is there, "Loading map..." is gone, no error overlay, and
`/v1/areas/<year>` and `/v1/metadata` answered 200 with JSON. Hard failures: a
status >= 400 or a failed request on chronas.org or the API, a chronas.org
file answered with `text/html` (index.html instead of the file), a console
error matching `AJAXError|Failed to load|WebGL` from chronas.org or the API,
`data-map-state="error"`, the error overlay, or no ready map within 60 s.
Errors and slowness of `tiles.openfreemap.org` and `tiles.maps.eox.at` are
provider warnings.

## Map broken

`chronas-map-broken`, **high**. `AppFailure` >= 1 in 2 of the last 3 runs
(10-minute periods). Missing data counts as breaching, so it also fires when
the canary stops running or stops sending metrics, about 45 minutes after the
last run.

Means: the map doesn't work for visitors, because of us (the API, chronas.org,
or the app), or we can't see it any more.

1. Open https://chronas.org/?year=1000 in a private window. Does the map show
   provinces?
2. Read the last failed run (above): which step, which `HARD` lines.
3. `api` failed, or `HARD` lines name the API
   (`d24mkpax7rmotx.cloudfront.net` or `api.chronas.org`): the API or its
   CloudFront distribution `E1KTIK2H0W8J2Q`. Look at the backend alarms below
   and the API's logs (chronas-api).
4. `HARD` lines name chronas.org files (403, or `text/html` for a script,
   style or font): the last frontend deploy. Check the `deploy-prod.yml` run
   and `npm run test:deploy`; if the deploy broke it, revert the commit on
   `main` (the workflow redeploys).
5. `data-map-state="error"` or a timeout with no `HARD` network line: an app
   bug. Reproduce with `npm run canary:local` and in the browser console.
6. **No failed runs, but the alarm is on (missing data):** the canary is
   stopped or broken. Synthetics → `chronas-map-health`: state `RUNNING`? Its
   last runs? A run that fails before the steps (browser launch, an unknown
   `CHRONAS_CANARY_BLOCK` value) sends no metrics. Start it again or redeploy
   the stack. Right after the first deploy the alarm is on for about 20
   minutes, until 2 runs have sent metrics; that is expected.
7. Check the test flag is off: the canary's environment variable
   `CHRONAS_CANARY_BLOCK` must be empty (`cdk deploy` without `-c block=…`).

Recovers (OK email) after 2 good runs in 3.

## Slow load

`chronas-map-slow-load`, **low**. `TimeToMapReady` p90 > 25 s in 3 of 3 runs.
Runs where the map never got ready send no `TimeToMapReady` and count as
good here (those fire "map broken").

Means: our part of the page (HTML, scripts, the API data, the province layer)
takes long. Basemap tiles are not in this number.

What the number is: in mode `data-map-state`, the time until the provinces are
drawn. The canary's browser runs in a Lambda without a GPU, so drawing the
province layer takes most of that time: the network is done after about
2.5 s, the provinces are drawn after 7–18 s (p90 about 15–16 s, measured
2026-12-14/15). On a laptop the same page is ready in about 2 s. So 15 s is
normal here and doesn't mean visitors wait 15 s; look for a step change. The
first threshold, 10 s, came from the fallback mode, which stops the clock when
"Loading map..." is gone (about 4 s). Once chronas.org had `data-map-state`,
it fired and cleared all night of 2026-12-14 with the map healthy.

1. In the run's HAR file: the slow requests. Usually the API
   (`/v1/metadata` is the big one) or a cold API start (#48 measured a ~5 s
   tail).
2. Compare with the `api` step's `[api] … in N ms` log lines.
3. A frontend deploy that made the bundle bigger shows in the HAR as slow
   `/assets/*.js`.

## Basemap provider down

`chronas-basemap-provider-down`, **low**. `BasemapProviderFailure` >= 1 in 3
of 3 runs: OpenFreeMap or EOX failed or was slower than 10 s, in the
`basemap-provider` step or as warnings in the map step.

Means: the basemap under our provinces is missing or slow (OpenFreeMap: the
`topographic` relief, sprites and the `light` basemap; EOX: `satellite`). Our
provinces, markers and labels still work, unless "map broken" fires too.
OpenFreeMap has no SLA (ADR 0001).

1. Confirm from a laptop:
   ```bash
   curl -sS -o /dev/null -w '%{http_code} %{time_total}s\n' https://tiles.openfreemap.org/styles/positron
   curl -sS -o /dev/null -w '%{http_code} %{time_total}s\n' https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/0/0/0.jpg
   ```
   Check https://github.com/hyperknot/openfreemap/issues for an outage.
2. Short outage: nothing to do; the OK email follows.
3. Long OpenFreeMap outage: switch the default basemap away from it, e.g. to
   `satellite` (EOX) or `none` (only our layers): `BASEMAP_STYLES` and the
   default `basemap` in `src/stores/mapStore.ts`, then deploy. `topographic`
   (`public/styles/liberty.json`) is ours, but its tiles and sprites still come
   from OpenFreeMap.
4. Long EOX outage: only the `satellite` basemap is affected.

## Existing backend and edge alarms (production account)

These alarms are in the Chronas production account and email
through its SNS topics (one per region). They have no OK actions yet (#96,
"Small gaps").

| Alarm group | Means | First steps |
|---|---|---|
| DynamoDB throttles | Reads or writes over the table's capacity | CloudWatch → DynamoDB → the table's `ThrottledRequests` and consumed capacity. A sudden traffic spike (crawler?) or a new query pattern. Raise capacity or switch to on-demand. |
| DynamoDB RCU spike | Unusually many reads | Same as above; look for a scan in chronas-api's logs and for a single client in the API's CloudFront logs. |
| API 5xx | The API answers with server errors | chronas-api logs for the error; "map broken" usually fires too. Roll back the last API deploy if it started then. |
| API throttles | Lambda or API throttling | Concurrency of the API function; traffic spike? |
| API capacity / memory | The API runs out of memory or capacity | The API's memory metric and logs (`Runtime exited`, `out of memory`); raise memory or fix the leak. |
| CloudFront `5xxErrorRate`, API distribution `E1KTIK2H0W8J2Q` (us-east-1) | The edge in front of the API returns 5xx | Usually the origin (the API) failing: see "API 5xx". Origin timeouts show as 504. |

Not covered yet: the frontend distribution `E2ZHTJ5XV3DHIV` has no 5xx alarm,
and there is no API latency (p99) alarm; see #96 "Small gaps in the existing
alarms".

## Testing the alarms

The canary has a test flag, the environment variable `CHRONAS_CANARY_BLOCK`
(off by default). `openfreemap`, `eox` or `api` (comma-separated) blocks
those hosts in the browser and in the api and basemap-provider steps. Set it
with the CDK context, and remove it the same way:

```bash
cd infra/monitoring
npx cdk deploy -c alertEmail=<address> -c block=openfreemap   # provider down, not map broken, after 3 runs
npx cdk deploy -c alertEmail=<address> -c block=api           # map broken after 2 runs
npx cdk deploy -c alertEmail=<address> -c slowLoadThresholdMs=500   # slow load after 3 runs
npx cdk deploy -c alertEmail=<address>                        # back to normal
```

A stopped canary (`aws synthetics stop-canary --name chronas-map-health`)
raises "map broken" too, but late: CloudWatch keeps using the last real
datapoints while they are in its evaluation range, so it took 40 minutes
after the stop (45 after the last run) when tested on 2026-12-14.
`start-canary` recovers it, but expect it to flap once: OK after the first
run, ALARM again a few minutes later (1 datapoint, 2 empty periods), and OK
for good after the second run (on 2026-12-14: OK 16:54, ALARM 16:58, OK
17:04, one email each). The same happens right after the first deploy.

Measured on 2026-12-14: provider down after 3 blocked runs, map broken after
2 runs with the API blocked, slow load at once when the threshold drops
below the recent values (it also counts the datapoints before the change).
