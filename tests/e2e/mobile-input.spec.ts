import { test, expect } from '@playwright/test';

// Exercise actual touch input, including a possible browser-generated click.
// MOBILE_WEBKIT=1 npx playwright test tests/e2e/mobile-input.spec.ts
test.use({
  ...(process.env['MOBILE_WEBKIT'] === '1' ? { browserName: 'webkit' as const } : {}),
  hasTouch: true,
  isMobile: true,
  viewport: { width: 390, height: 700 },
});

test('a single touch on a printed year selects it exactly once (#83)', async ({ page }) => {
  const years: string[] = [];
  page.on('request', (request) => {
    const year = /\/v1\/areas\/(\d+)/.exec(new URL(request.url()).pathname)?.[1];
    if (year && year !== '1000') years.push(year);
  });
  await page.goto('/#/?year=1000');
  await expect(page.getByTestId('map-container')).toHaveAttribute('data-map-state', 'ready', {
    timeout: 30_000,
  });
  const tick = page.locator('.vis-text.vis-minor.vis-year1100').first();
  await expect(tick).toHaveText('1100');
  await tick.tap();
  await expect(page).toHaveURL(/[?&]year=1100(?:&|$)/);
  await expect.poll(() => years).toEqual(['1100']);
  await expect(page.getByTestId('map-container')).toHaveAttribute('data-map-state', 'ready');
  expect(years).toEqual(['1100']);
});

test('WebGL 2 failure on the map canvas offers a manual retry at the same year (#83)', async ({
  page,
}) => {
  await page.addInitScript(() => {
    // The proxy forwards the original canvas receiver via Reflect.apply.
    // eslint-disable-next-line @typescript-eslint/unbound-method
    HTMLCanvasElement.prototype.getContext = new Proxy(HTMLCanvasElement.prototype.getContext, {
      apply(target, canvas: HTMLCanvasElement, args: unknown[]) {
        if (
          args[0] === 'webgl2' &&
          canvas.classList.contains('maplibregl-canvas') &&
          !sessionStorage.getItem('tried-map')
        ) {
          sessionStorage.setItem('tried-map', '1');
          return null;
        }
        return Reflect.apply(target, canvas, args) as RenderingContext | null;
      },
    });
  });
  await page.goto('/#/?year=1263&pos=48,12,4');
  await expect(page.getByRole('alert').filter({ hasText: 'WebGL 2' })).toBeVisible();
  await page.getByRole('button', { name: 'Retry' }).tap();
  await expect(page.getByTestId('map-container')).toHaveAttribute('data-map-state', 'ready', {
    timeout: 30_000,
  });
  await expect(page).toHaveURL(/[?&]year=1263(?:&|$)/);
});

test('slow metadata keeps progress visible without intercepting the map (#83)', async ({ page }) => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(/\/v1\/metadata\?type=g&f=provinces/, async (route) => {
    await gate;
    await route.continue();
  });
  try {
    await page.goto('/#/?year=1000', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('.maplibregl-canvas')).toBeVisible();
    await expect(page.locator('.maplibregl-ctrl-attrib')).toBeVisible();
    const status = page.getByRole('status').filter({ hasText: 'Loading map...' });
    await expect(status).toBeVisible();
    await expect(status).toHaveCSS('pointer-events', 'none');
  } finally {
    release();
  }
  await expect(page.getByTestId('map-container')).toHaveAttribute('data-map-state', 'ready', {
    timeout: 30_000,
  });
  await expect(page.getByText('Loading map...')).toBeHidden();
});
