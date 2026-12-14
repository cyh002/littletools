import test from 'node:test';
import assert from 'node:assert/strict';
import {tableViews, requestExamples, responseVariants} from '../workers/mock/assets/explorer.js';

test('wrapped records distinguish missing fields, null and nested values',()=>{
  const [view]=tableViews({machines:[{id:1,value:null},{id:2,extra:[1,2]}],count:2});
  assert.deepEqual(view.columns,['id','value','extra']);
  assert.deepEqual(view.rows,[[1,null,undefined],[2,undefined,[1,2]]]);
  assert.equal(view.name,'machines');
  assert.deepEqual(tableViews({a:[],b:[1,null,'N/A']}).map(x=>x.totalRows),[0,3]);
  assert.deepEqual(tableViews({ok:true}).at(0).rows,[['ok',true]]);
  assert.deepEqual(tableViews(null).at(0).rows,[[null]]);
  assert.deepEqual(tableViews([1,{a:2}]).at(0).rows,[[1],[{a:2}]]);
});
test('table rendering is capped without mutating source fixtures',()=>{
  const body=Array.from({length:101},()=>Object.fromEntries(Array.from({length:41},(_,i)=>['key'+i,i])));
  const [v]=tableViews(body);
  assert.equal(v.rows.length,100);
  assert.equal(v.columns.length,40);
  assert.equal(v.totalRows,101);
  assert.equal(v.totalColumns,41);
  assert.equal(Object.keys(body[100]).length,41);
});
test('examples honor method and real base URL without owner tokens or invented request fields',()=>{
  const base='https://mock.chriscyanya.com/m/example';
  for(const method of ['GET','POST','PUT','PATCH','DELETE']){
    const codes=requestExamples({method,path:'/machines/101',body:{id:101}},base);
    const write=['POST','PUT','PATCH'].includes(method);
    for(const code of Object.values(codes)){assert.ok(code.includes(base+'/machines/101'));assert.ok(code.includes(method));assert.ok(!code.includes('Authorization'));assert.ok(!code.includes('"id":101'));}
    assert.equal(codes.Python.includes('json={}'),write);
    assert.equal(codes.JavaScript.includes('JSON.stringify({})'),write);
    assert.equal(codes.cURL.includes("--data '{}'"),write);
    assert.ok(codes.Python.includes('response.text'));
  }
});
test('response variants retain primary, sequential and intermittent fixtures',()=>{
  const e={status:200,body:{ok:true},mode:'sequential',sequence:[{status:503,body:{error:'down'}}]};
  assert.deepEqual(responseVariants(e).map(v=>[v.name,v.response.status]),[['Step 1',200],['Step 2',503]]);
  const f={status:204,body:null,mode:'intermittent',probability:30,failure:{status:429,body:{}}};
  assert.deepEqual(responseVariants(f).map(v=>[v.name,v.response.status]),[['Normal response',204],['Failure (30%)',429]]);
});
