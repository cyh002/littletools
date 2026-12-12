import test from 'node:test';
import assert from 'node:assert/strict';
import {emojis,symbols} from '../public/js/labs/characters-data.js';
import {art,findItems,frame,ansi,rasterAscii,asciiOnly} from '../public/js/labs/characters-core.js';
test('Unicode catalogue retains fully qualified sequences, names and keywords',()=>{
 assert.equal(emojis.length,3953);assert.equal(new Set(emojis.map(r=>r[0])).size,emojis.length);assert.equal(symbols.length,5115);
 assert.ok(findItems(emojis,'jellyfish').some(r=>r[0]==='🪼'));
 assert.ok(findItems(emojis,'u+1fabc').some(r=>r[0]==='🪼'));
 assert.ok(emojis.some(r=>r[0].includes('\u200d')&&r[0].includes('🏽')));
 assert.ok(findItems(emojis,'','Rare').length>30);
 assert.ok(findItems(symbols,'box drawings').length>100);
 assert.ok(findItems(symbols,'','All',true).every(r=>asciiOnly(r[0])));
 assert.ok(art.every(r=>asciiOnly(r[0])));
});
test('frames, ANSI quoting and image rasterization',()=>{
 assert.equal(frame('abc\nx','ascii'),'+-----+\n| abc |\n| x   |\n+-----+');
 assert.throws(()=>frame('🪼'));
 assert.equal(ansi("a'b",32,true,'bash'),"printf '\\033[1;32m%s\\033[0m\\n' 'a'\\''b'");
 assert.match(ansi('hello',32,false,'python'),/\\x1b\[32mhello/);
 assert.equal(rasterAscii([0,0,0,255,255,255,255,255],2,1),' @');
 assert.equal(rasterAscii([0,0,0,255,255,255,255,255],2,1,true),'@ ');
});
