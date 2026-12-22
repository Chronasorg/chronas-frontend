# Browser Sanity Check — Playwright MCP

Use the Playwright MCP server to manually validate all major UI areas after every frontend change.
This checklist replaces the flaky automated E2E tests that were removed due to WebGL event-loop timing issues.

**How to run:** Use the Playwright MCP tools (`browser_navigate`, `browser_click`, `browser_snapshot`, `browser_take_screenshot`) against `http://localhost:5173` (dev) or `https://chronas.org` (prod).

---

## 1. App Shell & Map Loading

- [ ] Navigate to the app — app shell (`data-testid="app-shell"`) renders
- [ ] Map container is visible (`data-testid="map-container"`, with a `.maplibregl-canvas` inside it)
- [ ] Sidebar navigation items are rendered and interactive
- [ ] Take a screenshot to confirm visual layout

## 2. Navigation Sidebar

- [ ] Layers, Search, Settings, Play, Support, and Help nav items are visible and enabled
- [ ] Stories opens the story list. Random, Collections and Logout are absent.
- [ ] Clicking Support (hand + heart icon) opens the "Support Chronas" page: "Head over to Patreon and pledge an amount of your choice! Whatever Chronas is worth to you!", Patreon link + "Become a patron" button (new tab), no benefits list / activation code
- [ ] Support page: GitHub link; "Contact Us" opens the Info dialog on the Contact tab; Esc / overlay / × close it
- [ ] Clicking Layers opens the left drawer with layers content
- [ ] Clicking Settings opens the left drawer with settings content
- [ ] Clicking Help opens the Information dialog (Welcome / How To / Contact tabs)
- [ ] Clicking Layers twice closes the drawer
- [ ] Switching from Layers to Settings replaces drawer content
- [ ] Logo link points to `#/info`

## 3. Layers Panel — Area Dimensions

- [ ] Open Layers drawer
- [ ] All 5 area dimension radios are visible: ruler, culture, religion, religionGeneral, population
- [ ] Clicking each area radio selects it (checked state)
- [ ] Label radios are visible for ruler, culture, religion, religionGeneral (not population)
- [ ] Lock toggle is visible and initially locked (`aria-pressed="true"`)
- [ ] Toggling lock switches between locked/unlocked
- [ ] When locked, selecting an area radio also selects the matching label radio

## 4. Layers Panel — Marker Filters

- [ ] All 16 marker type checkboxes are visible and checked by default
- [ ] "Uncheck All" button unchecks all markers and changes to "Check All"
- [ ] "Check All" re-checks all markers
- [ ] Individual marker checkbox can be toggled on/off
- [ ] Marker limit slider is visible with a value between 0 and 10,000
- [ ] Cluster markers switch toggles between on/off

## 5. Layers Panel — Epic Filters

- [ ] All 6 epic type checkboxes are visible: war, empire, religion, culture, person, other
- [ ] All epic checkboxes are unchecked by default
- [ ] "Check All" checks every epic type and the button changes to "Uncheck All", which unchecks them again
- [ ] Individual epic checkbox can be toggled

## 6. Layers Panel — Advanced Section

- [ ] Advanced section expands on click
- [ ] Basemap select is visible with 4 options: topographic, satellite, light, none
- [ ] Changing basemap updates the select value
- [ ] Show provinces toggle is visible

## 7. Layers Panel — Section Collapse/Expand

- [ ] Area section can be collapsed and expanded
- [ ] Markers section can be collapsed and expanded
- [ ] Epics section can be collapsed and expanded
- [ ] GENERAL section can be collapsed and expanded
- [ ] Collapse button closes the entire layers panel

## 8. Settings Panel

