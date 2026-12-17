/**
 * The story's serif digits (issue #17): one self-hosted face, one variable.
 */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { brotliDecompressSync } from 'node:zlib';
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

// ---------------------------------------------------------------------------
// A small WOFF2 reader: the tables the checks below need (cmap, hmtx, hhea,
// maxp, name, OS/2, GPOS). fontTools transforms only glyf and loca, so these
// are stored as they are, in one brotli stream after the table directory.
// ---------------------------------------------------------------------------

// The 63 known table tags of the WOFF2 table directory, in the order of the spec.
const KNOWN_TAGS = (
  'cmap head hhea hmtx maxp name OS/2 post cvt_ fpgm glyf loca prep CFF_ VORG EBDT EBLC gasp ' +
  'hdmx kern LTSH PCLT VDMX vhea vmtx BASE GDEF GPOS GSUB EBSC JSTF MATH CBDT CBLC COLR CPAL ' +
  'SVG_ sbix acnt avar bdat bloc bsln cvar fdsc feat fmtx fvar gvar hsty just lcar mort morx ' +
  'opbd prop trak Zapf Silf Glat Gloc Feat Sill'
)
  .split(' ')
  .map((tag) => tag.replace('_', ' '));

function readWoff2Tables(file: Buffer): Map<string, Buffer> {
  expect(file.subarray(0, 4).toString('latin1')).toBe('wOF2');
  const numTables = file.readUInt16BE(12);
  let offset = 48;
  const base128 = (): number => {
    let value = 0;
    for (let i = 0; i < 5; i++) {
      const byte = file.readUInt8(offset++);
      value = value * 128 + (byte & 0x7f);
      if ((byte & 0x80) === 0) return value;
    }
    throw new Error('UIntBase128 longer than 5 bytes');
  };
  const entries: { tag: string; length: number }[] = [];
  for (let i = 0; i < numTables; i++) {
    const flags = file.readUInt8(offset++);
    let tag = KNOWN_TAGS[flags & 0x3f] ?? '';
    if ((flags & 0x3f) === 63) {
      tag = file.subarray(offset, offset + 4).toString('latin1');
      offset += 4;
    }
    const version = flags >> 6;
    const origLength = base128();
    const transformed = tag === 'glyf' || tag === 'loca' ? version !== 3 : version !== 0;
    entries.push({ tag, length: transformed ? base128() : origLength });
  }
  const data = brotliDecompressSync(file.subarray(offset));
  const tables = new Map<string, Buffer>();
  let position = 0;
  for (const { tag, length } of entries) {
    tables.set(tag, data.subarray(position, position + length));
    position += length;
  }
  return tables;
}

function table(tables: Map<string, Buffer>, tag: string): Buffer {
  const found = tables.get(tag);
  if (found === undefined) throw new Error(`no ${tag} table`);
  return found;
}

/** Code point -> glyph id of the (3, 1) format 4 subtable. */
function readCmap(cmap: Buffer): Map<number, number> {
  const count = cmap.readUInt16BE(2);
  for (let i = 0; i < count; i++) {
    const platform = cmap.readUInt16BE(4 + i * 8);
    const encoding = cmap.readUInt16BE(6 + i * 8);
    const sub = cmap.readUInt32BE(8 + i * 8);
    if (platform !== 3 || encoding !== 1 || cmap.readUInt16BE(sub) !== 4) continue;
    const segments = cmap.readUInt16BE(sub + 6) / 2;
    const ends = sub + 14;
    const starts = ends + segments * 2 + 2;
    const deltas = starts + segments * 2;
    const rangeOffsets = deltas + segments * 2;
    const map = new Map<number, number>();
    for (let s = 0; s < segments; s++) {
      const end = cmap.readUInt16BE(ends + s * 2);
      const start = cmap.readUInt16BE(starts + s * 2);
      const delta = cmap.readInt16BE(deltas + s * 2);
      const rangeOffset = cmap.readUInt16BE(rangeOffsets + s * 2);
      for (let code = start; code <= end && code !== 0xffff; code++) {
        // With an idRangeOffset, idDelta applies to a nonzero id of glyphIdArray too
        let glyph: number;
        if (rangeOffset === 0) {
          glyph = (code + delta) & 0xffff;
        } else {
          const id = cmap.readUInt16BE(rangeOffsets + s * 2 + rangeOffset + (code - start) * 2);
          glyph = id === 0 ? 0 : (id + delta) & 0xffff;
        }
        if (glyph !== 0) map.set(code, glyph);
      }
    }
    return map;
  }
  throw new Error('no (3, 1) format 4 cmap');
}

