import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseHar, templatePath, groupRoutes, lanes, findSecrets, redactHar, scrubText, scrubUrl, hint, bearerInfo,
  toCurl, toPython, toTicket, sampleHar, statusClass, percentile, mask,
} from '../public/js/labs/har-core.js';

test('templatePath: ids collapse, words stay', () => {
  assert.equal(templatePath('/v1/PipelinesConfig/3f2a9c1e-77b4-4c2d-9a1f-000000000001'), '/v1/PipelinesConfig/{id}');
  assert.equal(templatePath('/users/42/orders/2026-12-09'), '/users/{n}/orders/{date}');
  assert.equal(templatePath('/blob/a3f9c2e1b4d5e6f7a8b9'), '/blob/{hex}');
  assert.equal(templatePath('/people/jane%40example.com'), '/people/{email}');
  assert.equal(templatePath('/v1/models'), '/v1/models');
  assert.equal(templatePath('/v2/agents/1.00'), '/v2/agents/1.00');
  assert.equal(templatePath('/very-long-readable-route-name'), '/very-long-readable-route-name');
});

test('parseHar: rejects non-HAR input clearly', () => {
  assert.throws(() => parseHar('nope'), /Not valid JSON/);
  assert.throws(() => parseHar('{"log":{}}'), /Not a HAR file/);
});

test('parseHar: sample entries are sorted, classified and timed', () => {
  const { entries, span } = parseHar(JSON.stringify(sampleHar()));
  assert.equal(entries.length, 16);
  assert.ok(entries.every((e, i) => i === 0 || entries[i - 1].start <= e.start));
  assert.deepEqual(['2xx', '3xx', '4xx', '5xx', 'fail'].map(c => entries.filter(e => e.cls === c).length), [9, 1, 4, 1, 1]);
  assert.equal(entries.filter(e => e.static).length, 2);
  assert.equal(span, 1300 + 30000);
  assert.equal(statusClass(0), 'fail');
});

test('groupRoutes: same template groups, error routes first', () => {
  const { entries } = parseHar(sampleHar());
  const routes = groupRoutes(entries.filter(e => !e.static));
  assert.equal(routes[0].template, '/api/v1/pipelines/{id}');
  assert.equal(routes[0].count, 3);
  assert.equal(routes[0].errors, 1);
  assert.ok(routes.findIndex(r => r.errors === 0) > routes.findLastIndex(r => r.errors > 0));
  assert.equal(percentile([10, 20, 30, 40], 50), 20);
  assert.equal(percentile([], 95), 0);
});

test('lanes: overlapping requests never share a lane', () => {
  const es = [{ start: 0, time: 100 }, { start: 50, time: 100 }, { start: 120, time: 10 }, { start: 160, time: 5 }];
  const { lane, count } = lanes(es);
  assert.equal(count, 2);
  assert.notEqual(lane.get(es[0]), lane.get(es[1]));
  assert.equal(lane.get(es[2]), lane.get(es[0]));
});

test('hint: the common failures each get a plain explanation', () => {
  const by = (fn) => parseHar(sampleHar()).entries.find(fn);
  assert.match(hint(by(e => e.path === '/api/v1/models')), /Empty 401.*wrong route/);
  assert.match(hint(by(e => e.path === '/api/v1/usage')), /expired 10 min before/);
  assert.match(hint(by(e => e.status === 429)), /retry after 30 s/);
  assert.match(hint(by(e => e.cls === 'fail')), /browser extension/);
  assert.match(hint(by(e => e.status === 503)), /unavailable/);
  assert.equal(hint(by(e => e.path === '/api/v1/feed')), '');
  assert.equal(bearerInfo(by(e => e.path === '/api/v1/usage')).claims.sub, 'demo-user');
});

test('scrubText: catches known key shapes and JSON secret fields', () => {
  const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ4eHh4eHgifQ.abcdefghijklmnop';
  const { text, hits } = scrubText(`{"password":"p@ss\\"word","name":"ok","t":"${jwt}","k":"ak-abcdefghij0123456789","o":"sk-ant-abcdefghijklmnop12"}`);
  assert.equal(hits.length, 4);
  assert.ok(!text.includes('p@ss') && !text.includes(jwt) && !text.includes('ak-abc') && !text.includes('sk-ant'));
  assert.ok(text.includes('"name":"ok"'));
  assert.deepEqual(scrubText('plain words, nothing here').hits, []);
});

test('scrubUrl: secret query params go, others stay', () => {
  const { text, hits } = scrubUrl('https://x.test/a?page=2&access_token=abc123&sig=zzz&q=hello');
  assert.equal(hits.length, 2);
  assert.match(text, /page=2/);
  assert.match(text, /q=hello/);
  assert.doesNotMatch(text, /abc123|zzz/);
});

