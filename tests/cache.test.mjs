import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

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

// Cloudflare still caches /js/* for 4 hours, so a worker script needs a version in its URL too:
// an old SQL engine next to the new schema cards left every card with no columns.
test('every worker script URL carries a version', () => {
  const { readdirSync } = require('node:fs');
  const dir = new URL('../public/js/labs/', import.meta.url);
  let found = 0;
  for (const f of readdirSync(dir)) {
    const src = readFileSync(new URL(f, dir), 'utf8');
    for (const [, url] of src.matchAll(/new Worker\('([^']+)'/g)) { found++; assert.match(url, /\?v=\d+$/, `${f}: ${url}`); }
  }
  assert.ok(found >= 3);
});

// Browsers keep /js/* for hours. A file imported under two versions loads twice (two module instances, so shared
// state such as the copy-history listener in ui.js is split), and an unchanged app.js URL serves stale imports.
test('each script is imported under a single version across the site', () => {
  const { readdirSync, statSync } = require('node:fs');
  const versions = new Map();
  const walk = (dir) => { for (const f of readdirSync(dir)) { const p = new URL(f, dir); if (statSync(p).isDirectory()) walk(new URL(f + '/', dir)); else if (f.endsWith('.js')) {
    const src = readFileSync(p, 'utf8');
    for (const [, path, v] of src.matchAll(/from '\.{1,2}\/(?:labs\/)?([\w.-]+\.js)\?v=(\d+)'/g)) { if (!versions.has(path)) versions.set(path, new Set()); versions.get(path).add(v); }
  } } };
  walk(new URL('../public/js/', import.meta.url));
  for (const [path, set] of versions) assert.equal(set.size, 1, path + ' imported as v=' + [...set].join(', v='));
  assert.ok(versions.size >= 10);
});

// A changed script or stylesheet keeps its old URL only at the cost of stale code for hours (see #70/#71).
test('every changed script and stylesheet has a new version (npm run versions)', async () => {
  const { check } = await import('../scripts/module-versions.mjs');
  assert.deepEqual(check(), []);
});

// Copy history only hears copies routed through ui.js; any other clipboard write must record or say why not.
test('every clipboard write feeds the copy history or is marked as excluded', () => {
  const { readdirSync, statSync } = require('node:fs');
  const walk = (dir, out = []) => { for (const f of readdirSync(dir)) { const p = new URL(f, dir); if (statSync(p).isDirectory()) walk(new URL(f + '/', dir), out); else if (f.endsWith('.js')) out.push(p); } return out; };
  for (const p of walk(new URL('../public/js/', import.meta.url))) {
    if (p.pathname.endsWith('/js/ui.js')) continue;
    const src = readFileSync(p, 'utf8');
    const writes = /navigator\.clipboard\.writeText|[^\w.]copy\(/.test(src.replace(/copyWithFeedback\(/g, ''));
    // Color's local copy() delegates to the shared, history-recording fallback helper.
    // Keep scanning direct clipboard writes even when that helper is imported.
    const delegated = !/navigator\.clipboard\.writeText/.test(src)
      && /import \{ copyWithFallback as copyWithFeedback \} from '\.\/clipboard\.js\?v=\d+'/.test(src)
      && /function copy\(btn,text\)\{return copyWithFeedback\(btn,text,\{fallback:[^}]+\}\);\}/.test(src);
    if (writes) assert.ok(delegated || /recordCopy\(|copy-history: excluded/.test(src), p.pathname + ' writes to the clipboard without recordCopy');
  }
});
