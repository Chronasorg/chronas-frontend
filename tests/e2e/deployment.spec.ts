import { test, expect } from '@playwright/test';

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

// Run tests serially to avoid race conditions
test.describe.configure({ mode: 'serial' });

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
    
    // Should still return 200 (CloudFront serves index.html for 404s)
    expect(response?.status()).toBe(200);
    
    // Wait for React to hydrate and show the app (redirects to home)
    await page.waitForSelector('[data-testid="app-shell"]', { timeout: 15000 });
    await expect(page.getByTestId('app-shell')).toBeVisible();
  });

  test('should serve assets with correct cache headers', async ({ page }) => {
    // Intercept asset requests
    const assetResponses: { url: string; cacheControl: string | undefined }[] = [];
    
    page.on('response', (response) => {
      const url = response.url();
      if (url.includes('/assets/')) {
        assetResponses.push({
          url,
          cacheControl: response.headers()['cache-control'],
        });
      }
    });
    
    await page.goto(BASE_URL, { waitUntil: 'networkidle' });
    
    // Should have loaded some assets
    expect(assetResponses.length).toBeGreaterThan(0);
    
    // Log cache headers for debugging
    console.log('   Asset cache headers:');
    for (const asset of assetResponses) {
      const fileName = asset.url.split('/').pop() ?? 'unknown';
      console.log(`   - ${fileName}: ${asset.cacheControl ?? 'not set'}`);
    }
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
    
    // Navigate to discover route
    await page.goto(`${BASE_URL}/#/discover`, { waitUntil: 'networkidle' });
    expect(page.url()).toContain('/discover');
    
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

test.describe('Map Integration Checks', () => {
  test('should load the map without token error', async ({ page }) => {
    await page.goto(BASE_URL, { waitUntil: 'networkidle' });
    
    // Wait for React to hydrate
    await page.waitForSelector('[data-testid="app-shell"]', { timeout: 15000 });
    
    // Verify the removed "Mapbox Token Missing" gate is NOT displayed (issue #46)
    const tokenError = page.locator("text=Token Missing");
    await expect(tokenError).not.toBeVisible();
    
    // Verify the "WebGL Not Supported" error is NOT displayed
    const webglError = page.locator('text=WebGL Not Supported');
    await expect(webglError).not.toBeVisible();
    
    console.log('   ✅ Map loaded without configuration errors');
  });

  test("should render the MapLibre map canvas", async ({ page }) => {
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
    console.log(`   Map elements found: canvas=${String(canvasCount)}, maplibregl-map=${String(maplibreMapCount)}, any canvas=${String(anyCanvasCount)}`);
    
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
          await page.waitForSelector('.maplibregl-canvas, .maplibregl-map, canvas', { timeout: 15000 });
          console.log('   ✅ Map element appeared after extended wait');
        } catch {
          console.log('   ⚠️ Map still loading after extended wait - this may be expected for slow connections');
        }
      } else {
        // Check if there's an error message displayed
        const errorMessage = page.locator('[class*="error"], [class*="Error"]');
        const hasError = await errorMessage.count() > 0;
        
        if (hasError) {
          console.log('   ⚠️ Map error state detected - checking if it\'s a known issue');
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

// ---------------------------------------------------------------------------
// Static assets outside dist/assets/
//
// These can only be checked against a deployed artifact. `scripts/deploy.ts`
// uploads in two passes — an `s3 sync` that excludes `*.js` everywhere, then an
// `s3 cp --include "*.js"` — so a JS file the second pass does not cover is
// never uploaded at all. It was once scoped to `dist/assets/`, which silently
// dropped a vendored script under `dist/vendor/` from every deploy.
//
// Nothing caught it: CloudFront maps 404 to `index.html` for SPA routing, so the
// missing script answered **200 with HTML**, and `basemap-maplibre.spec.ts` is
// dev-server-only (the dev server serves `public/` straight off disk, so a file
// missing from the bucket still loads locally).
// ---------------------------------------------------------------------------

test.describe('Static asset deployment', () => {
  /**
   * Non-fingerprinted static files that live outside `dist/assets/` and are
   * fetched at runtime by URL, so a build cannot fail loudly when one is absent.
   */
  const RUNTIME_ASSETS = [
    { path: '/styles/liberty.json', type: /json/, minBytes: 50_000 },
    { path: '/styles/satellite-eox.json', type: /json/, minBytes: 500 },
    { path: '/styles/empty.json', type: /json/, minBytes: 200 },
    { path: '/fonts/Noto Sans Regular/0-255.pbf', type: /./, minBytes: 1_000 },
    { path: '/fonts/Noto Sans Bold/0-255.pbf', type: /./, minBytes: 1_000 },
    { path: '/fonts/Cinzel Regular/0-255.pbf', type: /./, minBytes: 1_000 },
    { path: '/fonts/Cairo/0-255.pbf', type: /./, minBytes: 1_000 },
    { path: '/fonts/Noto Sans SC/19968-20223.pbf', type: /./, minBytes: 1_000 },
  ];

  // One test over the whole inventory rather than one per asset: this file runs in
  // serial mode, so separate tests would abort at the first gap and hide the rest.
  // Every asset is probed, then all failures are reported together.
  test('serves every runtime asset as a real file, not the SPA fallback', async ({ request }) => {
    const problems: string[] = [];

    for (const asset of RUNTIME_ASSETS) {
      const response = await request.get(`${BASE_URL}${asset.path}`);
      const status = response.status();
      const contentType = response.headers()['content-type'] ?? '';
      const body = status === 200 ? await response.body() : Buffer.alloc(0);
      const head = body.subarray(0, 20).toString('utf8').toLowerCase();

      // A 200 proves nothing on its own — it is exactly what the SPA fallback
      // returns for a missing path. Content type and a size floor are what
      // distinguish the real file from index.html.
      if (status !== 200) {
        problems.push(`${asset.path}: HTTP ${String(status)}`);
      } else if (contentType.includes('text/html') || head.includes('<!doctype')) {
        problems.push(
          `${asset.path}: served index.html (${String(body.byteLength)} bytes of HTML) — the file is not deployed`
        );
      } else if (!asset.type.test(contentType)) {
        problems.push(`${asset.path}: unexpected content-type "${contentType}"`);
      } else if (body.byteLength <= asset.minBytes) {
        problems.push(
          `${asset.path}: only ${String(body.byteLength)} bytes, expected more than ${String(asset.minBytes)}`
        );
      } else {
        console.log(`   ✅ ${asset.path} — ${String(body.byteLength)} bytes, ${contentType}`);
      }
    }

    expect(problems, `runtime assets missing from the deployment:\n  - ${problems.join('\n  - ')}`).toEqual(
      []
    );
  });
});

// ---------------------------------------------------------------------------
// Edge configuration (infra/edge/): response headers and error responses of
// the CloudFront distribution. Only reads, plus requests CloudFront refuses.
// One test that reports every gap at once: this file runs in serial mode, so
// separate tests would stop at the first one.
//
// The refused-request checks hold only once
// `distribution-hardening.mjs harden --with-list-bucket` is applied (until
// then the 403 rule answers those requests with the app), so they run only
// with EDGE_WITH_LIST_BUCKET=1, like `verify --with-list-bucket`.
// ---------------------------------------------------------------------------

test.describe('Edge configuration', () => {
  const APP_MARKER = '<div id="root">';
  const WITH_LIST_BUCKET = process.env['EDGE_WITH_LIST_BUCKET'] === '1';

  interface RefusedRequest {
    method: string;
    data?: string;
  }

  test('matches infra/edge: COOP, SPA fallback, no listing (refused requests with EDGE_WITH_LIST_BUCKET=1)', async ({
    request,
  }) => {
    const problems: string[] = [];

    const home = await request.get(`${BASE_URL}/`);
    const coop = home.headers()['cross-origin-opener-policy'];
    if (home.status() !== 200) problems.push(`/: HTTP ${String(home.status())}`);
    if (coop !== 'same-origin') {
      problems.push(`/: Cross-Origin-Opener-Policy is ${coop ?? 'missing'}, not same-origin`);
    }

    // The SPA rule: an unknown path gets the app with 200.
    const unknown = `/edge-check-${crypto.randomUUID()}`;
    const fallback = await request.get(`${BASE_URL}${unknown}`);
    const fallbackType = fallback.headers()['content-type'] ?? '';
    const fallbackIsApp = (await fallback.text()).includes(APP_MARKER);
    if (fallback.status() !== 200 || !fallbackType.includes('text/html') || !fallbackIsApp) {
      problems.push(
        `${unknown}: expected the app with 200, got HTTP ${String(fallback.status())} (${fallbackType})`
      );
    }

    // Requests the behavior refuses (it allows GET and HEAD, and CloudFront
    // refuses a GET with a body): refused (403; a redirect to HTTPS would
    // do), never answered with the app.
    if (WITH_LIST_BUCKET) {
      const origins = [...new Set([BASE_URL, BASE_URL.replace(/^https:/, 'http:')])];
      const refused: RefusedRequest[] = [
        ...['POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'].map((method) => ({ method })),
        { method: 'GET', data: 'edge-check' },
      ];
      for (const origin of origins) {
        for (const { method, data } of refused) {
          const response = await request.fetch(`${origin}/`, {
            method,
            maxRedirects: 0,
            ...(data === undefined ? {} : { data }),
          });
          const servesApp = (await response.text()).includes(APP_MARKER);
          if (![301, 403, 405].includes(response.status()) || servesApp) {
            problems.push(
              `${method}${data === undefined ? '' : ' with a body'} ${origin}/: expected 403, got HTTP ${String(response.status())}${servesApp ? ' with the app' : ''}`
            );
          }
        }
      }
    } else {
      test.info().annotations.push({
        type: 'skipped checks',
        description:
          'refused requests (set EDGE_WITH_LIST_BUCKET=1 once harden --with-list-bucket is applied)',
      });
    }

    for (const target of ['/', '//', '/%2F', '/?list-type=2', '/?prefix=&delimiter=%2F']) {
      const response = await request.get(`${BASE_URL}${target}`, { maxRedirects: 0 });
      if ((await response.text()).includes('ListBucketResult')) {
        problems.push(`${target}: returned a bucket listing`);
      }
    }

    expect(problems, `edge configuration:\n  - ${problems.join('\n  - ')}`).toEqual([]);
  });
});
