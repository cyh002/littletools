import test from 'node:test';
import assert from 'node:assert/strict';
import { endpoints, match, normalPath, MAX_REQUESTS, TTL } from '../workers/mock/core.js';
import { parseRoutes, formatRoutes } from '../workers/mock/assets/endpoints.js';
import worker, { Mock, Registry } from '../workers/mock/index.js';
import { reserve } from '../workers/shared/limits.js';

const HOST = 'mock.chriscyanya.com', ORIGIN = 'https://' + HOST;
function ctx() {
  const map = new Map();
  const storage = { get: async k => structuredClone(map.get(k)), put: async (k, v) => map.set(k, structuredClone(v)), delete: async k => map.delete(k), setAlarm: async () => {}, deleteAlarm: async () => {}, deleteAll: async () => map.clear() };
  storage.transaction = async fn => fn(storage);
  return { storage, map };
}
function namespace(Cls) {
  const all = new Map();
  return { all, idFromName: n => n, get: id => { if (!all.has(id)) all.set(id, new Cls(ctx())); return { fetch: (r, init) => all.get(id).fetch(r instanceof Request ? r : new Request(r, init)) }; } };
}
function env(over = {}) {
  return { PUBLIC_HOST: HOST, PUBLIC_ENABLED: 'true', TURNSTILE_SECRET: 's'.repeat(32), TURNSTILE_SITE_KEY: 'site', REGISTRY: namespace(Registry), MOCKS: namespace(Mock), ASSETS: { fetch: async () => new Response('<html>', { headers: { 'Content-Type': 'text/html' } }) }, ...over };
}
let verdict = { success: true, hostname: HOST, action: 'create_mock' };
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, init) => String(url).includes('siteverify') ? new Response(JSON.stringify(verdict)) : realFetch(url, init);
const call = (e, path, { method = 'GET', body, headers = {} } = {}) => worker.fetch(new Request(ORIGIN + path, { method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined }), e);
const owner = (token, extra = {}) => ({ Origin: ORIGIN, Authorization: 'Bearer ' + token, ...extra });
const sample = [{ method: 'GET', path: '/customers', status: 200, body: { customers: [{ id: 1 }] } }, { method: 'POST', path: 'orders/', status: 201, body: { id: 'o1' } }];
async function create(e, list = sample, ip = '203.0.113.1') {
  const r = await call(e, '/api/create', { method: 'POST', body: { challenge: 'ok', endpoints: list }, headers: { Origin: ORIGIN, 'CF-Connecting-IP': ip } });
  return { status: r.status, data: await r.json() };
}

