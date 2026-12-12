/**
 * CloudFront Function (runtime cloudfront-js-2.0) on the viewer request of
 * the default behavior of chronas.org (CloudFront E2ZHTJ5XV3DHIV), published
 * as chronas-frontend-viewer-request by distribution-hardening.mjs. That
 * script tests it with CloudFront (test-function) before publishing it; the
 * unit tests are in viewer-request.test.mjs. No export: CloudFront calls
 * handler(event).
 *
 * 1. Only GET and HEAD. Any other method gets 405 here, so nothing else
 *    reaches the cache or S3. (The behavior allows every method, so that
 *    CloudFront redirects plain HTTP to HTTPS before anything else and a
 *    refused method gets this answer instead of CloudFront's own 403.)
 * 2. No range requests. Range and If-Range are dropped, so CloudFront always
 *    fetches and caches the whole file and compresses it: it doesn't
 *    compress a partial answer (206), and the uncompressed copy it cached for
 *    one was served to later visitors too. The site sends no range requests.
 * 3. The app for every path without a file extension (/, /de/, /a/b): when
 *    the last path segment has no dot, the request gets /index.html. Files
 *    keep their path, so a missing file gets the error from S3, not the app.
 *    The query string is passed on as it is.
 */
function handler(event) {
  var request = event.request;
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return {
      statusCode: 405,
      statusDescription: 'Method Not Allowed',
      headers: { allow: { value: 'GET, HEAD' }, 'cache-control': { value: 'no-store' } },
    };
  }
  delete request.headers['range'];
  delete request.headers['if-range'];
  var last = request.uri.substring(request.uri.lastIndexOf('/') + 1);
  if (last.indexOf('.') === -1) {
    request.uri = '/index.html';
  }
  return request;
}
