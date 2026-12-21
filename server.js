'use strict';
/**
 * Serves the marketing site. Every path is served as static files by serve-handler with serve.json
 * (the same rules `npx serve` used), except the privacy page: its service provider list and its
 * Last Updated date are filled from TradeBrain's public provider list (see lib/providers.js).
 *
 * /healthz answers 200 only once a good provider list is held. Railway (railway.json) waits for it
 * before switching traffic to a new deploy, so a deploy that cannot get the list never goes live
 * and the previous deploy keeps serving.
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
const RETRY_MS = 15000;

const source = createSource();

function unavailable(res) {
  res.writeHead(503, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Retry-After': '60' });
  res.end('<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><title>Privacy Policy | TradeBrain</title></head>'
    + '<body><p>The Privacy Policy is briefly unavailable. Please try again in a minute.</p></body></html>');
}

async function privacy(req, res) {
  const data = await source.get();
  if (!data) return unavailable(res); // no good copy has ever been fetched: never show an empty list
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
    const ok = source.ready();
    res.writeHead(ok ? 200 : 503, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' });
    return res.end(ok ? 'ok' : 'waiting for the privacy provider list');
  }
  if (PRIVACY_PAGE_METHODS.has(req.method) && PRIVACY_PATHS.has(pathname)) {
    return privacy(req, res).catch((e) => {
      console.error(`privacy page failed: ${e.message}`);
      if (!res.headersSent) unavailable(res);
    });
  }
  return handler(req, res, serveConfig);
});

// Fetch at start, and keep trying until a good copy is held; after that, requests refresh it on expiry.
function warm() {
  source.refresh().then(() => { if (!source.ready()) setTimeout(warm, RETRY_MS).unref(); });
}
warm();

const port = Number(process.env.PORT || 3000);
server.listen(port, () => console.log(`marketing site on :${port}; privacy providers from ${source.url}`));
