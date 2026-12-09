// Build step for Pages: vendor third-party code (no runtime CDN) and stamp the deployed commit.
import {mkdir,copyFile,writeFile} from 'node:fs/promises';
import {execSync} from 'node:child_process';
await mkdir('public/vendor',{recursive:true});
const files=[
  // SQL: SQLite WASM
  ['sql.js/dist/sql-wasm.js','sql-wasm.js'],['sql.js/dist/sql-wasm.wasm','sql-wasm.wasm'],['sql.js/LICENSE','sql.js-LICENSE.txt'],
  // Convert: spreadsheets (SheetJS), Markdown (marked), HEIC photos (libheif WASM, run in /js/heic-worker.js)
  ['xlsx/xlsx.mjs','xlsx.mjs'],['xlsx/LICENSE','xlsx-LICENSE.txt'],
  ['marked/lib/marked.esm.js','marked.esm.js'],['marked/LICENSE','marked-LICENSE.txt'],
  ['libheif-js/libheif-wasm/libheif.js','libheif.js'],['libheif-js/libheif-wasm/libheif.wasm','libheif.wasm'],['libheif-js/libheif-wasm/LICENSE','libheif-LICENSE.txt'],
];
for (const [from,to] of files) await copyFile('node_modules/'+from,'public/vendor/'+to);
let sha=process.env.CF_PAGES_COMMIT_SHA||process.env.BUILD_SHA||'';
if(!sha){try{sha=execSync('git rev-parse HEAD',{stdio:['ignore','pipe','ignore']}).toString().trim();}catch{sha='unknown';}}
await writeFile('public/version.json',JSON.stringify({service:'pages',sha})+'\n');
