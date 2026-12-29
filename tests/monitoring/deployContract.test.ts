/**
 * The deploy contract (issue #95 items 1 to 3, tested as item 8 asks): each
 * failure the post-deploy check must catch, against a scripted origin. No
 * network.
 */

import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';
import {
  CONTENT_TYPES,
  assetProblems,
  assetsInHtml,
  cacheControlProblem,
  checkAssets,
  deployFiles,
  encodePath,
  extensionOf,
  fontFaceProblems,
  listFiles,
  waitForBuild,
  type HttpAnswer,
  type HttpCall,
} from './deployContract';

const SITE = 'https://chronas.org';
const YEAR = 'public, max-age=31536000, immutable';
const HOUR = 'public, max-age=3600';
const NO_CACHE = 'public, max-age=0, must-revalidate';

const HTML = `<!doctype html><html><head>
<script type="module" crossorigin src="/assets/index-AAAA.js"></script>
<link rel="modulepreload" crossorigin href="/assets/vendor-BBBB.js">
<link rel="stylesheet" crossorigin href="/assets/index-CCCC.css">
</head><body><div id="root"></div></body></html>`;
const OLD_HTML = HTML.replace('index-AAAA.js', 'index-OLD0.js');

const file = (type: string, cache: string, size = 100): HttpAnswer => ({
  status: 200,
  headers: { 'content-type': type, 'cache-control': cache, 'content-length': String(size) },
});

/** The deployed files as `scripts/deploy.ts` uploads them. */
function goodOrigin(): Map<string, HttpAnswer> {
  return new Map([
    ['/assets/index-AAAA.js', file('application/javascript', YEAR)],
    ['/assets/vendor-BBBB.js', file('application/javascript', YEAR)],
    ['/assets/index-CCCC.css', file('text/css', YEAR)],
    ['/assets/maplibre-gl-worker-DDDD.js', file('application/javascript', YEAR)],
    ['/styles/liberty.json', file('application/json', HOUR)],
    ['/fonts/Noto%20Sans%20Regular/0-255.pbf', file('binary/octet-stream', YEAR)],
    ['/images/favicon.ico', file('image/vnd.microsoft.icon', YEAR)],
    ['/favicon.svg', file('image/svg+xml', YEAR)],
    ['/assets/fraunces-digits-EEEE.woff2', file('font/woff2', YEAR)],
  ]);
}

const BUILD = [
  { path: '/assets/index-AAAA.js', size: 100 },
  { path: '/assets/vendor-BBBB.js', size: 100 },
  { path: '/assets/index-CCCC.css', size: 100 },
  { path: '/assets/maplibre-gl-worker-DDDD.js', size: 100 },
  { path: '/styles/liberty.json', size: 100 },
  { path: '/fonts/Noto Sans Regular/0-255.pbf', size: 100 },
  { path: '/images/favicon.ico', size: 100 },
  { path: '/favicon.svg', size: 100 },
  { path: '/assets/fraunces-digits-EEEE.woff2', size: 100 },
  { path: '/index.html', size: HTML.length },
];

/** An HttpCall that answers from `files`, and S3's 403 for anything else. */
function originCall(files: Map<string, HttpAnswer>): HttpCall {
  return (url) => {
    const path = new URL(url).pathname;
    return Promise.resolve(
      files.get(path) ?? { status: 403, headers: { 'content-type': 'application/xml' } }
    );
  };
}

async function check(files: Map<string, HttpAnswer>): Promise<string[]> {
  const result = await checkAssets(deployFiles(BUILD, HTML), {
    baseUrl: SITE,
    call: originCall(files),
    retryDelayMs: 0,
  });
  return result.problems;
}

