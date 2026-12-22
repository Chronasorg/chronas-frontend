# Chronas UX TODO

Review of 22 December 2026 against [frontend c37b7c9](https://github.com/Chronasorg/chronas-frontend/commit/c37b7c9c1659d61cadb77079a9f310269af6098e). This list covers the frontend and API. The issues track implementation and verification. The remaining work from closed [#83](https://github.com/Chronasorg/chronas-frontend/issues/83) is split across #138 (touch), #139 (first visit) and #140 (discovery and startup).

**Start with one task.** Ask a first-time visitor using the German interface to find Constantinople, select 1100 and explain who ruled the area. Watch where the visitor hesitates, which year the map actually shows and whether the destination is identifiable. Repeat on a phone and with a mouse, then reopen the shared view in a fresh tab.

## Proposed order

Rank reflects expected reach, severity and effort. S, M and L are relative effort estimates. Treat the four iterations as a proposed sequence. Run reliability checks in parallel and escalate reproducible failures that prevent map use.

### 1. Make the first interaction reliable

- [ ] **1 · Very high · S–M · [#138](https://github.com/Chronasorg/chronas-frontend/issues/138)** Verify the touch fix from [PR #137](https://github.com/Chronasorg/chronas-frontend/pull/137) in Safari and an embedded browser on physical iPhones. Track the desktop issue separately within the follow-up. At 1280 × 720, clicking the printed 1100 selected 1107 and 0500 selected 507. Snap clicks on the digits to the exact year. Keep continuous selection between labels, drag, pinch, cancellation and keyboard input working.
- [ ] **2 · Very high · S · [#139](https://github.com/Chronasorg/chronas-frontend/issues/139)** After the iOS comparison, test a single dismissible hint in the existing banner on plain first visits. Keep Stories accessible, skip shared views and never intercept the first tap. Remove the scroll hint on touch, disabled desktop actions and obsolete public editing instructions. Distinguish place search from timeline search.

### 2. Make the map understandable and places findable

- [ ] **3 · Very high · S–M · [#134](https://github.com/Chronasorg/chronas-frontend/issues/134)** Show the current colour dimension on the map. Let one action open the existing choices. Preserve independent label settings. Fix clipping of “Beschriftung” at 320 and 1280 px. Check whether visitors can explain the colours and change to culture without help.
- [ ] **4 · Very high · M · [#136](https://github.com/Chronasorg/chronas-frontend/issues/136) and [API #264](https://github.com/Chronasorg/chronas-api/issues/264)** Resolve the city/polity overlap with source review and stable IDs. Support reviewed names across languages. At year 1000 the German query “Konstantinopel” failed, “Constantinople” matched and the map labelled the destination “Eastern Roman Empire”. Keep the period name visible, highlight the chosen place, offer details and give a next step when a query returns nothing. Retest after [PR #135](https://github.com/Chronasorg/chronas-frontend/pull/135).

### 3. Make geography legible in class

- [ ] **5 · High · M · [#113](https://github.com/Chronasorg/chronas-frontend/issues/113)** Compare the political default with clearer rivers and relief, then a classroom variant with fewer markers and larger labels. Use [Central Europe in 400](https://chronas.org/#/?year=400&pos=49,9,5) at projector scale. Ask readers to trace the Rhine and Danube and distinguish rivers from borders. Label modern reference geography explicitly. Treat historical reconstruction as separate research.

### 4. Share and explain a discovery

- [ ] **6 · High · S–M · [#127](https://github.com/Chronasorg/chronas-frontend/issues/127)** Offer “Share this view” next to the selected place. Verify that year, location, zoom, layer, entity and story survive a round trip both in a fresh tab and in an already open map. Test native cancellation and clipboard refusal. Avoid timed prompts until the button has been evaluated.
- [ ] **7 · High · S–M · [#119](https://github.com/Chronasorg/chronas-frontend/issues/119)** Label the story chart “Provinces over time”, explain dates and the final data year, and keep the map and play action visible. Check [Byzantium in 1025](https://chronas.org/s/de/BYZ-1025-v2.html) at 320 × 568 and 390 × 700. Use a consistent year format and keep the count readable.

### Reliability and remaining work

- [ ] **8 · Parallel · High · M · [#132](https://github.com/Chronasorg/chronas-frontend/issues/132)** Simulate WebGL loss after startup. Show recovery until the first rendered frame, offer a manual retry if needed and preserve the selected view.
- [ ] **9 · Medium · S · [#133](https://github.com/Chronasorg/chronas-frontend/issues/133)** Compare concurrent metadata loading with the current sequential path. Measure time to a usable map in English, German and Chinese. Check failed and stale translations and request counts.
- [ ] **10 · Medium · M–L · [#116](https://github.com/Chronasorg/chronas-frontend/issues/116)** Audit frequently opened rulers that fall back to articles. Verify existing battle controls and coverage before adding more layers.
- [ ] **11 · Medium · M · [#140](https://github.com/Chronasorg/chronas-frontend/issues/140)** Check site previews and indexing, evaluate Indonesian and Persian support with native review, and measure startup before splitting components.
- [ ] **12 · Medium · L · [#15](https://github.com/Chronasorg/chronas-frontend/issues/15)** Test demand for a small year-based collection. The compass opens Stories now. Keep that route available.
- [ ] **13 · Uncertain · M · [#12](https://github.com/Chronasorg/chronas-frontend/issues/12)** Reproduce the Firefox memory report on current MapLibre with repeated year changes and playback. Compare memory after idle and collect a fresh reporter confirmation.
- [ ] **14 · Low direct impact · M · [#50](https://github.com/Chronasorg/chronas-frontend/issues/50)** Verify distinct marker screenshots, style cache behaviour and deployment coverage before changing the basemap.
- [ ] **15 · Mostly delivered · [#17](https://github.com/Chronasorg/chronas-frontend/issues/17)** Reconcile the original media request with shipped ruler stories and record any remaining gaps in #116 and #119.

## Evidence and decision criteria

GA4, 14–20 December 2026. Of 4,398 total users, 1,808 changed year, 1,450 selected an area or marker, 246 changed a layer, 91 searched, 65 played a story and 10 distinct users copied a link across Settings (`share_copy`, 2 users) and stories (`story_share_copy`, 8 users). These groups of actions overlap. Clipboard counts omit native sharing. The figures predate the search and touch releases on 22 December.

| Question | Baseline | Check |
|---|---|---|
| Do new visitors interact with the map? | 16–21 Dec. At least one selection or year change in 927/1,670 new desktop and 703/1,134 new mobile sessions, 58.1% combined. | Aim for +5 percentage points against a stable post-fix baseline. Compare devices and acquisition channels separately. Keep story starts and shared views under review. |
| Did the touch fix help? | Mobile iOS Safari, 16–21 Dec. Selection in 139/450 sessions, year change in 167/450. | Compare 23–28 Dec after processing. Separate embedded browsers and Android. Account for Christmas traffic and the search release. Keep onboarding unchanged during this window. |
| Do searches lead to a usable destination? | 151/311 counted searches returned zero results on 16–20 Dec, before PR #135. | Establish a fresh baseline on 23–28 Dec after PR #135. Extend the window if necessary to compare at least 500 counted queries in each comparable period. Aim for a 25% relative reduction against the new baseline. Check selections separately because story links count as results. |
| Do visitors understand the colours? | 246 users changed a layer during 14–20 Dec. | Observe whether readers can name the active dimension and change it. Compare layer changes and selections together. |

Use existing aggregate events and task observations. Panning, zooming and unsuccessful clicks are outside the first metric. New sessions approximate first visits. The targets are hypotheses. No search text, additional telemetry or paid service is needed for this review.

Live checks used a desktop browser at 1280 × 720 and narrow viewports at 390 × 700 and 320 × 568. Physical iPhone verification and the post-release measurement window remain open.
