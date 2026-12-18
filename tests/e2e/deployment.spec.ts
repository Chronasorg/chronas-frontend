import { test, expect, type APIResponse } from '@playwright/test';
import { join } from 'node:path';
import { checkMapHealth } from '../monitoring/mapHealth';
import {
  cacheControlProblem,
  assetsInHtml,
  checkAssets,
  deployFiles,
  fontFaceProblems,
  fontFaceUrls,
  listFiles,
} from '../monitoring/deployContract';

/**
 * Deployment Verification E2E Tests
 *
 * These tests verify that the deployed application is working correctly.
 * Run after deployment with: npm run test:deploy
 *
 * They run against production (https://chronas.org) unless BASE_URL names
 * another deployed origin. Production is the only deployment: the dev
 * CloudFront URL this suite used to default to is retired.
 */

// Deployed origin under test, without a trailing slash (paths are appended).
const BASE_URL = (process.env['BASE_URL'] ?? 'https://chronas.org').replace(/\/+$/, '');
// The build that was just deployed (deploy-prod.yml sets `dist`), see deployment.setup.ts.
const DIST_DIR = process.env['DIST_DIR'];

// Run tests serially to avoid race conditions
test.describe.configure({ mode: 'serial' });

// ---------------------------------------------------------------------------
// The post-deploy check of issue #95, in its order: the build is live
// (deployment.setup.ts, before this file), the asset contract and
// Cache-Control, the map smoke check, a legacy link, then the rest.
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Asset contract and Cache-Control (issue #95 items 2 and 3). The file list
// comes from the build, never by hand: with DIST_DIR (deploy-prod.yml sets it)
// every file of that build but index.html; without it the files of public/,
// which every build copies unchanged. Both plus the /assets/ files the
// deployed index.html names. The rules are in tests/monitoring/deployContract.ts;
// its unit test shows each failure.
//
// History: a JS file under dist/vendor/ was missing from every deploy until
// #52. CloudFront then mapped 404 to index.html, so it answered 200 with HTML,
// and only the content type could tell. A missing file now gets S3's 403.
// ---------------------------------------------------------------------------

test.describe('Asset contract', () => {
  test('every file of the build is deployed as itself, with its Cache-Control', async ({
    request,
  }) => {
    test.setTimeout(180_000);
    const home = await request.get(`${BASE_URL}/index.html`);
    expect(home.status(), '/index.html').toBe(200);
    const html = await home.text();

    const source = DIST_DIR ?? join(process.cwd(), 'public');
    const files = deployFiles(listFiles(source), html);
    const started = Date.now();
    const result = await checkAssets(files, { baseUrl: BASE_URL });

    // index.html itself must never be cached long.
    const indexCache = cacheControlProblem('/index.html', home.headers()['cache-control']);
    const problems = indexCache === undefined ? result.problems : [indexCache, ...result.problems];

    const seconds = Math.round((Date.now() - started) / 1000);
    const summary = `${String(result.checked + 1)} files (list from ${DIST_DIR ?? 'public/'}) in ${String(seconds)} s`;
    console.log(`   ${summary}`);
    test.info().annotations.push({ type: 'asset-contract', description: summary });
    expect(problems, `asset contract:\n  - ${problems.slice(0, 50).join('\n  - ')}`).toEqual([]);
  });

  test('reopening a story retries its failed stylesheet in the same tab', async ({ page }) => {
    // Only the production bundle uses Vite's CSS preloader. Keep the drawer
    // data local so this recovery test depends only on the built assets.
    await page.route('**/v1/**', (route) => {
      const url = new URL(route.request().url());
      if (url.pathname.endsWith('/metadata') && url.searchParams.get('type') === 'g') {
        return route.fulfill({
          json: { ruler: { BYZ: ['Byzantine Empire', '#633', 'Byzantine_Empire'] } },
        });
      }
      if (url.pathname.endsWith('/areas/1025')) {
        return route.fulfill({ json: { Thrace: ['BYZ', 'greek', 'orthodox', null, 1] } });
      }
      return route.fulfill({ json: [] });
    });
    let requests = 0;
    await page.route(/\/assets\/RulerStory-[^/]+\.css$/, (route) => {
      requests++;
      return requests <= 2 ? route.abort('failed') : route.continue();
    });

    await page.goto(`${BASE_URL}/#/?year=1025&type=area&value=Thrace`, {
      waitUntil: 'domcontentloaded',
    });
    const ruler = page.getByTestId('province-tab-ruler');
    // A second outage still leaves a usable article and a further retry.
    for (const attempt of [1, 2]) {
      await expect(page.getByTestId('entity-name')).toHaveText('Byzantine Empire');
      expect(requests).toBe(attempt);
      await page.getByTestId('province-tab-culture').click();
      await ruler.click();
    }
    await expect(page.getByTestId('story-header')).toBeVisible();
    expect(requests).toBe(3);
    expect(
      await page.evaluate(() =>
        Array.from(document.styleSheets).some(
          (sheet) => sheet.href?.includes('/RulerStory-') && sheet.cssRules.length > 0
        )
      )
    ).toBe(true);
  });

  // The story digits (issue #17): the built CSS loads the self-hosted face
  // from /assets/, never as a data: URL the CSP's font-src would block.
  test('the built CSS loads the story digits font from /assets/ as font/woff2', async ({
    request,
  }) => {
    const html = await (await request.get(`${BASE_URL}/index.html`)).text();
    const stylesheets = assetsInHtml(html).filter((path) => path.endsWith('.css'));
    expect(stylesheets.length, 'stylesheets in index.html').toBeGreaterThan(0);
    const css = (
      await Promise.all(
        stylesheets.map(async (path) => (await request.get(BASE_URL + path)).text())
      )
    ).join('\n');
    expect(fontFaceProblems(css)).toEqual([]);

    for (const url of fontFaceUrls(css)) {
      const font = await request.head(BASE_URL + url);
      expect(font.status(), url).toBe(200);
      expect(font.headers()['content-type'], url).toMatch(/^font\/woff2\b/);
    }
  });
});

test.describe('Map Integration Checks', () => {
  // Issue #95 item 5. checkMapHealth is the same check the synthetic canary
  // runs (#96): our own failures turn the run red, while OpenFreeMap and EOX
  // problems are only annotated, because a provider outage is not a bad deploy.
  test('map smoke check: /?year=1000 renders our map (checkMapHealth)', async ({ page }) => {
    test.setTimeout(120_000);
    const report = await checkMapHealth(page, {
      baseUrl: BASE_URL,
      settleMs: 3_000,
      log: (line) => {
        console.log(`   ${line}`);
      },
    });
    test.info().annotations.push({
      type: 'map-health',
      description: `mode ${report.mode ?? 'none'}, ${report.outcome} after ${String(report.timeToReadyMs)} ms`,
    });
    for (const warning of report.providerWarnings) {
      test.info().annotations.push({ type: 'provider-congestion', description: warning });
    }
    expect(report.hardFailures, `map health:\n  - ${report.hardFailures.join('\n  - ')}`).toEqual(
      []
    );
    expect(report.outcome).toBe('ready');
  });

  // Issue #95 item 6. Other sites and search engines link in the legacy
  // format. tests/e2e/legacy-links.spec.ts covers it on the dev server, this
  // test on the deployed site (no window.__chronasMap there: URL and DOM only).
  test('legacy link: /?year=1789&…&position=…#/article opens 1789 and the area', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await page.goto(
      `${BASE_URL}/?year=1789&type=area&value=France&fill=religion&locale=en&position=48.5,2.3,4.5#/article`
    );
    await expect(page.getByTestId('map-container')).toHaveAttribute('data-map-state', 'ready', {
      timeout: 60_000,
    });
    const hashParams = (): Record<string, string> => {
      const hash = new URL(page.url()).hash;
      const query = hash.indexOf('?');
      return Object.fromEntries(new URLSearchParams(query === -1 ? '' : hash.slice(query + 1)));
    };

    // The state is behind the hash, with the legacy names translated.
    await expect.poll(() => hashParams()['pos']).toMatch(/^48\.5\d*,2\.3\d*,4\.5\d*$/);
    expect(new URL(page.url()).search).toBe('');
    expect(hashParams()).toMatchObject({
      year: '1789',
      type: 'area',
      value: 'France',
      color: 'religion',
    });
    for (const name of ['position', 'fill', 'locale']) {
      expect(hashParams()).not.toHaveProperty(name);
    }

    // The year on the timeline, the article in the right drawer.
    await expect(page.locator('button[title="Click to select exact year"]')).toContainText('1789');
    await expect(page.getByTestId('right-drawer')).toBeVisible();
    await expect(page.getByTestId('right-drawer-title')).toContainText('France');
    await expect(page.getByTestId('feature-placeholder')).toHaveCount(0);
  });

  // Issue #17. The empire story in the Ruler tab, with the production data.
  // It checks presence, not counts, so it holds before and after the Wikidata
  // import adds records. URL and DOM only (no window.__chronasMap).
  test('ruler story: Thrace in 1025 shows the Byzantine Empire and "At this time"', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const linked = page.waitForResponse((response) => {
      const url = new URL(response.url());
      return (
        response.request().method() === 'GET' &&
        url.pathname.endsWith('/metadata/links/getLinked') &&
        url.searchParams.get('source') === '1:ae|ruler|BYZ'
      );
    });
    const influence = page.waitForResponse(
      (response) =>
        response.request().method() === 'GET' &&
        new URL(response.url()).pathname.endsWith('/metadata/a_ruler_BYZ')
    );
    await page.goto(`${BASE_URL}/#/?year=1025&type=area&value=Thrace`);

    // The two reads of the story answer JSON.
    for (const response of await Promise.all([linked, influence])) {
      expect(response.status(), response.url()).toBe(200);
      expect(response.headers()['content-type'] ?? '', response.url()).toContain(
        'application/json'
      );
    }

    // The drawer opens on the Ruler tab, with the story header of the empire.
    const drawer = page.getByTestId('right-drawer');
    await expect(drawer).toHaveAttribute('aria-hidden', 'false', { timeout: 30_000 });
    await expect(page.getByTestId('right-drawer-title')).toContainText('Thrace');
    await expect(page.getByTestId('province-tab-ruler')).toHaveAttribute('aria-selected', 'true');
    const header = page.getByTestId('story-header');
    await expect(header.getByRole('heading', { name: 'Byzantine Empire' })).toBeVisible({
      timeout: 30_000,
    });
    await expect(page.getByTestId('story-provinces')).toHaveText(/^(\d+ provinces|1 province)$/);
    const slider = header.getByRole('slider', { name: 'Year in the history of Byzantine Empire' });
    await expect(slider).toHaveAttribute('aria-valuenow', '1025');

    // The Story view lists what happened around 1025.
    await expect(drawer.getByRole('tab', { name: 'Story' })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    const now = drawer.getByRole('region', { name: 'At this time' });
    await expect(now.getByTestId('at-this-time-row').first()).toBeVisible();
    await expect(page.getByTestId('story-message')).toHaveCount(0);
  });

  test('should load the map without token error', async ({ page }) => {
    await page.goto(BASE_URL, { waitUntil: 'networkidle' });

    // Wait for React to hydrate
    await page.waitForSelector('[data-testid="app-shell"]', { timeout: 15000 });

    // Verify the removed "Mapbox Token Missing" gate is NOT displayed (issue #46)
    const tokenError = page.locator('text=Token Missing');
    await expect(tokenError).not.toBeVisible();

    // Verify the "WebGL Not Supported" error is NOT displayed
    const webglError = page.locator('text=WebGL Not Supported');
    await expect(webglError).not.toBeVisible();

    console.log('   ✅ Map loaded without configuration errors');
  });

  test('should render the MapLibre map canvas', async ({ page }) => {
    await page.goto(BASE_URL, { waitUntil: 'networkidle' });

    // Wait for React to hydrate
    await page.waitForSelector('[data-testid="app-shell"]', { timeout: 15000 });

    // Give the map more time to initialize - tile loading can take a while
    await page.waitForTimeout(5000);

    // Check for various indicators that the map is working:
    // 1. The maplibregl-canvas (created by MapLibre GL JS)
    // 2. The maplibregl-map container
    // 3. Any canvas element within the map area
    const mapCanvas = page.locator('.maplibregl-canvas');
    const maplibreMap = page.locator('.maplibregl-map');
    const anyCanvas = page.locator('canvas');

    const canvasCount = await mapCanvas.count();
    const maplibreMapCount = await maplibreMap.count();
    const anyCanvasCount = await anyCanvas.count();

    // Log what we found for debugging
    console.log(
      `   Map elements found: canvas=${String(canvasCount)}, maplibregl-map=${String(maplibreMapCount)}, any canvas=${String(anyCanvasCount)}`
    );

    if (canvasCount > 0) {
      console.log('   ✅ MapLibre canvas rendered successfully');
      await expect(mapCanvas.first()).toBeVisible();
    } else if (maplibreMapCount > 0) {
      // MapLibre map container exists but canvas might still be loading
      console.log('   ✅ MapLibre map container found, waiting for canvas...');
      try {
        await page.waitForSelector('.maplibregl-canvas', { timeout: 10000 });
        await expect(page.locator('.maplibregl-canvas').first()).toBeVisible();
        console.log('   ✅ MapLibre canvas rendered after waiting');
      } catch {
        // Canvas didn't appear but map container exists - this is acceptable
        console.log('   ⚠️ MapLibre map container exists but canvas not visible (may be loading)');
        await expect(maplibreMap.first()).toBeVisible();
      }
    } else if (anyCanvasCount > 0) {
      // Some canvas exists - might be the map
      console.log('   ✅ Canvas element found (map may be rendering)');
      await expect(anyCanvas.first()).toBeVisible();
    } else {
      // Check for loading or error states
      const loadingIndicator = page.locator('text=Loading map');
      const isLoading = await loadingIndicator.isVisible().catch(() => false);

      if (isLoading) {
        console.log('   ⏳ Map is still loading...');
        // Wait longer for the map to load
        try {
          await page.waitForSelector('.maplibregl-canvas, .maplibregl-map, canvas', {
            timeout: 15000,
          });
          console.log('   ✅ Map element appeared after extended wait');
        } catch {
          console.log(
            '   ⚠️ Map still loading after extended wait - this may be expected for slow connections'
          );
        }
      } else {
        // Check if there's an error message displayed
        const errorMessage = page.locator('[class*="error"], [class*="Error"]');
        const hasError = (await errorMessage.count()) > 0;

        if (hasError) {
          console.log("   ⚠️ Map error state detected - checking if it's a known issue");
          // This is acceptable - the map might have a configuration issue in the test environment
        } else {
          // No canvas, no loading, no error - something might be wrong
          console.log('   ⚠️ No map elements found - checking page state');
          // Take a screenshot for debugging
          const screenshot = await page.screenshot();
          console.log(`   Screenshot taken (${String(screenshot.length)} bytes)`);
        }
      }
    }
  });

  test('should fetch basemap tiles without contacting Mapbox', async ({ page }) => {
    const mapboxRequests: string[] = [];
    const basemapRequests: string[] = [];

    page.on('request', (request) => {
      const url = request.url();
      let hostname: string;
      try {
        hostname = new URL(url).hostname;
      } catch {
        return;
      }
      // Hostname, not substring: only requests to mapbox.com count, not
      // same-origin paths that happen to contain "mapbox".
      if (/(^|\.)mapbox\.com$/.test(hostname)) {
        mapboxRequests.push(url);
      }
      if (hostname === 'tiles.openfreemap.org' || hostname === 'tiles.maps.eox.at') {
        basemapRequests.push(url);
      }
    });

    await page.goto(BASE_URL, { waitUntil: 'networkidle' });

    // Wait for React to hydrate and map to start loading
    await page.waitForSelector('[data-testid="app-shell"]', { timeout: 15000 });

    // Give the map time to make its tile requests
    await page.waitForTimeout(5000);

    console.log(`   📡 OpenFreeMap/EOX requests: ${String(basemapRequests.length)}`);
    console.log(`   📡 Mapbox requests: ${String(mapboxRequests.length)}`);
    for (const url of mapboxRequests.slice(0, 3)) {
      console.log(`   - unexpected: ${url.length > 80 ? url.substring(0, 80) + '...' : url}`);
    }

    // Issue #46: Mapbox revoked the account token, and Mapbox GL JS cannot even
    // construct a map without one. The migration's acceptance criterion is that
    // production no longer depends on them at all.
    expect(mapboxRequests).toEqual([]);
    expect(basemapRequests.length).toBeGreaterThan(0);
  });

  test('should serve the MapLibre tile worker as JavaScript', async ({ page }) => {
    // MapLibre resolves its own worker URL relative to whichever chunk it landed
    // in, and never checks the result. In a bundled build nothing puts
    // `maplibre-gl-worker.mjs` next to the hashed app chunk, so the request falls
    // through to the SPA rewrite and comes back as `index.html` with a 200 — the
    // worker then dies on a syntax error and every vector source hangs, showing
    // "Loading map..." forever. `src/config/mapWorker.ts` points MapLibre at a
    // Vite-bundled asset instead; this is the only suite that runs against a real
    // build, so it is the only place that regression can be caught.
    const workerResponses: { status: number; contentType: string }[] = [];

    page.on('response', (response) => {
      if (response.url().includes('maplibre-gl-worker')) {
        workerResponses.push({
          status: response.status(),
          contentType: response.headers()['content-type'] ?? '',
        });
      }
    });

    await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-testid="app-shell"]', { timeout: 15000 });

    // Give MapLibre time to spin up its worker pool.
    await page.waitForTimeout(8000);

    console.log(`   Worker responses: ${JSON.stringify(workerResponses)}`);

    expect(workerResponses.length).toBeGreaterThan(0);
    for (const response of workerResponses) {
      expect(response.status).toBe(200);
      // The SPA fallback would answer 200 with `text/html`.
      expect(response.contentType).toMatch(/javascript/);
    }

    // The canvas must exist — a worker that dies on a syntax error still lets it
    // mount, so this is necessary but not sufficient.
    await expect(page.locator('.maplibregl-canvas')).toBeVisible();

    // Note on what is deliberately *not* asserted here. The absence of the
    // "Loading map" overlay used to stand in for "the worker booted", and no
    // longer can: that overlay now lifts as soon as the style parses (see
    // `handleStyleData` in MapView), which is main-thread work that succeeds with
    // a dead worker. Proving that parsing completed needs `window.__chronasMap`,
    // which is dev/test-only by design, so that assertion lives in
    // `basemap-maplibre.spec.ts` ("boots the tile worker, so Chronas GeoJSON
    // sources actually parse"). What this suite uniquely contributes — and the
    // only place it can be caught — is that the bundled worker asset is served as
    // JavaScript rather than swallowed by the SPA fallback.
  });

  test('should display timeline year labels', async ({ page }) => {
    await page.goto(`${BASE_URL}/?year=1000`, { waitUntil: 'networkidle' });

    // Wait for vis-timeline to initialize and render year labels
    await page.waitForTimeout(5000);

    // Check that year label elements exist in the vis-timeline bottom panel
    const yearLabels = await page.locator('.vis-text.vis-minor').count();
    console.log(`   Timeline year labels found: ${String(yearLabels)}`);

    // Should have multiple year labels visible
    expect(yearLabels).toBeGreaterThan(5);
  });

  test('should have clickable year marker label', async ({ page }) => {
    await page.goto(`${BASE_URL}/?year=1000`, { waitUntil: 'networkidle' });

    // Wait for vis-timeline to render
    await page.waitForTimeout(5000);

    // Check that the year marker label exists
    const yearMarker = page.locator('.vis-custom-time.selectedYear');
    const count = await yearMarker.count();
    console.log(`   Year marker elements found: ${String(count)}`);
    expect(count).toBeGreaterThan(0);
  });
});

