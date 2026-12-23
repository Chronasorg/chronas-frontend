# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

| Task | Command |
|------|---------|
| Dev server | `npm run dev` (port 5173) |
| Build | `npm run build` |
| Preview build | `npm run preview` (port 4173) |
| Lint | `npm run lint` / `npm run lint:fix` |
| Format | `npm run format` / `npm run format:check` |
| Typecheck | `npm run typecheck` |
| All tests | `npm test` |
| Watch tests | `npm run test:watch` |
| Single test file | `npx vitest run src/path/to/file.test.ts` |
| Test coverage | `npm run test:coverage` |
| E2E tests | `npm run test:e2e` |
| E2E UI mode | `npm run test:e2e:ui` |
| E2E against the deployed site | `npm run test:deploy` (`https://chronas.org`; `BASE_URL=<url>` targets another origin) |
| Full CI check | `npm run ci` (lint + test + build; `npm run verify` is identical) |
| CI check + E2E | `npm run ci:full` |
| Deploy (dev) | `npm run deploy` |
| Deploy (staging) | `npm run deploy:staging` |
| Deploy (prod) | `npm run deploy:prod` |

**Node:** `^22.22.0 || ^24.0.0 || >=26.0.0` (CI uses 24 LTS). The floor comes from
`react-router` 8 (`>=22.22.0`); vitest 5 excludes the odd releases 23 and 25.

## Architecture

**Stack:** React 19, TypeScript 6 (strict), Vite 8, Zustand 5, React Router 8 (`react-router`, HashRouter)

**What the app does:** Chronas is a historical map application. Users explore an interactive map (MapLibre GL via react-map-gl) with a timeline (vis-timeline) to navigate through historical periods. Areas and markers on the map link to content displayed in a right drawer panel.

### State Management (Zustand stores in `src/stores/`)

- **mapStore** — Map viewport, color dimensions, area/marker data, GeoJSON metadata.
- **timelineStore** — Current year, epic items, autoplay config.
- **uiStore** — Theme, locale, drawer state (right drawer shows area/marker content).
- **navigationStore** — Left menu drawer (open state, `layers`/`collections`/`settings`/`search` content) and active nav item.
- **loadingStore** — Async loading state.

Stores export typed hooks (`useMapStore`, …) and their State/Actions types, not selector functions. Select fields inline (e.g. `useMapStore((s) => s.viewport)`) to avoid unnecessary re-renders.

### Routing & URL State

HashRouter with routes defined in `src/routes/`. The map (`/`) is the only route; every other hash route redirects to it and keeps the query. Year, area/marker selection (`type`, `value`), map position (`pos`), `color`, `epics`, `markersOff` and `story` (the ruler of a shared story link; it stays while the drawer shows that story and goes when the drawer closes or shows something else) are query params in the hash (`/#/?year=1000&type=area&value=Athens`) so they can be shared/bookmarked. See `src/utils/urlStateUtils.ts` and `src/utils/mapUtils.ts` (`updateQueryStringParameter`, `updateYearInURL`, `updatePositionInURL`); `src/utils/yearUtils.ts` only clamps, validates and formats years.

**Legacy links:** the legacy app wrote `/?year=1789&type=area&value=France&fill=ruler&locale=en&position=37,37,2.5#/article`. `migrateLegacyUrl()` (`src/utils/legacyUrl.ts`, called in `main.tsx` before the app renders) moves the app's parameters in front of the hash behind it, renames `position` → `pos` and `fill` → `color`, and removes `locale`. Parameters of others (`utm_source`, `gclid`) stay in front of the hash, where Google Analytics reads them; the functions that write the URL keep them too (`getForeignSearch()` in `src/utils/urlStateUtils.ts`). A new URL parameter of the app goes into `APP_PARAMS` there. A valid `locale` sets the start language when there is no language subdomain and no stored preference (`getInitialLocale()` in `src/i18n/i18n.ts`).

### API Layer (`src/api/`)

Axios client for the public chronas-api reads; it sends no Authorization header. The response interceptor retries busy GET/HEAD reads (429, 503, network errors). Endpoints defined in `endpoints.ts`. 30s timeout.

**No login (since 2026-11):** the login, signup and logout UI, the auth store and the user avatar were removed after the pentest; the API retired signup and made every write admin-only. On startup `App.tsx` deletes a `chs_token` an older version left in `localStorage`. The production build has no source maps (`vite.config.ts`), and `scripts/deploy.ts` deletes any `.js.map` left in the bucket.

### Map Visualization

- **react-map-gl** (`react-map-gl/maplibre`) wraps **MapLibre GL JS** for the base map
- Basemap styles are keyless (`BASEMAP_STYLES` in `src/stores/mapStore.ts`): `topographic`
  is a vendored, patched copy of OpenFreeMap's `liberty` (`public/styles/liberty.json`; its
  tiles and sprites still come from OpenFreeMap), `light` is OpenFreeMap's hosted `positron`
  (fetched at runtime), and `satellite`/`none` are local JSON in `public/styles/`. Glyphs for
  Chronas's own layers are self-hosted in `public/fonts/`. No access token is needed
  anywhere — see issue #46 and `docs/adr/0001-openfreemap-hosted-basemaps.md`.
- All overlays (province fills/borders, hover highlight, markers from the icon atlas in
  `public/images/`, clusters, labels, entity outline) are MapLibre layers declared with
  `<Source>`/`<Layer>` in `src/components/map/MapView/MapView.tsx` (deck.gl was removed
  2026-12: its overlay was never mounted).
