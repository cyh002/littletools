import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// devices.js reads navigator at import time; give it a minimal one.
globalThis.navigator ??= { platform: 'Linux', userAgent: 'node' };
const { KEY_BLOCKS, parseKey, mediaError, dbfs } = await import('../public/js/labs/devices.js');

test('keyboard map has no duplicate key codes', () => {
  const codes = Object.values(KEY_BLOCKS).flat(2).map(parseKey).filter(k => k.code).map(k => k.code);
  assert.equal(new Set(codes).size, codes.length);
  for (const c of ['KeyA', 'Digit0', 'Space', 'Enter', 'ShiftLeft', 'ShiftRight', 'ArrowUp', 'Numpad5', 'F12']) assert.ok(codes.includes(c), c);
});

test('parseKey reads gaps, labels and widths', () => {
  assert.deepEqual(parseKey('_1.5'), { gap: 1.5 });
  assert.deepEqual(parseKey('KeyQ'), { code: 'KeyQ', label: 'Q', width: 1 });
  assert.deepEqual(parseKey('Backspace|⌫|2'), { code: 'Backspace', label: '⌫', width: 2 });
});

test('media errors become one plain sentence', () => {
  assert.match(mediaError({ name: 'NotAllowedError' }, 'camera'), /Blocked\. Allow the camera/);
  assert.equal(mediaError({ name: 'NotFoundError' }, 'microphone'), 'No microphone found.');
  assert.match(mediaError({ name: 'NotReadableError' }, 'camera'), /busy/);
});

test('dbfs: silence, full scale and half scale', () => {
  assert.equal(dbfs(new Float32Array(128)), -100);
  assert.equal(Math.round(dbfs(new Float32Array(128).fill(1))), 0);
  assert.equal(Math.round(dbfs(new Float32Array(128).fill(0.5))), -6);
});

test('camera and mic are allowed for this origin only, and CSP is otherwise unchanged', () => {
  const headers = readFileSync(new URL('../public/_headers', import.meta.url), 'utf8');
  assert.match(headers, /Permissions-Policy: camera=\(self\), microphone=\(self\), geolocation=\(\)/);
  assert.doesNotMatch(headers, /media-src/);
  assert.match(headers, /frame-ancestors 'none'/);
});
