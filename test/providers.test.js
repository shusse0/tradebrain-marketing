'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { validate, renderPage, createSource, longDate } = require('../lib/providers');

const PAYLOAD = {
  last_updated: '2026-12-21',
  providers: [
    { public_name: 'Provider A', public_purpose: 'Hosting', data_shared: 'Account data', privacy_url: 'https://a.example/privacy' },
    { public_name: 'B & <C>', public_purpose: 'Email', data_shared: 'Email addresses', privacy_url: '' },
  ],
};
const TEMPLATE = fs.readFileSync(path.join(__dirname, '..', 'privacy.html'), 'utf8');

function tmpFile() {
  return path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'prov-')), 'cache.json');
}
function okFetch(body) {
  return async () => ({ ok: true, status: 200, json: async () => body });
}
const failFetch = async () => ({ ok: false, status: 404, json: async () => ({}) });

test('the page template has no hard-coded provider rows or date', () => {
  assert.ok(TEMPLATE.includes('<!-- privacy-providers -->'));
  assert.ok(TEMPLATE.includes('<!-- privacy-last-updated -->'));
  assert.ok(!/Last Updated: [A-Z]/.test(TEMPLATE));
});

test('rendering fills rows and the Last Updated date from the payload', () => {
  const page = renderPage(TEMPLATE, validate(PAYLOAD));
  assert.ok(page.includes('Last Updated: December 21, 2026'));
  assert.ok(page.includes('<a href="https://a.example/privacy" target="_blank" rel="noopener noreferrer">Provider A</a>'));
  assert.ok(page.includes('<td>B &amp; &lt;C&gt;</td>'));
  assert.ok(!page.includes('<!-- privacy-providers -->'));
});

test('an empty or malformed list is rejected', () => {
  assert.throws(() => validate({ last_updated: '2026-12-21', providers: [] }));
  assert.throws(() => validate({ providers: PAYLOAD.providers }));
  assert.throws(() => validate({ last_updated: '2026-12-21', providers: [{ public_purpose: 'x' }] }));
});

test('longDate', () => {
  assert.strictEqual(longDate('2026-01-07'), 'January 7, 2026');
});

test('with no good copy ever fetched, the source has nothing (never an empty list)', async () => {
  const src = createSource({ url: 'x', fetch: failFetch, cacheFile: tmpFile(), log: () => {} });
  assert.strictEqual(await src.get(), null);
  assert.strictEqual(src.ready(), false);
});

test('a failed refresh keeps serving the last good copy', async () => {
  let fetchImpl = okFetch(PAYLOAD);
  const src = createSource({ url: 'x', ttlMs: 1, fetch: (...a) => fetchImpl(...a), cacheFile: tmpFile(), log: () => {} });
  assert.strictEqual((await src.get()).providers.length, 2);
  fetchImpl = okFetch({ last_updated: '2026-12-22', providers: [] });
  await new Promise((r) => setTimeout(r, 5));
  await src.refresh();
  assert.strictEqual((await src.get()).last_updated, '2026-12-21');
  fetchImpl = failFetch;
  await src.refresh();
  assert.strictEqual((await src.get()).providers.length, 2);
});

test('the last good copy survives a restart through the cache file', async () => {
  const file = tmpFile();
  await createSource({ url: 'x', fetch: okFetch(PAYLOAD), cacheFile: file, log: () => {} }).get();
  const restarted = createSource({ url: 'x', fetch: failFetch, cacheFile: file, log: () => {} });
  assert.ok(restarted.ready());
  assert.strictEqual((await restarted.get()).last_updated, '2026-12-21');
});