- **@turf/turf** for geospatial computations
- Map theme config in `src/config/mapTheme.ts`
- **`data-map-state`** on `[data-testid="map-container"]` (issue #95; `mapState.ts`, `useMapState.ts` next to MapView): `loading`, then `ready` once the style is parsed **and** a `provinces` layer has rendered features (it never waits for basemap tiles), or `error` when the area data or metadata failed (the error overlay) or MapLibre reported an error of our own (our sources, our origin, style errors). Provider errors (OpenFreeMap/EOX sources, tiles, sprites) don't count. MapView passes `onError` to `<Map>`, so `handleMapError` logs the error itself, as react-map-gl did. Checks and e2e waits should use this attribute.

### Monitoring (issues #95, #96)

- The post-deploy check (`npm run test:deploy`, run by `deploy-prod.yml`; see Testing) gates each deploy: new build live, asset contract and Cache-Control, map smoke check, legacy link.
- `checkMapHealth(page)` in `tests/monitoring/mapHealth.ts` is the one map smoke check, used by `tests/e2e/deployment.spec.ts` and bundled into the canary. Hard failures (our origin, the API, `text/html` for a same-origin file, our console errors, `error`/timeout) are separate from provider warnings (OpenFreeMap, EOX). Without `data-map-state` (a build from before it) it falls back to: container there, "Loading map..." gone, no error overlay, `/v1/areas/*` and `/v1/metadata` 200 JSON; the report names the mode. Its host lists are tested against `BASEMAP_ORIGINS`, the CSP and `.env.production`. It reads the app's English messages (`readDom`), so the browser of a check is English: both Playwright configs and the canary set `locale: 'en-US'`.
- `infra/monitoring/` is a standalone CDK app (own `package.json`, `cdk.json`, tests; not in the frontend bundle, not `chronas-cdk`): the Synthetics canary `chronas-map-health` and the alarms "map broken", "slow load", "basemap provider down". Runbook: `docs/runbooks/monitoring.md`; commands: `infra/monitoring/README.md`. The alert address is passed at deploy time (`-c alertEmail=`), never committed. Root lint covers its sources; its tests run with `npm run check` in that folder.

### Analytics (`src/analytics/`)

Google Analytics is loaded only when `VITE_GA_MEASUREMENT_ID` is set (`googleAnalytics.ts`). Page views come from `useAnalytics`; everything else goes through `trackEvent(name, params)` in `trackEvent.ts`, which does nothing while `window.gtag` is missing (dev server, unit tests).

- Events, sent where the action happens: `select_area`, `select_marker` (map click, label click or search result, see `method`), `year_change`, `search`, `layer_change`, `autoplay_start`, `share_copy`, `language_change`, `support_open`, `patreon_click`, `social_click` (`network`, `placement`: `rail` or `info_dialog`), `exception`. A new event name goes into the `AnalyticsEvent` type.
- Events of the ruler story (issue #17): `story_chart_drag` (the year moved with the story chart, by pointer or keyboard: `entity_type`, `entity_id`, `from_year`, `to_year`; bundled, see below), `story_picture_open` (a picture view opened: `entity_id`, `picture_kind` (`people`, `battles`, …, `videos`), `place`: `strip` or `gallery`), `story_view_change` (the visitor switched between Story and Article, not the first view or a switch the records make: `entity_id`, `view`: `story` or `article`), `story_show_on_map` ("Show on the map" in the picture view, or a row of "At this time" that flies the map: `entity_id`, `item_kind`, `place`: `at_this_time` or `picture`). `story_play` ("Play its history" started, once per play, not per step: `entity_type`, `entity_id`, `from_year`, `to_year`). `story_share_copy` (the story's share button copied the link: `entity_type`, `entity_id`; it sends no `share_copy`, which stays the event of Settings). `story_banner_click` (no parameters): the "New: Empire stories" link in `AnnouncementBanner`, which opens Thrace in 1025 (`STORY_DEMO_HREF`) and flies the map there, because a hash change does not apply `pos`.
- **Parameter names:** none of `RESERVED_PARAMS` (`trackEvent.ts`). Google Analytics reads `source`, `medium`, `campaign`, `term` and `content` as where the visit came from, and a number named `value` counts as the event's money value, and gtag.js takes `language`, `page_location`, `client_id` and others for the request itself. The type refuses these names and any object whose names it cannot see (a `Record<string, …>`, a computed key), so write the parameters out; `trackEvent` leaves a reserved name out as well and logs a console error in development; that is why it is `method` (`map`, `label`, `search`), `layer_value` and `new_language`. The rule is for events sent through `trackEvent`: `useAnalytics` sends `page_view` through gtag itself, where `page_title` and `page_path` are the right names.
- **No personal data and no text a visitor typed** in the parameters: `search` sends the length of the query and the number of results, not the query. IDs and names from the Chronas dataset, years, counts and setting values are fine.
- Actions that come in bursts use `trackEventBundled` (one event after a pause of 1 s, or at once when the page is hidden or closed): `year_change`, `search`, the marker limit slider and `story_chart_drag`. A burst of year changes (also one on the story chart) that ends on the year it started from sends nothing. Autoplay sets the year without `setYear`, so it sends one `autoplay_start` and no `year_change` per step; so does the story's "Play its history" (`story_play`).
- `trackExceptions.ts` reports uncaught errors, unhandled rejections, render errors caught by the error boundaries (`trackRenderError`) and a lost or restored WebGL context of the map as `exception` (error name and message, file and line; each description once, at most 5 per page load). Errors from scripts of another origin (browser extensions, third parties), `Script error.` and the ResizeObserver notice are left out; URLs in a message become `<url>` and a thrown string is not passed on.
- `tests/e2e/analytics-events.spec.ts` defines `window.gtag` itself and checks the events of the real UI.

### Drawers, search and phone layout

- The left menu drawer (`MenuDrawer`, 320px) shows Layers, Search or Settings. Search (`SearchContent`, `src/utils/placeSearch.ts`) filters loaded provinces, current-year markers and historical cities in the browser without an API call. City results follow the selected year's names and lifetimes in historical and combined label modes. Empire results match localized and English catalogue names and open the story at the displayed year via `storyLink`. A place result flies the map there and leaves the right drawer closed; a province result also outlines its entity (`calculateEntityOutline`), as a map click does.
- Phones are viewports under 768px. `useIsMobile()` (`src/hooks/useIsMobile.ts`) and the `@media (max-width: 767px)` rules must switch at the same width. On phones the drawers overlay the map instead of pushing it, the right drawer is a bottom sheet, the rail can be collapsed, disabled nav items are hidden, the timeline hides while a drawer is open (and is `inert`: it is portaled above the drawers and would otherwise take their taps), opening a menu drawer closes the bottom sheet, and the search drawer closes after a selection.
- `--banner-height` (`AnnouncementBanner`) and `--timeline-height` (`Timeline`) are set on `<html>` for fixed layers that start below the banner or end above the timeline. Both are removed when the component is gone, so read them with a fallback (`var(--banner-height, 0px)`).
- The menu drawer's scroll area (`.content` in `MenuDrawer.module.css`) ends above the timeline with `margin-bottom: var(--timeline-height, 0px)`. Keep it a margin: a padding is part of the scroll area, so the browser takes a control that lies in it for visible and leaves it under the timeline when it gets the keyboard focus or is scrolled into view. A panel the drawer scrolls as a whole (Settings) has `min-height: 100%` on its root; a panel with a scroll area of its own (Layers, Search) has `height: 100%`.

### Empire story (issues #17, #116)

The Ruler tab of the area panel shows the story of the province's ruler, below the province title and the Ruler/Culture/Religion/Faith tabs (not at the top of the drawer). Mockup: `docs/mockups/empire-story.html`.

- **Parts:** `RulerStory.tsx` (`src/components/content/ProvinceDrawerContent/`: the Story and Article views as tabs; Story opens first when the ruler has linked records, Article when it has none), `StoryHeader/` (flag, name, years, the provinces chart as a `role="slider"`: arrow keys 5 years, Shift 50, Home/End), `AtThisTime/` (events within 15 years and people in their adult years, 4 rows, "Show N more" up to 12), `StoryPictures/` (strip of the 10 nearest, gallery with a filter per kind, picture view; Escape closes one layer and gives the focus back). On phones the sheet opens half high with a compact header (`data-compact`).
- **Data:** `src/stores/storyStore.ts` reads only the selected entity, through `STORY` in `src/api/endpoints.ts`: `/metadata/a_ruler_<id>` (provinces per year, `sanitizeInfluence`) and `getLinked?source=1:ae|ruler|<id>` (`map` people and events, `media` pictures and videos, `sanitizeLinkedItems`). Both are cached per entity for the page load (100 entities); a 404 or an empty answer counts as "no data". No read per year step: the story follows the year from the cache, and `useYearWhileShown` stops a hidden section (before the first or after the last year: "Before its time", "After its fall") from following it.
- **Fields of getLinked** (additive, from the API's Wikidata import): `ln` (names per app language, `localizedNames`), `end` (year of death or last year), `wd` (Wikidata id), `origin` (`wikidata` or absent), `img` (a marker's picture). Not `names`: markers use that for the list of a city's names. The kinds `wp` (person) and `wb` (battle) are markers of the import; the map's default year request does not ask for them, so the map is unchanged. Never add them to the API's `ALL_MARKER_TYPES`.
- **Pictures** are Wikimedia only (`src/utils/wikimediaImage.ts`): shown in a width Wikimedia delivers (`WIKIMEDIA_THUMBNAIL_WIDTHS` 120, 250, 330, 500, 960; tiles 250, the picture view 960) through `wikimediaSources()`, never the stored address. A picture that fails is left out.
- **Play its history** (issue #116, `StoryHeader/useStoryPlay.ts`, `storyPlay.utils.ts`): the play/pause button at the end of the header's year line runs the years of the chart in about 30 s (steps of `max(1, ceil(lifetime / 60))` years every 500 ms; the last step lands on the last year and the play stops there). A step also waits for the area data of its year (`areaDataCache`, at most `PLAY_MAX_WAIT_MS` = 4 s, or until the read fails; all steps together at most `PLAY_MAX_TOTAL_WAIT_MS` = 10 s, so a play takes at most 40 s however slow the API is), so MapView's 300 ms debounce and its cancel of a left year's read don't leave the map behind the header. While it runs, `isStoryPlayActive` is set in `timelineStore` and MapView reads no markers (not per step, not for a new marker limit or detail level, not on Retry), only for the year the play ends or pauses on, then with the current limit. The event-marker source is empty until its data year matches the displayed year. It starts from the selected year when that lies within the lifetime and before its end, else from the first year. It has its own timer and sets the year as the timeline's autoplay does (directly, no `year_change`), so the visitor's `autoplayConfig` and the autoplay button stay as they were; it stops the timeline's autoplay, and the timeline's autoplay, any other year (timeline, chart, keys, a link), a closed drawer, another selection in it, another entity, or a picture or the gallery opening over the story (`stopStoryPlay()`; the overlay makes the story and its Pause inert) stop it. On start the map flies to the entity's provinces of the start year once that year's area data is there (else of the first year of the play whose area data has some; the box wraps across the antimeridian, the default minimum zoom of 0 allows a wide realm to fit), above the timeline or in the phone map canvas that ends at the half-open sheet; with `prefers-reduced-motion` it jumps. The button's accessible name has the entity's name (`story.play.*`); on phones it is a 44px target that does not make the year line higher.
- **Share** (issue #116, `StoryShare` in `StoryHeader.tsx`): the labelled Share button uses navigator.share on phones when available (#119). AbortError leaves the clipboard untouched. Only a successful copy shows confirmation and emits story_share_copy. Desktop, missing Web Share and other share errors use the clipboard to copy `getShareableURL({ year, story })`: the link of the current view as Settings' "Copy link" has it, with the year the header shows (`selectedYear`; the map writes it into the URL only after its 300 ms pause) and `story=<ruler id>`. With `type=area&value=<province>` it opens the same panel on Story at the same year (the record decides Story or Article, as for any link), also in a year the province had another ruler: `resolveAreaDeepLink` puts `storyRulerId` into the drawer content when the metadata has that ruler, and `ProvinceDrawerContent` keeps it instead of the province's ruler; a province without data that year opens a province of that ruler. The URL keeps `story` while the drawer shows that story (`followStoryParam` and `processDeepLink` in `drawerDeepLink.ts`), so a reload, a copy of the address bar or a return to the history entry opens it again; closing the drawer, another selection, a dropped link or a ruler the metadata lacks removes it, so Settings never shares a stale one (App's back/forward handler reads the URL before it closes the drawer). An empty or overlong `story` (`isValidStoryParam`: 1 to 200 characters) is not read and is removed, and the share button leaves out an id that rule refuses; a link without `story` opens as before. "Link to this story copied" shows for `SHARE_CONFIRMATION_MS` (2 s) in a `role="status"` that is always in the DOM and the accessibility tree (empty, it has no box but no `display: none`, so screen readers announce it), as a pill in the inverted header colours below the button; a second copy starts the time again. A refused or missing clipboard logs `Clipboard write failed:` as a console warning and shows and sends nothing. Texts: `story.share.*` (the accessible name has the entity's name, `title` without it). On phones a 44px target that keeps the name line as high as the flag.
- Analytics: the `story_*` events (see Analytics), `story_play` and `story_share_copy` included. Year digits: the self-hosted Fraunces subset (see Cache strategy).
- **Next story** (#119): only reaching the final year through playback emits `story_complete` (same fields as `story_play`). Pausing, closing or visiting that year directly does not count. The optional localized link in StoryHeader uses `nextStory.ts` and the catalogue's `storyLink` helper. A selection emits `story_next_click` with entity_type, entity_id, next_entity_id and to_year. No automatic navigation or playback. The Golden Horde recommendation, sidebar entry and localized share card use the same target (Sarai, 1300).
- **Stories in the sidebar** (#119): the compass (`nav-item-discover`) opens the Stories menu drawer on phones and desktop. `StoriesContent` groups the shared preview catalogue by ruler and links to the app hash directly. The old /discover route still redirects to the map. Add localized `nav.empires` names when adding rulers. Browser coverage in navigation.spec.ts and story-preview.spec.ts.
- **Story previews** (#119): only the Share action wraps curated ruler/year pairs from `src/utils/storyPreview.ts`. The Vite plugin in `scripts/storyCards.ts` renders /s/<language>/<ruler>-<year>-v2.html in development and emits the same static HTML at build time for every supported language. The file extension avoids the SPA rewrite. The sharing interface language selects the preview text. The recipient keeps their own app language. Maps are shared across languages. Legacy English v1 pages remain in `public/s/`. Keep old versions available for shared links. Publish changes under new filenames (immutable cache), including the external script if changed. The script replaces the card with the app root, preserving search and hash or using the anchor if the fragment is missing. Existing hash links and Settings still work. Map images are 1200×630 Chronas map excerpts with year labels (CC BY-SA 4.0, credits in the cards). Phone framing applies only on initial load of these area stories with no zoom or zoom ≤1. Test with `story-preview.spec.ts` and `empire-story.spec.ts`.
- **A chunk of its own** (issue #116): `RulerStory` with `StoryHeader/` (play and share included), `AtThisTime/`, `StoryPictures/` and what only they use is loaded lazily (`LazyRulerStory` in `RulerStory.lazy.ts`) the first time the Ruler tab shows a story; until then the tab shows `StoryPlaceholder`, a block of the header's first height (84px, 64px on phones) in the ruler's colour, without visible text (a `role="status"` with `story.loading` for screen readers). A failed load (or an error in the story) leaves the tab with the ruler's article (a `SectionErrorBoundary` around the story); its `onError` calls `retryRulerStory()`, which replaces the failed `lazy` component, so the next ruler or the next opening of the drawer fetches the chunk again (`RulerStory.lazy.test.tsx`). A failed Vite stylesheet preload is retried with a fresh link before rendering the story (production-build regression in `deployment.spec.ts`). Code of the main bundle must not import from these modules (that pulls the story back in): a helper both need goes into `src/utils/`; `RulerStory.chunk.test.ts` walks the static imports from `src/main.tsx` and fails for such an import. Unit tests that render the story call `loadRulerStory()` in a `beforeAll`, so it renders in the first render; `ProvinceDrawerContent.lazy.test.tsx` tests the wait. On 2026-12-17 this took the JS of `/` (the `/assets/*.js` `index.html` names plus the MapLibre worker) from 2,955,168 to 2,928,391 bytes (2,885 to 2,860 KiB); with play and share it is 2,929,376 bytes (2,860 KiB; the chunk: about 33 KB of JS and 12 KB of CSS).

### Internationalization

i18next via react-i18next. Setup in `src/i18n/`. Locale preference managed by uiStore. Every file under `src/i18n/locales/` has the keys of `en.json`, so a new text goes into all 18 files; `src/i18n/locales.test.ts` fails for a missing, extra or empty one (i18next would show the English text without an error).

**No text in the code:** every text a visitor sees or a screen reader reads (visible text, `aria-label`, `title`, `placeholder`, `alt`) is a key in the language files. Brand and proper names, data from the API, console and thrown error messages and the basemap credits are not translated.

- Call `t('map.loading')` without a default text; the English text is only in `en.json`. Older calls still have one (`t('key', 'Text')`); it is not shown.
- A helper outside a component calls `i18n.t()` on the instance `src/i18n/i18n.ts` exports, and the component that shows the result calls `useTranslation()`, so it renders again when the language changes. A class component shows its texts through a function component (`MapErrorFallback` in `MapErrorBoundary.tsx`).
- Keep in state what happened, not the text: a translated text in `useState` or in an `Error` stays in the old language after a language change (`YearDialog`, `ArticleIframe`). Call `t()` where the text is shown.
- A sentence with a link, a button or a highlight inside is one text with tags (`<contact>Contact</contact>`), shown with `<Trans t={t} i18nKey="…" components={{ contact: <button … /> }} />`. No HTML in the language files, no `dangerouslySetInnerHTML`.
- No `_one`/`_other` plural keys: Russian, Polish and Arabic need forms the other files don't have, and every file has the same keys. The code picks between two keys (`timeline.epicSearch.oneResult`, `resultCount`) and passes the number as `{{number}}`, not as `count`.
- `src/i18n/usedKeys.test.ts` fails for a key the code uses that `en.json` lacks (the page would show the key). `locales.test.ts` also compares the `{{placeholders}}` and the `<Trans>` tags of each language with the English text.

**Languages load on demand:** English is in the main bundle; each other language is a file of its own in the build (`assets/de-<hash>.js`, 10 to 20 KB), fetched through the i18next backend in `src/i18n/i18n.ts` when the app starts in it or `i18n.changeLanguage()` is called. A static `import` of a language file other than `en.json` in app code puts it back into the main bundle, which is close to the 3000 KiB limit of the post-deploy check ("reasonable bundle sizes").

- `main.tsx` renders once `i18nReady` resolves, so the page does not show English first, and after 3 s at the latest; a component shown earlier renders English and again when the file arrives (`useSuspense: false`).
- A later `changeLanguage()` keeps the language on the page until the new file is there. `uiStore.locale` changes at once (and with it the map's localized names), `i18n.language` a moment later; a test waits for it (`await i18n.changeLanguage('de')`, `vi.waitFor`).
- A file that does not load (offline, a network error) leaves the texts English, with `<html lang="en">` (`i18n.resolvedLanguage`) and the console message `[i18n] The language file for "de" did not load`. i18next does not ask for that language again until the page is reloaded. A deploy is not a cause: `scripts/deploy.ts` excludes `*.js` from its `--delete`, so the files of earlier builds stay in the bucket and a tab from before the deploy still gets its language.

**Start language:** `getInitialLocale()` in `src/i18n/i18n.ts` takes, in this order: the language subdomain (`de.chronas.org`, `getSubdomainLocale()`), the language the visitor picked in Settings, the `locale` of a legacy link (not `en`, which the legacy app wrote into every link), the first of `navigator.languages` the app supports (`pt-BR` → `pt`), English. Arabic is not taken from the browser (`NOT_DETECTED`): the layout is left-to-right only, so it stays a choice in Settings, on `ar.chronas.org` or in a legacy link. Codes are validated against `SUPPORTED_LANGUAGES`, also a stored one: a code the app does not have is not used and not kept as a choice. `uiStore` starts with the same value (`initialLocale`) and stores a locale only once `setLocale()` was called (`localeChosen`), so a detected language is detected again on the next visit and never replaces a choice.

**Document language and title:** on every language change `i18n.ts` sets `<html lang>` and `document.title` (`app.title` in each file under `src/i18n/locales/`). `index.html` has the English values until then.

**Tests and the browser language:** `tests/setup.ts` pins `navigator.languages` to English and both Playwright configs set `locale: 'en-US'`, so the suites do not depend on the machine's language. `tests/setup.ts` also loads the i18n instance for every unit test file, so components show the texts of `en.json`; a test of another language calls `i18n.changeLanguage('de')` and sets English again afterwards (`AnnouncementBanner.test.tsx`). The Playwright MCP browser is not pinned: on a non-English machine the app opens in that language.

### Input checks

Values from the API, from links and from the basemap providers are checked before the app uses them (2026-12 retest).

- **API data** is checked where the stores take it in (`src/api/sanitize.ts`). A malformed record loses that record or that field, never the whole response. New API fields should go through these checks.
  - `sanitizeAreaData`, `sanitizeLocalizedNames`, `sanitizeProvincesGeoJSON`, and `sanitizeMarkers` (also used for cities).
  - `sanitizeMarker` decodes a marker name the API stores URL-encoded (`%C3%8D%C3%B1igo of O%C3%B1a` for "Íñigo of Oña"), so the drawer title, the search and the label on the map have the name as it is written. Until 2026-12-16 that was 7,181 names, 10.5 % of the persons, with an `_id` that was not encoded; the API's database was corrected that day (chronas-api #260), so no name needs it today.
  - `sanitizeMetadataDimension`: colors must pass `isSafeColor`, because one color MapLibre can't parse makes it refuse the whole fill expression. When a localized name replaces the API's name, the API's name is kept as `baseName`.
  - Epics in `timelineStore`: years clamped to ±10000 with end >= start, duplicate ids skipped. `VisTimelineWrapper` skips duplicate ids too.
- **Lookups by API or URL values** (ids, types, subtypes) use own properties or null-prototype dictionaries: `getOwn`, `hasOwnKey` and `createDictionary` in `src/utils/ownProperty.ts`, and `getOwnProvinceData` for area data. Never index a plain object with such a value.
- **Map color expressions:** build them with `buildColorMatchExpression` (`src/components/map/MapView/MapView.utils.ts`). MapLibre's `match` keeps its labels in a plain object and refuses the whole expression if one label is named like an `Object.prototype` member, so such ids go into a `case` in front of the `match`. A new `match` whose labels come from the API must do the same.
- **Address updates:** always use `replaceUrl()` (`src/utils/historyUrl.ts`), never `history.replaceState` with a relative URL. `collapseLeadingSlashes()` runs first in `main.tsx` and gives a path that starts with `//` a single slash, because a relative address on such a path names another host. Keep it before anything that writes the address.
- **Drawer links** (`?type=area|marker&value=`): `src/utils/drawerDeepLink.ts` opens the drawer only for what the link year's loaded data has, and shows that data's name and article.
  - Area links (`resolveAreaDeepLink` in `src/utils/areaDeepLink.ts`) try, in order: province id, entity id, a province only the GeoJSON has, then an entity name for old links. The name matches `name` or `baseName`, so English names work in every UI language.
  - Marker links (`resolveMarkerDeepLink`, same file) match the marker `_id`.
  - `App.tsx` keeps a link pending until its data is there. It checks the link again when the metadata, `currentAreaData`, the color or the year change.
  - A marker link follows the markers itself: `watchMarkers` keeps one store subscription while the link waits, and `cancelDeepLink` ends it on unmount. Don't subscribe `App` to `markers`, `areaDataCache` or `provincesGeoJSON`: that re-renders the whole page on every year step.
  - A value that matches nothing is removed from the URL, and so is a link left behind when the visitor moves to another year before its data loads. Back/forward closes the drawer and opens the new link's drawer.
  - A marker link beyond the visitor's marker limit loads the year's markers once with the `high` limit (10000), the request the high detail level already makes. Whether the loaded list may be cut off counts the records the API sent, including those `sanitizeMarkers` left out (`markersDropped` in `mapStore`).
- **Epic classes:** `getEpicItemClassName()` returns `timelineItem_<subtype>` only for `STYLED_EPIC_SUBTYPES`; every other value gets `timelineItem_other`. A newly styled subtype goes into that list and into `VisTimelineWrapper.module.css`.
- **Basemap content:** provider stylesheets (`light`/positron) and TileJSON (`https://tiles.openfreemap.org/planet`) load through the MapLibre protocols `chronas-style://` and `chronas-tilejson://` (`src/config/basemapGuard.ts`). `MapView`'s `transformRequest` rewrites the requests; `registerMapWorker()` registers the protocols in every build.
  - Checks: URLs only on `BASEMAP_ORIGINS` (the stylesheet and the TileJSON also after a redirect); credits as text plus links to `CREDIT_LINK_HOSTS`; zoom 0-24, tile size 128-1024, transitions of at most 5 s; at most 32 sources, 8 tile URLs per source and 1000 layers; no ids or layer properties named like `Object.prototype` members.
  - A stylesheet that fails becomes `FALLBACK_STYLE`, with the console message `[Basemap] Stylesheet failed the checks; using the fallback style: <url>`. A TileJSON that fails is not loaded, with `[Basemap] TileJSON failed the checks; source not loaded: <url>`. Our own `public/styles/` load unchanged.
  - **A new basemap host goes into `BASEMAP_ORIGINS` (a unit test checks it is in the CSP `connect-src`), into the CSP itself, and into `CREDIT_LINK_HOSTS` for its credit links.**
- **Error boundaries** (`src/components/global/ErrorBoundary/`): `AppErrorBoundary` wraps `<App />` in `main.tsx` and shows a reload page. `SectionErrorBoundary` wraps the timeline (`AppShell`) and the right drawer's content, and resets when the content changes. `HomePage` wraps `MapView` in its own `MapErrorBoundary` (`src/components/map/MapView/MapErrorBoundary.tsx`). Errors these boundaries catch don't reach `window.onerror`.

## Path Alias

`@/` maps to `src/` (configured in both `vite.config.ts` and `tsconfig.json`).

## Testing

- **Unit/integration:** Vitest + React Testing Library. Tests live alongside source as `*.test.ts` / `*.test.tsx`. 2026-12-17: 110 files, 3085 tests passing, 13 skipped. `src/App.test.tsx` counts App's renders with a React Profiler, with the routes mocked.
- **Property-based:** fast-check library, files named `*.property.test.ts` / `*.property.test.tsx`.
- **E2E:** Playwright (Chromium only), tests in `tests/e2e/`. `npm run test:e2e` runs the whole suite against the local dev server (it starts one, or reuses the one on port 5173) with data from the production API; no env var is needed. 2026-12-17: 512 tests in 31 files (counted with `--list`). The whole suite last ran on 2026-12-15, with 463 tests in 27 files, all passing, a screenshot comparison at times only on its retry (21–23 minutes with `--workers=3`; the config default is 1 worker and 2 retries). `test:e2e` leaves out `deployment.spec.ts` (`--grep-invert deployment`).
  - The specs read the MapLibre instance the dev build exposes as `window.__chronasMap`, so they are for the dev server, not for a production build.
  - Screenshot baselines are per platform (`*-chromium-darwin.png`) and not run in CI. After an intended visual change, regenerate with `--update-snapshots` and look at the new images before committing.
  - **Deployed site (the post-deploy check, issue #95):** `npm run test:deploy` runs `playwright.deploy.config.ts` against `https://chronas.org` (`BASE_URL` overrides the target), in this order:
    1. `tests/e2e/deployment.setup.ts` (project `build-live`): waits until the deployed `/` and `/index.html` are byte-identical to `$DIST_DIR/index.html`; it fails if either still differs after 10 minutes. Without `DIST_DIR` it is skipped and the rest tests whatever build is deployed.
    2. `tests/e2e/deployment.spec.ts` (project `deployment`, 22 tests, only after step 1): the asset contract first (a HEAD to every file of `$DIST_DIR`, or of `public/` without it, plus the `/assets/*` the deployed `index.html` names: 200, the content type of the extension, the built size, the Cache-Control of the "Cache strategy" below), then `checkMapHealth`, a legacy link, the ruler story of Thrace in 1025 (issue #17: the story header, the chart slider, an "At this time" row, `getLinked` and `a_ruler_BYZ` 200 JSON; presence, not counts), the older checks, and last what `infra/edge/` sets.
    - The rules are in `tests/monitoring/deployContract.ts`; `deployContract.test.ts` shows each failure (a missing file, `text/html`, a wrong Cache-Control, a stale `index.html`). A new kind of file in `public/` needs an entry in `CONTENT_TYPES` (a unit test checks it). `tests/e2e/map-health.spec.ts` (dev server) shows `checkMapHealth` warns when OpenFreeMap is blocked and fails when no province renders.
  - **Comprehensive UI suite:** `tests/e2e/comprehensive-ui.spec.ts` — navigation sidebar, layers panel (area dimensions, marker filters, epic filters, advanced section), settings panel, right drawer, timeline controls, announcement banner, keyboard accessibility, and section collapse/expand.
  - **Input checks:** `tests/e2e/input-checks.spec.ts` (16 tests): drawer links, also with a German UI; a `//` path; malformed API data and ids named like prototype members (route mocks); basemap content (provider JSON altered with `page.route`; requests to example.org are recorded and aborted).
  - **Empire story:** `tests/e2e/empire-story.spec.ts` (14 tests): the story reads (`a_ruler_<id>`, getLinked) come from `tests/fixtures/empire-story/` or the spec, so the spec does not depend on the imported data. The area data of 1025 is the production API's with Thrace pinned to BYZ and Kiev to KRU; the map and the metadata still come from the production API, so the fixture tests need it to be up (as every E2E spec does). Wikipedia gets one HTML page (the test checks the frame shows it); Wikimedia one PNG for a thumbnail of 120, 250 or 960 px and a 400 for any other address, which fails the test (never the stored address, never an original). Tests: the Thrace link of 1025, the chart slider, "At this time", pictures, the year from the timeline, the Article tab, "Play its history" from 1025 to 1454 (the timeline follows; the area data of every year of the play is one copy of 1025's, so the steps don't depend on the API's speed) and Pause, Share (the copied link has `year=1025`, `type=area`, `value=Thrace`, `story=BYZ` and opens the same story; a copy right after a chart key has the new year, and in 1030, where the spec gives Thrace to KRU, it still opens the Byzantine story, while the link without `story` opens KRU's; the address keeps `story=BYZ` across a reload and a return with Back, and closing the drawer removes it; the test context grants the clipboard permissions), a 375x667 phone, a ruler with a chart but no linked records (Article first, Story says "Nothing is linked"), one with no data at all; one test reads the production API without mocks. `story-phone.spec.ts` (6) checks the phone sheet with production data (also that Share is a 44px target inside the header), `story-digits.spec.ts` (1) the year font.
  - **Other E2E suites:** `navigation.spec.ts`, `layer-controls.spec.ts`, `map-interactions.spec.ts`, `marker-features.spec.ts`, `timeline-interactions.spec.ts`, `basemap-maplibre.spec.ts`, etc.
- **Setup file:** `tests/setup.ts` — mocks localStorage, atob/btoa, and environment.
- **Mocks:** `tests/__mocks__/` — react-map-gl is mocked in unit tests.

## Code Style

- Prettier: single quotes, semicolons, 2-space indent, 100 char width, trailing commas (es5).
- ESLint: strict TypeScript rules, enforces `interface` over `type`, inline type imports.
- Test files have relaxed lint rules (no explicit `any` warnings, etc.).

## Environment Variables

Required: `VITE_API_BASE_URL`, `VITE_ENVIRONMENT` (development|staging|production).
Optional: `VITE_ENABLE_DEV_TOOLS`, `VITE_GA_MEASUREMENT_ID`.
Validated at startup in `src/config/env.ts` (the app throws if a required var is missing).
`VITE_GA_MEASUREMENT_ID` is not validated; `src/analytics/googleAnalytics.ts` loads Google
Analytics only when it is set.

## Deployment

**Infrastructure:** AWS S3 + CloudFront, region `eu-west-1`, account `937826731833`.

**Deploy script:** `scripts/deploy.ts` — builds the app, syncs `dist/` to S3, and invalidates the CloudFront cache. It auto-creates the bucket and a CloudFront distribution if they don't exist (an auto-created distribution has no aliases or certificate). Distribution IDs are cached in `.deploy-config.json`, which is gitignored and local only; CI finds the distribution by its S3 origin instead. The production bucket also holds chronas-api's `api/statistics.json`. The `--delete` sync excludes `api/*`; keep that exclude, or every deploy wipes the API's statistics (`GET /v1/statistics` → 404). It also excludes `*.js`, `*.css` and `*.woff2`, which are uploaded without `--delete`, so a tab opened before a deploy still gets the lazy chunks of its build (a language, the ruler story and its CSS).

### Environments

Production is the only environment confirmed live. `deploy.ts` also defines development and
staging targets, but their buckets aren't in the prod account `937826731833`, and the
`chronas-dev` profile they use isn't configured on the maintainer machine (checked 2026-10-13).
They may belong to the second account `704516356990` behind the `chronas` SSO profile, which
wasn't checked. Running them fails the credential check until a `chronas-dev` profile exists.

| Environment | Command | AWS Profile | S3 Bucket | Status |
|-------------|---------|-------------|-----------|--------|
| Development | `npm run deploy` | `chronas-dev` | `chronas-frontend-dev` | Not in prod account |
| Staging | `npm run deploy:staging` | `chronas-dev` | `chronas-frontend-staging` | Not in prod account |
| Production | `npm run deploy:prod` | `chronas-prod` | `chronas-frontend-new` | Live at `chronas.org` |

`deploy.ts` always runs a plain `npm run build` (Vite mode `production`), so every target is
built from `.env.production`, including its API URL and `VITE_ENVIRONMENT=production`.

### CloudFront Distributions

| Distribution | ID | Domain | Aliases | S3 Origin | Serves |
|---|---|---|---|---|---|
| **Production** | `E2ZHTJ5XV3DHIV` | `d3bfof98puvj92.cloudfront.net` | `chronas.org`, `*.chronas.org` | `chronas-frontend-new` | New frontend (main site + all subdomains) |

The distribution uses Origin Access Control (OAC) with SigV4 signing. Since 2026-12-12 the CloudFront Function `chronas-frontend-viewer-request` (`infra/edge/viewer-request.js`) runs on every viewer request (the distribution has only the default behavior): a path without a file extension gets `/index.html` (the app routes in the hash and the query string), methods other than `GET` and `HEAD` get 405 over HTTPS (plain HTTP is redirected to HTTPS first), and `Range`/`If-Range` are ignored. A page of `www.chronas.org` (a path that gets the app, or `/index.html`) gets a 301 to the same path and query string (its keys sorted) on `chronas.org`, so the API's edge cache, which keys on `Origin`, holds one copy of the map data instead of two; files on www are still served there (live since 2026-12-16). No error code maps to a page: a missing file gets S3's 403, and `ErrorCachingMinTTL` is 0 for each of the 11 codes CloudFront lets a distribution configure. Managed with `infra/edge/distribution-hardening.mjs` (dry run unless `--apply --confirm`), see [infra/README.md](infra/README.md#the-viewer-request-function-edgedistribution-hardeningmjs). Free up to 2,000,000 invocations a month (chronas.org had about 1.1 million requests in the 30 days to 2026-12-11).

### Security headers and mail/CAA records

CloudFront `E2ZHTJ5XV3DHIV` adds HSTS (`includeSubDomains`), a Content-Security-Policy, `X-Frame-Options: DENY`, `Cross-Origin-Opener-Policy: same-origin`, `nosniff`, `Referrer-Policy` and `Permissions-Policy` through a response headers policy (`chronas-frontend-security-headers-report-only` or `-enforce`); Route 53 has SPF `-all`, DMARC `p=reject` and CAA (Amazon, Let's Encrypt). Both are managed by the scripts in [infra/](infra/README.md) (dry run unless `--apply --confirm`). **A new external host the site loads (basemap, embed, API, analytics) must be added to `CSP_DIRECTIVES` in `infra/edge/security-headers-config.mjs` and applied before it ships**, or the browser blocks it. No inline `<script>`: Google Analytics is loaded from `src/analytics/googleAnalytics.ts`.

### DNS (Route53)

Hosted zone: `chronas.org` (ID: `Z005461139KF8GDMY491N`)

| Record | Type | Target |
|---|---|---|
| `chronas.org` | A (alias) | `d3bfof98puvj92.cloudfront.net` (production dist) |
| `www.chronas.org` | CNAME | `d3bfof98puvj92.cloudfront.net` (its pages redirect to `chronas.org`, see CloudFront Distributions) |
| `api.chronas.org` | A (alias) | `d24mkpax7rmotx.cloudfront.net` (API distribution `E1KTIK2H0W8J2Q`, managed in `chronas-api`) |
| **Language subdomains** | CNAME | `d3bfof98puvj92.cloudfront.net` |
| **Special subdomains** | CNAME | `d3bfof98puvj92.cloudfront.net` |

**Language subdomains** (all point to production dist): `ar`, `ca`, `de`, `el`, `en`, `es`, `fr`, `hi`, `it`, `ja`, `nl`, `pl`, `pt`, `ru`, `sv`, `tr`, `vi`, `zh`

**Special subdomains** (all point to production dist): `adtest`, `edu`, `light`, `play`, `us`

When a user visits e.g. `de.chronas.org`, the app's subdomain locale detection (`src/i18n/i18n.ts`) automatically sets the locale to German.

### SSL Certificate

- **ARN:** `arn:aws:acm:us-east-1:937826731833:certificate/b9685497-6e5f-4965-ab54-7f1ea1aee8ec`
- **Domains:** `chronas.org`, `*.chronas.org` (wildcard)
- **Expires:** 2027-02-26 (ACM-managed, auto-renewed; checked 2026-10-13)
- **Used by** two CloudFront distributions: production `E2ZHTJ5XV3DHIV` and the API's `E1KTIK2H0W8J2Q` (the legacy distribution `E3V9JG5DMH4162` was deleted 2026-12-07)

### CI/CD (GitHub Actions)

Both workflows use Node 24. `ci.yml` runs no E2E tests; `deploy-prod.yml` runs the post-deploy check against `https://chronas.org` after each deploy.

`.github/workflows/font-check.yml` (pull requests to `main` that change `scripts/fonts/` or `src/assets/fonts/`) rebuilds the story's year digits with `scripts/fonts/build-story-digits.py --check` and fails if the committed `fraunces-digits.woff2` differs.

Workflow at `.github/workflows/ci.yml`:
- **Trigger:** Pull requests to `main`
- **Steps:** `npm ci` → `npm run lint` → `npm run typecheck` → `npm test` → `npm run build`
- **Concurrency:** A newer push to the same PR cancels the running check

Workflow at `.github/workflows/deploy-prod.yml`:
- **Trigger:** Push to `main` branch
- **Steps:** `npm ci` → `npm run lint` → `npm test` → `npm run deploy:prod` (which runs the build) → `npx playwright install --with-deps chromium` → `npm run test:deploy` with `DIST_DIR=dist` (the post-deploy check, issue #95) → on failure, the Playwright report, traces and screenshots are uploaded as the artifact `post-deploy-check-<run>-<attempt>`
- **A red post-deploy check means the deploy is live but broken** (no automatic rollback): fix forward or revert the commit on `main`
- **Concurrency:** Group `deploy-prod` with `cancel-in-progress: true` — a newer push cancels a deploy that is still running
- **AWS credentials:** no stored keys. The job asks GitHub for an OIDC token (`id-token: write`) and `aws-actions/configure-aws-credentials` exchanges it for the role `chronas-github-frontend-deploy` (1 hour), written to the `chronas-prod` profile that `deploy.ts` uses. The role trusts only this repository's `main` branch and may only write the bucket (not `api/*`) and invalidate `E2ZHTJ5XV3DHIV`; a deploy that needs another AWS call needs it added in `infra/github-oidc/github-oidc-config.mjs` and applied first. See [infra/README.md](infra/README.md#github-actions-roles-github-oidc).

### Env files

- `.env.development` — `npm run dev` and the Playwright web server (not committed, create manually)
- `.env.production` — committed even though `.gitignore` lists it; loaded by every `npm run build`, so by all deploy targets
- `.env.staging` — also committed, but not loaded by any script; its `api-staging.chronas.org` host has no DNS record
- `.env.dev-deploy` — gitignored and not loaded by any script

### Cache strategy

- `index.html`: `max-age=0, must-revalidate` (always fresh)
- Basemap styles (`styles/*.json`): `max-age=3600`, because they keep their path when they change
- Everything else in `dist/`: `max-age=31536000, immutable`. That includes the un-hashed files
  copied from `public/` (`fonts/`, `images/`), not just fingerprinted `assets/*`, so browsers
  can keep an edited un-hashed file for up to a year. Rename it rather than editing it in place.
- Web fonts: the story's year digits use a self-hosted Fraunces subset
  (`src/assets/fonts/fraunces-digits.woff2`, licence next to it), imported by
  `src/styles/storyDigits.css`, so it lands fingerprinted in `assets/`. `deploy.ts` uploads
  `*.woff2` with `font/woff2` (the post-deploy check requires it), and `vite.config.ts` never
  inlines fonts as `data:` URLs (`assetsInlineLimit`), because the CSP's `font-src` has no `data:`;
  the post-deploy check reads the built CSS for it (`fontFaceProblems`). The file is built by
  `scripts/fonts/build-story-digits.py` (pinned tools, tabular digits, byte-for-byte reproducible;
  `--check` compares), never edited by hand; `storyDigits.test.ts` checks its SHA-256 and tables.
- CloudFront `/*` invalidation runs on every deploy (it clears the edge cache, not browser caches)

### Production URLs

- **App:** `https://chronas.org` (served via CloudFront distribution `E2ZHTJ5XV3DHIV`)
- **API:** `https://d24mkpax7rmotx.cloudfront.net/v1` (the API's CloudFront distribution `E1KTIK2H0W8J2Q`, set in `.env.production`). `https://api.chronas.org/v1` is an alias of the same distribution, for third parties and scripts.

## Completion Checklist

**Before reporting any task as finished, always run the following steps:**

1. `npm run lint` — ensure no lint errors
2. `npm run typecheck` — ensure no type errors
3. `npm test` — ensure the unit tests pass
4. `npm run build` — ensure the build succeeds (steps 1–4 are what `ci.yml` runs on pull requests)
5. `npm run test:e2e -- tests/e2e/comprehensive-ui.spec.ts` — run the comprehensive Playwright E2E test suite
6. **MCP browser verification** — use the Playwright MCP server to walk through `tests/BROWSER_SANITY_CHECK.md` against the running app (`http://localhost:5173`), validating all sections relevant to the change

If Playwright browsers are not installed, run `npx playwright install chromium` first.

### Visual Verification

Use Playwright headless browser to take screenshots after any frontend change:

```bash
# Screenshot local dev (wait for map/content to load)
npx playwright screenshot --browser chromium --wait-for-timeout 5000 "http://localhost:5173" /tmp/screenshot.png --viewport-size "1400,900"

# Screenshot production for comparison
npx playwright screenshot --browser chromium --wait-for-timeout 5000 "https://chronas.org" /tmp/prod-screenshot.png --viewport-size "1400,900"
```
