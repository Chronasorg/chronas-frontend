# Font licence: `fraunces-digits.woff2`

`fraunces-digits.woff2` is a subset of the typeface
[Fraunces](https://github.com/undercasetype/Fraunces) by Undercase Type
(Phaedra Charles, Flavia Zimbardi).

Copyright 2018 The Fraunces Project Authors (https://github.com/undercasetype/Fraunces)

It is licensed under the **SIL Open Font License, Version 1.1**; the full text,
as the Fraunces project publishes it, is in [`OFL.txt`](OFL.txt) next to this
file. The font file itself carries the copyright notice and the licence URL in
its `name` table (IDs 0, 13 and 14). Fraunces declares no Reserved Font Name, so
the subset keeps the family name `Fraunces`.

## What the file is

The story's year digits (issue #17, `--story-digits` in
`src/styles/storyDigits.css`) use it. It is a static instance of the variable
font with only the characters the year lines need:

- axes: `wght` 500, `opsz` 18 (for the 11 to 24 px year texts), `SOFT` 0, `WONK` 0
- characters: space, comma, hyphen-minus, period, the digits `0`-`9`, middle dot
  (U+00B7), en dash (U+2013), minus sign (U+2212); `formatYearForDisplay()`
  writes only digits and the hyphen-minus
- OpenType features: `kern` only. Fraunces has proportional lining digits and
  no `tnum`, so `font-variant-numeric: tabular-nums` has no effect on this face.

Vite imports it from the CSS and puts it into `assets/` with a hash in its name,
so a changed file gets a new URL (see "Cache strategy" in `CLAUDE.md`).

## How it was made (2026-12-16)

Source: `ofl/fraunces/Fraunces[SOFT,WONK,opsz,wght].ttf` of
[google/fonts](https://github.com/google/fonts/tree/main/ofl/fraunces), 360,440 bytes,
SHA-256 `177ff6c0f14e5550a3c624247cd1189611d4eb65d000b14944c63d967958abbb`
(not committed).

```sh
python3 -m venv /tmp/fontvenv && /tmp/fontvenv/bin/pip install fonttools brotli
fonttools varLib.instancer 'Fraunces[SOFT,WONK,opsz,wght].ttf' \
  wght=500 opsz=18 SOFT=0 WONK=0 --static -o instance.ttf
fonttools subset instance.ttf \
  --unicodes='U+0020,U+002C-002E,U+0030-0039,U+00B7,U+2013,U+2212' \
  --layout-features='kern' --name-IDs='0,1,2,3,4,5,6,13,14' \
  --drop-tables+=STAT --output-file=subset.ttf
```

Then, with fontTools in Python, the names 256 and up (left from the variable
font's axes) were removed, the full and PostScript names set to
`Fraunces Medium 18pt (Chronas year digits subset)` and
`Fraunces-Medium18pt-ChronasDigits`, and the font saved with `flavor='woff2'`:
2,236 bytes.
