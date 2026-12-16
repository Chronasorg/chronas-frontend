# Mockups

Design mockups that run on the live map. They are not part of the app: nothing
here is imported by `src/`, built by `npm run build` or deployed.

## Empire story (issue #17)

| File                     | What it is                                                                    |
| ------------------------ | ----------------------------------------------------------------------------- |
| `empire-story.html`      | The lean version that was decided on (2026-12-16)                             |
| `empire-story-v1.html`   | The first, fuller version, kept for comparison                                |
| `empire-story-data.js`   | Real data for the Byzantine Empire from `api.chronas.org`, fetched 2026-12-16 |
| `vite.mockup.config.mjs` | Dev server for the mockups on port 5174                                       |

Run it:

```bash
npx vite --config docs/mockups/vite.mockup.config.mjs
```

Then open `http://localhost:5174/docs/mockups/empire-story.html`.

The mockup page shows the app in an iframe and lays the new panel over it. It
sets the year through the app's address and reads the map through
`window.__chronasMap`, which only the dev build has.

`http://localhost:5174` is not one of the origins the API accepts browser
requests from (for development that is `http://localhost:5173`). The mockup
server therefore sends the app's API calls through a `/v1` proxy, so it does
not need port 5173.

The decisions made with this mockup are in the plan comment of
[issue #17](https://github.com/Chronasorg/chronas-frontend/issues/17).