test('paths normalise and reject traversal or odd characters', () => {
  assert.equal(normalPath('orders/'), '/orders');
  assert.equal(normalPath('/v1/items/42'), '/v1/items/42');
  assert.equal(normalPath('/'), '/');
  for (const bad of ['/../admin', '/a b', '/<x>', '/a/./b', '/' + 'x'.repeat(41), '/a/b/c/d/e/f/g']) assert.equal(normalPath(bad), null, bad);
});
test('endpoint validation enforces limits', () => {
  assert.equal(endpoints(sample)[1].path, '/orders');
  assert.throws(() => endpoints([]));
  const max = Array.from({ length: 30 }, (_, i) => ({ method: 'GET', path: '/x' + i, status: 200, body: {} }));
  assert.equal(endpoints(max).length, 30);
  assert.equal(parseRoutes(formatRoutes(max)).length, 30);
  assert.equal(parseRoutes(JSON.stringify(max)).length, 30);
  assert.throws(() => endpoints([...max, { method: 'GET', path: '/overflow', status: 200, body: {} }]), /1 to 30 endpoints/);
  assert.throws(() => endpoints([{ method: 'TRACE', path: '/x', status: 200, body: {} }]));
  assert.throws(() => endpoints([{ method: 'GET', path: '/x', status: 302, body: {} }]));
  assert.throws(() => endpoints([{ method: 'GET', path: '/x', status: 200 }]));
  assert.throws(() => endpoints([{ method: 'GET', path: '/x', status: 200, body: {} }, { method: 'GET', path: 'x/', status: 200, body: {} }]), /Duplicate/);
  assert.throws(() => endpoints([{ method: 'GET', path: '/x', status: 200, body: 'a'.repeat(16400) }]), /16 KiB/);
  assert.equal(endpoints([{ method: 'DELETE', path: '/x', status: 204, body: { ignored: true } }])[0].body, null);
  assert.equal(match(endpoints(sample), 'HEAD', '/customers').path, '/customers');
});
test('pasted routes preserve multiline JSON, explicit statuses and JSON literals', () => {
  const source = '```text\r\nGET,/customers/{\r\n  "customers": [{"id":1}]\r\n}\r\n\r\nPOST,/orders,{"id":"o1"}\r\nGET,/state,202,null\r\nDELETE,/orders,204,\r\n```';
  const list = parseRoutes(source);
  assert.deepEqual(list, [
    ...endpoints(sample),
    { method: 'GET', path: '/state', status: 202, body: null },
    { method: 'DELETE', path: '/orders', status: 204, body: null },
  ]);
  assert.deepEqual(parseRoutes(formatRoutes(list)), list);
  assert.deepEqual(parseRoutes(JSON.stringify([{ method: 'GET', path: '/array', body: [1, 2] }])), [
    { method: 'GET', path: '/array', status: 200, body: [1, 2] },
  ]);
  assert.throws(() => parseRoutes('GET,/a,{}\nPOST,/bad,{"id":}'), /Line 2: POST \/bad/);
  assert.throws(() => parseRoutes('GET,/a,{}\nGET,/a/,[]'), /Duplicate endpoint GET \/a/);
});
test('descriptions round-trip without changing JSON or empty 204 responses', () => {
  const list = parseRoutes('GET,/a,200,{"message":"a,b","nested":[1,2]},Read a, including nested fields\nGET,/b,200,"comma, inside",Read string\nDELETE,/a,204,,Delete a\nGET,/c,200,42');
  assert.equal(list[0].description, 'Read a, including nested fields');
  assert.deepEqual(list[0].body, {message:'a,b',nested:[1,2]});
  assert.equal(list[1].body,'comma, inside');
  assert.equal(list[2].body,null);
  assert.equal(list[2].description,'Delete a');
  assert.equal(list[3].description,undefined);
  assert.deepEqual(parseRoutes(formatRoutes(list)),list);
  assert.deepEqual(parseRoutes(JSON.stringify(list)),list);
  assert.throws(()=>parseRoutes('GET,/bad,200,{"x":},Broken'),/valid JSON/);
  assert.throws(()=>parseRoutes('GET,/a,200,{},'+'x'.repeat(241)),/Description/);
  assert.throws(()=>endpoints([{...sample[0],description:'a\nb'}]),/Description/);
  assert.throws(()=>endpoints([{...sample[0],description:42}]),/Description/);
  const advanced = [{...list[0],delay:10}];
  assert.deepEqual(parseRoutes(formatRoutes(advanced)),advanced);
});
test('owner descriptions survive creation and edit but are never served in response', async () => {
  const e=env();
  const list=parseRoutes('GET,/a,200,{"ok":true},Read data');
  const {status,data}=await create(e,list);
  assert.equal(status,201);
  assert.equal(data.endpoints[0].description,'Read data');
  const path='/api/session/'+data.id;
  const updated=await call(e,path,{method:'PUT',body:{endpoints:[{...list[0],description:'Changed'}]},headers:owner(data.token)});
  assert.equal(updated.status,200);
  assert.equal((await (await call(e,path,{headers:owner(data.token)})).json()).endpoints[0].description,'Changed');
  assert.deepEqual(await (await call(e,'/m/'+data.id+'/a')).json(),{ok:true});
});
test('switched off by default and before secrets exist', async () => {
  for (const over of [{ PUBLIC_ENABLED: 'false' }, { PUBLIC_ENABLED: undefined }, { TURNSTILE_SECRET: '' }, { TURNSTILE_SITE_KEY: '' }]) {
    const e = env(over);
    assert.deepEqual(await (await call(e, '/config')).json(), { enabled: false, siteKey: null });
    assert.equal((await create(e)).status, 503);
    assert.equal((await call(e, '/m/' + 'a'.repeat(32) + '/x')).status, 503);
  }
});
test('creation needs same origin and a valid Turnstile for this host and action', async () => {
  const e = env();
  const r = await call(e, '/api/create', { method: 'POST', body: { challenge: 'ok', endpoints: sample }, headers: { Origin: 'https://evil.example', 'CF-Connecting-IP': '1.1.1.1' } });
  assert.equal(r.status, 403);
  for (const bad of [{ success: false }, { success: true, hostname: 'paste.chriscyanya.com', action: 'create_mock' }, { success: true, hostname: HOST, action: 'create_hook' }]) {
    verdict = bad;
    assert.equal((await create(e)).status, 403);
  }
  verdict = { success: true, hostname: HOST, action: 'create_mock' };
  assert.equal((await create(e, [{ method: 'GET', path: '/../x', status: 200, body: {} }])).status, 400);
});
test('a created mock serves JSON with open CORS, counts requests and stops at 100', async () => {
  const e = env();
  const { status, data } = await create(e);
  assert.equal(status, 201);
  assert.match(data.id, /^[a-f0-9]{32}$/);
  const r = await call(e, '/m/' + data.id + '/customers', { headers: { Origin: 'https://someone-else.example' } });
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { customers: [{ id: 1 }] });
  assert.equal(r.headers.get('access-control-allow-origin'), '*');
  assert.equal(r.headers.get('x-mock-remaining'), '99');
  assert.match(r.headers.get('content-security-policy'), /sandbox/);
  assert.equal((await call(e, '/m/' + data.id + '/orders', { method: 'POST', body: { anything: 1 } })).status, 201);
  assert.equal((await call(e, '/m/' + data.id + '/orders', { method: 'GET' })).status, 405);
  assert.equal((await call(e, '/m/' + data.id + '/missing')).status, 404);
  const pre = await call(e, '/m/' + data.id + '/orders', { method: 'OPTIONS', headers: { 'Access-Control-Request-Method': 'POST', Origin: 'https://x.example' } });
  assert.equal(pre.status, 204);
  assert.match(pre.headers.get('access-control-allow-methods'), /POST/);
  for (let i = 4; i < MAX_REQUESTS - 1; i++) await call(e, '/m/' + data.id + '/customers');
  assert.equal((await call(e, '/m/' + data.id + '/customers')).status, 200);
  assert.equal((await call(e, '/m/' + data.id + '/customers')).status, 429);
  // Request bodies are never stored.
  assert.equal(JSON.stringify([...e.MOCKS.all.get(data.id).ctx.map]).includes('anything'), false);
});
test('only the owner token can read, edit or delete; edits keep the URL', async () => {
  const e = env();
  const { data } = await create(e);
  const path = '/api/session/' + data.id;
  assert.equal((await call(e, path, { headers: owner('wrong') })).status, 401);
  assert.equal((await call(e, path, { headers: { Authorization: 'Bearer ' + data.token, Origin: 'https://evil.example' } })).status, 403);
  const got = await (await call(e, path, { headers: owner(data.token) })).json();
  assert.equal(got.endpoints.length, 2);
  assert.equal(got.token, undefined);
  const put = await call(e, path, { method: 'PUT', body: { endpoints: [{ method: 'GET', path: '/customers', status: 503, body: { error: 'down' } }] }, headers: owner(data.token) });
  assert.equal(put.status, 200);
  assert.equal((await call(e, '/m/' + data.id + '/customers')).status, 503);
  assert.equal((await call(e, path, { method: 'DELETE', headers: owner(data.token) })).status, 204);
  assert.equal((await call(e, '/m/' + data.id + '/customers')).status, 410);
  assert.equal(e.MOCKS.all.get(data.id).ctx.map.size, 0);
});
test('expiry deletes everything and expired mocks answer 410', async () => {
  const e = env();
  const { data } = await create(e);
  const inst = e.MOCKS.all.get(data.id);
  const cfg = inst.ctx.map.get('config');
  inst.ctx.map.set('config', { ...cfg, expires: Date.now() - 1 });
  assert.equal((await call(e, '/m/' + data.id + '/customers')).status, 410);
  assert.equal((await call(e, '/api/session/' + data.id, { headers: owner(data.token) })).status, 410);
  await inst.alarm();
  assert.equal(inst.ctx.map.size, 0);
});
test('creation quota: five per IP per hour, shared global caps', async () => {
  const e = env();
  for (let i = 0; i < 5; i++) assert.equal((await create(e)).status, 201);
  assert.equal((await create(e)).status, 429);
  assert.equal((await create(e, sample, '198.51.100.7')).status, 201);
  let s = null;
  for (let i = 0; i < 100; i++) s = reserve(s, 'ip' + i, 1, 'id' + i, { ttl: TTL, perIp: 5 });
  assert.equal(reserve(s, 'other', 1, 'x', { ttl: TTL, perIp: 5 }), null);
});
test('pages: only /embed/ can be framed, and only by LittleTools', async () => {
  const e = env();
  const top = await call(e, '/');
  assert.equal(top.headers.get('x-frame-options'), 'DENY');
  assert.match(top.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  const framed = await call(e, '/embed/');
  assert.equal(framed.headers.get('x-frame-options'), null);
  assert.match(framed.headers.get('content-security-policy'), /frame-ancestors https:\/\/tools\.chriscyanya\.com(;|$)/);
  assert.deepEqual(await (await call(env({ BUILD_SHA: 'abc' }), '/version')).json(), { service: 'mock', sha: 'abc' });
  assert.equal((await worker.fetch(new Request('https://other.example/'), e)).status, 404);
});

test('route importer tolerates a single Markdown hard break after valid JSON only', () => {
  const slash = String.fromCharCode(92);
  const text = ['GET,/factories,200,{"factories":[]}' + slash, 'GET,/machines,200,{"machines":[]}' + slash].join('\n');
  assert.deepEqual(parseRoutes(text), [{method:'GET',path:'/factories',status:200,body:{factories:[]}},{method:'GET',path:'/machines',status:200,body:{machines:[]}}]);
  assert.deepEqual(parseRoutes(' ```text\n'+text+'\n``` '),parseRoutes(text));
  assert.throws(()=>parseRoutes('GET,/bad,200,{"x":}'+slash),/valid JSON/);
  assert.throws(()=>parseRoutes('GET,/bad,200,{}'+slash+slash),/valid JSON/);
  const value={path:'C:'+slash+'temp'+slash};
  assert.deepEqual(parseRoutes('GET,/path,200,'+JSON.stringify(value)+slash)[0].body,value);
});

test('malformed public mock URLs return readable HTTP errors, never management-origin errors', async () => {
  const e = env();
  const headers = { Origin: 'https://python.chriscyanya.com' };
  for (const path of ['/m', '/m/', '/m/' + 'a'.repeat(31) + '/factories', '/m/' + 'a'.repeat(33) + '/factories', '/m/' + 'z'.repeat(32) + '/factories']) {
    const r = await call(e, path, { headers });
    assert.equal(r.status, 404, path);
    assert.equal(r.headers.get('access-control-allow-origin'), '*', path);
    assert.deepEqual(await r.json(), { error: 'Invalid mock API URL' });
  }
  assert.equal(e.MOCKS.all.size, 0);
  const disabled = await call(env({ PUBLIC_ENABLED: 'false' }), '/m/bad/factories', { headers });
  assert.equal(disabled.status, 503);
  assert.equal(disabled.headers.get('access-control-allow-origin'), '*');
  const admin = await call(e, '/api/session/' + 'a'.repeat(32), { headers });
  assert.equal(admin.status, 403);
  assert.equal(admin.headers.get('access-control-allow-origin'), null);
});

test('public preflight does not conceal malformed, unknown, disabled or wrong-method HTTP responses', async () => {
  const headers = { Origin: 'https://python.chriscyanya.com', 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type' };
  const e = env();
  const { data } = await create(e);
  const cases = [
    [e, '/m/bad/factories', 404],
    [e, '/m/' + 'a'.repeat(32) + '/factories', 410],
    [env({ PUBLIC_ENABLED: 'false' }), '/m/bad/factories', 503],
    [e, '/m/' + data.id + '/customers', 405],
  ];
  for (const [service, path, status] of cases) {
    const pre = await call(service, path, { method: 'OPTIONS', headers });
    assert.equal(pre.status, 204);
    assert.equal(pre.headers.get('access-control-allow-origin'), '*');
    assert.match(pre.headers.get('access-control-allow-methods'), /POST/);
    const response = await call(service, path, { method: 'POST', headers: { Origin: headers.Origin }, body: {} });
    assert.equal(response.status, status);
    assert.equal(response.headers.get('access-control-allow-origin'), '*');
  }
  const admin = await call(e, '/api/create', { method: 'OPTIONS', headers });
  assert.equal(admin.status, 403);
  assert.equal(admin.headers.get('access-control-allow-origin'), null);
});