describe('the file list', () => {
  it('takes every built file but index.html, and the /assets/ files index.html names', () => {
    const files = deployFiles(
      [
        { path: '/index.html', size: 1 },
        { path: '/styles/liberty.json', size: 5 },
        { path: '/api/statistics.json' },
      ],
      HTML
    );
    expect(files).toEqual([
      { path: '/assets/index-AAAA.js' },
      { path: '/assets/index-CCCC.css' },
      { path: '/assets/vendor-BBBB.js' },
      { path: '/styles/liberty.json', size: 5 },
    ]);
  });

  it('reads script, modulepreload and stylesheet paths from index.html', () => {
    expect(assetsInHtml(HTML)).toEqual([
      '/assets/index-AAAA.js',
      '/assets/index-CCCC.css',
      '/assets/vendor-BBBB.js',
    ]);
  });

  it('lists a folder as URL paths with sizes', () => {
    const dir = mkdtempSync(join(tmpdir(), 'deploy-contract-'));
    mkdirSync(join(dir, 'fonts', 'Noto Sans Regular'), { recursive: true });
    writeFileSync(join(dir, 'fonts', 'Noto Sans Regular', '0-255.pbf'), 'abc');
    writeFileSync(join(dir, 'index.html'), 'x');
    expect(listFiles(dir)).toEqual([
      { path: '/fonts/Noto Sans Regular/0-255.pbf', size: 3 },
      { path: '/index.html', size: 1 },
    ]);
  });

  it('encodes each path segment', () => {
    expect(encodePath('/fonts/Noto Sans SC/19968-20223.pbf')).toBe(
      '/fonts/Noto%20Sans%20SC/19968-20223.pbf'
    );
  });

  it('has a content type for every kind of file in public/', () => {
    const publicDir = join(import.meta.dirname, '..', '..', 'public');
    const extensions = new Set(listFiles(publicDir).map((file) => extensionOf(file.path)));
    const missing = [...extensions].filter((extension) => CONTENT_TYPES[extension] === undefined);
    expect(missing, 'add these extensions to CONTENT_TYPES').toEqual([]);
  });

  it('has a content type for every kind of asset file in src/assets/ (fonts)', () => {
    const assetsDir = join(import.meta.dirname, '..', '..', 'src', 'assets');
    const extensions = new Set(
      listFiles(assetsDir)
        .map((file) => extensionOf(file.path))
        // The licence texts next to the files; Vite emits only what is imported.
        .filter((extension) => extension !== 'md' && extension !== 'txt')
    );
    expect(extensions.has('woff2')).toBe(true);
    const missing = [...extensions].filter((extension) => CONTENT_TYPES[extension] === undefined);
    expect(missing, 'add these extensions to CONTENT_TYPES').toEqual([]);
  });

  it('takes font/woff2 for .woff2 and nothing else', () => {
    const woff2 = CONTENT_TYPES['woff2'];
    expect(woff2?.test('font/woff2')).toBe(true);
    expect(woff2?.test('binary/octet-stream')).toBe(false);
    expect(woff2?.test('application/octet-stream')).toBe(false);
  });
});

describe('the asset contract', () => {
  it('passes for a deploy as scripts/deploy.ts uploads it', async () => {
    expect(await check(goodOrigin())).toEqual([]);
  });

  it('fails for a font uploaded without its content type', async () => {
    const files = goodOrigin();
    files.set('/assets/fraunces-digits-EEEE.woff2', {
      status: 200,
      headers: {
        'content-type': 'binary/octet-stream',
        'cache-control': YEAR,
        'content-length': '100',
      },
    });
    expect(await check(files)).toEqual([
      '/assets/fraunces-digits-EEEE.woff2: content type "binary/octet-stream" does not match .woff2',
    ]);
  });

  it('fails when a file of public/ is missing from the bucket (#52: /styles/liberty.json)', async () => {
    const files = goodOrigin();
    files.delete('/styles/liberty.json');
    expect(await check(files)).toEqual([
      '/styles/liberty.json: HTTP 403 (the file is not in the bucket)',
    ]);
  });

  it('requires revalidation and the correct MIME type for discovery files', () => {
    for (const [path, type] of [
      ['/index.de.html', 'text/html'],
      ['/atlas.html', 'text/html'],
      ['/atlas/roman-empire-117.html', 'text/html'],
      ['/robots.txt', 'text/plain'],
      ['/sitemap.xml', 'application/xml'],
    ] as const) {
      expect(assetProblems({ path }, file(type, NO_CACHE))).toEqual([]);
      expect(assetProblems({ path }, file(type, YEAR))).not.toEqual([]);
      expect(assetProblems({ path }, file('application/json', NO_CACHE))).not.toEqual([]);
    }
    expect(assetProblems({ path: '/atlas/index.html' }, file('text/html', YEAR))).not.toEqual([]);
  });

  it('accepts HTML for versioned story cards and checks their cache policy', () => {
    const card = { path: '/s/KHA-1263-v1.html' };
    const response = file('text/html', YEAR);
    expect(assetProblems(card, response)).toEqual([]);
    expect(assetProblems({ path: '/s/de/ROM-117-v2.html' }, response)).toEqual([]);
    expect(assetProblems({ path: '/s/de/index.html' }, response)).not.toEqual([]);
    expect(assetProblems(card, file('text/html', NO_CACHE))).not.toEqual([]);
    expect(assetProblems(card, file('text/plain', YEAR))).not.toEqual([]);
    expect(assetProblems({ path: '/s/unexpected.html' }, response)).not.toEqual([]);
  });

  it('fails when a file is answered with index.html (the old SPA fallback)', async () => {
    const files = goodOrigin();
    files.set('/fonts/Noto%20Sans%20Regular/0-255.pbf', {
      status: 200,
      headers: { 'content-type': 'text/html', 'cache-control': NO_CACHE },
    });
    const problems = await check(files);
    expect(problems).toContain(
      '/fonts/Noto Sans Regular/0-255.pbf: served as text/html (index.html instead of the file)'
    );
  });

  it('fails on a wrong content type, an older copy and a missing hashed asset', async () => {
    const files = goodOrigin();
    files.set('/assets/index-CCCC.css', {
      status: 200,
      headers: { 'content-type': 'text/plain', 'cache-control': YEAR },
    });
    files.set('/favicon.svg', {
      status: 200,
      headers: { 'content-type': 'image/svg+xml', 'cache-control': YEAR, 'content-length': '99' },
    });
    files.delete('/assets/maplibre-gl-worker-DDDD.js');
    expect(await check(files)).toEqual([
      '/assets/index-CCCC.css: content type "text/plain" does not match .css',
      '/assets/maplibre-gl-worker-DDDD.js: HTTP 403 (the file is not in the bucket)',
      '/favicon.svg: 99 bytes, the build has 100 (an older copy?)',
    ]);
  });

  it('does not compare sizes of a compressed answer', () => {
    const answer: HttpAnswer = {
      status: 200,
      headers: {
        'content-type': 'image/svg+xml',
        'cache-control': YEAR,
        'content-length': '40',
        'content-encoding': 'br',
      },
    };
    expect(assetProblems({ path: '/favicon.svg', size: 100 }, answer)).toEqual([]);
  });

  it('retries a 5xx and a network error, and reports one that stays', async () => {
    const files = goodOrigin();
    const tries = new Map<string, number>();
    const call: HttpCall = async (url, method) => {
      const path = new URL(url).pathname;
      const count = (tries.get(path) ?? 0) + 1;
      tries.set(path, count);
      if (path === '/favicon.svg' && count === 1) return { status: 503, headers: {} };
      if (path === '/styles/liberty.json' && count === 1) throw new Error('ECONNRESET');
      if (path === '/images/favicon.ico') throw new Error('ETIMEDOUT');
      return originCall(files)(url, method);
    };
    const result = await checkAssets(deployFiles(BUILD, HTML), {
      baseUrl: SITE,
      call,
      retryDelayMs: 0,
    });
    expect(result.problems).toEqual(['/images/favicon.ico: request failed (ETIMEDOUT)']);
    expect(tries.get('/images/favicon.ico')).toBe(3);
  });
});

