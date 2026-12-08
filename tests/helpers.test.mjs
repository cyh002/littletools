// Unit tests for the pure helpers behind the JSON and Decode labs (no browser needed).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getPath } from '../public/js/labs/json.js';
import { b64ToBytes, bytesToB64, decodeJwt, asTimestamp } from '../public/js/labs/decode.js';

const doc = { order: { items: [{ sku: 'A', price: 1 }, { sku: 'B', price: 2 }], 'odd key': true }, n: 0 };

test('json path: dots, indexes, wildcards and quoted keys', () => {
  assert.equal(getPath(doc, 'order.items[1].sku'), 'B');
  assert.deepEqual(getPath(doc, 'order.items[*].price'), [1, 2]);
  assert.equal(getPath(doc, '$.order["odd key"]'), true);
  assert.equal(getPath(doc, 'n'), 0);
  assert.equal(getPath(doc, 'order.missing'), undefined);
  assert.throws(() => getPath(doc, 'order..items'));
});

test('base64 round trip, standard and URL-safe, with and without padding', () => {
  const bytes = new TextEncoder().encode('héllo ✓ ~~~');
  assert.deepEqual(b64ToBytes(bytesToB64(bytes)), bytes);
  assert.deepEqual(b64ToBytes(bytesToB64(bytes, true)), bytes);
  assert.equal(new TextDecoder().decode(b64ToBytes('aGVsbG8')), 'hello');
  assert.throws(() => b64ToBytes('not base64!'));
});

test('jwt decode reads header and payload, never verifies', () => {
  const part = (o) => bytesToB64(new TextEncoder().encode(JSON.stringify(o)), true);
  const { header, payload } = decodeJwt(`${part({ alg: 'none' })}.${part({ sub: 'x', exp: 1 })}.`);
  assert.equal(header.alg, 'none');
  assert.equal(payload.sub, 'x');
  assert.throws(() => decodeJwt('a.b'));
});

test('timestamps in seconds or milliseconds, and non-timestamps', () => {
  assert.equal(asTimestamp('1765152000').toISOString(), '2025-12-08T00:00:00.000Z');
  assert.equal(asTimestamp('1765152000123').toISOString(), '2025-12-08T00:00:00.123Z');
  assert.equal(asTimestamp('12345'), null);
  assert.equal(asTimestamp('99999999999999'), null);
});
