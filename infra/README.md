# infra: chronas.org edge and DNS

Scripts for the parts of chronas.org that live outside the S3 bucket. Each is a
dry run unless called with `--apply --confirm "<phrase>"`, uses the
`chronas-prod` profile (`CHRONAS_AWS_PROFILE` overrides it; `AWS_PROFILE` is
ignored on purpose), refuses any account but `937826731833`, and saves the
state it changes to `infra/backups/` (gitignored) first. Never use CDK for
these (`chronas-cdk` is retired).

## Security headers: `edge/`

CloudFront `E2ZHTJ5XV3DHIV` (chronas.org, `*.chronas.org`) sends these headers
through a response headers policy on the default behavior. Added 2026-11
after the pentest (C2, C6); `Cross-Origin-Opener-Policy` 2026-12 after the
retest.

| Header                                        | Value                                                          |
| --------------------------------------------- | -------------------------------------------------------------- |
| `Strict-Transport-Security`                   | `max-age=31536000; includeSubDomains` (no `preload`)           |
| `Content-Security-Policy` (or `-Report-Only`) | from `CSP_DIRECTIVES` in `edge/security-headers-config.mjs`    |
| `X-Frame-Options`                             | `DENY` (and `frame-ancestors 'none'` in the CSP)               |
| `X-Content-Type-Options`                      | `nosniff`                                                      |
| `Referrer-Policy`                             | `strict-origin-when-cross-origin`                              |
| `Permissions-Policy`                          | `camera=(), microphone=(), geolocation=(), payment=(), usb=()` |
| `Cross-Origin-Opener-Policy`                  | `same-origin`                                                  |

`Cross-Origin-Opener-Policy: same-origin` gives a chronas.org page its own
browsing context group: a page of another origin that opens it, or that it
opens, gets no usable window reference to it. Nothing on the site needs one:
links to other sites carry `rel="noopener"` (or `noreferrer`), sharing copies
the link, and the app calls neither `window.open` nor `postMessage`. Links that
the Wikipedia and YouTube frames open in a new tab still open, without an
opener. A feature that needs a popup to talk back to chronas.org (a login or
payment popup, say) needs `same-origin-allow-popups` first.

There is one policy per mode: `chronas-frontend-security-headers-report-only`
(the CSP is sent as `Content-Security-Policy-Report-Only`: the browser reports
violations as `securitypolicyviolation` events and in DevTools, and blocks
nothing) and `chronas-frontend-security-headers-enforce`. Applying a mode
updates that mode's policy and attaches it, so going back from enforce is
`report-only --apply`.

```bash
node infra/edge/security-headers.mjs enforce        # dry run: the policy and its diff to the live one
node infra/edge/security-headers.mjs enforce --apply --confirm "apply chronas.org security headers"
node infra/edge/security-headers.mjs report-only --apply --confirm "apply chronas.org security headers"
node infra/edge/security-headers.mjs restore infra/backups/<snapshot>.json --apply --confirm "restore chronas.org security headers"
```

Every run first saves a snapshot to `infra/backups/`: the distribution config
and the full config of every chronas.org security headers policy. `restore`
puts back what this script manages: first the policies' contents, then the
policy attached to the default behavior. The rest of the distribution config
stays as it is now, so a headers rollback doesn't undo the function and the
error responses of `distribution-hardening.mjs` (and that script's `restore`
touches only the allowed methods, the function associations and the error
responses).

**When the site loads something new** (a basemap, an embed, an API host, an
analytics endpoint), add its origin to `CSP_DIRECTIVES`, try it with
`report-only`, and apply before the frontend deploy that uses it; with the CSP
enforced the browser blocks anything not listed. Inline `<script>` is not
allowed: put scripts in the bundle (Google Analytics is loaded by
`src/analytics/googleAnalytics.ts`).

### Accepted risks

- **Google Analytics runs Google's code.** gtag.js is loaded at runtime from
  `www.googletagmanager.com` (allowed in `script-src`) and can't be pinned or
  self-hosted in a supported way, so it runs with the page's rights. It only
  loads when `VITE_GA_MEASUREMENT_ID` is set (production). To remove this
  trust, drop GA: unset the variable and remove the Google hosts from the CSP.
- **Compression stays on (C7, BREACH).** BREACH needs a secret and
  attacker-controlled input in the same compressed response. The site is
  static files with no cookies, tokens or reflected input.

Every subdomain must keep serving HTTPS: HSTS covers subdomains, so browsers
refuse plain HTTP on any of them for a year.

## The viewer-request function: `edge/distribution-hardening.mjs`

Added 2026-12 after the retest. A CloudFront Function,
`chronas-frontend-viewer-request` (runtime `cloudfront-js-2.0`, source
`edge/viewer-request.js`), runs on the viewer request of the default behavior
of `E2ZHTJ5XV3DHIV`, together with three settings of the distribution that
only work with it: the allowed methods, the function association and the
error responses. The target is rendered from
`edge/distribution-hardening-config.mjs`; until `harden --apply` has run,
`verify` reports the parts below that aren't live yet.

