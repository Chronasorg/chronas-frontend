import { afterEach, describe, expect, it, vi } from 'vitest';
import { getPositionFromURL } from './mapUtils';
import { storyShareUrl } from './storyPreview';

const link =
  'https://de.chronas.org/?ref=share#/?year=1263&type=area&value=Altai&story=KHA&pos=46,95,0.6';

describe('story preview links', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    window.history.replaceState({}, '', '/');
  });

  it('only replaces the path, retaining language, search, camera and story', () => {
    expect(storyShareUrl(link, 'KHA', 1263, 'de')).toBe(link.replace('/?', '/s/de/KHA-1263-v2.html?'));
    expect(storyShareUrl(link, 'KHA', 1262)).toBe(link);
    expect(storyShareUrl(link, '__proto__', 1263)).toBe(link);
    expect(storyShareUrl(link, undefined, 1263)).toBe(link);
  });

  it('reframes only distant phone views of a known story', () => {
    const hash = new URL(link).hash;
    window.history.replaceState({}, '', hash);
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    expect(getPositionFromURL().zoom).toBe(0.6);
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    expect(getPositionFromURL()).toEqual({ latitude: 43, longitude: 104, zoom: 1.95 });
    window.history.replaceState({}, '', hash.replace('0.6', '5'));
    expect(getPositionFromURL()).toEqual({ latitude: 46, longitude: 95, zoom: 5 });
    window.history.replaceState({}, '', hash.replace('story=KHA', ''));
    expect(getPositionFromURL().zoom).toBe(0.6);
  });
});
