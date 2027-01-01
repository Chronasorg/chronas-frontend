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
 *    (as sent, still percent-encoded), with the keys sorted: CloudFront's
 *    runtime doesn't keep the key order of the event (test-function gave
 *    value, a, year for year, value, a on 2026-12-16), so only a sorted
 *    order is the same there and in the unit tests. The event holds one field
 *    per key, so the values of a repeated key stay together, in their order
 *    (?b=2&a=1&a=3 -> ?a=1&a=3&b=2), and a key without = gets one
 *    (?markersOff -> ?markersOff=). The app reads all of these the same, by
 *    name. The host must be www.chronas.org exactly, in any case: with a port
 *    or a trailing dot the request gets the app on www, as before.
 * 4. Outside /atlas and /s, the app for every extensionless path (/, /de/, /a/b): when
 *    the last path segment has no dot, the request gets /index.html. Files
 *    keep their path, so a missing file gets the error from S3, not the app.
 *    The query string is passed on as it is.
 */
var WWW_HOST = 'www.chronas.org';
var APEX_ORIGIN = 'https://chronas.org';

// forEach, not for-of: the runtime has no for-of statement. sort() compares
// UTF-16 code units, the same in every runtime.
function queryString(querystring) {
  var parts = [];
  Object.keys(querystring)
    .sort()
    .forEach((key) => {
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
  // This static origin uses CloudFront's own S3 signing. Viewer S3 options
  // must not change the representation served under a shared cache key.
  Object.keys(request.headers).forEach((name) => {
    // eslint-disable-next-line @typescript-eslint/no-dynamic-delete -- CloudFront supplies a mutable header dictionary with arbitrary S3 keys.
    if (name.indexOf('x-amz-') === 0) delete request.headers[name];
  });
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
  // The origin cannot distinguish missing objects from denied requests.
  // Resolve clean aliases only inside the two static namespaces.
  // Leave legacy extensionless app routes and missing assets alone.
  var uri = request.uri;
  var alias = app && /^\/(?:atlas|s)(?:\/|$)/.test(uri);
  if (alias) uri = uri.replace(/\/+$/, '') + '.html';
  if (
    (alias || /^\/(s|atlas)\/.*\.html$/.test(uri)) &&
    uri !== '/atlas.html' &&
    !/^\/s\/(BYZ-1025|KHA-1263)-v1\.html$/.test(uri) &&
    !/^\/s\/(en|de|fr|es|it|pt|nl|pl|sv|ru|el|tr|ar|hi|ja|zh|vi|ca)\/(KHA-12(59|63)|BYZ-10(00|25)|ROM-(117|200)|TUR-(1520|1683)|GLH-1300)-v2\.html$/.test(
      uri
    ) &&
    !/^\/atlas\/(roman-empire-117|byzantine-empire-1025|mongol-empire-1263)\.html$/.test(uri)
  ) {
    return {
      statusCode: 404,
      statusDescription: 'Not Found',
      headers: { 'cache-control': { value: 'no-store' }, 'x-robots-tag': { value: 'noindex' } },
    };
  }
  if (alias) {
    return {
      statusCode: 301,
      statusDescription: 'Moved Permanently',
      headers: {
        location: { value: uri + queryString(request.querystring) },
        'cache-control': { value: 'max-age=300' },
      },
    };
  }
  if (
    (uri === '/' || uri === '/index.html') &&
    host &&
    host.value.toLowerCase() === 'de.chronas.org'
  ) {
    request.uri = '/index.de.html';
    return request;
  }
  if (app) {
    request.uri = '/index.html';
  }
  return request;
}
