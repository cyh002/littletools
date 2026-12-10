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
