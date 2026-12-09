import test from 'node:test';
import assert from 'node:assert/strict';
import { seal, open, randomCode, safeName, MAX_TEXT, MAX_FILE } from '../workers/paste/assets/format.js';
import { reserve, attempt, take, prune, LIMITS, TTL, MAX_BODY } from '../workers/paste/core.js';
import worker, { PasteStore } from '../workers/paste/index.js';

const HOST = 'paste.chriscyanya.com', ORIGIN = 'https://' + HOST;
function ctx() {
  const map = new Map();
  let alarm = null;
  const storage = {
    get: async k => Array.isArray(k) ? new Map(k.filter(x => map.has(x)).map(x => [x, structuredClone(map.get(x))])) : structuredClone(map.get(k)),
    put: async (k, v) => map.set(k, structuredClone(v)), delete: async k => { for (const x of [].concat(k)) map.delete(x); },
    list: async ({ prefix }) => new Map([...map].filter(([k]) => k.startsWith(prefix))),
    setAlarm: async t => { alarm = t; }, deleteAlarm: async () => { alarm = null; }, deleteAll: async () => map.clear(),
  };
  storage.transaction = async fn => fn(storage);
  return { storage, map, get alarm() { return alarm; } };
}
function env(over = {}) {
  const all = new Map();
  const PASTES = { all, idFromName: n => n, get: id => { if (!all.has(id)) all.set(id, new PasteStore(ctx())); return { fetch: (r, init) => all.get(id).fetch(r instanceof Request ? r : new Request(r, { ...init, duplex: 'half' })) }; } };
  return { PUBLIC_HOST: HOST, PUBLIC_ENABLED: 'true', TURNSTILE_SECRET: 's'.repeat(32), TURNSTILE_SITE_KEY: 'k', PASTES, ASSETS: { fetch: async r => new Response(new URL(r.url).pathname, { headers: { 'X-Frame-Options': 'DENY' } }) }, ...over };
}
const verdicts = [];
const real = globalThis.fetch;
globalThis.fetch = async (u, init) => {
  if (!String(u).includes('siteverify')) return real(u, init);
  const token = new URLSearchParams(init.body.toString()).get('response');
  verdicts.push(token);
  const [ok, action] = token.split(':');
  return new Response(JSON.stringify(ok === 'pass' ? { success: true, hostname: HOST, action } : { success: false }));
};
async function send(e, { text = 'hello', file = null, code = randomCode(), ip = '203.0.113.1', challenge = 'pass:create_paste', headers = {} } = {}) {
  const sealed = await seal(code, text, file);
  const r = await worker.fetch(new Request(ORIGIN + '/api/paste/send', { method: 'POST', body: sealed.body, headers: { Origin: ORIGIN, 'CF-Connecting-IP': ip, 'Content-Type': 'application/octet-stream', 'Content-Length': String(sealed.body.length), 'X-Code': code, 'X-Salt': sealed.salt, 'X-Iv': sealed.iv, 'X-Challenge': challenge, ...headers } }), e);
  return { r, code, data: await r.json() };
}
async function receive(e, code, { ip = '198.51.100.9', challenge = 'pass:receive_paste' } = {}) {
  return worker.fetch(new Request(ORIGIN + '/api/paste/receive', { method: 'POST', body: JSON.stringify({ code, challenge }), headers: { Origin: ORIGIN, 'CF-Connecting-IP': ip, 'Content-Type': 'application/json' } }), e);
}

