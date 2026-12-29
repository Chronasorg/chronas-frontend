/**
 * The deploy contract of issue #95, items 1 to 3: what the post-deploy check
 * (`tests/e2e/deployment.setup.ts`, `tests/e2e/deployment.spec.ts`) asserts
 * about the files on the deployed origin. Plain functions with the HTTP call
 * passed in, so `deployContract.test.ts` can prove each failure without a
 * network.
 *
 * 1. **The new build is live:** the deployed `/` and `/index.html` are
 *    byte-identical to `dist/index.html` of the same run. The hashed asset
 *    names in it make it unique per build, so a stale edge cache fails here
 *    instead of passing every later check with the previous build.
 * 2. **Asset contract:** every file of `dist/` except `index.html`, plus every
 *    `/assets/*` file the deployed `index.html` names, answers a HEAD with 200,
 *    the content type of its extension (HTML only for preview cards) and, where the size
 *    is known, the size of the built file. A file missing from the bucket gets
 *    S3's 403; in the past (#52) it got index.html with 200, which only the
 *    content type could tell apart.
 * 3. **Cache-Control**, as `scripts/deploy.ts` sets it (CLAUDE.md "Cache
 *    strategy", the decision of #50 item 2): `index.html` max-age=0,
 *    `/styles/*.json` one hour and never `immutable` (they keep their path when
 *    they change), everything else a year and `immutable`.
 */

import { readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

/** A file to check: its URL path, and its size in bytes when known. */
export interface DeployFile {
  path: string;
  size?: number;
}

/** What the checks read of an HTTP response. */
export interface HttpAnswer {
  status: number;
  /** Header names in lower case. */
  headers: Record<string, string>;
  body?: string;
}

/** One HTTP call. A thrown error is a network failure. */
export type HttpCall = (url: string, method: 'GET' | 'HEAD') => Promise<HttpAnswer>;

/** The real HTTP call: Node's fetch, uncompressed so `content-length` is the file size. */
export const fetchCall: HttpCall = async (url, method) => {
  const response = await fetch(url, {
    method,
    redirect: 'manual',
    headers: { 'accept-encoding': 'identity' },
  });
  const headers: Record<string, string> = {};
  response.headers.forEach((value, name) => {
    headers[name.toLowerCase()] = value;
  });
  return { status: response.status, headers, body: method === 'GET' ? await response.text() : '' };
};

// ---------------------------------------------------------------------------
// The file list
// ---------------------------------------------------------------------------

/** Every file below `dir` as a URL path (`/fonts/Cairo/0-255.pbf`) with its size. */
export function listFiles(dir: string): DeployFile[] {
  const files: DeployFile[] = [];
  const walk = (current: string): void => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const full = join(current, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile()) {
        files.push({
          path: `/${relative(dir, full).split(sep).join('/')}`,
          size: statSync(full).size,
        });
      }
    }
  };
  walk(dir);
  return files.sort((a, b) => a.path.localeCompare(b.path));
}

/**
 * Paths under `api/` belong to chronas-api (`api/statistics.json`), which
 * `scripts/deploy.ts` leaves alone; `index.html` is checked by item 1.
 */
function isFrontendAsset(path: string): boolean {
  return path !== '/index.html' && !path.startsWith('/api/');
}

