'use strict';
/**
 * The privacy page's service provider list comes from TradeBrain's public provider list
 * (owner decision 2026-12-21). TradeBrain serves it read-only at /privacy/providers.json as
 * {"last_updated": "YYYY-MM-DD", "providers": [{public_name, public_purpose, data_shared, privacy_url}]}.
 *
 * The list is fetched at request time with a short cache. When a fetch fails, the last good copy
 * keeps being served (it is also written to a cache file so a process restart can reuse it).
 * When there is neither a live nor a saved copy, the committed snapshot (data/providers.snapshot.json,
 * refreshed with `npm run refresh-snapshot`) is served, so the page always has a list.
 * A payload with no providers is rejected: the page never shows an empty list.
 */
const fs = require('fs');
const path = require('path');
const os = require('os');

const DEFAULT_URL = 'https://app.trade-brain.com/privacy/providers.json';
const SNAPSHOT_FILE = path.join(__dirname, '..', 'data', 'providers.snapshot.json');
const FIELDS = ['public_name', 'public_purpose', 'data_shared', 'privacy_url'];
const DATE_MARK = '<!-- privacy-last-updated -->';
const ROWS_MARK = '<!-- privacy-providers -->';
const ROW_INDENT = ' '.repeat(20);
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
  'August', 'September', 'October', 'November', 'December'];

function escapeHtml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/** Returns a clean copy of the payload, or throws when it is not a usable provider list. */
function validate(payload) {
  if (!payload || typeof payload !== 'object') throw new Error('payload is not an object');
  const d = payload.last_updated;
  if (typeof d !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(d) || isNaN(Date.parse(d + 'T00:00:00Z'))) {
    throw new Error('last_updated is not a YYYY-MM-DD date');
  }
  const list = payload.providers;
  if (!Array.isArray(list) || list.length === 0) throw new Error('providers list is missing or empty');
  const providers = list.map((p, i) => {
    if (!p || typeof p !== 'object' || typeof p.public_name !== 'string' || !p.public_name.trim()) {
      throw new Error(`provider ${i} has no public_name`);
    }
    const out = {};
    for (const f of FIELDS) out[f] = p[f] == null ? '' : String(p[f]);
    return out;
  });
  return { last_updated: d, providers };
}

function longDate(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return `${MONTHS[m - 1]} ${d}, ${y}`;
}

function safeUrl(u) {
  return /^https?:\/\//i.test(u) ? u : '';
}

function renderRows(providers, nl) {
  return providers.map((p) => {
    const name = escapeHtml(p.public_name);
    const url = safeUrl(p.privacy_url);
    const cell = url ? `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${name}</a>` : name;
    return [
      '<tr>',
      `    <td>${cell}</td>`,
      `    <td>${escapeHtml(p.public_purpose)}</td>`,
      `    <td>${escapeHtml(p.data_shared)}</td>`,
      '</tr>',
    ].map((line, i) => (i === 0 ? line : ROW_INDENT + line)).join(nl);
  }).join(nl + ROW_INDENT);
}

/** The privacy page with the provider rows and the Last Updated date filled in. */
function renderPage(template, data) {
  if (!template.includes(DATE_MARK) || !template.includes(ROWS_MARK)) {
    throw new Error('privacy page is missing the provider or last-updated marker');
  }
  const nl = template.includes('\r\n') ? '\r\n' : '\n';
  return template
    .replace(DATE_MARK, `Last Updated: ${longDate(data.last_updated)}`)
    .replace(ROWS_MARK, renderRows(data.providers, nl));
}

/** The committed snapshot; throws when it is missing, malformed or empty. */
function loadSnapshot(file = SNAPSHOT_FILE) {
  return validate(JSON.parse(fs.readFileSync(file, 'utf8')));
}

/**
 * A cached source of the provider list.
 * get() resolves to the freshest good copy: fresh cache, else a new fetch, else the last good copy,
 * else the committed snapshot. It never resolves to an empty list.
 * origin() says which one is held: 'live', 'saved' (cache file from an earlier run) or 'fallback'.
 */
function createSource(opts = {}) {
  const url = opts.url || process.env.PROVIDERS_URL || DEFAULT_URL;
  const ttlMs = opts.ttlMs || Number(process.env.PROVIDERS_TTL_SECONDS || 600) * 1000;
  const timeoutMs = opts.timeoutMs || 5000;
  const cacheFile = opts.cacheFile || process.env.PROVIDERS_CACHE_FILE
    || path.join(os.tmpdir(), 'tradebrain-privacy-providers.json');
  const fetchImpl = opts.fetch || globalThis.fetch;
  const log = opts.log || ((m) => console.log(m));
  const fallback = loadSnapshot(opts.snapshotFile || SNAPSHOT_FILE); // a broken snapshot fails at start

  let good = null;
  let origin = 'fallback';
  let fetchedAt = 0;
  let inflight = null;

  try {
    good = validate(JSON.parse(fs.readFileSync(cacheFile, 'utf8')));
    origin = 'saved';
    log(`privacy providers: loaded last good copy from ${cacheFile} (${good.providers.length} providers)`);
  } catch (_) { /* no saved copy yet */ }

  async function refresh() {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeoutMs);
    try {
      const res = await fetchImpl(url, { signal: ctl.signal, headers: { accept: 'application/json' } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = validate(await res.json());
      good = data;
      origin = 'live';
      fetchedAt = Date.now();
      try { fs.writeFileSync(cacheFile, JSON.stringify(data)); } catch (e) { log(`privacy providers: cache file not written: ${e.message}`); }
      return data;
    } catch (e) {
      log(`privacy providers: fetch from ${url} failed (${e.message}); ${good ? 'serving the last good copy' : 'serving the committed snapshot'}`);
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  function refreshOnce() {
    if (!inflight) inflight = refresh().finally(() => { inflight = null; });
    return inflight;
  }

  return {
    url,
    async get() {
      if (good && Date.now() - fetchedAt < ttlMs) return good;
      if (good) { refreshOnce(); return good; } // serve the last good copy while refreshing
      await refreshOnce();
      return good || fallback;
    },
    refresh: refreshOnce,
    hasCopy: () => good !== null,
    origin: () => origin,
  };
}

module.exports = { validate, renderPage, createSource, loadSnapshot, longDate, DEFAULT_URL, SNAPSHOT_FILE };
