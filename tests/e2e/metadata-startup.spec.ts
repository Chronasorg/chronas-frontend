import { expect, test } from '@playwright/test';

test.use({ locale: 'de', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

test('a shared map is selectable while translated names are pending', async ({ page }) => {
  let releaseBase!: () => void;
  let releaseNames!: () => void;
  const base = new Promise<void>((resolve) => { releaseBase = resolve; });
  const names = new Promise<void>((resolve) => { releaseNames = resolve; });
  const requests: string[] = [];
  await page.route(/\/v1\/metadata\?type=g&/, async (route) => {
    const locale = new URL(route.request().url()).searchParams.get('locale');
    requests.push(locale ?? 'base');
    await (locale ? names : base);
    await route.continue();
  });

  try {
    await page.goto('/#/?year=1789&pos=48.5,2.3,5', { waitUntil: 'domcontentloaded' });
    await expect.poll(() => [...requests].sort()).toEqual(['base', 'de']);
    releaseBase();
    const map = page.getByTestId('map-container');
    await expect(map).toHaveAttribute('data-map-state', 'ready', { timeout: 30_000 });
    const canvas = await map.locator('.maplibregl-canvas').elementHandle();
    await page.touchscreen.tap(195, 422);
    await expect(page.getByTestId('right-drawer')).toBeVisible();
    await expect(page).toHaveURL(/type=area&value=%C3%8Ele-de-France/);
    const drawer = page.getByTestId('right-drawer');
    await expect(drawer.getByText('Kingdom of France', { exact: true }).first()).toBeVisible();
    const originalDrawer = await drawer.elementHandle();
    const destination = page.url();
    const translated = page.waitForResponse(/metadata\?type=g&locale=de/);
    releaseNames();
    await (await translated).finished();
    await expect(drawer.getByText('Königreich Frankreich', { exact: true }).first()).toBeVisible();
    expect(await originalDrawer.isVisible()).toBe(true);
    await expect(map).toHaveAttribute('data-map-state', 'ready');
    expect(await canvas.isVisible()).toBe(true);
    expect(page.url()).toBe(destination);
    expect(requests).toHaveLength(2);
  } finally {
    releaseBase();
    releaseNames();
  }
});
