import {test} from 'node:test';
import assert from 'node:assert/strict';
import {splitOutput} from '../workers/python/assets/embed/console.js';
test('mixed output preserves raw text and exact JSON number/key spellings',()=>{
 const text='start\nResponse: {"x":9007199254740993,"x":2,"a":[true,null,"}"]}\nend\n';
 const blocks=splitOutput(text);assert.equal(blocks.map(b=>b.raw).join(''),text);
 const tree=blocks.find(b=>b.kind==='json').nodes[0];assert.equal(tree.children[0].text,'9007199254740993');assert.equal(tree.children[1].key,'"x"');assert.equal(tree.children[2].children[2].text,'"}"');
});
test('invalid and over-complex output stays raw',()=>{
 for(const text of ['{broken}\n','{"x":1} trailing\n','['.repeat(42)+'0'+']'.repeat(42),JSON.stringify(Array(2600).fill(1))])assert.ok(splitOutput(text).every(b=>!b.kind));
});
test('XML boundaries preserve attributes, mixed text and entities',()=>{
 const raw='<?xml version="1.0"?>\n<root a=">"><x/>before &amp; after<!-- c --></root>';
 const text='start\n'+raw+'\nend';
 const blocks=splitOutput(text,xml=>xml===raw);
 assert.equal(blocks.map(b=>b.raw).join(''),text);assert.equal(blocks.find(b=>b.kind==='xml').raw,raw);
});