/** Name id -> text of the Windows (platform 3) records. */
function readNames(name: Buffer): Map<number, string> {
  const count = name.readUInt16BE(2);
  const strings = name.readUInt16BE(4);
  const names = new Map<number, string>();
  for (let i = 0; i < count; i++) {
    const record = 6 + i * 12;
    if (name.readUInt16BE(record) !== 3) continue;
    const id = name.readUInt16BE(record + 6);
    const length = name.readUInt16BE(record + 8);
    const start = strings + name.readUInt16BE(record + 10);
    names.set(
      id,
      Buffer.from(name.subarray(start, start + length))
        .swap16()
        .toString('utf16le')
    );
  }
  return names;
}

function advanceWidth(tables: Map<string, Buffer>, glyph: number): number {
  const metrics = table(tables, 'hhea').readUInt16BE(34);
  return table(tables, 'hmtx').readUInt16BE(Math.min(glyph, metrics - 1) * 4);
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

describe('the font file itself (src/assets/fonts/fraunces-digits.woff2)', () => {
  const FONT_DIR = join(SRC, 'assets', 'fonts');
  const file = readFileSync(join(FONT_DIR, 'fraunces-digits.woff2'));
  const tables = readWoff2Tables(file);
  const cmap = readCmap(table(tables, 'cmap'));
  const names = readNames(table(tables, 'name'));

  it('is the file scripts/fonts/build-story-digits.py makes (SHA-256 in LICENSE.md)', () => {
    const licence = readFileSync(join(FONT_DIR, 'LICENSE.md'), 'utf8');
    const recorded =
      /Result: `fraunces-digits\.woff2`, ([\d,]+) bytes, SHA-256 `([0-9a-f]{64})`/.exec(licence);
    expect(recorded?.[2]).toBe(createHash('sha256').update(file).digest('hex'));
    expect(Number(recorded?.[1]?.replace(/,/g, ''))).toBe(file.length);
  });

  it('has exactly the characters of the CSS unicode-range', () => {
    const covers = unicodeRange(storyDigitsCss);
    const codePoints = [...cmap.keys()].sort((a, b) => a - b);
    expect(codePoints.every(covers)).toBe(true);
    const declared = [0x20, 0x2c, 0x2d, 0x2e, 0xb7, 0x2013, 0x2212];
    for (let code = 0x30; code <= 0x39; code++) declared.push(code);
    expect(codePoints).toEqual(declared.sort((a, b) => a - b));
  });

  it('is the family and weight the @font-face declares', () => {
    expect(names.get(1)).toBe('Fraunces');
    expect(storyDigitsCss).toMatch(new RegExp(`font-family:\\s*'${names.get(1) ?? ''}'`));
    const weight = table(tables, 'OS/2').readUInt16BE(4);
    expect(weight).toBe(500);
    expect(storyDigitsCss).toMatch(new RegExp(`font-weight:\\s*${String(weight)}`));
  });

  it('carries the copyright and the OFL in its name table', () => {
    expect(names.get(0)).toMatch(/^Copyright 20\d\d The Fraunces Project Authors/);
    expect(names.get(13)).toMatch(/SIL Open Font License, Version 1\.1/);
    expect(names.get(14)).toBe('https://scripts.sil.org/OFL');
    expect(names.get(6)).toBe('Fraunces-Medium18pt-ChronasDigits');
  });

  it('has tabular digits: 0-9 share one advance width, and no kerning changes it', () => {
    const widths = new Set<number>();
    for (let code = 0x30; code <= 0x39; code++) {
      widths.add(advanceWidth(tables, cmap.get(code) ?? 0));
    }
    expect(widths.size).toBe(1);
    // No GPOS features and no legacy kern table (either would move the digits of a pair again).
    const gpos = tables.get('GPOS');
    if (gpos !== undefined) expect(gpos.readUInt16BE(gpos.readUInt16BE(6))).toBe(0);
    expect(tables.has('kern')).toBe(false);
  });
});