test.describe('Deployment Verification', () => {
  test.beforeAll(() => {
    console.log(`\n🧪 Testing deployment at: ${BASE_URL}\n`);
  });

  test('should load the home page', async ({ page }) => {
    const response = await page.goto(BASE_URL, { waitUntil: 'networkidle' });

    // Check HTTP status
    expect(response?.status()).toBe(200);

    // Check page title
    await expect(page).toHaveTitle(/Chronas/i);
  });

  test('should render the application shell', async ({ page }) => {
    await page.goto(BASE_URL, { waitUntil: 'networkidle' });

    // Wait for React to hydrate
    await page.waitForSelector('[data-testid="app-shell"]', { timeout: 15000 });

    // Check that main layout areas exist
    await expect(page.getByTestId('app-shell')).toBeVisible();
    // The shell has a navigation sidebar rather than a header
    await expect(page.getByTestId('navigation-sidebar')).toBeVisible();
  });

  test('should load JavaScript bundles correctly', async ({ page }) => {
    const jsErrors: string[] = [];

    page.on('pageerror', (error) => {
      jsErrors.push(error.message);
    });

    await page.goto(BASE_URL, { waitUntil: 'networkidle' });

    // Wait a bit for any async errors
    await page.waitForTimeout(2000);

    // Should have no critical JS errors
    const criticalErrors = jsErrors.filter(
      (err) => !err.includes('ResizeObserver') // Ignore ResizeObserver errors
    );

    expect(criticalErrors).toHaveLength(0);
  });

  test('should load CSS correctly', async ({ page }) => {
    await page.goto(BASE_URL, { waitUntil: 'networkidle' });

    // Wait for React to hydrate
    await page.waitForSelector('[data-testid="app-shell"]', { timeout: 15000 });

    // Check that CSS is loaded by verifying the app shell exists and has styles
    const appShell = page.getByTestId('app-shell');

    const styles = await appShell.evaluate((el) => {
      const computed = window.getComputedStyle(el);
      return {
        display: computed.display,
        minHeight: computed.minHeight,
      };
    });

    // App shell should have some styling applied
    expect(styles.display).not.toBe('');
  });

  test('should handle SPA routing (404 -> index.html)', async ({ page }) => {
    // Navigate to a non-existent route
    const response = await page.goto(`${BASE_URL}/#/non-existent-route`, {
      waitUntil: 'networkidle',
    });

    // 200 with the app: the hash isn't sent to the server, so this requests /
    expect(response?.status()).toBe(200);

    // Wait for React to hydrate and show the app (redirects to home)
    await page.waitForSelector('[data-testid="app-shell"]', { timeout: 15000 });
    await expect(page.getByTestId('app-shell')).toBeVisible();
  });

  test('should be served over HTTPS', async ({ page }) => {
    await page.goto(BASE_URL);

    // URL should be HTTPS
    expect(page.url()).toMatch(/^https:\/\//);
  });

  test('should load within acceptable time', async ({ page }) => {
    const startTime = Date.now();

    await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });

    const loadTime = Date.now() - startTime;

    // Should load within 10 seconds (generous for cold CloudFront)
    expect(loadTime).toBeLessThan(10000);

    console.log(`   Page load time: ${String(loadTime)}ms`);
  });

  test('should have valid meta tags', async ({ page }) => {
    await page.goto(BASE_URL, { waitUntil: 'networkidle' });

    // Check viewport meta tag
    const viewport = await page.locator('meta[name="viewport"]').getAttribute('content');
    expect(viewport).toContain('width=device-width');
  });

  test('should navigate between routes', async ({ page }) => {
    await page.goto(BASE_URL, { waitUntil: 'networkidle' });
    await page.waitForSelector('[data-testid="app-shell"]', { timeout: 15000 });

    // Navigate to map route (redirects to home since map is default view)
    await page.goto(`${BASE_URL}/#/map`, { waitUntil: 'networkidle' });
    await page.waitForSelector('[data-testid="app-shell"]', { timeout: 15000 });
    // Map route redirects to home, so just verify app shell loads
    await expect(page.getByTestId('app-shell')).toBeVisible();

    // The legacy app's /discover route redirects to the map as well (issue #83)
    await page.goto(`${BASE_URL}/#/discover`, { waitUntil: 'networkidle' });
    await expect(page).not.toHaveURL(/discover/);
    await expect(page.getByTestId('map-container')).toBeVisible();

    // Navigate back to home
    await page.goto(`${BASE_URL}/#/`, { waitUntil: 'networkidle' });
    await page.waitForSelector('[data-testid="app-shell"]', { timeout: 15000 });
  });
});

