import test from 'node:test';
import assert from 'node:assert/strict';
import { parsePorts, checkPort } from '../workers/ip-ports/core.js';

test('validates the whole port list before connecting', () => {
  assert.deepEqual(parsePorts('22, 443, 22'), [22, 443]);
  for (const value of [null, '', '0', '65536', '22,', '1,2,3,4,5,6,7', '2e3']) assert.equal(parsePorts(value), null);
});

test('closes sockets after success, failure and timeout', async () => {
  for (const result of ['Connected', 'Timed out', 'Refused', 'Check unavailable']) {
    let closed = false;
    const opened = result === 'Connected' ? Promise.resolve() : result === 'Timed out' ? new Promise(() => {}) : Promise.reject(new Error(result));
    const socket = { opened, closed: Promise.resolve(), async close() { closed = true; } };
    assert.deepEqual(await checkPort(() => socket, 'example', 22, { waitUntil() {} }, 5), { port: 22, result });
    assert.equal(closed, true);
  }
});

test('describes the request without cookies, auth or Cloudflare IP headers', async () => {
  const { describeRequest } = await import('../workers/ip-ports/core.js');
  const headers = new Headers({ 'user-agent': 'Mozilla/5.0 test', 'accept-language': 'en-SG', 'sec-gpc': '1', cookie: 'secret=1', authorization: 'Bearer x', 'cf-connecting-ip': '203.0.113.8' });
  const cf = { asn: 7473, asOrganization: 'Singtel', city: 'Singapore', postalCode: '520123', country: 'SG', latitude: '1.35', longitude: '103.94', timezone: 'Asia/Singapore', colo: 'SIN', clientTcpRtt: 4, httpProtocol: 'HTTP/2', tlsVersion: 'TLSv1.3', tlsCipher: 'AEAD-AES128-GCM-SHA256', isEUCountry: '0', botManagement: { ja4: 't13d1516h2_abc' } };
  const d = describeRequest(cf, headers);
  assert.deepEqual(d.network, { asn: 7473, organization: 'Singtel' });
  assert.equal(d.place.postalCode, '520123');
  assert.equal(d.place.latitude, 1.35);
  assert.equal(d.place.eu, undefined);
  assert.equal(d.edge.colo, 'SIN');
  assert.equal(d.edge.rttMs, 4);
  assert.equal(d.edge.ja4, 't13d1516h2_abc');
  assert.deepEqual(Object.keys(d.headers).sort(), ['accept-language', 'sec-gpc', 'user-agent']);
  assert.deepEqual(describeRequest(undefined, new Headers()).headers, {});
});
