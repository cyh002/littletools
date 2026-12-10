// Browsers and Cloudflare keep /js/* and CSS for hours, so a changed file must get a new ?v= in every place that
// references it, and that edit changes the referencing file, which then needs a new ?v= too, up to index.html.
// tests/fixtures/module-versions.json records each referenced file's version and content hash.
//   node scripts/module-versions.mjs          check: fail if a file changed but kept its version
//   node scripts/module-versions.mjs --bump   bump every changed file (cascading to importers) and rewrite the lock
import {readFileSync, writeFileSync, readdirSync, statSync, existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {join, dirname, resolve, relative} from 'node:path';
import {fileURLToPath} from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = join(ROOT, 'public');
const LOCK = join(ROOT, 'tests/fixtures/module-versions.json');
// Quoted relative or root-absolute URLs ending in .js/.css?v=N: imports, workers, <script src>, <link href>.
const REF = /(["'])((?:\.{1,2}\/|\/)[\w./-]+\.(?:js|css))\?v=(\d+)\1/g;

function sources(dir = PUBLIC, out = []) {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) { if (f !== 'vendor') sources(p, out); }
    else if (/\.(js|html)$/.test(f)) out.push(p);
  }
  return out;
}
const target = (from, url) => (url.startsWith('/') ? join(PUBLIC, url) : resolve(dirname(from), url));
const sha = (p) => createHash('sha256').update(readFileSync(p)).digest('hex').slice(0, 16);

/** { 'js/labs/sql.js': { v, sha, refs: [files] } } for every versioned reference in public/. */
export function scan() {
  const files = {};
  for (const src of sources()) {
    for (const [, , url, v] of readFileSync(src, 'utf8').matchAll(REF)) {
      const abs = target(src, url);
      if (!existsSync(abs)) continue;
      const key = relative(PUBLIC, abs);
      files[key] ??= { versions: new Set(), refs: new Set() };
      files[key].versions.add(Number(v));
      files[key].refs.add(src);
    }
  }
  for (const [key, f] of Object.entries(files)) files[key] = { v: Math.max(...f.versions), versions: [...f.versions], sha: sha(join(PUBLIC, key)), refs: [...f.refs] };
  return files;
}
const readLock = () => (existsSync(LOCK) ? JSON.parse(readFileSync(LOCK, 'utf8')) : {});

/** Problems: files referenced under two versions, files changed without a bump, and a lock that is out of date. */
export function check() {
  const files = scan(), lock = readLock(), problems = [];
  for (const src of sources()) for (const [, url] of readFileSync(src, 'utf8').matchAll(/(?:from |import\()'(\.{1,2}\/[^'?]+\.js)'/g)) problems.push(`${relative(PUBLIC, src)} imports ${url} without ?v=`);
  for (const [key, f] of Object.entries(files)) {
    if (f.versions.length > 1) problems.push(`${key} is referenced as v=${f.versions.join(' and v=')}`);
    const was = lock[key];
    if (was && was.sha !== f.sha && was.v >= f.v) problems.push(`${key} changed but is still v=${f.v}`);
    else if (!was || was.sha !== f.sha || was.v !== f.v) problems.push(`${key} is not in the lock as v=${f.v}`);
  }
  return problems;
}

function bump() {
  for (let round = 0; round < 50; round++) {
    const files = scan(), lock = readLock(), stale = Object.entries(files).filter(([k, f]) => lock[k] && lock[k].sha !== f.sha && lock[k].v >= f.v);
    if (!stale.length) break;
    for (const [key, f] of stale) {
      const next = Math.max(lock[key].v, f.v) + 1;
      for (const ref of f.refs) {
        const text = readFileSync(ref, 'utf8').replace(REF, (m, q, url, v) => (relative(PUBLIC, target(ref, url)) === key ? `${q}${url}?v=${next}${q}` : m));
        writeFileSync(ref, text);
      }
      console.log(`${key}: v=${f.v} → v=${next}`);
    }
  }
  const files = scan();
  writeFileSync(LOCK, JSON.stringify(Object.fromEntries(Object.entries(files).sort().map(([k, f]) => [k, { v: f.v, sha: f.sha }])), null, 1) + '\n');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--bump')) bump();
  const problems = check();
  if (problems.length) { console.error(problems.join('\n') + '\n\nRun: npm run versions'); process.exit(1); }
  console.log('Script and style versions are up to date.');
}
