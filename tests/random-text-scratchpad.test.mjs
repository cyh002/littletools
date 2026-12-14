import test from 'node:test';
import assert from 'node:assert/strict';
import {randomText,randomString,textAlphabets,validateTextBatch,bufferedRandom} from '../public/js/labs/random-text.js';
import {validateScratch,scratchText,noteIndent} from '../public/js/scratchpad.js';
import {fencedBlocks,beautifyFences,language} from '../public/js/scratch-code.js';
const first=()=>0;
test('sentences have exact whitespace-separated word counts for small lengths and large boundary lengths',()=>{for(const words of [...Array.from({length:100},(_,i)=>i+1),101,1000,9999,10000]){const s=randomText({words},first);assert.equal(s.split(' ').length,words);assert.match(s,/\.$/);}});
test('optional extras do not alter word count and punctuation can be disabled',()=>{const s=randomText({words:5,letters:true,digits:true,symbols:true,punctuation:false},first);assert.equal(s.split(' ').length,5);assert.match(s,/A0!$/);assert.throws(()=>randomText({words:10001},first));});
test('character generator honors exact length and all selected sets',()=>{const s=randomString({length:12,lower:true,upper:true,digits:true,symbols:true},first);assert.equal(s.length,12);for(const a of Object.values(textAlphabets))assert.ok([...s].some(c=>a.includes(c)));assert.throws(()=>randomString({length:2},first));assert.throws(()=>randomString({length:3,lower:false,upper:false,digits:false,symbols:false},first));});
test('scratchpad validates storage and exports markdown checklist as plain text',()=>{const s=validateScratch({notes:'<script>test</script>',tasks:[null,{text:'Verify',done:true},{text:'Next',done:false}]});assert.equal(scratchText(s),'<script>test</script>\n\n- [x] Verify\n- [ ] Next');assert.equal(validateScratch({notes:'a'.repeat(21000)}).noteTabs[0].text.length,20000);});

test('batch limit rejects excess and supports 100,000 words',()=>{assert.equal(validateTextBatch(10000,10),100000);assert.throws(()=>validateTextBatch(10000,11));assert.throws(()=>validateTextBatch(1,101));const random=bufferedRandom(pool=>pool.fill(42));assert.equal(random(10),2);assert.equal(randomText({words:10000},random).split(' ').length,10000);});

test('legacy notes migrate and multi-note storage retains titles, active index and limits',()=>{
  const s=validateScratch({notes:'legacy',tasks:[]});assert.deepEqual(s.noteTabs,[{name:'Notes',text:'legacy'}]);
  const tabs=Array.from({length:12},(_,i)=>({name:'Tab '+i,text:'body '+i}));const m=validateScratch({noteTabs:tabs,activeNote:99});assert.equal(m.noteTabs.length,10);assert.equal(m.activeNote,9);assert.match(scratchText(m),/## Tab 0\n\nbody 0/);
});
test('beautify only replaces supported closed fences; failed and unclosed blocks remain raw',async()=>{
  const fence='\x60'.repeat(3),source='Before\n'+fence+'json\n{"x":1}\n'+fence+'\n\n'+fence+'python\nbad\n'+fence+'\n'+fence+'unknown\nx\n'+fence+'\n'+fence+'sql\nSELECT 1';
  assert.equal(fencedBlocks(source).length,3);
  const r=await beautifyFences(source,async(raw,lang)=>{if(lang==='json')return '{\n  "x": 1\n}\n';if(lang==='python')throw Error('bad');return null;});
  assert.equal(r.changed,1);assert.equal(r.failed,1);assert.equal(r.skipped,1);assert.ok(r.text.endsWith('sql\nSELECT 1'));assert.ok(r.text.includes('python\nbad\n'));assert.equal(language('yml'),'yaml');
});

test('Scratchpad Tab inserts four spaces and selected lines indent or outdent without changing other lines',()=>{
  const apply=(text,r)=>text.slice(0,r.from)+r.value+text.slice(r.to);
  assert.deepEqual(noteIndent('abc',1,1),{from:1,to:1,value:'    ',start:5,end:5});
  const text='one\ntwo\nthree',r=noteIndent(text,0,8);assert.equal(apply(text,r),'    one\n    two\nthree');assert.equal(r.end,16);
  const indented=apply(text,r),back=noteIndent(indented,r.start,r.end,true);assert.equal(apply(indented,back),text);assert.equal(back.end,8);
  assert.equal(apply('  one',noteIndent('  one',1,1,true)),'one');
  assert.equal(apply('\tone',noteIndent('\tone',2,2,true)),'one');
});
