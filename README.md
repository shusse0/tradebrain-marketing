# tradebrain-marketing
## Privacy page service providers

The privacy page's service provider list and its "Last Updated" date come from TradeBrain's public provider list at
`https://app.trade-brain.com/privacy/providers.json` (override with `PROVIDERS_URL`). `server.js` serves the site with
the `serve.json` rules and fills `privacy.html` at request time, with a 10-minute cache (`PROVIDERS_TTL_SECONDS`).
When a fetch fails, the last good copy keeps being served; with neither a live nor a saved copy, the committed snapshot
`data/providers.snapshot.json` is served, so `/privacy` always answers 200 with a list. An empty or malformed list is
never shown. `/healthz` always answers 200 and names the copy in use (`ok live`, `ok saved` or `ok fallback`), so a
deploy never depends on TradeBrain being up.

When TradeBrain's provider list changes, refresh the snapshot from the live URL and commit it:
`npm run refresh-snapshot` (it writes nothing if the fetch fails or the list is empty).

Tests: `npm test`.