| Request                                                              | Answer                                                  |
| -------------------------------------------------------------------- | ------------------------------------------------------- |
| `GET`, `HEAD` of a path without a file extension (`/`, `/de/`, `/a`) | the app (`/index.html`) with 200, any query string      |
| `GET`, `HEAD` of a file (`/assets/…`, `/api/statistics.json`)        | the file; a file that isn't in the bucket gets S3's 403 |
| with `Range` or `If-Range`                                           | the header is ignored: the whole file, compressed       |
| `POST`, `PUT`, `DELETE`, `PATCH`, `OPTIONS` over HTTPS               | 405 with `Allow: GET, HEAD`, from the function          |
| any method over plain HTTP                                           | redirect to HTTPS (301 for `GET`, `HEAD`; 307 others)   |
| `GET` with a body                                                    | CloudFront's own 403 page                               |

Why each part:

- **Methods.** With only `GET` and `HEAD` allowed, CloudFront refused every
  other method with its own 403 before it redirected plain HTTP to HTTPS, and
  the SPA rule 403 → `/index.html` turned that 403 into the app with 200, over
  plain HTTP too. The behavior now allows all seven methods (cached: `GET` and
  `HEAD`): plain HTTP gets the redirect first, and over HTTPS the function
  answers everything but `GET` and `HEAD` with 405 (CloudFront applies no
  error page to a function's answer). The function has to stay attached while
  the behavior allows them: without it CloudFront would pass those requests on
  to S3, signed for the distribution. The bucket policy lets the distribution
  only read objects, so S3 would refuse them, but the script refuses to apply
  or restore a config that allows more than `GET` and `HEAD` without the
  function. CloudFront still refuses a `GET` with a body itself, before the
  function and before the redirect, so it gets CloudFront's 403 page over
  HTTPS and plain HTTP; the page carries no app.
- **Range requests.** CloudFront compresses only 200, 403 and 404 responses.
  A range request for a file that wasn't cached yet got 206, uncompressed, and
  the copy CloudFront cached for it could then go uncompressed to later
  visitors of that edge location too (same content, larger and slower) until
  it expired (a year for `/assets/`), was evicted or was invalidated. Adding
  `Range` to the cache key doesn't separate these copies (tried 2026-12-12 on
  a test distribution). The function drops `Range` and `If-Range`, so
  CloudFront always fetches, caches and compresses the whole file. The site
  sends no range requests (no media, no partial reads); a client that asks for
  a range gets the whole file with 200, which HTTP allows.
- **Paths.** The app routes in the URL fragment and the query string
  (`/#/…`, `/?year=1000`), so every path without a file extension can get
  `/index.html`, and links to such paths keep working. Before, the app came
  through the error page rules 403/404 → `/index.html`, which also sent it,
  with 200, for files that aren't in the bucket and for requests CloudFront
  refused. Files keep their path: `api/statistics.json` (written by chronas-api
  into the same bucket) is served as before, and a missing file gets S3's 403
  (the bucket policy grants no `s3:ListBucket`, so S3 answers 403 rather than
  404). The query string is passed on as it is (the cache policy forwards none
  to S3). Every object in the bucket has a file extension (checked
  2026-12-12); a file without one would get `/index.html` instead.
- **Error responses.** No error page rule for any status code, and
  `ErrorCachingMinTTL` 0 for every code CloudFront accepts there (400, 403,
  404, 405, 414, 416, 500, 501, 502, 503, 504; without an entry it is 10 s).
  With 0, CloudFront keeps an error from S3 for 1 s (its floor for S3
  origins), never caches 416, and caches 400, 403 and 405 only when the origin
  sends `Cache-Control: max-age` with them, which S3 error responses don't.
- **Listing the bucket stays impossible through CloudFront.** A listing is a
  request for the bucket root itself. The function sends `/` and every other
  path without a file extension to `/index.html`, CloudFront forwards no query
  strings to S3 (cache policy `CachingOptimized`, no origin request policy),
  S3 reads the other spellings of the root (`/.`, `/x/..`) as object keys, and
  the bucket policy grants no `s3:ListBucket`. If the bucket policy still has
  the listing statement an earlier version of this script could add
  (`AllowCloudFrontServicePrincipalListBucket`), `harden` removes it. `verify`
  checks the spellings of the root.