/** The `/assets/*` files an `index.html` loads (script, stylesheet, modulepreload). */
export function assetsInHtml(html: string): string[] {
  const paths = [...html.matchAll(/(?:src|href)="(\/assets\/[^"?#]+)"/g)].flatMap((match) =>
    match[1] === undefined ? [] : [match[1]]
  );
  return [...new Set(paths)].sort();
}

/**
 * The files to check: the build's files (or `public/`'s, see below) plus the
 * `/assets/*` the deployed `index.html` names. A path in both keeps the size.
 */
export function deployFiles(buildFiles: readonly DeployFile[], deployedHtml: string): DeployFile[] {
  const byPath = new Map<string, DeployFile>();
  for (const file of buildFiles) if (isFrontendAsset(file.path)) byPath.set(file.path, file);
  for (const path of assetsInHtml(deployedHtml)) if (!byPath.has(path)) byPath.set(path, { path });
  return [...byPath.values()].sort((a, b) => a.path.localeCompare(b.path));
}

/** A URL path with each segment encoded (`/fonts/Noto%20Sans%20Regular/0-255.pbf`). */
export function encodePath(path: string): string {
  return path
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
}

// ---------------------------------------------------------------------------
// Content type and Cache-Control rules
// ---------------------------------------------------------------------------

/**
 * Content type per extension. S3 sends what `aws s3 sync` guessed at upload;
 * for `.pbf` that is `binary/octet-stream`. `.woff2` (the story digits font
 * Vite emits from `src/assets/`) is uploaded as `font/woff2` explicitly. Every
 * extension in `public/` and of the asset files in `src/assets/` must have an
 * entry (a unit test checks it), so a new kind of file can't ship unchecked.
 */
export const CONTENT_TYPES: Readonly<Record<string, RegExp>> = {
  txt: /^text\/plain\b/,
  xml: /^application\/xml\b/,
  html: /^text\/html\b/,
  js: /^(application|text)\/javascript\b/,
  mjs: /^(application|text)\/javascript\b/,
  css: /^text\/css\b/,
  json: /^application\/json\b/,
  pbf: /^(application\/(x-protobuf|octet-stream|vnd\.mapbox-vector-tile)|binary\/octet-stream)\b/,
  png: /^image\/png\b/,
  jpg: /^image\/jpeg\b/,
  jpeg: /^image\/jpeg\b/,
  svg: /^image\/svg\+xml\b/,
  ico: /^image\/(x-icon|vnd\.microsoft\.icon)\b/,
  md: /^text\/(markdown|plain)\b/,
  woff2: /^font\/woff2\b/,
};

export function extensionOf(path: string): string {
  const name = path.slice(path.lastIndexOf('/') + 1);
  const dot = name.lastIndexOf('.');
  return dot <= 0 ? '' : name.slice(dot + 1).toLowerCase();
}

function isAtlasPage(path: string): boolean {
  return path === '/atlas.html' || /^\/atlas\/[a-z-]+-\d+\.html$/.test(path);
}

export type CacheRule = 'revalidate' | 'one-hour' | 'immutable';

/** The Cache-Control rule of a path, as `scripts/deploy.ts` uploads it. */
export function cacheRuleOf(path: string): CacheRule {
  if (
    path === '/index.de.html' ||
    isAtlasPage(path) ||
    path === '/robots.txt' ||
    path === '/sitemap.xml'
  )
    return 'revalidate';
  if (path === '/index.html' || path === '/') return 'revalidate';
  if (/^\/styles\/[^/]+\.json$/.test(path)) return 'one-hour';
  return 'immutable';
}

function maxAge(cacheControl: string): number | undefined {
  const match = /(?:^|[\s,])max-age=(\d+)/.exec(cacheControl);
  return match?.[1] === undefined ? undefined : Number(match[1]);
}

/** A problem with the Cache-Control header of `path`, or undefined when it follows its rule. */
export function cacheControlProblem(
  path: string,
  cacheControl: string | undefined
): string | undefined {
  const value = (cacheControl ?? '').toLowerCase();
  const age = maxAge(value);
  const immutable = /(?:^|[\s,])immutable(?:$|[\s,])/.test(value);
  const shown = cacheControl ?? 'no Cache-Control';
  switch (cacheRuleOf(path)) {
    case 'revalidate':
      return age === 0 && !immutable
        ? undefined
        : `${path}: Cache-Control "${shown}", expected max-age=0 (a cached index.html keeps visitors on an old build)`;
    case 'one-hour':
      return age === 3600 && !immutable
        ? undefined
        : `${path}: Cache-Control "${shown}", expected max-age=3600 without immutable (the path stays the same when the file changes)`;
    case 'immutable':
      return age === 31_536_000 && immutable
        ? undefined
        : `${path}: Cache-Control "${shown}", expected max-age=31536000, immutable`;
  }
}

/** Every problem of one HEAD answer for `file`; empty when it follows the contract. */
export function assetProblems(file: DeployFile, answer: HttpAnswer): string[] {
  const { path } = file;
  if (answer.status !== 200) {
    const missing = answer.status === 403 || answer.status === 404;
    return [
      `${path}: HTTP ${String(answer.status)}${missing ? ' (the file is not in the bucket)' : ''}`,
    ];
  }
  const problems: string[] = [];
  const type = (answer.headers['content-type'] ?? '').toLowerCase();
  const expected = CONTENT_TYPES[extensionOf(path)];
  const preview = /^\/s\/(?:[a-z]{2}\/)?[A-Z]+-\d+-v\d+\.html$/.test(path);
  if (type.startsWith('text/html') && path !== '/index.de.html' && !preview && !isAtlasPage(path)) {
    problems.push(`${path}: served as text/html (index.html instead of the file)`);
  } else if (expected !== undefined && !expected.test(type)) {
    problems.push(`${path}: content type "${type || 'none'}" does not match .${extensionOf(path)}`);
  }
  const length = answer.headers['content-length'];
  if (
    file.size !== undefined &&
    length !== undefined &&
    answer.headers['content-encoding'] === undefined &&
    Number(length) !== file.size
  ) {
    problems.push(`${path}: ${length} bytes, the build has ${String(file.size)} (an older copy?)`);
  }
  const cache = cacheControlProblem(path, answer.headers['cache-control']);
  if (cache !== undefined) problems.push(cache);
  return problems;
}

// ---------------------------------------------------------------------------
// The checks
// ---------------------------------------------------------------------------

export interface AssetCheckOptions {
  baseUrl: string;
  call?: HttpCall;
  /** Requests at the same time. Default 16. */
  concurrency?: number;
  /** Extra tries for a network error or a 5xx (not ours to fix). Default 2. */
  retries?: number;
  /** Pause before an extra try, times the try's number. Default 1 s. */
  retryDelayMs?: number;
}

export interface AssetCheckResult {
  checked: number;
  problems: string[];
}

/** HEAD every file and collect every problem (all of them, not just the first). */
export async function checkAssets(
  files: readonly DeployFile[],
  {
    baseUrl,
    call = fetchCall,
    concurrency = 16,
    retries = 2,
    retryDelayMs = 1000,
  }: AssetCheckOptions
): Promise<AssetCheckResult> {
  const origin = baseUrl.replace(/\/+$/, '');
  const problems: string[][] = files.map(() => []);
  let next = 0;

  const headWithRetry = async (url: string): Promise<HttpAnswer> => {
    for (let attempt = 0; ; attempt++) {
      try {
        const answer = await call(url, 'HEAD');
        if (answer.status < 500 || attempt >= retries) return answer;
      } catch (error) {
        if (attempt >= retries) throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, retryDelayMs * (attempt + 1)));
    }
  };

  const worker = async (): Promise<void> => {
    while (next < files.length) {
      const index = next++;
      const file = files[index];
      if (file === undefined) continue;
      try {
        problems[index] = assetProblems(
          file,
          await headWithRetry(`${origin}${encodePath(file.path)}`)
        );
      } catch (error) {
        problems[index] = [
          `${file.path}: request failed (${error instanceof Error ? error.message : String(error)})`,
        ];
      }
    }
  };

  await Promise.all(
    Array.from({ length: Math.max(1, Math.min(concurrency, files.length)) }, worker)
  );
  return { checked: files.length, problems: problems.flat() };
}

