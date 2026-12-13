import test from 'node:test';
import assert from 'node:assert/strict';
import { endpoints, parseRoutes, formatRoutes } from '../workers/mock/assets/endpoints.js';
import { start } from './e2e/replica.mjs';

const fixture=[
 {method:'GET',path:'/seq',status:503,body:{},mode:'sequential',sequence:[{status:502,body:'oops',format:'text'},{status:200,body:{ok:true}}]},
 {method:'GET',path:'/repeat',status:500,body:{},mode:'sequential',sequence:[{status:200,body:{}}],repeat:true},
 {method:'GET',path:'/raw',status:200,body:'  {broken\n',format:'text',headers:{'Content-Type':'application/json','Retry-After':'2','X-Request-ID':'demo'}},
 {method:'GET',path:'/html',status:502,body:'<h1>maintenance</h1>',format:'html'},
 {method:'GET',path:'/never',status:200,body:{},mode:'intermittent',probability:0,failure:{status:503,body:{}}},
 {method:'GET',path:'/always',status:200,body:{},mode:'intermittent',probability:100,failure:{status:429,body:{}}},
 {method:'GET',path:'/delay',status:200,body:{},delay:100},
 {method:'GET',path:'/legacy',status:200,body:{ok:true}},
];
test('advanced roundtrip and reserved headers, bounds and legacy format',()=>{
 assert.deepEqual(parseRoutes(formatRoutes(fixture)),endpoints(fixture));
 assert.equal(formatRoutes([fixture.at(-1)]),'GET,/legacy,200,{"ok":true}');
 const base=fixture.at(-1);
 for(const patch of [{delay:30001},{delay:-1},{delay:1.5},{format:'text',body:{}},{headers:{'Set-Cookie':'evil'}},{headers:{'Content-Security-Policy':'none'}},{headers:{'X-Mock-Remaining':'100'}},{headers:{'X-Frame-Options':'ALLOW'}},{headers:{'Content-Type':'application/javascript'}},{headers:{'Retry-After':'bad\r\nheader'}},{mode:'intermittent',probability:101,failure:{status:200,body:{}}},{mode:'sequential',sequence:[]}]) assert.throws(()=>endpoints([{...base,...patch}]));
 assert.throws(()=>endpoints([{...base,mode:'sequential',sequence:[{status:200,body:'x'.repeat(16384)}]}]),/16 KiB/);
});
test('real Durable Object: atomic sequences, isolation, reset, raw, probability and bounded delay',async()=>{
 const mf=await start({port:0}),origin='https://mock.chriscyanya.com';
 const req=(path,init)=>mf.dispatchFetch(origin+path,init);
 const create=async()=>{
  const r=await req('/api/create',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json','CF-Connecting-IP':'203.0.113.10'},body:JSON.stringify({challenge:'pass.create_mock.mock.chriscyanya.com',endpoints:fixture})});
  assert.equal(r.status,201);return r.json();
 };
 try{
  const a=await create(),b=await create();
  const get=(p,id=a.id)=>req('/m/'+id+p);
  const manage=(method='GET',body,headers={Origin:origin})=>req('/api/session/'+a.id,{method,headers:{Authorization:'Bearer '+a.token,'Content-Type':'application/json',...headers},...(body?{body:JSON.stringify(body)}:{})});
  const sequence=await Promise.all([get('/seq'),get('/seq'),get('/seq')]);assert.deepEqual(sequence.map(r=>r.status).sort((a,b)=>a-b),[200,502,503]);
  assert.equal((await get('/seq')).status,200);assert.equal((await get('/seq',b.id)).status,503);
  for(const status of [500,200,500])assert.equal((await get('/repeat')).status,status);
  for(let i=0;i<3;i++){assert.equal((await get('/never')).status,200);assert.equal((await get('/always')).status,429);}
  const raw=await get('/raw');assert.equal(await raw.text(),fixture[2].body);assert.equal(raw.headers.get('content-type'),'application/json');assert.equal(raw.headers.get('retry-after'),'2');await assert.rejects((await get('/raw')).json(),SyntaxError);
  const html=await get('/html');assert.equal(await html.text(),fixture[3].body);assert.match(html.headers.get('content-type'),/^text\/html/);assert.equal(html.headers.get('content-disposition'),'attachment');assert.match(html.headers.get('content-security-policy'),/sandbox/);
  assert.equal((await manage('PATCH',{key:'GET /seq'},{Origin:origin,Authorization:'Bearer wrong'})).status,401);
  const reset=await manage('PATCH',{key:'GET /seq'});assert.equal(reset.status,200);assert.equal((await reset.json()).positions['GET /seq'],0);
  assert.equal((await get('/seq')).status,503);assert.equal((await get('/legacy')).status,200);
  const t=Date.now(), delayed=await Promise.all(Array.from({length:4},()=>get('/delay')));assert.ok(Date.now()-t>=90);assert.deepEqual(delayed.map(r=>r.status).sort((a,b)=>a-b),[200,200,200,429]);
  const state=await manage('GET',undefined,{'Sec-Fetch-Site':'same-origin'});assert.equal(state.status,200);const history=(await state.json()).history;assert.ok(history.length<=20);assert.equal(history.at(-1).choice,'delay limit');
  assert.equal((await manage('GET',undefined,{})).status,403);
 }finally{await mf.dispose();}
});
