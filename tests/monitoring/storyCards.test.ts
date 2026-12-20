import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { previewPages } from '../../scripts/storyCards';
import { SUPPORTED_LANGUAGES } from '../../src/i18n/languages';
import { cards, storyShareUrl } from '../../src/utils/storyPreview';

describe('localized preview files', () => {
  const pages = previewPages();
  it('creates one unique file per language and story snapshot', () => {
    expect(pages.size).toBe(cards.length * SUPPORTED_LANGUAGES.length);
  });
  it.each(SUPPORTED_LANGUAGES)(
    'serves complete $code metadata and a working fallback without JS',
    ({ code }) => {
      const locale = JSON.parse(readFileSync(`src/i18n/locales/${code}.json`, 'utf8')) as {
        nav: { empires: { GLH: string } };
      };
      for (const { ruler, year, province } of cards) {
        const url = new URL(storyShareUrl('https://chronas.org/#/?type=area', ruler, year, code));
        const html = pages.get(url.pathname);
        expect(html).toBeTruthy();
        const doc = new DOMParser().parseFromString(html ?? '', 'text/html');
        expect(doc.documentElement.lang).toBe(code);
        expect(doc.documentElement.dir).toBe(code === 'ar' ? 'rtl' : 'ltr');
        const meta = (key: string) =>
          doc.querySelector(`meta[property="${key}"],meta[name="${key}"]`)?.getAttribute('content');
        expect(meta('og:url')).toBe(url.origin + url.pathname);
        expect(meta('og:title')).toContain(String(year));
        if (ruler === 'GLH') {
          expect(meta('og:title')).toBe(`${locale.nav.empires.GLH} · 1300 · Chronas`);
        }
        expect(meta('twitter:title')).toBe(meta('og:title'));
        expect(meta('og:description')).toBeTruthy();
        expect(meta('twitter:description')).toBe(meta('og:description'));
        expect(meta('og:image')).toBe(`https://chronas.org/s/${ruler}-${String(year)}-v2.jpg`);
        expect(meta('twitter:image')).toBe(meta('og:image'));
        const hash = doc.querySelector('main a')?.getAttribute('href');
        const params = new URLSearchParams(hash?.split('?')[1]);
        expect(params.get('story')).toBe(ruler);
        expect(params.get('year')).toBe(String(year));
        expect(params.get('value')).toBe(province);
      }
    }
  );
});
