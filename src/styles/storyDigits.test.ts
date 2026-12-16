/**
 * The story's serif digits (issue #17): one self-hosted face, one variable.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, it, expect } from 'vitest';
import { formatYearForDisplay } from '@/utils/yearUtils';

const SRC = resolve(import.meta.dirname, '..');
const STYLES = import.meta.dirname;
const storyDigitsCss = readFileSync(join(STYLES, 'storyDigits.css'), 'utf8');

function cssFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return cssFiles(path);
    return entry.name.endsWith('.css') ? [path] : [];
  });
}

/** The code points of a CSS unicode-range (`U+0020, U+0030-0039`). */
function unicodeRange(css: string): (codePoint: number) => boolean {
  const match = /unicode-range:\s*([^;]+);/.exec(css);
  const ranges = (match?.[1] ?? '').split(',').map((part) => {
    const [from = '', to] = part.trim().replace(/^U\+/i, '').split('-');
    return [parseInt(from, 16), parseInt(to ?? from, 16)] as const;
  });
  return (codePoint) => ranges.some(([from, to]) => codePoint >= from && codePoint <= to);
}

describe('--story-digits', () => {
  it('is defined once, in src/styles/storyDigits.css', () => {
    const definitions = cssFiles(SRC).flatMap((file) => {
      const count = (readFileSync(file, 'utf8').match(/--story-digits\s*:/g) ?? []).length;
      return Array.from({ length: count }, () => relative(SRC, file));
    });
    expect(definitions).toEqual(['styles/storyDigits.css']);
  });

  it('is loaded with the global styles', () => {
    const globalCss = readFileSync(join(STYLES, 'global.css'), 'utf8');
    expect(globalCss).toContain("@import './storyDigits.css';");
  });
});

describe('the Fraunces face of the story digits', () => {
  it('is one @font-face with font-display: swap', () => {
    expect(storyDigitsCss.match(/@font-face/g)).toHaveLength(1);
    expect(storyDigitsCss).toMatch(/font-family:\s*'Fraunces'/);
    expect(storyDigitsCss).toMatch(/font-display:\s*swap/);
    expect(storyDigitsCss).toMatch(/font-weight:\s*500/);
  });

  it('is a small woff2 under src/, not a Google Fonts request', () => {
    expect(storyDigitsCss).not.toMatch(/fonts\.(googleapis|gstatic)\.com/);
    const url = /url\('([^']+\.woff2)'\)\s*format\('woff2'\)/.exec(storyDigitsCss)?.[1];
    expect(url).toBe('../assets/fonts/fraunces-digits.woff2');
    const file = resolve(STYLES, url ?? '');
    expect(file.startsWith(SRC)).toBe(true);
    expect(readFileSync(file).subarray(0, 4).toString('latin1')).toBe('wOF2');
    expect(statSync(file).size).toBeLessThan(15 * 1024);
  });

  it('covers every character of a year and of the year separators', () => {
    const covers = unicodeRange(storyDigitsCss);
    const years = [-3000, -1, 0, 7, 1453, 2000, 12.6].map(formatYearForDisplay).join('');
    const separators = ' ,.·–−';
    for (const char of years + separators) {
      expect(covers(char.codePointAt(0) ?? 0), `U+${char.codePointAt(0)?.toString(16) ?? ''}`).toBe(
        true
      );
    }
    expect(covers('A'.codePointAt(0) ?? 0)).toBe(false);
  });
});
