# tradebrain-marketing
## Privacy page service providers

The privacy page's service provider list and its "Last Updated" date come from TradeBrain's public provider list at
`https://app.trade-brain.com/privacy/providers.json` (override with `PROVIDERS_URL`). `server.js` serves the site with
the `serve.json` rules and fills `privacy.html` at request time, with a 10-minute cache (`PROVIDERS_TTL_SECONDS`).
When a fetch fails, the last good copy keeps being served; an empty or malformed list is never shown.
`/healthz` answers 200 only once a good list is held, and Railway waits for it (`railway.json`) before a new deploy
takes traffic, so a deploy that cannot get the list never replaces the running one.

Tests: `npm test`.
