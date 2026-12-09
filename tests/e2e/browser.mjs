// Real-browser checks against the local replica: frames, Turnstile flow (stubbed widget, real
// server-side check), Mock API, Webhook WebSockets, WebRTC transfer and file download.
// Run: npm run e2e   (needs Chrome and Playwright; uses port 443)
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import https from 'node:https';
import { start, siteverify } from './replica.mjs';

const require = createRequire(import.meta.url);
let playwright;
try { playwright = require('playwright'); } catch { playwright = require('/opt/npm-tools/node_modules/playwright'); }

const TOOLS = 'https://tools.chriscyanya.com/';
// Mimics Turnstile's explicit-render API; the token names the action and the hostname it was rendered on.
const TURNSTILE = `window.turnstile=(()=>{const w=new Map();let n=0;const go=id=>{const o=w.get(id);if(o)setTimeout(()=>o.callback('pass.'+o.action+'.'+location.hostname),30);};
return{render(sel,o){const id='w'+(++n);w.set(id,o);go(id);return id;},reset(id){go(id);},remove(id){w.delete(id);}};})();`;

// Server-to-server request (as a real webhook sender would make), sent straight to the replica.
function serverPost(url, body, headers = {}) {
  const u = new URL(url);
  return new Promise((resolve, reject) => {
    const r = https.request({ host: '127.0.0.1', port: 443, servername: u.hostname, rejectUnauthorized: false, method: 'POST', path: u.pathname + u.search, headers: { Host: u.hostname, 'Content-Length': Buffer.byteLength(body), ...headers } }, res => { res.resume(); res.on('end', () => resolve(res.statusCode)); });
    r.on('error', reject); r.end(body);
  });
}
const results = [];
async function check(name, fn) {
  try { await fn(); results.push(['ok', name]); console.log('ok   ', name); }
  catch (e) { results.push(['FAIL', name, e]); console.log('FAIL ', name, '\n      ', e.message.split('\n')[0]); }
}

const mf = await start({ sha: 'e2e-sha' });
const browser = await playwright.chromium.launch({
  executablePath: process.env.CHROME || '/usr/bin/google-chrome',
  args: ['--host-resolver-rules=MAP *.chriscyanya.com 127.0.0.1', '--ignore-certificate-errors', '--no-proxy-server', '--disable-features=WebRtcHideLocalIpsWithMdns'],
});
async function context() {
  const c = await browser.newContext({ acceptDownloads: true, permissions: ['clipboard-read', 'clipboard-write'] });
  await c.route('https://challenges.cloudflare.com/turnstile/v0/api.js*', r => r.fulfill({ contentType: 'text/javascript', body: TURNSTILE }));
  await c.route('https://static.cloudflareinsights.com/**', r => r.abort());
  return c;
}
const errors = [];
function watch(page, label) {
  page.on('console', m => { if (m.type() === 'error') errors.push(label + ': ' + m.text()); });
  page.on('pageerror', e => errors.push(label + ' pageerror: ' + e.message));
}
const frameOf = (page, host) => page.frameLocator('iframe[data-src^="https://' + host + '/"]');

