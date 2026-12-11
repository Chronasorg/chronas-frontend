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
stays as it is now, so a headers rollback doesn't undo the error responses of
`distribution-hardening.mjs` (and that script's `restore` touches only the
error responses and the bucket policy).

**When the site loads something new** (a basemap, an embed, an API host, an
analytics endpoint), add its origin to `CSP_DIRECTIVES`, try it with
`report-only`, and apply before the frontend deploy that uses it; with the CSP
enforced the browser blocks anything not listed. Inline `<script>` is not
allowed: put scripts in the bundle (Google Analytics is loaded by
`src/analytics/googleAnalytics.ts`).

### Accepted risks and open gaps

The last two items are open until the owner decides on the fix (the
listing permission's cost, a trial of the cache policy).

- **Google Analytics runs Google's code.** gtag.js is loaded at runtime from
  `www.googletagmanager.com` (allowed in `script-src`) and can't be pinned or
  self-hosted in a supported way, so it runs with the page's rights. It only
  loads when `VITE_GA_MEASUREMENT_ID` is set (production). To remove this
  trust, drop GA: unset the variable and remove the Google hosts from the CSP.
- **Compression stays on (C7, BREACH).** BREACH needs a secret and
  attacker-controlled input in the same compressed response. The site is
  static files with no cookies, tokens or reflected input.
- **Refused requests get the app until the listing permission is applied.**
  The behavior allows only `GET` and `HEAD`, and CloudFront refuses a `GET`
  with a body, so `POST`, `PUT`, `DELETE`, `PATCH`, `OPTIONS` and such a `GET`
  get CloudFront's 403, over HTTPS and plain HTTP. In the default mode of
  `distribution-hardening.mjs` the SPA rule 403 → `/index.html` turns that 403
  into the app with 200. Only `harden --with-list-bucket` (next section; it
  can add S3 request cost, so it needs the owner's OK) removes the rule; they
  then get CloudFront's own 403 page. Over plain HTTP that is a 403, not a 301
  to HTTPS (CloudFront refuses the method before it redirects), so a scan may
  still report a missing redirect for those methods, though the response
  carries no app and sets no cookies. Answering 405, or redirecting every
  method, would need a CloudFront Function, which costs per request.
- **Range requests and compression share cache entries.** CloudFront
  compresses only 200, 403 and 404 responses, so a range request gets the file
  uncompressed (206), and the copy CloudFront caches for it can stay in that
  edge location's cache uncompressed, also for later requests that accept
  compression, until it expires, is evicted or is invalidated (CloudFront
  developer guide, "Serve compressed files"; a revalidation that S3 answers
  with 304 doesn't compress it either). The content is the same; the transfer
  is larger and slower. Every deploy invalidates `/*`, which clears it. The
  error caching below doesn't change this. A fix that adds no cost would be a
  cache policy like `Managed-CachingOptimized` with the `Range` header in the
  cache key, so range requests get cache entries of their own (the site itself
  sends none: no media, no range reads). It is not applied: CloudFront lists
  `Range` among the headers caching can be based on, but doesn't document how
  that interacts with compression, so it needs a trial on a distribution that
  isn't production first.

Every subdomain must keep serving HTTPS: HSTS covers subdomains, so browsers
refuse plain HTTP on any of them for a year.

## Error responses and the bucket policy: `edge/distribution-hardening.mjs`

Added 2026-12 after the retest. What the distribution `E2ZHTJ5XV3DHIV` sends
for an error, and what its principal (OAC `E2JQAMJMCGV5PY`) may do in the
bucket `chronas-frontend-new`. The target is rendered from
`edge/distribution-hardening-config.mjs`. There are two modes; the default
adds no cost.

| Status code                                 | Default                               | `--with-list-bucket`                  | `ErrorCachingMinTTL` |
| ------------------------------------------- | ------------------------------------- | ------------------------------------- | -------------------- |
| 404                                         | `/index.html` with 200 (SPA fallback) | `/index.html` with 200 (SPA fallback) | 0                    |
| 403                                         | `/index.html` with 200 (SPA fallback) | the error as it is                    | 0                    |
| 400, 405, 414, 416, 500, 501, 502, 503, 504 | the error as it is                    | the error as it is                    | 0                    |

- **Default: only the error caching.** CloudFront keeps an error response for
  10 s by default and serves it to every request with the same cache key.
  With 0 it keeps errors from S3 for 1 s (CloudFront's floor for S3 origins),
  never caches 416, and caches 400, 403 and 405 only if the origin sends
  `Cache-Control: max-age` with them, which S3 error responses don't. This is
  about error responses only: it changes nothing about how CloudFront caches
  successful ones (see "Range requests and compression" above). The bucket
  policy stays without a listing permission, so S3 answers a missing file
  with 403, and 403 keeps serving the app.
- **`--with-list-bucket`: only a missing file gets the app.** The bucket
  policy also lets the distribution's principal `s3:ListBucket` on the bucket
  (statement `AllowCloudFrontServicePrincipalListBucket`, same
  `AWS:SourceArn` condition as the `s3:GetObject` statement), so S3 answers a
  missing key with 404 and the 404 rule serves the app. The 403 rule goes: a
  request CloudFront refuses gets its 403 page instead of the app with 200.
  Unknown paths (and `/#/...` routes, which are `/`) still get the app with
  status 200. Opt-in because of the cost (below): apply it only with the
  owner's OK.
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
  through the site anyway. `verify` (below) checks these spellings in both
  modes.
- **`api/statistics.json`** (written by chronas-api into the same bucket) is
  unaffected in both modes: the API reaches it through its role's own policy,
  and the bucket policy keeps every statement it doesn't own (by `Sid`).
- **Cost.** The default adds none. The listing permission can add a little S3
  request cost: S3 bills a `GET` answered with 404 ($0.0004 per 1,000 in
  eu-west-1), but not one answered with `AccessDenied` (403) when it comes
  from outside the bucket owner's account, and whether CloudFront's requests
  count as such isn't documented.

```bash
node infra/edge/distribution-hardening.mjs harden   # dry run: diff of the error responses and the bucket policy
node infra/edge/distribution-hardening.mjs harden --apply --confirm "apply chronas.org distribution hardening"
node infra/edge/distribution-hardening.mjs verify   # read-only checks through https://chronas.org
# Only with the owner's OK (S3 request cost):
node infra/edge/distribution-hardening.mjs harden --with-list-bucket   # dry run
node infra/edge/distribution-hardening.mjs harden --with-list-bucket --apply --confirm "apply chronas.org distribution hardening with bucket listing"
node infra/edge/distribution-hardening.mjs verify --with-list-bucket
# Rollback:
node infra/edge/distribution-hardening.mjs restore infra/backups/<snapshot>.json --apply --confirm "restore chronas.org distribution hardening"
```

Unknown arguments are an error, and each mode has its own confirm phrase, so
a mistyped `--with-list-bucket` can't apply the other mode. Every `harden` and
`restore` run first saves a snapshot to `infra/backups/`: the distribution
config and the bucket policy. The order keeps every missing file on the app
at every step. With `--with-list-bucket`, `harden` writes the bucket policy
first (S3 then answers 404, which the existing 404 rule already serves),
checks for a minute that no request for the bucket root lists the bucket (if
one does, it puts the old policy back and invalidates `/*`), then changes the
error responses; every apply waits until CloudFront has deployed them and
runs `verify`. `restore` puts back the snapshot's error responses and the
bucket policy statements the script owns, leaving other statements and the
rest of the distribution as they are now. A run that takes the listing
permission away (a `restore`, or the default `harden` after
`--with-list-bucket`) puts the 403 rule back first and waits for it. Both
commands stop if the error responses or the bucket policy changed since
their snapshot.

`verify` needs no AWS credentials (`EDGE_VERIFY_HOST` overrides the host):
the home page and unknown paths get the app with 200, and no spelling of the
bucket root lists the bucket. With `--with-list-bucket` it also checks that
`POST`, `PUT`, `DELETE`, `PATCH`, `OPTIONS` and a `GET` with a body get
CloudFront's 403 (not the app) over HTTPS and HTTP. `npm run test:deploy`
checks these against the live site, along with `Cross-Origin-Opener-Policy`;
it checks the refused requests only with `EDGE_WITH_LIST_BUCKET=1`, once the
listing mode is applied.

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
