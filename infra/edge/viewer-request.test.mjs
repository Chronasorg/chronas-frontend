import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import {
  FUNCTION_TESTS,
  functionOutputProblem,
  wwwPageChecks,
} from './distribution-hardening-config.mjs';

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

const WWW = { host: { value: 'www.chronas.org' } };
const redirect = (location) => ({
  statusCode: 301,
  statusDescription: 'Moved Permanently',
  headers: {
    location: { value: location },
    'cache-control': { value: 'max-age=86400' },
  },
});

describe('www.chronas.org', () => {
  it.each(['/', '/de/', '/some/spa/path', '/edge-check/123', '/index.html'])(
    'redirects the page %s to the same path on chronas.org',
    (uri) => {
      expect(handler(viewerRequest({ uri, headers: WWW }))).toEqual(
        redirect(`https://chronas.org${uri}`)
      );
      expect(handler(viewerRequest({ method: 'HEAD', uri, headers: WWW }))).toEqual(
        redirect(`https://chronas.org${uri}`)
      );
    }
  );

  it('keeps every key and value as sent (percent-encoding, empty, repeated), keys sorted', () => {
    const querystring = {
      year: { value: '1789' },
      type: { value: 'area' },
      value: { value: 'Holy%20Roman%20Empire' },
      name: { value: '%C3%8D%C3%B1igo' },
      '%C3%A9t%C3%A9': { value: '1' },
      markersOff: { value: '' },
      utm_source: { value: 'news%26letter' },
      a: { value: '1', multiValue: [{ value: '1' }, { value: '2' }, { value: '' }] },
    };
    expect(handler(viewerRequest({ uri: '/', querystring, headers: WWW }))).toEqual(
      redirect(
        'https://chronas.org/?%C3%A9t%C3%A9=1&a=1&a=2&a=&markersOff=&name=%C3%8D%C3%B1igo&type=area&utm_source=news%26letter&value=Holy%20Roman%20Empire&year=1789'
      )
    );
  });

  it('sorts the keys whatever order the object has, a repeated key keeping its values in order', () => {
    // ?b=2&a=3&a=1&2=x as CloudFront passes it: one field per key, in an order
    // of its own (test-function gave value, a, year for year, value, a).
    const orders = [
      ['b', 'a', '2'],
      ['a', 'b', '2'],
      ['2', 'b', 'a'],
    ];
    const fields = {
      a: { value: '3', multiValue: [{ value: '3' }, { value: '1' }] },
      b: { value: '2' },
      2: { value: 'x' },
    };
    for (const order of orders) {
      // A proxy gives the keys in this order; a plain object puts '2' first.
      const querystring = new Proxy(fields, { ownKeys: () => order });
      expect(handler(viewerRequest({ uri: '/', querystring, headers: WWW }))).toEqual(
        redirect('https://chronas.org/?2=x&a=3&a=1&b=2')
      );
    }
  });

  it('keeps the query string of /index.html too', () => {
    const querystring = { year: { value: '1000' } };
    expect(handler(viewerRequest({ uri: '/index.html', querystring, headers: WWW }))).toEqual(
      redirect('https://chronas.org/index.html?year=1000')
    );
  });

  it('matches the host in any case and always redirects to https://chronas.org', () => {
    expect(
      handler(viewerRequest({ uri: '/', headers: { host: { value: 'WWW.Chronas.ORG' } } }))
    ).toEqual(redirect('https://chronas.org/'));
    // A page path that starts with // stays a path on chronas.org (main.tsx
    // collapses the slashes there); //evil.example itself is a file path.
    expect(handler(viewerRequest({ uri: '//evil.example/', headers: WWW }))).toEqual(
      redirect('https://chronas.org//evil.example/')
    );
    expect(handler(viewerRequest({ uri: '//evil.example', headers: WWW })).uri).toBe(
      '//evil.example'
    );
  });

  it.each([
    '/assets/index-0a1b2c3d.js',
    '/assets/de-0a1b2c3d.js',
    '/assets/index-0a1b2c3d.css',
    '/favicon.svg',
    '/api/statistics.json',
    '/styles/liberty.json',
    '/missing.png',
    // Only /index.html itself is a page; these get S3's error, as before.
    '/de/index.html',
    '/INDEX.HTML',
  ])('serves the file %s on www.chronas.org as before', (uri) => {
    const event = viewerRequest({ uri, headers: { ...WWW, range: { value: 'bytes=0-9' } } });
    const request = handler(event);
    expect(request).toBe(event.request);
    expect(request.uri).toBe(uri);
    expect(request.headers).toEqual(WWW);
  });

  it('answers other methods on www.chronas.org with 405, not a redirect', () => {
    for (const method of ['POST', 'PUT', 'OPTIONS'])
      expect(handler(viewerRequest({ method, uri: '/', headers: WWW }))).toEqual(NOT_ALLOWED);
  });

  it.each([
    'chronas.org',
    'de.chronas.org',
    'light.chronas.org',
    'www.chronas.org.evil.example',
    'wwwchronas.org',
    'd3bfof98puvj92.cloudfront.net',
    // Not www.chronas.org exactly: the app on www, as before.
    'www.chronas.org:443',
    'www.chronas.org.',
  ])('sends the app on %s, without a redirect', (host) => {
    const request = handler(viewerRequest({ uri: '/de/', headers: { host: { value: host } } }));
    expect(request.uri).toBe('/index.html');
    expect(request).not.toHaveProperty('statusCode');
  });

  it('sends the app when there is no Host header', () => {
    expect(handler(viewerRequest({ uri: '/' })).uri).toBe('/index.html');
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

  it('covers an app path, a refused method, a range request, and a page and a file of www.chronas.org', () => {
    const events = FUNCTION_TESTS.map((test) => test.event.request);
    const onWww = (r) => r.headers.host.value === 'www.chronas.org';
    expect(events.some((r) => r.method === 'GET' && !r.uri.includes('.'))).toBe(true);
    expect(events.some((r) => r.method === 'POST')).toBe(true);
    expect(events.some((r) => r.headers.range && r.headers['if-range'])).toBe(true);
    expect(
      events.some((r) => onWww(r) && Object.values(r.querystring).some((v) => v.multiValue))
    ).toBe(true);
    expect(events.some((r) => onWww(r) && r.uri.startsWith('/assets/'))).toBe(true);
  });
});

describe('wwwPageChecks (what verify requests on www.chronas.org)', () => {
  // The target's query as CloudFront passes it: one field per key, in the
  // order of the request, multiValue for a repeated key.
  function querystringOf(target) {
    const querystring = {};
    const query = target.split('?')[1];
    for (const part of query ? query.split('&') : []) {
      const [key, value = ''] = part.split('=');
      const field = querystring[key];
      if (!field) querystring[key] = { value };
      else field.multiValue = [...(field.multiValue ?? [{ value: field.value }]), { value }];
    }
    return querystring;
  }

  it.each(wwwPageChecks('123e4567-e89b-12d3-a456-426614174000').map((c) => [c.target, c]))(
    'the function answers %s with the location verify expects',
    (_, { target, location }) => {
      const uri = target.split('?')[0];
      const querystring = querystringOf(target);
      expect(handler(viewerRequest({ uri, querystring, headers: WWW }))).toEqual(
        redirect(location)
      );
    }
  );
});

describe('static origin request headers', () => {
  for (const method of ['GET', 'HEAD']) {
    it.each(['/', '/de/', '/assets/app.js', '/app.css', '/flag.svg', '/api/statistics.json'])(
      method + ' %s keeps browser headers and drops viewer S3 options',
      (uri) => {
        const browser = {
          host: { value: 'chronas.org' },
          'accept-encoding': { value: 'gzip, br' },
          'if-none-match': { value: '"abc"' },
          'x-amzn-trace-id': { value: 'test' },
        };
        const headers = {
          ...browser,
          'x-amz-checksum-mode': { value: 'ENABLED' },
          'x-amz-transfer-encoding': { value: 'test' },
          'x-amz-example': { value: 'a', multiValue: [{ value: 'a' }, { value: 'b' }] },
        };
        expect(handler(viewerRequest({ method, uri, headers }))).toEqual(
          handler(viewerRequest({ method, uri, headers: { ...browser } }))
        );
      }
    );
  }
});

describe('static discovery pages', () => {
  it.each(['/atlas', '/atlas/roman-empire-117', '/s/en/ROM-117-v2', '/s/BYZ-1025-v1'])(
    'redirects the bare alias %s to its HTML file',
    (uri) => {
      const result = handler(viewerRequest({ uri, querystring: { year: { value: '117' } } }));
      expect(result.statusCode).toBe(301);
      expect(result.headers.location.value).toBe(uri + '.html?year=117');
    }
  );

  it('rejects the story namespace without a card', () => {
    expect(handler(viewerRequest({ uri: '/s' })).statusCode).toBe(404);
  });

  it.each(['GET', 'HEAD'])('rejects unknown HTML for %s without masking the error', (method) => {
    for (const uri of ['/s/de/KHA-9999-v2.html', '/s/unknown.html', '/atlas/unknown-123.html']) {
      const result = handler(viewerRequest({ uri, method }));
      expect(result.statusCode).toBe(404);
      expect(result.headers['x-robots-tag'].value).toBe('noindex');
    }
  });
  it('keeps every published story and article reachable, including legacy cards', async () => {
    const { previewPages } = await import('../../scripts/storyCards.ts');
    const { atlasPages } = await import('../../scripts/atlas.ts');
    for (const uri of [
      ...previewPages().keys(),
      ...atlasPages(false).keys(),
      '/s/KHA-1263-v1.html',
      '/s/BYZ-1025-v1.html',
      '/s/open-v1.js',
    ]) {
      expect(handler(viewerRequest({ uri })).uri, uri).toBe(uri);
    }
  });
  it.each(['/', '/index.html'])(
    'isolates the German shell for %s without changing query parameters',
    (uri) => {
      const querystring = { year: { value: '1263' } };
      const request = handler(
        viewerRequest({ uri, headers: { host: { value: 'DE.chronas.org' } }, querystring })
      );
      expect(request.uri).toBe('/index.de.html');
      expect(request.querystring).toEqual(querystring);
      expect(
        handler(viewerRequest({ uri, headers: { host: { value: 'de.chronas.org.example' } } })).uri
      ).toBe('/index.html');
    }
  );
});
