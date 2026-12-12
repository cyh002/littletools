import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import hooks from '../workers/live-webhook/index.js';
import paste from '../workers/paste/index.js';

const assets = { fetch: async req => new Response(new URL(req.url).pathname, { headers: { 'X-Frame-Options': 'DENY' } }) };
test('hooks: /embed/ is framable only by LittleTools; other pages stay unframable', async () => {
  const env = { PUBLIC_HOST: 'hooks.chriscyanya.com', ASSETS: assets };
  const framed = await hooks.fetch(new Request('https://hooks.chriscyanya.com/embed/'), env);
  assert.equal(await framed.text(), '/');
  assert.equal(framed.headers.get('X-Frame-Options'), null);
  assert.match(framed.headers.get('Content-Security-Policy'), /frame-ancestors https:\/\/tools\.chriscyanya\.com;/);
  for (const path of ['/', '/app.js', '/config']) {
    const r = await hooks.fetch(new Request('https://hooks.chriscyanya.com' + path), env);
    assert.equal(r.headers.get('X-Frame-Options'), 'DENY', path);
    assert.match(r.headers.get('Content-Security-Policy'), /frame-ancestors 'none'/, path);
  }
});
test('hooks fails closed when dashboard variables are missing', async () => {
  const env = { PUBLIC_HOST: 'hooks.chriscyanya.com', ASSETS: assets };
  assert.deepEqual(await (await hooks.fetch(new Request('https://hooks.chriscyanya.com/config'), env)).json(), { enabled: false, siteKey: null });
  const toml = readFileSync(new URL('../workers/live-webhook/wrangler.toml', import.meta.url), 'utf8');
  assert.match(toml, /keep_vars = true/);
  assert.doesNotMatch(toml, /PUBLIC_ENABLED|TURNSTILE_SITE_KEY/, 'deploys must not overwrite dashboard switches');
});
test('every service reports its deployed commit', async () => {
  const h = await hooks.fetch(new Request('https://hooks.chriscyanya.com/version'), { PUBLIC_HOST: 'hooks.chriscyanya.com', BUILD_SHA: 'abc123' });
  assert.deepEqual(await h.json(), { service: 'hooks', sha: 'abc123' });
  const p = await paste.fetch(new Request('https://paste.chriscyanya.com/version'), { PUBLIC_HOST: 'paste.chriscyanya.com' });
  assert.deepEqual(await p.json(), { service: 'paste', sha: 'unknown' });
});
test('LittleTools CSP frames exactly the five embed routes', () => {
  const h = readFileSync(new URL('../public/_headers', import.meta.url), 'utf8');
  assert.match(h, /frame-src https:\/\/python\.chriscyanya\.com\/embed\/ https:\/\/paste\.chriscyanya\.com\/embed\/ https:\/\/hooks\.chriscyanya\.com\/embed\/ https:\/\/mock\.chriscyanya\.com\/embed\/ https:\/\/mcp\.chriscyanya\.com\/embed\/;/);
  assert.match(h, /frame-ancestors 'none'/);
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  for (const src of ['https://python.chriscyanya.com/embed/', 'https://mock.chriscyanya.com/embed/', 'https://hooks.chriscyanya.com/embed/', 'https://paste.chriscyanya.com/embed/', 'https://mcp.chriscyanya.com/embed/']) assert.ok(html.includes('data-src="' + src + '"'), src);
  assert.doesNotMatch(html, /Worker URL|admin token|data-connection/i);
});