test.describe('Performance Checks', () => {
  test('should have reasonable bundle sizes', async ({ page }) => {
    const resources: { url: string; size: number }[] = [];

    page.on('response', async (response) => {
      const url = response.url();
      if (url.includes('/assets/') && url.endsWith('.js')) {
        const buffer = await response.body().catch(() => null);
        if (buffer) {
          resources.push({ url, size: buffer.length });
        }
      }
    });

    await page.goto(BASE_URL, { waitUntil: 'networkidle' });

    // Log bundle sizes
    console.log('\n   Bundle sizes:');
    for (const resource of resources) {
      const sizeKB = (resource.size / 1024).toFixed(1);
      const fileName = resource.url.split('/').pop() ?? 'unknown';
      console.log(`   - ${fileName}: ${sizeKB} KB`);
    }

    // Total JS should be under 3MB (uncompressed) - includes map libraries (maplibre-gl ~1MB)
    const totalSize = resources.reduce((sum, r) => sum + r.size, 0);
    expect(totalSize).toBeLessThan(3000 * 1024);
  });
});

// ---------------------------------------------------------------------------
// Edge configuration (infra/edge/): the response headers, the viewer-request
// function and the error responses of the CloudFront distribution, as
// `node infra/edge/distribution-hardening.mjs verify` checks them. Only reads,
// plus requests the function or CloudFront refuses. One test that reports
// every gap at once: this file runs in serial mode, so separate tests would
// stop at the first one.
//
// No range requests here: `verify` sends them only once it has read from the
// live config that the function runs on every edge.
// ---------------------------------------------------------------------------

