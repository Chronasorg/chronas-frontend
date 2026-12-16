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
 *    caches and compresses whole files. The site sends no range requests.
 * 3. One address for the site. A page of www.chronas.org (a path that gets
 *    the app, or /index.html) gets a 301 to the same path and query string on
 *    chronas.org; the browser keeps the fragment (/#/?year=1000), where the
 *    app keeps its state. The API's edge cache keys on the Origin header,
 *    so it then holds one copy of the map data for both, not two. Files
 *    on www.chronas.org are served as before: a page opened there earlier
 *    still loads its chunks and language files, which as module scripts
 *    from another origin would need CORS headers that S3 doesn't send.
 *    The query string is rebuilt from the values as CloudFront passes them
 *    (as sent, still percent-encoded). The event holds one field per key, so
 *    the values of a repeated key come together at its first place
 *    (?a=1&b=2&a=3 -> ?a=1&a=3&b=2), keys that look like numbers come first
 *    (the order of Object.keys), and a key without = gets one (?markersOff ->
 *    ?markersOff=). The app reads all of these the same. The host must be
 *    www.chronas.org exactly, in any case: with a port or a trailing dot the
 *    request gets the app on www, as before.
 * 4. The app for every path without a file extension (/, /de/, /a/b): when
 *    the last path segment has no dot, the request gets /index.html. Files
 *    keep their path, so a missing file gets the error from S3, not the app.
 *    The query string is passed on as it is.
 */
var WWW_HOST = 'www.chronas.org';
var APEX_ORIGIN = 'https://chronas.org';

// forEach, not for-of: the runtime has no for-of statement.
function queryString(querystring) {
  var parts = [];
  Object.keys(querystring).forEach((key) => {
    var field = querystring[key];
    (field.multiValue ?? [field]).forEach((item) => parts.push(key + '=' + item.value));
  });
  return parts.length > 0 ? '?' + parts.join('&') : '';
}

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
  var app = last.indexOf('.') === -1;
  var host = request.headers['host'];
  if ((app || request.uri === '/index.html') && host && host.value.toLowerCase() === WWW_HOST) {
    return {
      statusCode: 301,
      statusDescription: 'Moved Permanently',
      headers: {
        location: { value: APEX_ORIGIN + request.uri + queryString(request.querystring) },
        'cache-control': { value: 'max-age=86400' },
      },
    };
  }
  if (app) {
    request.uri = '/index.html';
  }
  return request;
}
