# Localization audit · 2 January 2027

[Issue 151](https://github.com/Chronasorg/chronas-frontend/issues/151) · Chromium, simulated touch at 320 and 390 CSS pixels, keyboard at 1280. No hardware-device claim. Run with the local development API configuration and analytics disabled.

```sh
npx playwright test locale-audit locale-switch first-visit-language locale-metadata --workers=1
```

The audit opens a link to 1789, checks the title and language, opens Layers and inspects the basemap selector and accessible names. It changes the year to 1500 by keyboard, searches for a province, a controlled marker and the Roman story, and opens the catalogue. The marker is synthetic. Historical spellings and aliases require data-owner review. The map error boundary has separate EN, DE and Chinese retry/refresh tests. [Dated screenshots](151-2027-01-02/) cover Layers. Viewport assertions check the document width and the selector bounds only.

## Findings

- German and simplified Chinese showed English satellite and light basemap names. German also described empires as explorations and offered to select markers in the events section. The wording changes have had a technical review. Independent native-language sign-off is outstanding.
- The language selector records intent immediately. The map, names and story pictures follow the visible translations. A notice in Settings explains the English fallback. Reload retries a failed dynamic import with the saved choice. A language subdomain overrides the current visit without replacing the stored choice on a theme change.
- With a delayed German names response, switching back to English used to restore German metadata after the English request completed. A request number now protects both completion and error handling. The existing i18next version already guards out-of-order translation bundles.
- Browser tags zh-Hans and zh-Hant both use the existing simplified zh bundle. Regional tags cannot establish script preference. Explicit script rows were too sparse to justify another bundle.

## Measurement

GA4 browser language and device, 30 November through 27 December 2026, four Monday–Sunday weeks. The table shows sessions in the final week. Each event column counts sessions with that event, using the same device, dates and browser language as the denominator. A switch records a choice, not necessarily a failure.

| Browser language | Device | Sessions | Engaged | Core action | Exception | Language change |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| English | Desktop | 1467 | 822 | 649 | 49 | 9 |
| English | Mobile | 1115 | 639 | 541 | 13 | 3 |
| Chinese | Desktop | 575 | 358 | 330 | 15 | 8 |
| Chinese | Mobile | 353 | 247 | 235 | 7 | 4 |
| German | Desktop | 77 | 53 | 51 | 0 | 1 |
| German | Mobile | 113 | 57 | 47 | 3 | 0 |

Core actions use the #150 filter (year, area/marker selection, search, story interactions, autoplay, layers or copy link). The first observed core and switch rows are on 14 December and exceptions on 15 December. Earlier missing rows cannot establish zero usage. Exclude the rollout week. Retain the holiday week as descriptive evidence. Before assessing impact, collect two fully instrumented, comparable weeks on either side of deployment. Check traffic mix, holidays, data freshness and simultaneous changes. Report percentage-point differences and denominators separately by device. No causal inference or lift claim.

## Separate feasibility review

Spanish merits the next audit before Turkish on observed volume (947 vs 595 desktop sessions and 459 vs 417 mobile over four weeks). Check for a reproducible UI defect before changing either language.

- Indonesian mobile sessions by week were 81, 167, 97 and 96. In the last week 84 of 96 had a core action. Demand persisted beyond the spike. Defer launch pending a complete bundle and a confirmed native reviewer.
- Persian mobile sessions were 79, 97, 116 and 86. In the last week 70 of 86 had a core action. Defer launch pending a bundle, native review and RTL support. The current layout assumes left-to-right navigation. Validate mirroring, mixed-script names, year controls, focus order, drawer clipping and shared links before reconsidering.

Neither locale has a shipping bundle. No new locale, translation service or analytics event was added.
