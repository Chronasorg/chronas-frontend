/**
 * The story's year digits (issue #17) use the self-hosted Fraunces subset of
 * src/styles/storyDigits.css: the face loads from our origin when the story
 * header shows a year, and no request for it goes to Google Fonts (the app's
 * Inter and Cinzel still come from there, see index.html).
 *
 * Data: the production API (Athens in 1000, Byzantine Empire).
 */

import { expect, test } from '@playwright/test';

const LINK = '/#/?year=1000&type=area&value=Athens';

test('the story header draws its year in the self-hosted Fraunces face', async ({ page }) => {
  const fontRequests: { url: string; status: number }[] = [];
  const googleFrauncesRequests: string[] = [];
  page.on('request', (request) => {
    const url = request.url();
    if (/fonts\.(googleapis|gstatic)\.com/.test(url) && /fraunces/i.test(url)) {
      googleFrauncesRequests.push(url);
    }
  });
  page.on('response', (response) => {
    if (/fraunces-digits[^/]*\.woff2/.test(response.url())) {
      fontRequests.push({ url: response.url(), status: response.status() });
    }
  });

  await page.goto(LINK);
  const year = page.getByTestId('story-caption').locator('b').first();
  await expect(year).toHaveText('1000', { timeout: 30_000 });
  await expect(year).toHaveCSS('font-family', /^"?Fraunces"?, Georgia, serif$/);

  await expect
    .poll(
      () =>
        page.evaluate(() =>
          [...document.fonts]
            .filter((face) => face.family.replace(/["']/g, '') === 'Fraunces')
            .map((face) => `${face.weight} ${face.status}`)
        ),
      { timeout: 15_000 }
    )
    .toEqual(['500 loaded']);
  expect(await page.evaluate(() => document.fonts.check('500 24px Fraunces', '1000'))).toBe(true);

  expect(fontRequests).toHaveLength(1);
  expect(fontRequests[0]?.status).toBe(200);
  expect(new URL(fontRequests[0]?.url ?? '').origin).toBe(new URL(page.url()).origin);
  expect(googleFrauncesRequests).toEqual([]);
});
