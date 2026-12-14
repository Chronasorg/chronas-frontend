import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { FUNCTION_TESTS, functionOutputProblem } from './distribution-hardening-config.mjs';

const FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'viewer-request.js');
const CODE = fs.readFileSync(FILE, 'utf8');
// As CloudFront runs it: a script that defines handler, not a module.
const handler = new Function(`${CODE}; return handler;`)();

function viewerRequest({
  method = 'GET',
  uri = '/',
  headers = {},
  querystring = {},
  cookies = {},
}) {
  return {
    version: '1.0',
    context: { eventType: 'viewer-request' },
    viewer: { ip: '198.51.100.7' },
    request: { method, uri, querystring, headers, cookies },
  };
}

const NOT_ALLOWED = {
  statusCode: 405,
  statusDescription: 'Method Not Allowed',
  headers: { allow: { value: 'GET, HEAD' }, 'cache-control': { value: 'no-store' } },
};

describe('viewer-request.js', () => {
  it('is a script for CloudFront: no import or export, within the 10 KB of a function', () => {
    expect(CODE).not.toMatch(/^\s*(import|export)\b/m);
    expect(typeof handler).toBe('function');
    expect(Buffer.byteLength(CODE)).toBeLessThanOrEqual(10 * 1024);
  });
});

describe('methods', () => {
  it.each(['GET', 'HEAD'])('passes %s on', (method) => {
    const event = viewerRequest({ method, uri: '/assets/app.js' });
    expect(handler(event)).toBe(event.request);
    expect(event.request.uri).toBe('/assets/app.js');
  });

  it.each(['POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'])(
    'answers %s with 405, Allow: GET, HEAD and no caching',
    (method) => {
      expect(handler(viewerRequest({ method, uri: '/' }))).toEqual(NOT_ALLOWED);
      expect(handler(viewerRequest({ method, uri: '/index.html' }))).toEqual(NOT_ALLOWED);
      expect(handler(viewerRequest({ method, uri: '/api/statistics.json' }))).toEqual(NOT_ALLOWED);
    }
  );

  it('answers any other method with 405 too', () => {
    for (const method of ['TRACE', 'CONNECT', 'PROPFIND', 'get'])
      expect(handler(viewerRequest({ method }))).toEqual(NOT_ALLOWED);
  });

  it('does not pass a refused request on', () => {
    const event = viewerRequest({ method: 'POST', uri: '/some/path' });
    const result = handler(event);
    expect(result).not.toBe(event.request);
    expect(result).not.toHaveProperty('uri');
    expect(event.request.uri).toBe('/some/path');
  });
});

describe('range requests', () => {
  it('drops Range and If-Range and keeps every other header', () => {
    const event = viewerRequest({
      uri: '/assets/index-0a1b2c3d.js',
      headers: {
        host: { value: 'chronas.org' },
        'accept-encoding': { value: 'br, gzip' },
        'user-agent': { value: 'test' },
        range: { value: 'bytes=0-99' },
        'if-range': { value: '"0a1b2c3d"' },
      },
    });
    const request = handler(event);
    expect(request.headers).toEqual({
      host: { value: 'chronas.org' },
      'accept-encoding': { value: 'br, gzip' },
      'user-agent': { value: 'test' },
    });
    expect(request.uri).toBe('/assets/index-0a1b2c3d.js');
  });

  it('drops Range alone, a repeated Range, and Range on HEAD and on app paths', () => {
    const repeated = {
      value: 'bytes=0-0',
      multiValue: [{ value: 'bytes=0-0' }, { value: 'bytes=5-9' }],
    };
    expect(handler(viewerRequest({ uri: '/a.js', headers: { range: repeated } })).headers).toEqual(
      {}
    );
    const head = handler(
      viewerRequest({ method: 'HEAD', uri: '/a.css', headers: { range: { value: 'bytes=0-1' } } })
    );
    expect(head.headers).toEqual({});
    const app = handler(viewerRequest({ uri: '/de/', headers: { 'if-range': { value: 'x' } } }));
    expect(app).toMatchObject({ uri: '/index.html', headers: {} });
  });

  it('leaves a request without them as it is', () => {
    const headers = { host: { value: 'chronas.org' } };
    expect(handler(viewerRequest({ uri: '/a.js', headers })).headers).toEqual({
      host: { value: 'chronas.org' },
    });
  });
});

describe('paths', () => {
  it.each([
    '/',
    '//',
    '/some/spa/path',
    '/de',
    '/edge-check/123e4567-e89b-12d3-a456-426614174000/page',
    '/v1.2/page',
    '/assets.old/chunk',
    '/%2F',
  ])('sends the app for %s (no file extension in the last segment)', (uri) => {
    expect(handler(viewerRequest({ uri })).uri).toBe('/index.html');
  });

  it.each(['/de/', '/some/path/', '/assets/', '/./', '/x/../', '/%2e/'])(
    'sends the app for %s (trailing slash)',
    (uri) => {
      expect(handler(viewerRequest({ uri })).uri).toBe('/index.html');
    }
  );

  it.each([
    '/index.html',
    '/favicon.svg',
    '/vite.svg',
    '/assets/index-0a1b2c3d.js',
    '/assets/index-0a1b2c3d.css',
    '/api/statistics.json',
    '/styles/liberty.json',
    '/fonts/Noto%20Sans%20Regular/0-255.pbf',
    '/images/markers.png',
    '/missing.png',
    '/assets/old-chunk.js',
    '/.',
    '/x/..',
    '/index.html/..',
  ])('leaves the file path %s as it is', (uri) => {
    expect(handler(viewerRequest({ uri })).uri).toBe(uri);
  });

  it('does not touch the query string or the cookies, also when it sends the app', () => {
    for (const uri of ['/', '/some/spa/path', '/assets/app.js']) {
      const querystring = { year: { value: '1000' }, x: { value: '1' }, epics: { value: '' } };
      const cookies = { a: { value: 'b' } };
      const event = viewerRequest({ uri, querystring, cookies });
      const request = handler(event);
      expect(request.querystring).toBe(querystring);
      expect(request.querystring).toEqual({
        year: { value: '1000' },
        x: { value: '1' },
        epics: { value: '' },
      });
      expect(request.cookies).toBe(cookies);
      expect(request.method).toBe('GET');
    }
  });
});

describe('FUNCTION_TESTS (what harden checks with test-function)', () => {
  it.each(FUNCTION_TESTS.map((test) => [test.name, test]))(
    'gives the expected result for %s',
    (_, test) => {
      const result = handler(structuredClone(test.event));
      const output = 'statusCode' in result ? { response: result } : { request: result };
      expect(functionOutputProblem(test.expected, output)).toBeNull();
    }
  );

  it('covers an app path, a refused method and a range request', () => {
    const events = FUNCTION_TESTS.map((test) => test.event.request);
    expect(events.some((r) => r.method === 'GET' && !r.uri.includes('.'))).toBe(true);
    expect(events.some((r) => r.method === 'POST')).toBe(true);
    expect(events.some((r) => r.headers.range && r.headers['if-range'])).toBe(true);
  });
});