export interface BuildLiveOptions {
  baseUrl: string;
  /** `dist/index.html` of the deploy under test. */
  expectedHtml: string;
  call?: HttpCall;
  /** How long to wait for the edge to serve the new build. Default 10 min. */
  timeoutMs?: number;
  /** Pause between tries. Default 15 s. */
  intervalMs?: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  log?: (line: string) => void;
}

export interface BuildLiveResult {
  live: boolean;
  attempts: number;
  elapsedMs: number;
  /** Why the last try didn't match; empty when live. */
  problems: string[];
}

/** The script of an index.html, to name the build in a message. */
function entryScript(html: string): string {
  return /<script[^>]+src="([^"]+)"/.exec(html)?.[1] ?? 'no entry script';
}

/**
 * Wait until `/` and `/index.html` on the origin are byte-identical to the
 * build's `index.html`. Both, because the edge function serves `/` from
 * `/index.html` but a stale copy could sit under either key.
 */
export async function waitForBuild({
  baseUrl,
  expectedHtml,
  call = fetchCall,
  timeoutMs = 10 * 60_000,
  intervalMs = 15_000,
  now = Date.now,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  log = () => undefined,
}: BuildLiveOptions): Promise<BuildLiveResult> {
  const origin = baseUrl.replace(/\/+$/, '');
  const start = now();
  const expected = entryScript(expectedHtml);
  for (let attempts = 1; ; attempts++) {
    const problems: string[] = [];
    for (const path of ['/', '/index.html']) {
      try {
        const answer = await call(`${origin}${path}`, 'GET');
        const body = answer.body ?? '';
        if (answer.status !== 200) problems.push(`${path}: HTTP ${String(answer.status)}`);
        else if (body !== expectedHtml) {
          problems.push(`${path}: serves ${entryScript(body)}, the build has ${expected}`);
        }
      } catch (error) {
        problems.push(
          `${path}: request failed (${error instanceof Error ? error.message : String(error)})`
        );
      }
    }
    const elapsedMs = now() - start;
    if (problems.length === 0) return { live: true, attempts, elapsedMs, problems };
    if (elapsedMs + intervalMs > timeoutMs) return { live: false, attempts, elapsedMs, problems };
    log(
      `try ${String(attempts)}: ${problems.join('; ')}; next try in ${String(intervalMs / 1000)} s`
    );
    await sleep(intervalMs);
  }
}

