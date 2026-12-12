import test from 'node:test';
import assert from 'node:assert/strict';
import {analyze,role,transform,LIMIT,frequencyGroup,previewDiff,phraseMatches} from '../public/js/labs/word-core.js';
test('count and preserve Unicode token offsets',()=>{const s="Café — don't 你好 42";const a=analyze(s);assert.equal(a.words,4);for(const t of a.tokens)assert.equal(s.slice(t.start,t.end),t.text);assert.equal(a.characters,[...s].length);});
test('phrase counts and logical words',()=>{const a=analyze('You know, um, you know. Not the same. Basically.',['you know']);assert.equal(a.fillers.length,4);assert.equal(a.fillerFrequency.find(x=>x[0]==='you know')[1],2);assert.equal(role(a.tokens.find(t=>t.key==='not')),'logic');assert.equal(role(a.tokens.find(t=>t.key==='the')),'muted');});
test('exact transforms and limit',()=>{assert.equal(transform('Hello — world','deai'),'Hello, world');assert.equal(transform('Hello World','snake'),'hello_world');assert.equal(transform('a.a','replace','.',':'),'a:a');assert.throws(()=>analyze('x'.repeat(LIMIT+1)));});

test('frequency bands, literal preview and custom phrases',()=>{
 const a=analyze('the hello hello');
 assert.equal(frequencyGroup(a.tokens[0],1),0);
 for(const [n,g] of [[1,1],[2,2],[3,3],[5,4],[8,5],[13,6]])assert.equal(frequencyGroup(a.tokens[1],n),g);
 const [before,after]=previewDiff('Hello','hello');
 assert.equal(before.filter(x=>x.changed).map(x=>x.text).join(''),'H');
 assert.equal(after.filter(x=>x.changed).map(x=>x.text).join(''),'h');
 assert.equal(phraseMatches('the hello hello',a.tokens,'hello').length,2);
 assert.equal(transform('“Hello”','quotes'),'"Hello"');
 assert.equal(transform('**Hello**','bold'),'Hello');
});