- [ ] Open Settings drawer
- [ ] Theme buttons are visible: Light, Dark, Luther
- [ ] Light theme is active by default (`aria-pressed="true"`)
- [ ] Clicking Dark applies dark theme (visual change, aria-pressed updates)
- [ ] Clicking Luther applies luther theme
- [ ] Language dropdown is visible and shows the UI language (the browser's language on a first visit, English if the app does not have it)
- [ ] Detail level buttons are visible: Low, Medium, High
- [ ] Clicking Low makes it active (`aria-pressed="true"`) and it stays active after a reload
- [ ] In a window 1280x720 with the banner showing, the drawer scrolls and "Copy link" (the last control) can be clicked; nothing of the settings shows through the timeline. The same with the timeline expanded

## 9. Right Drawer

- [ ] Right drawer is visible with "No content selected" message
- [ ] Close button is present on the right drawer

## 10. Timeline Controls

- [ ] Year display shows 1000 by default
- [ ] Expand timeline button is visible
- [ ] Search epics button is visible
- [ ] Autoplay button is visible
- [ ] After enabling epic types in Layers → Epics (all are off by default), epic items are rendered in the timeline

## 11. Announcement Banner

- [ ] On a fresh plain visit, a single hint appears when the map is ready. Click or tap a province without dismissing the hint. The drawer opens on the first attempt.
- [ ] Dismiss with the keyboard and reload. The banner stays dismissed.
- [ ] On a shared destination the hint is absent. The GitHub link points to `https://github.com/Chronasorg/chronas-frontend/issues`
- [ ] No "Classic version" link (old.chronas.org was removed 2026-12-07)

## 12. Keyboard Accessibility

- [ ] Escape closes the layers drawer
- [ ] Escape closes the settings drawer
- [ ] Sidebar nav items are focusable via Tab

## 13. Translations / i18n

- [ ] Navigate to app with empty site data — the UI is in the browser's language if the app has it (the MCP browser uses the machine's language), otherwise in English; `<html lang>` and the page title match
- [ ] A language picked in Settings is still there after a reload, also when it differs from the browser's
- [ ] With an Arabic browser language and empty site data the UI is English (Arabic has no right-to-left layout yet); Arabic picked in Settings stays after a reload
- [ ] If subdomain locale detection is testable, verify `de.chronas.org` sets German locale
- [ ] Language dropdown in Settings shows available languages
- [ ] Changing language updates UI text (nav labels, drawer headings, etc.)

## 14. Map Interactions (no API key needed — MapLibre + OpenFreeMap)

- [ ] Map renders tiles and colored provinces
- [ ] Hovering a province shows tooltip
- [ ] Clicking a province opens the right drawer with province content
- [ ] Markers are visible on the map at appropriate zoom levels
- [ ] Changing the year via timeline updates province colors and markers
- [ ] Autoplay advances the year and updates the map

## 15. Search (left drawer)

- [ ] Clicking Search opens the left drawer with the search content; the input has focus
- [ ] Typing `rom` lists provinces ("In view · <year>", "Across history") and markers of the current year
- [ ] Clicking a province of the current year flies the map there and outlines its ruler's territory (the entity of the active area colour, as a click on the map does); the right drawer stays closed and the search drawer stays open
- [ ] Clicking an "Across history" province flies the map there and removes the outline
- [ ] Clicking a marker result flies the map to it
- [ ] At year 1000 with historical labels, Rome and Paris appear as cities. Selecting one keeps the year. Typing makes no API requests.
- [ ] Search for Mongol Empire in German and English. The localized link shows 1263 and opens Altai only when activated.
- [ ] A query without matches shows "No matches found."; the × button clears the input
- [ ] Escape, the chevron, or clicking Search again closes the drawer; switching to Layers or Settings replaces the content

## 16. Phone layout (390×844)

- [ ] On a physical iPhone, check Safari and an in-app browser at years 1000, 1805 and 1263. Rotate and background/resume. A tap on a printed year selects it exactly once. Dragging, pinching, cancelling or tapping an epic must not trigger an extra axis selection.
- [ ] With slow metadata, the compact progress message stays visible until provinces render. It passes taps and pans through. With WebGL 2 unavailable the map offers Retry and keeps the URL.

- [ ] The rail shows only enabled items (Layers, Search, Settings, Support, Play, Help), each a 44px tap target
- [ ] The tab in the top-left corner collapses the rail; the map and the timeline then use the full width
- [ ] Layers, Search and Settings open beside the rail and overlay the map (the map keeps its size); the timeline is hidden while a drawer is open
- [ ] With a drawer open, a tap in the bottom 110px reaches the drawer (a search result there is selected) and the year does not change
- [ ] Selecting a search result closes the search drawer and shows the map at the result
- [ ] Tapping a province opens the right drawer as a bottom sheet at about half height; the grab bar expands and shrinks it, a swipe down closes it
- [ ] With the bottom sheet open, tapping Layers, Search or Settings closes the sheet and shows the menu drawer alone
- [ ] The timeline buttons are a row of 44px targets above the timeline, with the map credits above them
- [ ] The banner shows the short text and stays dismissed after a reload