- **Cost.** CloudFront Functions are free for the first 2,000,000 invocations
  a month (CloudFront's always-free tier), then $0.10 per million. The
  function runs once per viewer request, cached or not: chronas.org had
  1,140,173 requests in the 30 days to 2026-12-11, and the account has no
  other CloudFront Functions, so it costs $0 at that traffic.

```bash
node infra/edge/distribution-hardening.mjs harden   # dry run: the function, the settings and their diff to the live config
node infra/edge/distribution-hardening.mjs harden --apply --confirm "apply chronas.org distribution hardening"
node infra/edge/distribution-hardening.mjs verify   # read-only checks through https://chronas.org and http://chronas.org
# Rollback (the function stays; see below to delete it):
node infra/edge/distribution-hardening.mjs restore infra/backups/<snapshot>.json --apply --confirm "restore chronas.org distribution hardening"
```

Unknown arguments are an error. `harden` first saves a snapshot to
`infra/backups/`: the distribution config, the bucket policy and, if it
exists, the function (both stages, with their code). With `--apply` it then:

1. creates the function, or updates its `DEVELOPMENT` stage (with the ETag of
   the snapshot), from `edge/viewer-request.js`;
2. runs three events through CloudFront (`aws cloudfront test-function`): a
   `GET` of an app path with a query string, a `POST`, and a `GET` of a file
   with `Range` and `If-Range`. If a result differs from the expected one, or
   the compute utilization is above 50, it stops before publishing, and the
   distribution is unchanged;
3. publishes the function to `LIVE` and checks that `LIVE` has the code of the
   file;
4. sets the allowed methods, the function association and the error responses
   in one `update-distribution`, on the config read right before, with its
   ETag. It stops if these settings changed since the snapshot; the rest of
   the config stays as it is (the response headers policy of
   `security-headers.mjs`, say);
5. waits until CloudFront has deployed the change, removes the listing
   statement from the bucket policy if it is there, and runs `verify`.

Each step runs only when something differs, so a second `harden --apply`
changes nothing. When only `viewer-request.js` has changed, it updates, tests
and publishes the function (publishing deploys it, as the distribution
already runs it) and waits.

Copies that CloudFront cached uncompressed before the function was attached
stay until they expire or the next deploy invalidates `/*`. To clear them at
once: `aws cloudfront create-invalidation --profile chronas-prod
--distribution-id E2ZHTJ5XV3DHIV --paths "/*"`.

`verify` only reads (`EDGE_VERIFY_HOST` overrides the host). Through the
site: the app for `/` and the other paths without a file extension (also with
`HEAD`), a redirect to HTTPS for every method over plain HTTP, the function's
405 for the other methods over HTTPS, CloudFront's 403 for a `GET` with a
body, S3's error for files that aren't in the bucket, the script and the
stylesheet of `index.html` compressed, `Cross-Origin-Opener-Policy` (from
`security-headers.mjs`), and no listing for any spelling of the bucket root.
With AWS credentials it also reads the live config: the function on the
viewer request of the deployed distribution, with the code of the file, and
the settings as in code. Only then does it send range requests (for the
script and the stylesheet of `index.html`: the whole file, compressed, also
afterwards). Before the function runs on every edge, a range request for a
file that isn't cached yet could leave an uncompressed copy for later
visitors, so without credentials, or with another `EDGE_VERIFY_HOST`, it
skips them and says so. `npm run test:deploy` checks the same against the live
site, without the live config and the range requests.

`restore` puts back the allowed methods, the function associations and the
error responses of a snapshot, in one `update-distribution`, waits until
CloudFront has deployed them and checks that the app's paths still get the
app. The function, the bucket policy and the rest of the distribution config
stay as they are. A snapshot taken before the first `harden --apply` restores
the state before it: `GET` and `HEAD` only, the 403/404 → `/index.html`
rules, no function. `restore` refuses a snapshot that would allow more than
`GET` and `HEAD` without the function, or that has neither the function nor
the error page rule that S3's answer to a missing file needs.

To delete the function after a `restore` has taken it off the distribution
(CloudFront refuses to delete a function that a distribution still uses):

```bash
aws cloudfront describe-function --profile chronas-prod --name chronas-frontend-viewer-request --query ETag
aws cloudfront delete-function --profile chronas-prod --name chronas-frontend-viewer-request --if-match <ETag>
```

## Mail and CAA records: `dns/`

Route 53 zone `Z005461139KF8GDMY491N`. Added 2026-11 after the pentest (C4, R15).

| Record                   | Value                                               | Why                                                                                |
| ------------------------ | --------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `chronas.org TXT`        | `v=spf1 -all`                                       | no server may send mail as @chronas.org                                            |
| `_dmarc.chronas.org TXT` | `v=DMARC1; p=reject; sp=reject; adkim=s; aspf=s`    | receivers reject such mail                                                         |
| `chronas.org CAA`        | `0 issue "amazon.com"`, `0 issue "letsencrypt.org"` | ACM (CloudFront certificate) and Let's Encrypt (GitHub Pages, spoken-history) only |

```bash
node infra/dns/mail-and-caa.mjs                      # dry run
node infra/dns/mail-and-caa.mjs --apply --confirm "apply chronas.org mail and CAA records"
```

chronas.org has no MX record and sends no mail. Before anything sends mail as
@chronas.org, add the sender to SPF and publish its DKIM key, or that mail is
rejected. A certificate from another CA needs that CA in the CAA record first.
The script only creates records; it fails if one already exists. Change them
later in Route 53 directly or extend the script.
