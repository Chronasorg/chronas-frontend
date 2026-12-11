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
puts a snapshot back, first the policies' contents, then the distribution.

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
- **A refused method gets 403, not 405.** `POST`, `PUT`, `DELETE` and the
  other methods the behavior doesn't allow get CloudFront's own 403 page, over
  HTTPS and plain HTTP (until 2026-12 the SPA rule 403 → `/index.html` turned
  it into the app with 200; see the next section). Answering 405 would need a
  CloudFront Function, which costs per request.

Every subdomain must keep serving HTTPS: HSTS covers subdomains, so browsers
refuse plain HTTP on any of them for a year.

## Error responses and the bucket policy: `edge/distribution-hardening.mjs`

Added 2026-12 after the retest. What the distribution `E2ZHTJ5XV3DHIV` sends
for an error, and what its principal (OAC `E2JQAMJMCGV5PY`) may do in the
bucket `chronas-frontend-new`. The target is rendered from
`edge/distribution-hardening-config.mjs`.

| Status code                                      | Response                              | `ErrorCachingMinTTL` |
| ------------------------------------------------ | ------------------------------------- | -------------------- |
| 404                                              | `/index.html` with 200 (SPA fallback) | 0                    |
| 400, 403, 405, 414, 416, 500, 501, 502, 503, 504 | the error as it is                    | 0                    |

- **Only a missing file gets the app.** The bucket policy lets the
  distribution's principal `s3:ListBucket` on the bucket (statement
  `AllowCloudFrontServicePrincipalListBucket`, same `AWS:SourceArn` condition
  as the `s3:GetObject` statement), so S3 answers a missing key with 404 and
  the 404 rule serves the app. There is no 403 rule any more: a method
  CloudFront refuses gets its 403 page instead of the app with 200. Unknown
  paths (and `/#/...` routes, which are `/`) still get the app with 200.
- **Listing the bucket stays impossible through CloudFront.** A listing is a
  request for the bucket root itself. CloudFront sends the default root object
  `index.html` for `/`, with or without a query string, and forwards no query
  strings to S3 (cache policy `CachingOptimized`, no origin request policy), so
  no list parameter reaches it. CloudFront passes the path on as the viewer
  sent it (it normalizes it only to pick the cache behavior), and S3 reads
  every other spelling of the root (`//`, `/./`, `/x/..`, `/%2F`) as an object
  key (checked 2026-12-11: `NoSuchKey`). Only `GET` and `HEAD` are accepted,
  listing versions or uploads needs permissions that aren't granted, and no
  other distribution or account can use the statement. Every object is public
  through the site anyway. `verify` (below) checks these spellings.
- **No error is shared for long.** CloudFront keeps an error response for 10 s
  by default and serves it to every request with the same cache key. With 0
  it keeps errors from S3 for 1 s (CloudFront's floor for S3 origins), never
  caches 416, and caches 400, 403 and 405 only if the origin sends
  `Cache-Control: max-age` with them, which S3 error responses don't.
- **`api/statistics.json`** (written by chronas-api into the same bucket) is
  unaffected: the API reaches it through its role's own policy, and the bucket
  policy keeps every statement it doesn't own (by `Sid`).
- **Cost.** The listing permission can add a little S3 request cost: S3 bills
  a `GET` answered with 404 ($0.0004 per 1,000 in eu-west-1), but not one
  answered with `AccessDenied` (403) when it comes from outside the bucket
  owner's account, and whether CloudFront's requests count as such isn't
  documented. `harden --without-list-bucket` sets only the error caching: no
  listing permission, and 403 keeps its rule (so refused methods still get the
  app).

```bash
node infra/edge/distribution-hardening.mjs harden   # dry run: diff of the error responses and the bucket policy
node infra/edge/distribution-hardening.mjs harden --apply --confirm "apply chronas.org distribution hardening"
node infra/edge/distribution-hardening.mjs harden --without-list-bucket   # only the error caching (dry run; --apply as above)
node infra/edge/distribution-hardening.mjs verify   # read-only checks through https://chronas.org
node infra/edge/distribution-hardening.mjs restore infra/backups/<snapshot>.json --apply --confirm "restore chronas.org distribution hardening"
```

Every `harden` and `restore` run first saves a snapshot to `infra/backups/`:
the distribution config and the bucket policy. The order keeps every missing
file on the app at every step: `harden` writes the bucket policy first (S3
then answers 404, which the existing 404 rule already serves), checks for a
minute that no request for the bucket root lists the bucket (if one does, it
puts the old policy back and invalidates `/*`), then changes the error
responses, waits until CloudFront has deployed them and runs `verify`.
`restore` puts back the snapshot's error responses and the bucket policy
statements the script owns, leaving other statements and the rest of the
distribution as they are now; when it takes the listing permission away, it
restores the distribution first and waits for it. Both stop if the error
responses or the bucket policy changed since their snapshot.

`verify` needs no AWS credentials (`EDGE_VERIFY_HOST` overrides the host):
the home page and unknown paths get the app with 200; `POST`, `PUT` and
`DELETE` get CloudFront's 403 over HTTPS and HTTP (skipped with
`--without-list-bucket`); no spelling of the bucket root lists the bucket.
`npm run test:deploy` checks the same against the live site, along with
`Cross-Origin-Opener-Policy`.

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
