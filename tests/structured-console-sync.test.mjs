import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
test('isolated workers ship identical console renderers',()=>{
 const source=readFileSync('public/js/console.js','utf8');
 for(const path of ['workers/python/assets/embed','workers/mock/assets','workers/mcp/assets','workers/live-webhook/assets'])assert.equal(readFileSync(path+'/console.js','utf8'),source,path);
});