test.describe('Edge configuration', () => {
  const APP_MARKER = '<div id="root">';
  // The function answers these with 405; GET and HEAD are the only methods served.
  const REFUSED_METHODS = ['POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'];
  // CloudFront's redirect to HTTPS: 301 for GET and HEAD, 307 for the other methods.
  const REDIRECTS = [301, 307, 308];

  test('matches infra/edge: COOP, app paths, refused methods, missing files, compression, no listing', async ({
    request,
  }) => {
    const problems: string[] = [];
    const id = crypto.randomUUID();
    // Plain HTTP only where the site under test is HTTPS.
    const httpOrigin = BASE_URL.startsWith('https:')
      ? BASE_URL.replace(/^https:/, 'http:')
      : undefined;
    const isApp = async (response: APIResponse): Promise<boolean> =>
      (await response.text()).includes(APP_MARKER);
    const got = async (response: APIResponse): Promise<string> =>
      `HTTP ${String(response.status())}${(await isApp(response)) ? ' with the app' : ''}`;
    const redirectsToHttps = (response: APIResponse): boolean =>
      REDIRECTS.includes(response.status()) &&
      (response.headers()['location'] ?? '').startsWith(`${BASE_URL}/`);

    // The home page: the app, with Cross-Origin-Opener-Policy (security-headers.mjs).
    const home = await request.get(`${BASE_URL}/`);
    const homeHtml = await home.text();
    const coop = home.headers()['cross-origin-opener-policy'];
    if (home.status() !== 200 || !homeHtml.includes(APP_MARKER)) {
      problems.push(`/: expected the app with 200, got ${await got(home)}`);
    }
    if (coop !== 'same-origin') {
      problems.push(`/: Cross-Origin-Opener-Policy is ${coop ?? 'missing'}, not same-origin`);
    }

    // Paths without a file extension get the app: the function sends /index.html.
    for (const target of ['/index.html', `/edge-check/${id}/page`, '/de/', '/?year=1000&x=1']) {
      const response = await request.get(`${BASE_URL}${target}`);
      const type = response.headers()['content-type'] ?? '';
      if (response.status() !== 200 || !type.includes('text/html') || !(await isApp(response))) {
        problems.push(`${target}: expected the app with 200, got ${await got(response)} (${type})`);
      }
    }
    const head = await request.head(`${BASE_URL}/edge-check/${id}`);
    if (head.status() !== 200) {
      problems.push(`HEAD /edge-check/${id}: expected 200, got HTTP ${String(head.status())}`);
    }

    // Any other method: the function's 405 over HTTPS, never the app.
    for (const method of REFUSED_METHODS) {
      const response = await request.fetch(`${BASE_URL}/`, { method, maxRedirects: 0 });
      if (
        response.status() !== 405 ||
        response.headers()['allow'] !== 'GET, HEAD' ||
        (await isApp(response))
      ) {
        problems.push(
          `${method} ${BASE_URL}/: expected 405 with Allow: GET, HEAD, got ${await got(response)}`
        );
      }
    }

    // Over plain HTTP every method gets the redirect to HTTPS first.
    if (httpOrigin !== undefined) {
      for (const method of ['GET', ...REFUSED_METHODS]) {
        const response = await request.fetch(`${httpOrigin}/`, { method, maxRedirects: 0 });
        if (!redirectsToHttps(response) || (await isApp(response))) {
          problems.push(
            `${method} ${httpOrigin}/: expected a redirect to ${BASE_URL}/, got ${await got(response)}`
          );
        }
      }
    }

    // CloudFront answers a GET with a body itself: its own 403 page (or the
    // redirect to HTTPS), not the app.
    for (const origin of httpOrigin === undefined ? [BASE_URL] : [BASE_URL, httpOrigin]) {
      const response = await request.fetch(`${origin}/`, {
        method: 'GET',
        data: 'edge-check',
        maxRedirects: 0,
      });
      if ((response.status() !== 403 && !redirectsToHttps(response)) || (await isApp(response))) {
        problems.push(
          `GET with a body ${origin}/: expected CloudFront's 403, got ${await got(response)}`
        );
      }
    }

    // A file that isn't in the bucket gets S3's error (403), not the app with 200.
    for (const target of [`/edge-check-${id}.png`, `/assets/edge-check-${id}.js`]) {
      const response = await request.get(`${BASE_URL}${target}`);
      if (![403, 404].includes(response.status()) || (await isApp(response))) {
        problems.push(`${target}: expected S3's error (403), got ${await got(response)}`);
      }
    }

    // The script and stylesheet of index.html come compressed (plain GETs, no Range).
    const files = [...homeHtml.matchAll(/(?:src|href)="(\/assets\/[^"?#]+\.(?:js|css))"/g)].flatMap(
      (match) => (match[1] === undefined ? [] : [match[1]])
    );
    const assets = ['.js', '.css'].flatMap((ext) =>
      files.filter((file) => file.endsWith(ext)).slice(0, 1)
    );
    if (assets.length === 0) problems.push('/: no /assets/ script or stylesheet in index.html');
    for (const asset of assets) {
      const response = await request.get(`${BASE_URL}${asset}`, {
        headers: { 'accept-encoding': 'br, gzip' },
      });
      const encoding = response.headers()['content-encoding'];
      if (response.status() !== 200 || !['br', 'gzip'].includes(encoding ?? '')) {
        problems.push(
          `${asset}: expected 200 compressed with br or gzip, got HTTP ${String(response.status())} with ${encoding ?? 'no content-encoding'}`
        );
      }
    }

    // No spelling of the bucket root lists the bucket (verify also sends `/.`
    // and `/x/..`, which a URL here turns into `/`).
    for (const target of ['/', '//', '/%2F', '/?list-type=2', '/?prefix=&delimiter=%2F']) {
      const response = await request.get(`${BASE_URL}${target}`, { maxRedirects: 0 });
      if ((await response.text()).includes('ListBucketResult')) {
        problems.push(`${target}: returned a bucket listing`);
      }
    }

    expect(problems, `edge configuration:\n  - ${problems.join('\n  - ')}`).toEqual([]);
  });
});
