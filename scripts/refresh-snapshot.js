'use strict';
/**
 * Refreshes data/providers.snapshot.json (the privacy page's fallback provider list) from TradeBrain's
 * live public provider list. Run it when TradeBrain's list changes, then commit the file:
 *   npm run refresh-snapshot
 * Fails without writing anything when the fetch fails or the list is empty or malformed.
 */
const fs = require('fs');
const { validate, DEFAULT_URL, SNAPSHOT_FILE } = require('../lib/providers');

(async () => {
  const url = process.env.PROVIDERS_URL || DEFAULT_URL;
  const res = await fetch(url, { headers: { accept: 'application/json' } });
  if (!res.ok) throw new Error(`HTTP ${res.status} from ${url}`);
  const data = validate(await res.json());
  fs.writeFileSync(SNAPSHOT_FILE, JSON.stringify(data, null, 2) + '\n');
  console.log(`${SNAPSHOT_FILE}: ${data.providers.length} providers, last_updated ${data.last_updated}`);
})().catch((e) => { console.error(`snapshot not refreshed: ${e.message}`); process.exit(1); });
