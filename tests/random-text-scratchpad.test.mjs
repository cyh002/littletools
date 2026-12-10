import test from 'node:test';
import assert from 'node:assert/strict';
import {randomText,randomString,textAlphabets,validateTextBatch,bufferedRandom} from '../public/js/labs/random-text.js';
import {validateScratch,scratchText} from '../public/js/scratchpad.js';
const first=()=>0;
test('sentences have exact whitespace-separated word counts for small lengths and large boundary lengths',()=>{for(const words of [...Array.from({length:100},(_,i)=>i+1),101,1000,9999,10000]){const s=randomText({words},first);assert.equal(s.split(' ').length,words);assert.match(s,/\.$/);}});
test('optional extras do not alter word count and punctuation can be disabled',()=>{const s=randomText({words:5,letters:true,digits:true,symbols:true,punctuation:false},first);assert.equal(s.split(' ').length,5);assert.match(s,/A0!$/);assert.throws(()=>randomText({words:10001},first));});
test('character generator honors exact length and all selected sets',()=>{const s=randomString({length:12,lower:true,upper:true,digits:true,symbols:true},first);assert.equal(s.length,12);for(const a of Object.values(textAlphabets))assert.ok([...s].some(c=>a.includes(c)));assert.throws(()=>randomString({length:2},first));assert.throws(()=>randomString({length:3,lower:false,upper:false,digits:false,symbols:false},first));});
test('scratchpad validates storage and exports markdown checklist as plain text',()=>{const s=validateScratch({notes:'<script>test</script>',tasks:[null,{text:'Verify',done:true},{text:'Next',done:false}]});assert.equal(scratchText(s),'<script>test</script>\n\n- [x] Verify\n- [ ] Next');assert.equal(validateScratch({notes:'a'.repeat(21000)}).notes.length,20000);});

test('batch limit rejects excess and supports 100,000 words',()=>{assert.equal(validateTextBatch(10000,10),100000);assert.throws(()=>validateTextBatch(10000,11));assert.throws(()=>validateTextBatch(1,101));const random=bufferedRandom(pool=>pool.fill(42));assert.equal(random(10),2);assert.equal(randomText({words:10000},random).split(' ').length,10000);});