try {
  const ctx = await context();
  const page = await ctx.newPage();
  watch(page, 'tools');

  await check('LittleTools loads and shows the deployed version', async () => {
    await page.goto(TOOLS);
    const { sha } = JSON.parse(await readFile(new URL('../../public/version.json', import.meta.url), 'utf8'));
    await page.waitForFunction(s => document.getElementById('version').textContent === s, sha.slice(0, 7));
  });

  await check('Mock API: create, try, edit, CORS from another origin, delete', async () => {
    await page.goto(TOOLS + '#mock');
    const f = frameOf(page, 'mock.chriscyanya.com');
    await f.locator('#setup-state', { hasText: 'Ready.' }).waitFor();
    await page.waitForFunction(() => document.querySelector('.frame-status[data-for="mock"]').hidden);
    await f.locator('#create').click();
    await f.locator('#session:not([hidden])').waitFor();
    const base = await f.locator('#base').inputValue();
    assert.match(base, /^https:\/\/mock\.chriscyanya\.com\/m\/[a-f0-9]{32}$/);
    await f.locator('.item', { hasText: '/customers' }).getByRole('button', { name: 'Try' }).click();
    await f.locator('#preview', { hasText: 'HTTP 200' }).waitFor();
    assert.match(await f.locator('#preview').textContent(), /Sample Co/);
    await f.locator('#edit').click();
    await f.locator('.endpoint').first().locator('select').nth(1).selectOption('503');
    await f.locator('.endpoint').first().locator('textarea').fill('{"error":"maintenance"}');
    await f.locator('#save').click();
    await f.locator('#state', { hasText: 'Saved.' }).waitFor();
    // A visitor's own app (here: the LittleTools page, a different origin) can call it.
    const r = await page.evaluate(async u => { const x = await fetch(u + '/customers'); return { s: x.status, b: await x.json() }; }, base);
    assert.deepEqual(r, { s: 503, b: { error: 'maintenance' } });
    const post = await page.evaluate(async u => (await fetch(u + '/orders', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer test' }, body: '{}' })).status, base);
    assert.equal(post, 201);
    await f.locator('#meta', { hasText: /\d+ \/ 100 requests/ }).waitFor();
    await f.locator('#delete').click();
    await f.locator('#delete').click();
    await f.locator('#setup-state', { hasText: 'Deleted' }).waitFor();
    assert.equal(await page.evaluate(async u => (await fetch(u + '/customers')).status, base), 410);
    assert.ok(siteverify.some(v => v.action === 'create_mock' && v.hostname === 'mock.chriscyanya.com'));
  });

  await check('Webhooks: create URL, receive live over WebSocket, preview mode without dialogs', async () => {
    await page.goto(TOOLS + '#webhook');
    const f = frameOf(page, 'hooks.chriscyanya.com');
    await f.locator('#setup-state', { hasText: 'Ready.' }).waitFor();
    await f.locator('#mode').selectOption('preview');
    await f.locator('#create').click();
    await f.locator('#state', { hasText: 'Listening' }).waitFor();
    const url = await f.locator('#url').inputValue();
    assert.match(url, /^https:\/\/hooks\.chriscyanya\.com\/w\/[a-f0-9]{32}$/);
    const status = await serverPost(url + '?page=2', JSON.stringify({ event: 'order.paid', password: 'hunter2' }), { 'Content-Type': 'application/json' });
    assert.equal(status, 200);
    await f.locator('#count', { hasText: '1 / 50' }).waitFor();
    const detail = await f.locator('#detail').textContent();
    assert.match(detail, /order\.paid/);
    assert.match(detail, /\[redacted\]/);
    assert.doesNotMatch(detail, /hunter2/);
    await f.locator('#sample').click();
    await f.locator('#count', { hasText: '2 / 50' }).waitFor();
  });

  await check('Transfer: two browsers pair by code, verify, send a file and text, download', async () => {
    const other = await context();
    const send = page, recv = await other.newPage();
    watch(recv, 'receiver');
    await send.goto(TOOLS + '#paste');
    const a = frameOf(send, 'paste.chriscyanya.com');
    await a.locator('#state', { hasText: 'Ready.' }).waitFor();
    assert.equal(await a.locator('.transfer-tabs').count(), 0, 'old Text / File tabs are gone');
    await a.locator('#file').setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('file body '.repeat(5000)) });
    await a.locator('#text').fill('hello from device A');
    await a.locator('#start').click();
    await a.locator('#pair-code:not(:empty)').waitFor({ timeout: 20000 });
    const code = (await a.locator('#pair-code').textContent()).replace(/\s/g, '');
    await recv.goto(TOOLS + '#paste');
    const b = frameOf(recv, 'paste.chriscyanya.com');
    await b.locator('#receive-tab').click();
    await b.locator('#state', { hasText: 'Ready.' }).waitFor();
    await b.locator('#pair').fill(code);
    await b.locator('#start').click();
    await b.locator('#verify-code:not(:empty)').waitFor({ timeout: 30000 });
    await a.locator('#verify-code:not(:empty)').waitFor({ timeout: 30000 });
    assert.equal(await a.locator('#verify-code').textContent(), await b.locator('#verify-code').textContent());
    await b.locator('#confirm').click();
    await a.locator('#confirm').click();
    await a.locator('#approve').click();
    await b.locator('#accept').click();
    await b.locator('#received', { hasText: 'hello from device A' }).waitFor({ timeout: 30000 });
    await a.locator('#state', { hasText: 'Transfer complete' }).waitFor();
    const [download] = await Promise.all([recv.waitForEvent('download'), b.locator('#download').click()]);
    assert.equal(download.suggestedFilename(), 'notes.txt');
    assert.equal((await readFile(await download.path(), 'utf8')).length, 50000);
    await other.close();
  });

  await check('No console or CSP errors across all tools', async () => {
    const real = errors.filter(e => !/favicon|status of (503|410) /.test(e)); // 503/410 are the test's own mock responses
    if (real.length) console.log(real.join('\n'));
    assert.deepEqual(real, []);
  });

  await check('Phone width: frames fit without horizontal scrolling', async () => {
    const phone = await browser.newContext({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true });
    await phone.route('https://challenges.cloudflare.com/turnstile/v0/api.js*', r => r.fulfill({ contentType: 'text/javascript', body: TURNSTILE }));
    const p = await phone.newPage();
    for (const tab of ['mock', 'webhook', 'paste']) {
      await p.goto(TOOLS + '#' + tab);
      await p.waitForFunction(t => document.querySelector('.frame-status[data-for="' + t + '"]').hidden, tab);
      const wide = await p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
      assert.equal(wide, false, tab + ' overflows');
      await p.screenshot({ path: '.wrangler/e2e/phone-' + tab + '.png', fullPage: true });
    }
    await phone.close();
  });

  for (const tab of ['mock', 'webhook', 'paste']) { await page.goto(TOOLS + '#' + tab); await page.waitForTimeout(800); await page.screenshot({ path: '.wrangler/e2e/desktop-' + tab + '.png', fullPage: true }); }
} finally {
  await browser.close();
  await mf.dispose();
}
const failed = results.filter(r => r[0] === 'FAIL');
console.log('\n' + (results.length - failed.length) + '/' + results.length + ' browser checks passed');
process.exit(failed.length ? 1 : 0);
