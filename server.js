'use strict';
/**
 * Serves the marketing site. Every path is served as static files by serve-handler with serve.json
 * (the same rules `npx serve` used), except the privacy page: its service provider list and its
 * Last Updated date are filled from TradeBrain's public provider list (see lib/providers.js).
 *
 * /privacy always answers 200 with a list: live, last good copy, or the committed snapshot.
 * /healthz answers 200 in every case and names the copy in use ("ok live", "ok saved", "ok fallback"),
 * so a deploy never depends on TradeBrain being up.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const handler = require('serve-handler');
const { createSource, renderPage } = require('./lib/providers');

const ROOT = __dirname;
const serveConfig = { ...JSON.parse(fs.readFileSync(path.join(ROOT, 'serve.json'), 'utf8')), public: ROOT };
const template = fs.readFileSync(path.join(ROOT, 'privacy.html'), 'utf8');
const PRIVACY_PATHS = new Set(['/privacy', '/privacy.html']);
const PRIVACY_PAGE_METHODS = new Set(['GET', 'HEAD']);
const RETRY_MS = 60000;

const source = createSource();

function unavailable(res) {
  res.writeHead(503, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Retry-After': '60' });
  res.end('<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><title>Privacy Policy | TradeBrain</title></head>'
    + '<body><p>The Privacy Policy is briefly unavailable. Please try again in a minute.</p></body></html>');
}

async function privacy(req, res) {
  const data = await source.get();
  const body = renderPage(template, data);
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=300' });
  res.end(req.method === 'HEAD' ? undefined : body);
}

const server = http.createServer((req, res) => {
  let pathname;
  try {
    pathname = decodeURIComponent((req.url || '/').split('?')[0]).replace(/\/+$/, '') || '/';
  } catch (_) {
    res.writeHead(400, { 'Content-Type': 'text/plain' });
    return res.end('Bad request');
  }
  if (pathname === '/healthz') {
    res.writeHead(200, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' });
    return res.end(`ok ${source.origin()}`);
  }
  if (PRIVACY_PAGE_METHODS.has(req.method) && PRIVACY_PATHS.has(pathname)) {
    return privacy(req, res).catch((e) => {
      console.error(`privacy page failed: ${e.message}`);
      if (!res.headersSent) unavailable(res);
    });
  }
  return handler(req, res, serveConfig);
});

// Fetch at start, and keep trying until a live copy is held; after that, requests refresh it on expiry.
function warm() {
  source.refresh().then(() => { if (source.origin() !== 'live') setTimeout(warm, RETRY_MS).unref(); });
}
warm();

const port = Number(process.env.PORT || 3000);
server.listen(port, () => console.log(`marketing site on :${port}; privacy providers from ${source.url}`));
