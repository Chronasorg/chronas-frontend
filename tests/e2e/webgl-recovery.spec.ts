import { expect, test } from '@playwright/test';
import type { Map as LibreMap } from 'maplibre-gl';

interface TestWindow extends Window {
  __chronasMap: LibreMap;
  loss: WEBGL_lose_context;
  selections: number;
}

test('restores a province view automatically and after one manual retry (#132)', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.addInitScript(() => {
    const w = window as unknown as TestWindow;
    w.selections = 0;
    w.gtag = (command, name) => {
      if (command === 'event' && name === 'select_area') w.selections++;
    };
  });
  await page.goto('/#/?year=1025&type=area&value=Thrace&color=culture&pos=39,33,3.05');
  const container = page.getByTestId('map-container');
  const title = page.getByTestId('right-drawer-title');
  await expect(container).toHaveAttribute('data-map-state', 'ready', { timeout: 30000 });
  await expect(title).toContainText('Thrace');
  const view = () => page.evaluate(() => {
    const w = window as unknown as TestWindow;
    const map = w.__chronasMap;
    return {
      center: map.getCenter().toArray().map(n => n.toFixed(5)),
      zoom: map.getZoom().toFixed(2),
      color: map.getLayoutProperty('culture-fill', 'visibility'),
      selections: w.selections,
      url: location.href,
    };
  });
  const before = await view();
  expect(before.color).toBe('visible');
  for (const manual of [false, true]) {
    const canvas = await container.locator('canvas.maplibregl-canvas').elementHandle();
    await page.evaluate(() => {
      const w = window as unknown as TestWindow;
      const loss = w.__chronasMap.getCanvas().getContext('webgl2')?.getExtension('WEBGL_lose_context');
      if (!loss) throw new Error('WEBGL_lose_context unavailable');
      w.loss = loss;
      loss.loseContext();
    });
    await expect(container.getByRole('status')).toContainText('Restoring map');
    await expect(container).toHaveAttribute('data-map-state', 'loading');
    await expect(title).toContainText('Thrace');
    if (manual) {
      await container.getByRole('button', { name: 'Retry' }).click({ timeout: 15000 });
    } else {
      await page.evaluate(() => { (window as unknown as TestWindow).loss.restoreContext(); });
    }
    await expect(container).toHaveAttribute('data-map-state', 'ready', { timeout: 20000 });
    expect(await canvas.evaluate(el => el.isConnected)).toBe(!manual);
    await expect(title).toContainText('Thrace');
    expect(await view()).toEqual(before);
  }
  expect(errors).toEqual([]);
});