## 17. Legacy links

- [ ] `/?year=1789&type=area&value=France#/article` shows the map in 1789 with the right drawer open on "France", not a placeholder page; the URL becomes `/#/?year=1789&type=area&value=France…`
- [ ] `/?year=1789&fill=religion&locale=de&position=48.5,2.3,4.5#/` with empty site data: the map is centred on Paris at zoom 4.5 with religion colours and a German UI; the URL has `pos` and `color` and no `position`, `fill` or `locale`
- [ ] `/#/discover` and `/#/configuration` show the map
- [ ] `/?utm_source=test&year=1789&type=area&value=France#/article`: after the map has loaded and after closing the drawer, the URL still starts with `/?utm_source=test#/?`

## 18. Empire story (issues #17, #116)

Desktop (1400×900), `/#/?year=1025&type=area&value=Thrace`:

- [ ] The right drawer shows "Thrace", the Ruler/Culture/Religion/Faith tabs, then the story header: flag, "Byzantine Empire", its years, the provinces chart and the line "1025 · <n> provinces"; the Story tab is selected
- [ ] The chart takes the keyboard focus; the arrow keys move the year by 5 (Shift: 50), the timeline and the URL follow
- [ ] "At this time" lists events and people of the year; "Show N more" and "Show fewer" change the list
- [ ] "Pictures of this time" shows a strip; a picture opens a picture view, Escape closes it and the focus is back on the picture; "All N" opens the gallery, a kind chip filters it, Back or Escape closes it
- [ ] The timeline's "1500" button moves the year: the header says "After its fall" and the line "Byzantine Empire: its story ends in 1454."; "1000" brings the sections back
- [ ] The Article tab shows the Wikipedia article of the Byzantine Empire; the header stays above it
- [ ] "Play its history" (end of the year line) turns into "Pause"; the map fits the empire's provinces once, then the year, the chart's knob, the province fills, "At this time" and the timeline move on in steps (about 30 s from 395 to 1454, from 1025 less); it stops on 1454 and shows "Play its history" again. Pause stops it where it is; a year from the timeline, a chart key, a closed drawer or another province stops it as well. The timeline's own autoplay settings are unchanged afterwards
- [ ] With the MCP browser's clipboard permissions granted (`browser_run_code_unsafe`: `await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])`), the link icon at the end of the name line ("Copy the link to the story of Byzantine Empire") shows "Link to this story copied" below it for about 2 s; `navigator.clipboard.readText()` gives the page's address with `year=1025&type=area&value=Thrace`, and opening it in a new tab shows the same story. Without the permission it shows nothing and the console has the warning `Clipboard write failed:`; nothing else breaks
- [ ] A ruler without linked records opens on the Article tab, below its header; its Story tab says "Nothing is linked to <name> yet." A ruler of production may get records from a later import, so empty its records in the MCP browser first (`browser_run_code_unsafe`): `await page.route(u => u.pathname.endsWith('/v1/metadata/links/getLinked') && u.searchParams.get('source') === '1:ae|ruler|KRU', r => r.fulfill({ json: { map: [], media: [] } }))`, then open `/#/?year=1025&type=area&value=Kiev` (the Kievan Rus' in 1025). `tests/e2e/empire-story.spec.ts` ("Empire story without linked data") does the same

Phone (375×667), the same link:

- [ ] The bottom sheet opens half high with the title, the tabs and the compact header with the chart; the timeline is hidden
- [ ] A sideways drag on the chart moves the year without moving the sheet; the grab bar expands the sheet, and the story scrolls inside it
- [ ] The gallery and the picture view fill the sheet; Escape closes the picture view first, then the gallery, not the sheet
- [ ] The share icon and "Play its history" are 44px targets in the compact header, which still fits the half-open sheet; Share shows "Link to this story copied"; Play runs the years with the map above the sheet, and the sheet stays half open

---

## When to run this checklist

Run this **before reporting any frontend task as complete** (per CLAUDE.md completion checklist).
At minimum, validate sections 1-2 and any sections directly affected by the change.
For large changes, validate all sections.