// ---------------------------------------------------------------------------
// Font faces of the built CSS (the story digits, issue #17)
// ---------------------------------------------------------------------------

/** The `url(…)` values of each `@font-face` block of a stylesheet. */
export function fontFaceUrls(css: string): string[] {
  return [...css.matchAll(/@font-face\s*\{([^}]*)\}/g)].flatMap((block) =>
    [...(block[1] ?? '').matchAll(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g)].flatMap((match) =>
      match[2] === undefined ? [] : [match[2]]
    )
  );
}

/**
 * Every problem of the `@font-face` rules in the built CSS: the story digits'
 * face must load `/assets/fraunces-digits-<hash>.woff2` from our origin, and no
 * face may use a `data:` URL (the CSP's `font-src` has no `data:`, so the
 * browser would refuse it and draw Georgia). Vite inlines files under 4 KB as
 * `data:` unless `assetsInlineLimit` in `vite.config.ts` keeps fonts out.
 */
export function fontFaceProblems(css: string): string[] {
  const urls = fontFaceUrls(css);
  const problems = urls
    .filter((url) => /^data:/i.test(url))
    .map(
      (url) => `@font-face with a data: URL (${url.slice(0, 40)}…), blocked by the CSP font-src`
    );
  const external = urls.filter((url) => !/^data:/i.test(url) && !url.startsWith('/assets/'));
  for (const url of external) problems.push(`@font-face URL ${url} is not under /assets/`);
  if (!urls.some((url) => /^\/assets\/fraunces-digits-[\w-]{6,}\.woff2$/.test(url))) {
    problems.push('no @font-face loads /assets/fraunces-digits-<hash>.woff2 (the story digits)');
  }
  return problems;
}