describe('the Cache-Control rules', () => {
  it('accepts what scripts/deploy.ts sets', () => {
    expect(cacheControlProblem('/index.html', NO_CACHE)).toBeUndefined();
    expect(cacheControlProblem('/styles/liberty.json', HOUR)).toBeUndefined();
    expect(cacheControlProblem('/assets/index-AAAA.js', YEAR)).toBeUndefined();
    expect(cacheControlProblem('/fonts/Cairo/0-255.pbf', YEAR)).toBeUndefined();
    expect(cacheControlProblem('/images/compass.png', YEAR)).toBeUndefined();
  });

  it('fails on a long cache for index.html', () => {
    expect(cacheControlProblem('/index.html', YEAR)).toMatch(/expected max-age=0/);
    expect(cacheControlProblem('/index.html', undefined)).toMatch(/no Cache-Control/);
  });

  it('fails on immutable or a year for /styles/*.json (#50 item 2)', () => {
    expect(cacheControlProblem('/styles/liberty.json', YEAR)).toMatch(
      /expected max-age=3600 without immutable/
    );
    expect(
      cacheControlProblem('/styles/liberty.json', 'public, max-age=3600, immutable')
    ).toBeDefined();
  });

  it('fails on a hashed asset or a font without immutable', () => {
    expect(cacheControlProblem('/assets/index-AAAA.js', 'public, max-age=31536000')).toBeDefined();
    expect(cacheControlProblem('/fonts/Cairo/0-255.pbf', HOUR)).toBeDefined();
  });

  it('turns a wrong header into a failure of the asset contract', async () => {
    const files = goodOrigin();
    files.set('/styles/liberty.json', {
      status: 200,
      headers: { 'content-type': 'application/json', 'cache-control': YEAR },
    });
    expect(await check(files)).toEqual([
      '/styles/liberty.json: Cache-Control "public, max-age=31536000, immutable", expected max-age=3600 without immutable (the path stays the same when the file changes)',
    ]);
  });
});

