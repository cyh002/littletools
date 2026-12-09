// Build step for Pages: vendor SQL WASM (no runtime CDN) and stamp the deployed commit.
import {mkdir,copyFile,writeFile} from 'node:fs/promises';
import {execSync} from 'node:child_process';
await mkdir('public/vendor',{recursive:true});
for (const name of ['sql-wasm.js','sql-wasm.wasm']) await copyFile('node_modules/sql.js/dist/'+name,'public/vendor/'+name);
await copyFile('node_modules/sql.js/LICENSE','public/vendor/sql.js-LICENSE.txt');
let sha=process.env.CF_PAGES_COMMIT_SHA||process.env.BUILD_SHA||'';
if(!sha){try{sha=execSync('git rev-parse HEAD',{stdio:['ignore','pipe','ignore']}).toString().trim();}catch{sha='unknown';}}
await writeFile('public/version.json',JSON.stringify({service:'pages',sha})+'\n');
