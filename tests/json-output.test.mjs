import test from 'node:test';
import assert from 'node:assert/strict';
import {init} from '../public/js/labs/json.js';

class Element {
  constructor(tag='div',text=''){this.tagName=tag;this.textContent=text;this.childNodes=[];this.value='';this.hidden=false;this.disabled=false;this.dataset={};}
  get childElementCount(){return this.childNodes.filter(x=>typeof x==='object').length;}
  append(...args){this.childNodes.push(...args);}
  replaceChildren(...args){this.childNodes=[...args];}
  querySelectorAll(tag){return this.childNodes.flatMap(x=>x instanceof Element?[...(x.tagName===tag?[x]:[]),...x.querySelectorAll(tag)]:[]);}
  querySelector(tag){return this.querySelectorAll(tag)[0]??null;}
  addEventListener(){}
  setAttribute(){}
  removeAttribute(){}
  focus(){}
  setSelectionRange(){}
}
function setup(tree=true){
  const ids=['in','out','path','path-out','path-status','status','stats','indent','format','minify','sort','escape','copy','download','swap','view','expand','collapse'];
  if(tree)ids.push('tree');
  const fields=Object.fromEntries(ids.map(id=>['json-'+id,new Element()]));
  fields['json-indent'].value='2';
  globalThis.document={getElementById:id=>fields[id]??null,createElement:tag=>new Element(tag)};
  init();
  return Object.fromEntries(Object.entries(fields).map(([id,v])=>[id.slice(5),v]));
}
test('sample output visible; nested tree and raw toggle work',()=>{
  const f=setup();
  assert.equal(f.tree.hidden,false);assert.equal(f.out.hidden,true);
  assert.ok(f.tree.childElementCount>0);assert.ok(f.out.value.includes('ord_1042'));
  f.view.onclick();assert.equal(f.out.hidden,false);assert.equal(f.tree.hidden,true);
  f.view.onclick();assert.equal(f.out.hidden,true);assert.equal(f.tree.hidden,false);
  f.collapse.onclick();assert.ok(f.tree.querySelectorAll('details').every(x=>!x.open));
  f.expand.onclick();assert.ok(f.tree.querySelectorAll('details').every(x=>x.open));
});
test('format, minify and primitive values have output',()=>{
  const f=setup();f.in.value='{"a":1,"b":[true,null]}';f.format.onclick();
  assert.equal(f.out.value,JSON.stringify({a:1,b:[true,null]},null,2));assert.equal(f.tree.hidden,false);
  f.minify.onclick();assert.equal(f.out.value,'{"a":1,"b":[true,null]}');assert.equal(f.out.hidden,false);
  f.in.value='null';f.format.onclick();assert.equal(f.out.value,'null');assert.ok(f.tree.childElementCount);
});
test('large trees fall back to full raw output',()=>{
  const f=setup();const value=Array.from({length:3500},(_,i)=>i);f.in.value=JSON.stringify(value);f.format.onclick();
  assert.equal(f.out.hidden,false);assert.equal(f.tree.hidden,true);
  assert.deepEqual(JSON.parse(f.out.value),value);assert.ok(f.stats.textContent.includes('raw output'));
});
test('invalid input clears old output and valid input recovers',()=>{
  const f=setup();f.in.value='{broken';f.format.onclick();
  assert.equal(f.out.value,'');assert.equal(f.out.hidden,false);assert.equal(f.copy.disabled,true);
  f.in.value='{"recovered":true}';f.format.onclick();
  assert.equal(f.copy.disabled,false);assert.ok(f.out.value.includes('recovered'));assert.equal(f.tree.hidden,false);
});
test('missing tree element still permits raw formatting',()=>{
  const f=setup(false);assert.equal(f.out.hidden,false);assert.ok(f.out.value.includes('ord_1042'));
  f.in.value='{"test":42}';f.format.onclick();assert.equal(f.out.value,'{\n  "test": 42\n}');
});