describe('the new build is live', () => {
  /** A clock the fake sleep moves forward. */
  function clock(): { now: () => number; sleep: (ms: number) => Promise<void> } {
    let time = 0;
    return {
      now: () => time,
      sleep: (ms) => {
        time += ms;
        return Promise.resolve();
      },
    };
  }

  const serving =
    (html: () => string, cache = NO_CACHE): HttpCall =>
    () =>
      Promise.resolve({ status: 200, headers: { 'cache-control': cache }, body: html() });

  it('passes when / and /index.html are the build', async () => {
    const result = await waitForBuild({
      baseUrl: SITE,
      expectedHtml: HTML,
      call: serving(() => HTML),
      ...clock(),
    });
    expect(result).toMatchObject({ live: true, attempts: 1, problems: [] });
  });

  it('waits while the edge still serves the previous build', async () => {
    let tries = 0;
    const result = await waitForBuild({
      baseUrl: SITE,
      expectedHtml: HTML,
      call: serving(() => (++tries <= 4 ? OLD_HTML : HTML)),
      intervalMs: 15_000,
      ...clock(),
    });
    expect(result).toMatchObject({ live: true, attempts: 3, elapsedMs: 30_000 });
  });

  it('fails a stale edge cache after the deadline instead of passing it', async () => {
    const result = await waitForBuild({
      baseUrl: SITE,
      expectedHtml: HTML,
      call: serving(() => OLD_HTML),
      timeoutMs: 10 * 60_000,
      intervalMs: 15_000,
      ...clock(),
    });
    expect(result.live).toBe(false);
    expect(result.elapsedMs).toBeLessThanOrEqual(10 * 60_000);
    expect(result.problems).toEqual([
      '/: serves /assets/index-OLD0.js, the build has /assets/index-AAAA.js',
      '/index.html: serves /assets/index-OLD0.js, the build has /assets/index-AAAA.js',
    ]);
  });

  it('fails when one of / and /index.html is stale or an error', async () => {
    const call: HttpCall = (url) =>
      Promise.resolve(
        url.endsWith('/index.html')
          ? { status: 200, headers: {}, body: OLD_HTML }
          : { status: 502, headers: {}, body: '' }
      );
    const result = await waitForBuild({
      baseUrl: SITE,
      expectedHtml: HTML,
      call,
      timeoutMs: 0,
      ...clock(),
    });
    expect(result.live).toBe(false);
    expect(result.problems).toEqual([
      '/: HTTP 502',
      '/index.html: serves /assets/index-OLD0.js, the build has /assets/index-AAAA.js',
    ]);
  });
});

describe('scripts/deploy.ts', () => {
  // The rules above restate the upload commands; keep them in step.
  const deploy = readFileSync(
    join(import.meta.dirname, '..', '..', 'scripts', 'deploy.ts'),
    'utf8'
  );

  it('uploads with the Cache-Control values the contract expects', () => {
    expect(deploy).toContain(`--cache-control "${YEAR}"`);
    expect(deploy).toContain(`--cache-control "${HOUR}"`);
    expect(deploy).toContain(`--cache-control "${NO_CACHE}"`);
  });

  it('keeps the JS, CSS and fonts of earlier builds for tabs opened before a deploy', () => {
    // A lazy chunk (a language, the ruler story with its RulerStory-<hash>.css)
    // is fetched when it is first used; an old tab then asks for the old file.
    const sync = /aws s3 sync dist\/[^;]*?--delete[^;]*?\);/.exec(deploy)?.[0] ?? '';
    expect(sync).not.toBe('');
    for (const kind of ['*.js', '*.css', '*.woff2']) {
      expect(sync).toContain(`--exclude "${kind}"`);
      expect(deploy).toContain(`--recursive --exclude "*" --include "${kind}"`);
    }
    expect(deploy).toContain('--content-type "text/css"');
  });
});

describe('the font faces of the built CSS', () => {
  const FACE = (src: string) =>
    `a{color:red}@font-face{font-family:Fraunces;src:${src} format("woff2");font-weight:500}`;

  it('passes for the story digits face Vite fingerprints into /assets/', () => {
    expect(fontFaceProblems(FACE('url(/assets/fraunces-digits-Bx3aZ_9q.woff2)'))).toEqual([]);
    expect(fontFaceProblems(FACE('url("/assets/fraunces-digits-Bx3aZ_9q.woff2")'))).toEqual([]);
  });

  it('fails for a face inlined as a data: URL (the CSP font-src blocks it)', () => {
    const problems = fontFaceProblems(FACE('url(data:font/woff2;base64,d09GMgABAAAAAAi8)'));
    expect(problems).toHaveLength(2);
    expect(problems[0]).toMatch(/data: URL.*CSP/);
    expect(problems[1]).toMatch(/no @font-face loads/);
  });

  it('fails when the face is missing or loads from another place', () => {
    expect(fontFaceProblems('a{color:red}')).toEqual([
      'no @font-face loads /assets/fraunces-digits-<hash>.woff2 (the story digits)',
    ]);
    expect(
      fontFaceProblems(FACE('url(https://fonts.gstatic.com/s/fraunces/v31/x.woff2)'))
    ).toContain(
      '@font-face URL https://fonts.gstatic.com/s/fraunces/v31/x.woff2 is not under /assets/'
    );
    expect(fontFaceProblems(FACE('url(/assets/fraunces-digits.woff2)'))).toHaveLength(1);
  });
});
