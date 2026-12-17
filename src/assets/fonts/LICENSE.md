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
- tabular digits: Fraunces has proportional digits and no `tnum`, and
  `font-variant-numeric: tabular-nums` cannot make them equal, so the build
  gives `0`-`9` the advance width of the widest digit (`0`, 1,321 of 2,000
  units) and centers each in it. A year keeps its width as it changes, and the
  province text after it in the story caption stays where it is.
- OpenType features: none (no `kern`, which would change the width of a digit
  pair again)

Vite imports it from the CSS and puts it into `assets/` with a hash in its name,
so a changed file gets a new URL (see "Cache strategy" in `CLAUDE.md`).

## How it is made

[`scripts/fonts/build-story-digits.py`](../../../scripts/fonts/build-story-digits.py)
builds it with the tool versions of `scripts/fonts/requirements.txt`
(fontTools 4.69.1, brotli 1.2.1; the script refuses others) from
`ofl/fraunces/Fraunces[SOFT,WONK,opsz,wght].ttf` of
[google/fonts](https://github.com/google/fonts/tree/main/ofl/fraunces) at commit
`ac502d8eff76ef4d9477cdcc8ef7d0c84fde5372`, 360,440 bytes,
SHA-256 `177ff6c0f14e5550a3c624247cd1189611d4eb65d000b14944c63d967958abbb`
(not committed; the script checks the hash). It instances the axes, keeps the
characters above and the name IDs 0-6, 13 and 14 (copyright, family, licence
text and URL), drops `STAT`, `kern` and the layout features, makes the digits tabular,
sets the full and PostScript names to
`Fraunces Medium 18pt (Chronas year digits subset)` and
`Fraunces-Medium18pt-ChronasDigits`, and keeps the source's `head` timestamp,
so the output is the same byte for byte:

Result: `fraunces-digits.woff2`, 2,140 bytes, SHA-256 `25c68628a9cd24cff9c6a30de55732655bc48f01245472d8b085186e89c54b95`

```sh
python3 -m venv /tmp/fontvenv
/tmp/fontvenv/bin/pip install -r scripts/fonts/requirements.txt
curl -L -o /tmp/Fraunces.ttf "$(/tmp/fontvenv/bin/python scripts/fonts/build-story-digits.py --source-url)"
/tmp/fontvenv/bin/python scripts/fonts/build-story-digits.py /tmp/Fraunces.ttf          # writes the file
/tmp/fontvenv/bin/python scripts/fonts/build-story-digits.py --check /tmp/Fraunces.ttf  # compares only
```

`src/styles/storyDigits.test.ts` reads the committed file and checks this
SHA-256, its `cmap` against the `unicode-range`, the family and weight against
the `@font-face`, the copyright and OFL names, and the equal digit widths.
`.github/workflows/font-check.yml` runs `--check` on every pull request that
changes `scripts/fonts/` or `src/assets/fonts/`, so the script and the file
cannot drift apart.