test('format: text and file round trip; wrong code or tampering fails', async () => {
  const bytes = new Uint8Array(300000).map((_, i) => i % 251);
  const file = new File([bytes], 'report.csv');
  const s = await seal('123456', 'héllo 🌱', file);
  assert.ok(!new TextDecoder().decode(s.body).includes('héllo'));
  const out = await open('123456', s.body, s.salt, s.iv);
  assert.equal(out.text, 'héllo 🌱');
  assert.equal(out.name, 'report.csv');
  assert.deepEqual(new Uint8Array(await out.file.arrayBuffer()), bytes);
  await assert.rejects(open('654321', s.body, s.salt, s.iv), /decrypt/);
  const bad = s.body.slice(); bad[10] ^= 1;
  await assert.rejects(open('123456', bad, s.salt, s.iv));
  const x = await seal('000001', 'only text', null), y = await seal('000001', 'only text', null);
  assert.notEqual(x.salt, y.salt, 'fresh salt each time');
  await assert.rejects(open('000001', x.body, y.salt, y.iv), 'salt/iv from another transfer must not decrypt');
});
test('format: limits and file names', async () => {
  await assert.rejects(seal('111111', '', null), /Add text or a file/);
  await assert.rejects(seal('111111', 'x'.repeat(MAX_TEXT + 1), null), /64 KiB/);
  await assert.rejects(seal('111111', '', { size: MAX_FILE + 1, name: 'big' }), /25 MiB/);
  assert.equal(safeName('../../etc/passwd'), '.._.._etc_passwd');
  assert.equal(safeName('a‮exe.txt'), 'a_exe.txt');
  assert.equal(safeName(''), 'received-file');
  assert.match(randomCode(), /^\d{6}$/);
});
test('registry rules: per-IP, active count and bytes, single use', () => {
  let s = null;
  for (let i = 0; i < LIMITS.perIp; i++) s = reserve(s, { ip: 'a', code: String(100000 + i), id: 'i' + i, bytes: 10, now: 1 }).state;
  assert.match(reserve(s, { ip: 'a', code: '999999', id: 'x', bytes: 10, now: 1 }).error, /10 transfers/);
  assert.equal(reserve(s, { ip: 'b', code: '100000', id: 'x', bytes: 10, now: 1 }).error, 'code-taken');
  assert.match(reserve(s, { ip: 'b', code: '555555', id: 'x', bytes: LIMITS.activeBytes, now: 1 }).error, /in progress/);
  assert.equal(take(s, '100001', 2), 'i1');
  assert.equal(take(s, '100001', 2), null);
  assert.equal(take(s, '100002', 1 + TTL), null);
  let t = null;
  for (let i = 0; i < 5; i++) t = attempt(t, 'ip', 1);
  assert.equal(attempt(t, 'ip', 1), null);
  assert.ok(attempt(t, 'other', 1));
  assert.equal(prune({ hour: 0, day: 0, ips: {}, daily: 0, active: [{ expires: 5 }] }, 10), null);
});
test('send and receive: one use only, nothing readable stored', async () => {
  const e = env();
  const file = new File([new Uint8Array(2_500_000).fill(7)], 'photo.jpg');
  const { r, code, data } = await send(e, { text: 'secret-ish note', file });
  assert.equal(r.status, 201);
  assert.equal(data.code, code);
  for (const inst of e.PASTES.all.values()) for (const v of inst.ctx.map.values()) assert.ok(!JSON.stringify(v ?? null).includes('secret-ish'));
  const got = await receive(e, code);
  assert.equal(got.status, 200);
  const out = await open(code, new Uint8Array(await got.arrayBuffer()), got.headers.get('x-salt'), got.headers.get('x-iv'));
  assert.equal(out.text, 'secret-ish note');
  assert.equal(out.file.size, 2_500_000);
  assert.equal((await receive(e, code)).status, 410, 'second use fails');
  const holders = [...e.PASTES.all.entries()].filter(([id]) => id !== 'registry');
  assert.ok(holders.every(([, p]) => p.ctx.map.size === 0), 'data deleted after delivery');
});
test('Turnstile must match this host and action; origin and size are checked', async () => {
  const e = env();
  assert.equal((await send(e, { challenge: 'fail:create_paste' })).r.status, 403);
  assert.equal((await send(e, { challenge: 'pass:receive_paste' })).r.status, 403);
  assert.equal((await send(e, { headers: { Origin: 'https://evil.example' } })).r.status, 403);
  assert.equal((await send(e, { headers: { 'Content-Length': String(MAX_BODY + 1) } })).r.status, 413);
  assert.equal((await send(e, { headers: { 'X-Code': '12345' } })).r.status, 400);
  const ok = await send(e);
  assert.equal((await receive(e, ok.code, { challenge: 'pass:create_paste' })).status, 403);
});
test('wrong codes are rate limited; expired transfers are gone', async () => {
  const e = env();
  const { code } = await send(e);
  for (let i = 0; i < 5; i++) assert.equal((await receive(e, '000000', { ip: '1.1.1.1' })).status, 410);
  assert.equal((await receive(e, code, { ip: '1.1.1.1' })).status, 429);
  const { code: c2 } = await send(e, { ip: '9.9.9.9' });
  const id = e.PASTES.all.get('registry').ctx.map.get('codes').active.find(x => x.code === c2).id, holder = e.PASTES.all.get(id);
  const meta = holder.ctx.map.get('meta');
  holder.ctx.map.set('meta', { ...meta, expires: Date.now() - 1 });
  await holder.alarm();
  assert.equal(holder.ctx.map.size, 0);
  assert.equal((await receive(e, c2, { ip: '2.2.2.2' })).status, 410);
});
test('switched off, version, and framing', async () => {
  for (const over of [{ PUBLIC_ENABLED: 'false' }, { TURNSTILE_SECRET: '' }]) {
    const e = env(over);
    assert.deepEqual(await (await worker.fetch(new Request(ORIGIN + '/config'), e)).json(), { enabled: false, siteKey: null });
    assert.equal((await send(e)).r.status, 503);
  }
  const e = env({ BUILD_SHA: 'abc' });
  assert.deepEqual(await (await worker.fetch(new Request(ORIGIN + '/version'), e)).json(), { service: 'paste', sha: 'abc' });
  for (const p of ['/embed/', '/embed/direct']) {
    const r = await worker.fetch(new Request(ORIGIN + p), e);
    assert.equal(r.headers.get('X-Frame-Options'), null);
    assert.match(r.headers.get('Content-Security-Policy'), /frame-ancestors https:\/\/tools\.chriscyanya\.com(;|$)/);
  }
  for (const p of ['/', '/direct']) {
    const r = await worker.fetch(new Request(ORIGIN + p), e);
    assert.equal(r.headers.get('X-Frame-Options'), 'DENY');
    assert.match(r.headers.get('Content-Security-Policy'), /frame-ancestors 'none'/);
  }
});
test('alarm clears data left by the previous design', async () => {
  const p = new PasteStore(ctx());
  p.ctx.map.set('limits', {}); p.ctx.map.set('quick:123456', {}); p.ctx.map.set('direct:654321', {});
  await p.alarm();
  assert.equal(p.ctx.map.size, 0);
});
