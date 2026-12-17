#!/usr/bin/env python3
"""Builds src/assets/fonts/fraunces-digits.woff2, the story's year digits (issue #17).

The file is a static instance of Fraunces (wght 500, opsz 18, SOFT 0, WONK 0) cut to
the characters of the year lines, with tabular digits: Fraunces has proportional
digits and no `tnum`, so the build gives the ten digits the advance width of the
widest one and centers each in it. A year then keeps its width as it changes, and
the text after it (the story caption) does not move.

Run with the pinned tools of requirements.txt, from the repository root:

    python3 -m venv /tmp/fontvenv
    /tmp/fontvenv/bin/pip install -r scripts/fonts/requirements.txt
    curl -L -o /tmp/Fraunces.ttf "$(/tmp/fontvenv/bin/python scripts/fonts/build-story-digits.py --source-url)"
    /tmp/fontvenv/bin/python scripts/fonts/build-story-digits.py /tmp/Fraunces.ttf

`--check` builds the font in memory and fails if it differs from the committed file.
The build is byte-for-byte reproducible: the timestamp of the source's `head` table is
kept, and the script refuses other tool versions and another source file.
"""

from __future__ import annotations

import argparse
import hashlib
import io
import sys
from pathlib import Path

import brotli
import fontTools
from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

# google/fonts at the commit that last changed the file (2020-12-09)
SOURCE_URL = (
    'https://raw.githubusercontent.com/google/fonts/ac502d8eff76ef4d9477cdcc8ef7d0c84fde5372/'
    'ofl/fraunces/Fraunces%5BSOFT,WONK,opsz,wght%5D.ttf'
)
SOURCE_SHA256 = '177ff6c0f14e5550a3c624247cd1189611d4eb65d000b14944c63d967958abbb'
FONTTOOLS_VERSION = '4.69.1'
BROTLI_VERSION = '1.2.1'

OUTPUT = Path(__file__).resolve().parents[2] / 'src' / 'assets' / 'fonts' / 'fraunces-digits.woff2'

AXES = {'wght': 500, 'opsz': 18, 'SOFT': 0, 'WONK': 0}
# space, comma, hyphen-minus, period, 0-9, middle dot, en dash, minus sign
UNICODES = [0x20, 0x2C, 0x2D, 0x2E, *range(0x30, 0x3A), 0xB7, 0x2013, 0x2212]
NAME_IDS = [0, 1, 2, 3, 4, 5, 6, 13, 14]
FULL_NAME = 'Fraunces Medium 18pt (Chronas year digits subset)'
POSTSCRIPT_NAME = 'Fraunces-Medium18pt-ChronasDigits'
UNIQUE_ID = f'1.000;UCT;{POSTSCRIPT_NAME}'


def check_tools() -> None:
    found = {'fonttools': fontTools.version, 'brotli': brotli.__version__}
    wanted = {'fonttools': FONTTOOLS_VERSION, 'brotli': BROTLI_VERSION}
    if found != wanted:
        sys.exit(f'Wrong tool versions {found}; install scripts/fonts/requirements.txt ({wanted}).')


def make_digits_tabular(font: TTFont) -> int:
    """Gives the digits 0-9 one advance width (the widest), each centered in it."""
    cmap = font.getBestCmap()
    glyf = font['glyf']
    hmtx = font['hmtx']
    digits = [cmap[code] for code in range(0x30, 0x3A)]
    width = max(hmtx[name][0] for name in digits)
    for name in digits:
        advance, _ = hmtx[name]
        shift = round((width - advance) / 2)
        glyph = glyf[name]
        if glyph.isComposite():
            for component in glyph.components:
                component.x += shift
        else:
            glyph.coordinates.translate((shift, 0))
        glyph.recalcBounds(glyf)
        hmtx[name] = (width, glyph.xMin)
    return width


def set_names(font: TTFont) -> None:
    name = font['name']
    name.names = [
        record
        for record in name.names
        if record.nameID in NAME_IDS and (record.platformID, record.langID) == (3, 0x409)
    ]
    for name_id, text in ((3, UNIQUE_ID), (4, FULL_NAME), (6, POSTSCRIPT_NAME)):
        name.setName(text, name_id, 3, 1, 0x409)


def build(source: Path) -> bytes:
    data = source.read_bytes()
    digest = hashlib.sha256(data).hexdigest()
    if digest != SOURCE_SHA256:
        sys.exit(f'{source} has SHA-256 {digest}, expected {SOURCE_SHA256} ({SOURCE_URL}).')

    font = TTFont(io.BytesIO(data), recalcTimestamp=False)
    instancer.instantiateVariableFont(font, AXES, inplace=True, static=True)

    options = subset.Options()
    # No kerning, so tabular digits keep their width in pairs too: no GPOS features,
    # and no legacy `kern` table (the subsetter keeps one unless it is dropped)
    options.layout_features = []
    options.name_IDs = NAME_IDS
    options.drop_tables += ['STAT', 'kern']
    subsetter = subset.Subsetter(options)
    subsetter.populate(unicodes=UNICODES)
    subsetter.subset(font)

    make_digits_tabular(font)
    set_names(font)

    font.flavor = 'woff2'
    out = io.BytesIO()
    font.save(out)
    return out.getvalue()


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.split('\n', 1)[0])
    parser.add_argument('source', nargs='?', type=Path, help='the downloaded source TTF')
    parser.add_argument('--check', action='store_true', help='compare with the committed file')
    parser.add_argument('--source-url', action='store_true', help='print the source URL')
    args = parser.parse_args()
    if args.source_url:
        print(SOURCE_URL)
        return
    if args.source is None:
        parser.error('the source TTF is required')

    check_tools()
    woff2 = build(args.source)
    digest = hashlib.sha256(woff2).hexdigest()
    if args.check:
        if OUTPUT.read_bytes() != woff2:
            sys.exit(f'{OUTPUT} differs from the build ({len(woff2)} bytes, SHA-256 {digest}).')
        print(f'{OUTPUT.name} matches the build ({len(woff2)} bytes, SHA-256 {digest}).')
        return
    OUTPUT.write_bytes(woff2)
    print(f'Wrote {OUTPUT} ({len(woff2)} bytes, SHA-256 {digest}).')


if __name__ == '__main__':
    main()