test('redactHar: a second scan finds nothing, the original is untouched, scheme kept', () => {
  const har = sampleHar();
  const before = JSON.stringify(har);
  const found = findSecrets(har);
  assert.ok(found.length >= 15);
  assert.ok(found.some(s => s.name === 'Set-Cookie'));
  assert.ok(found.some(s => s.where === 'Request body'));
  const { har: clean, count } = redactHar(har);
  assert.equal(count, found.length);
  assert.equal(findSecrets(clean).length, 0);
  assert.equal(JSON.stringify(har), before);
  const out = JSON.stringify(clean);
  for (const s of found) assert.ok(!out.includes(s.value), 'leaked ' + s.where + ' ' + (s.name || s.kind));
  assert.match(out, /"Bearer REDACTED"/);
  const dropped = redactHar(har, { dropBodies: true }).har;
  assert.ok(dropped.log.entries.every(r => r.response.content.text === undefined));
});

test('redactHar: CORS headers that mention credentials are not secrets', () => {
  const har = { log: { entries: [{ startedDateTime: '2026-01-01T00:00:00Z', request: { method: 'GET', url: 'https://x.test/', headers: [] }, response: { status: 200, headers: [{ name: 'Access-Control-Allow-Credentials', value: 'true' }], content: {} } }] } };
  assert.equal(findSecrets(har).length, 0);
});

test('copy as curl, Python and ticket never carry secrets', () => {
  const { entries } = parseHar(sampleHar());
  const har = sampleHar();
  const values = findSecrets(har).map(s => s.value);
  for (const e of entries) {
    for (const out of [toCurl(e), toPython(e), toTicket(e)]) for (const v of values) assert.ok(!out.includes(v), 'leaked in copy of ' + e.path);
  }
  const post = entries.find(e => e.method === 'POST' && e.status === 200);
  assert.match(toCurl(post), /^curl -i -X POST /);
  assert.match(toCurl(post), /Authorization: Bearer REDACTED/);
  assert.match(toPython(post), /json=payload/);
  assert.match(toTicket(entries.find(e => e.status === 503)), /X-Request-Id: `req-2300`/);
  assert.equal(mask('abcdefghijkl'), 'abcd…kl (12)');
  assert.equal(mask('Bearer abcdefghijkl'), 'Bearer abcd…kl (12)');
});

test('third parties: grouped by site, known trackers and cookies, first party excluded', async () => {
  const { thirdParties, siteOf, trackerFor } = await import('../public/js/labs/har-core.js');
  assert.equal(siteOf('www.shop.example.co.uk'), 'example.co.uk');
  assert.equal(siteOf('cdn.example.com.sg:443'), 'example.com.sg');
  assert.equal(siteOf('localhost:8787'), 'localhost');
  assert.equal(trackerFor('www.facebook.com', '/tr/').company, 'Meta');
  assert.equal(trackerFor('www.facebook.com', '/profile'), null);
  assert.equal(trackerFor('region1.google-analytics.com', '/g/collect').category, 'Analytics');
  const entry = (url, type = 'script', cookies = 0) => ({
    startedDateTime: '2026-12-10T00:00:00.000Z', time: 10, _resourceType: type,
    request: { method: 'GET', url, headers: [] },
    response: { status: 200, headers: Array.from({ length: cookies }, () => ({ name: 'Set-Cookie', value: 'id=1' })), content: { size: 100, mimeType: 'text/plain' } },
  });
  const { entries } = parseHar({ log: { entries: [
    entry('https://www.shop.example/', 'document'), entry('https://static.shop.example/app.js'),
    entry('https://www.googletagmanager.com/gtag/js?id=G-1'), entry('https://region1.google-analytics.com/g/collect', 'ping', 1),
    entry('https://www.facebook.com/tr/?id=1', 'image', 2), entry('https://fonts.gstatic.com/s/inter.woff2', 'font'),
  ] } });
  const t = thirdParties(entries);
  assert.equal(t.first, 'shop.example');
  assert.deepEqual(t.sites.map(s => s.site).sort(), ['facebook.com', 'google-analytics.com', 'googletagmanager.com', 'gstatic.com']);
  assert.equal(t.trackers, 3);
  assert.equal(t.cookies, 3);
  assert.equal(t.sites.at(-1).site, 'gstatic.com');
  assert.deepEqual(t.sites.find(s => s.site === 'facebook.com').trackers, [{ company: 'Meta', category: 'Advertising' }]);
});
