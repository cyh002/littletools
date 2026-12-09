import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// A browser that keeps an old module next to new HTML draws a broken page (it happened to VRAM).
test('scripts and styles are served no-cache', () => {
  const headers = readFileSync(new URL('../public/_headers', import.meta.url), 'utf8');
  assert.match(headers, /^\/js\/\*\n\s+Cache-Control: no-cache/m);
  assert.match(headers, /^\/\*\.css\n\s+Cache-Control: no-cache/m);
});

test('every lab import in app.js carries a version', () => {
  const app = readFileSync(new URL('../public/js/app.js', import.meta.url), 'utf8');
  for (const [, path] of app.matchAll(/from '(\.\/labs\/[^']+)'/g)) assert.match(path, /\?v=\d+$/, path);
});
