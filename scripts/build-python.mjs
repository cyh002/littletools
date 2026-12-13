import {build} from 'esbuild';
import {mkdir,copyFile} from 'node:fs/promises';
const dest='workers/python/assets/embed/vendor';
await mkdir(dest+'/ruff',{recursive:true});
await build({entryPoints:['workers/python/editor.js'],bundle:true,format:'esm',minify:true,legalComments:'inline',outfile:dest+'/editor.js'});
for(const name of ['ruff_fmt_web.js','ruff_fmt_bg.js','ruff_fmt_bg.wasm','LICENSE']) await copyFile('node_modules/@wasm-fmt/ruff_fmt/'+name,dest+'/ruff/'+name);
