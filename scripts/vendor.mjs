// Build step for Pages: vendor third-party code (no runtime CDN) and stamp the deployed commit.
import {mkdir,copyFile,writeFile,readFile} from 'node:fs/promises';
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
// Scratchpad: locally vendored, lazy-loaded syntax highlighting and formatters.
await mkdir('public/vendor/ruff',{recursive:true});
await mkdir('public/vendor/prettier/plugins',{recursive:true});
for(const name of ['ruff_fmt_web.js','ruff_fmt_bg.js','ruff_fmt_bg.wasm','LICENSE'])await copyFile('node_modules/@wasm-fmt/ruff_fmt/'+name,'public/vendor/ruff/'+name);
for(const name of ['standalone.mjs','LICENSE'])await copyFile('node_modules/prettier/'+name,'public/vendor/prettier/'+name);
for(const name of ['babel','estree','yaml','typescript','html','postcss','markdown'])await copyFile('node_modules/prettier/plugins/'+name+'.mjs','public/vendor/prettier/plugins/'+name+'.mjs');
await copyFile('node_modules/@highlightjs/cdn-assets/es/highlight.min.js','public/vendor/highlight.min.js');
await copyFile('node_modules/@highlightjs/cdn-assets/LICENSE','public/vendor/highlight-LICENSE.txt');
await copyFile('node_modules/sql-formatter/LICENSE','public/vendor/sql-formatter-LICENSE.txt');
const sqlFormat=await readFile('node_modules/sql-formatter/dist/sql-formatter.min.js','utf8');
await writeFile('public/vendor/sql-formatter.mjs','const module={exports:{}};const exports=module.exports;\n'+sqlFormat+'\nexport default module.exports;\n');
// Files: lazy local PDF and native-stream ZIP bundles. No runtime CDN or workers.
await copyFile('node_modules/pdf-lib/dist/pdf-lib.esm.min.js','public/vendor/pdf-lib.mjs');
await copyFile('node_modules/pdf-lib/LICENSE.md','public/vendor/pdf-lib-LICENSE.md');
await copyFile('node_modules/@zip.js/zip.js/LICENSE','public/vendor/zip-LICENSE.txt');
const zipCode=await readFile('node_modules/@zip.js/zip.js/dist/zip-native.min.js','utf8');
await writeFile('public/vendor/zip-native.mjs','const module={exports:{}};const exports=module.exports;\n'+zipCode+'\nexport default module.exports;\n');
// QPDF 12.2.0, isolated in a disposable local worker. No runtime CDN.
await copyFile('node_modules/@neslinesli93/qpdf-wasm/dist/qpdf.js','public/vendor/qpdf.js');
await copyFile('node_modules/@neslinesli93/qpdf-wasm/dist/qpdf.wasm','public/vendor/qpdf.wasm');
await copyFile('node_modules/@neslinesli93/qpdf-wasm/LICENSE','public/vendor/qpdf-wrapper-LICENSE.txt');
// Characters: FIGlet browser engine and three local fonts, loaded only on demand.
await mkdir('public/vendor/figlet/fonts',{recursive:true});
for(const name of ['figlet.mjs','figlet-CP8UBLgW.js'])await copyFile('node_modules/figlet/dist/'+name,'public/vendor/figlet/'+name);
for(const name of ['Standard','Small','Slant'])await copyFile('node_modules/figlet/fonts/'+name+'.flf','public/vendor/figlet/fonts/'+name+'.flf');
await copyFile('node_modules/figlet/LICENSE.txt','public/vendor/figlet/LICENSE.txt');
// Dimensions: lazy, locally bundled GLB geometry loader.
await (await import('esbuild')).build({entryPoints:['scripts/dimensions-model-entry.mjs'],bundle:true,format:'esm',minify:true,outfile:'public/vendor/dimensions-model.mjs'});
await copyFile('node_modules/three/LICENSE','public/vendor/three-LICENSE.txt');
let sha=process.env.CF_PAGES_COMMIT_SHA||process.env.BUILD_SHA||'';
if(!sha){try{sha=execSync('git rev-parse HEAD',{stdio:['ignore','pipe','ignore']}).toString().trim();}catch{sha='unknown';}}
await writeFile('public/version.json',JSON.stringify({service:'pages',sha})+'\n');
