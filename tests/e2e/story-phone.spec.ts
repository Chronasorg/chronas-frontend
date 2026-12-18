/**
 * The ruler story on phones (issue #17): the right drawer is a bottom sheet
 * that opens half high. The half-open sheet shows the province title, the
 * tabs and the whole story header with its chart and year line; the chart is
 * a slider a touch drag moves without scrolling or swiping the sheet; the
 * gallery and the picture view fill the sheet; the timeline hides behind it.
 *
 * Data: the production API (Athens in 1000, Byzantine Empire). Set
 * STORY_PHONE_SHOTS to a folder (e.g. /tmp) to save screenshots there.
 */

import { expect, test, type Page } from '@playwright/test';

const LINK = '/#/?year=1000&type=area&value=Athens';
const SHOTS = process.env['STORY_PHONE_SHOTS'];

async function shot(page: Page, name: string): Promise<void> {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/story-phone-${name}.png` });
}

/** A one-finger touch drag through the browser's input pipeline (CDP), as a phone sends it. */
async function touchDrag(
  page: Page,
  from: { x: number; y: number },
  to: { x: number; y: number },
  steps = 8
): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [from] });
  for (let i = 1; i <= steps; i += 1) {
    const point = {
      x: from.x + ((to.x - from.x) * i) / steps,
      y: from.y + ((to.y - from.y) * i) / steps,
    };
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [point] });
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
}

async function box(
  page: Page,
  testId: string
): Promise<{ top: number; bottom: number; left: number; width: number; height: number }> {
  const rect = await page.getByTestId(testId).first().boundingBox();
  if (!rect) throw new Error(`${testId} has no box`);
  return {
    top: rect.y,
    bottom: rect.y + rect.height,
    left: rect.x,
    width: rect.width,
    height: rect.height,
  };
}

async function openStory(page: Page): Promise<void> {
  await page.goto(LINK);
  await expect(page.getByTestId('right-drawer')).toHaveClass(/open/, { timeout: 30_000 });
  await expect(page.getByTestId('story-chart')).toBeVisible({ timeout: 30_000 });
  // The sheet's slide-in (300 ms)
  await page.waitForTimeout(600);
}

// 360x540: the lowest screen that keeps this layout (ProvinceDrawerContent.module.css)
for (const viewport of [
  { width: 375, height: 667 },
  { width: 390, height: 844 },
  { width: 360, height: 540 },
]) {
  test.describe(`The story on a ${String(viewport.width)}x${String(viewport.height)} phone`, () => {
    test.use({ viewport, hasTouch: true, isMobile: true });

    test('the half-open sheet shows the title, the tabs and the whole story header', async ({
      page,
    }) => {
      await openStory(page);
      const sheet = await box(page, 'right-drawer');
      const title = await box(page, 'right-drawer-title');
      const provinceTabs = await box(page, 'province-tabs');
      const header = await box(page, 'story-header');
      const caption = await box(page, 'story-caption');
      const views = await box(page, 'story-views');
      const share = await box(page, 'story-share');

      await expect(page.getByTestId('right-drawer-sheet-handle')).toHaveAttribute(
        'aria-expanded',
        'false'
      );
      await expect(page.getByTestId('story-header')).toHaveAttribute('data-compact', 'true');
      expect(sheet.top).toBeGreaterThan(viewport.height * 0.3);
      expect(title.top).toBeGreaterThanOrEqual(sheet.top);
      await expect(page.getByTestId('province-tabs')).toBeVisible();
      await expect(page.getByTestId('story-views')).toBeVisible();
      expect(provinceTabs.top).toBeGreaterThanOrEqual(title.bottom);
      expect(header.top).toBeGreaterThanOrEqual(provinceTabs.bottom);
      expect(caption.bottom).toBeLessThanOrEqual(header.bottom);
      expect(views.top).toBeGreaterThanOrEqual(header.bottom);
      expect(views.bottom).toBeLessThanOrEqual(sheet.bottom);
      // Share: a 44px target inside the header and the screen
      expect(share.width).toBeGreaterThanOrEqual(44);
      expect(share.height).toBeGreaterThanOrEqual(44);
      expect(share.top).toBeGreaterThanOrEqual(header.top);
      expect(share.left + share.width).toBeLessThanOrEqual(viewport.width);
      expect(sheet.bottom).toBeLessThanOrEqual(viewport.height);
      // The timeline hides behind the open sheet and takes no taps
      await expect(page.getByTestId('timeline')).toHaveAttribute('inert', '');
      await shot(page, `${String(viewport.width)}-half`);
    });
  });
}

test.describe('The story on a phone held sideways (667x375)', () => {
  test.use({ viewport: { width: 667, height: 375 }, hasTouch: true, isMobile: true });

  test('the header, the tabs and the view scroll together; nothing is clipped', async ({
    page,
  }) => {
    await openStory(page);
    const body = page.getByTestId('story-body');
    const sheet = await box(page, 'right-drawer');
    const title = await box(page, 'right-drawer-title');
    const provinceTabs = await box(page, 'province-tabs');
    await expect(page.getByTestId('story-header')).toHaveAttribute('data-compact', 'true');
    expect(title.top).toBeGreaterThanOrEqual(sheet.top);
    expect(provinceTabs.bottom).toBeLessThanOrEqual(sheet.bottom);
    expect(await body.evaluate((el) => getComputedStyle(el).overflowY)).toBe('auto');
    expect(await body.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
    await shot(page, '667-half');

    // Every part of the header and the views' tabs can be scrolled into the sheet
    const area = await box(page, 'story-body');
    for (const id of ['story-chart', 'story-caption', 'story-views']) {
      await page.getByTestId(id).first().scrollIntoViewIfNeeded();
      const part = await box(page, id);
      expect(part.top, id).toBeGreaterThanOrEqual(area.top - 1);
      expect(part.bottom, id).toBeLessThanOrEqual(area.bottom + 1);
    }

    // Expanded, the whole header and the tabs show at the top
    await page.getByTestId('right-drawer-sheet-handle').click();
    await expect(page.getByTestId('right-drawer-sheet-handle')).toHaveAttribute(
      'aria-expanded',
      'true'
    );
    await page.waitForTimeout(400);
    await body.evaluate((el) => {
      el.scrollTop = 0;
    });
    const expanded = await box(page, 'story-body');
    const header = await box(page, 'story-header');
    const views = await box(page, 'story-views');
    expect(header.top).toBeGreaterThanOrEqual(expanded.top);
    expect(views.top).toBeGreaterThanOrEqual(header.bottom);
    expect(views.bottom).toBeLessThanOrEqual(expanded.bottom);
    await shot(page, '667-expanded');

    // The article fills the scroll area once the header is scrolled away
    await page.getByTestId('story-view-article').click();
    const article = await box(page, 'article-view-panel');
    expect(article.height).toBeCloseTo(expanded.height, 0);
    await page.getByTestId('article-view-panel').scrollIntoViewIfNeeded();
    const scrolled = await box(page, 'article-view-panel');
    expect(scrolled.top).toBeCloseTo(expanded.top, 0);
  });
});

test.describe('The story on a phone: touch', () => {
  test.use({ viewport: { width: 375, height: 667 }, hasTouch: true, isMobile: true });

  test('a touch drag on the chart moves the year, not the sheet', async ({ page }) => {
    await openStory(page);
    const slider = page.getByTestId('story-chart');
    const handle = page.getByTestId('right-drawer-sheet-handle');
    const before = Number(await slider.getAttribute('aria-valuenow'));
    const chart = await box(page, 'story-chart');
    const sheetBefore = await box(page, 'right-drawer');
    const y = chart.top + 20;

    // Diagonal, mostly sideways, then far up: neither scrolls nor swipes the sheet
    await touchDrag(
      page,
      { x: chart.left + chart.width * 0.5, y },
      { x: chart.left + 40, y: y - 120 }
    );
    await page.waitForTimeout(400);
    const after = Number(await slider.getAttribute('aria-valuenow'));
    expect(after).toBeLessThan(before);
    await expect(handle).toHaveAttribute('aria-expanded', 'false');
    await expect(page.getByTestId('right-drawer')).toHaveClass(/open/);
    expect((await box(page, 'right-drawer')).top).toBeCloseTo(sheetBefore.top, 0);
    await expect(page).toHaveURL(new RegExp(`year=${String(after)}`));

    // The grab bar still swipes: up expands the sheet
    const grab = await box(page, 'right-drawer-sheet-handle');
    await touchDrag(page, { x: 187, y: grab.top + 10 }, { x: 187, y: grab.top - 150 });
    await expect(handle).toHaveAttribute('aria-expanded', 'true');
    await page.waitForTimeout(400);
    const sheet = await box(page, 'right-drawer');
    expect(sheet.top).toBeLessThan(80);
    // The story view scrolls inside the sheet
    const panel = page.getByTestId('story-view-panel');
    const scrolls = await panel.evaluate((el) => el.scrollHeight > el.clientHeight);
    expect(scrolls).toBe(true);
    await shot(page, '375-expanded');

    // And the title swipes it down again
    const title = await box(page, 'right-drawer-title');
    await touchDrag(page, { x: 100, y: title.top + 10 }, { x: 100, y: title.top + 160 });
    await expect(handle).toHaveAttribute('aria-expanded', 'false');
  });

  test('the gallery and the picture view fill the sheet; close and Escape work', async ({
    page,
  }) => {
    await openStory(page);
    await page.getByTestId('right-drawer-sheet-handle').click();
    await expect(page.getByTestId('right-drawer-sheet-handle')).toHaveAttribute(
      'aria-expanded',
      'true'
    );
    const all = page.getByTestId('story-pictures-all');
    await all.scrollIntoViewIfNeeded();
    // Touch-sized, 44px both ways: "All pictures", Back and the filter chips
    const allBox = await box(page, 'story-pictures-all');
    expect(allBox.height).toBeGreaterThanOrEqual(44);
    expect(allBox.width).toBeGreaterThanOrEqual(44);
    await all.click();
    const backBox = await box(page, 'gallery-back');
    expect(backBox.height).toBeGreaterThanOrEqual(44);
    expect(backBox.width).toBeGreaterThanOrEqual(44);
    const chips = page.locator('[data-testid^="gallery-kind-"]');
    expect(await chips.count()).toBeGreaterThan(0);
    for (const chip of await chips.all()) {
      const rect = await chip.boundingBox();
      expect(rect?.height ?? 0).toBeGreaterThanOrEqual(44);
      expect(rect?.width ?? 0).toBeGreaterThanOrEqual(44);
    }
    const sheet = await box(page, 'right-drawer');
    const gallery = await box(page, 'story-gallery');
    expect(gallery.left).toBeCloseTo(sheet.left, 0);
    expect(gallery.width).toBeCloseTo(sheet.width, 0);
    expect(gallery.bottom).toBeLessThanOrEqual(667);
    await page.waitForTimeout(800);
    await shot(page, '375-gallery');

    await page.getByTestId('gallery-tile').first().click();
    const viewer = await box(page, 'picture-view');
    expect(viewer.width).toBeCloseTo(sheet.width, 0);
    const close = await box(page, 'picture-view-close');
    expect(close.width).toBeGreaterThanOrEqual(44);
    expect(close.top).toBeGreaterThanOrEqual(viewer.top);
    await page.waitForTimeout(800);
    await shot(page, '375-picture');

    // Escape closes the picture view only, then the gallery, not the drawer
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('picture-view')).toHaveCount(0);
    await expect(page.getByTestId('story-gallery')).toBeVisible();
    await page.getByTestId('gallery-tile').first().click();
    await page.getByTestId('picture-view-close').click();
    await expect(page.getByTestId('picture-view')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('story-gallery')).toHaveCount(0);
    await expect(page.getByTestId('right-drawer')).toHaveClass(/open/);
  });
});
