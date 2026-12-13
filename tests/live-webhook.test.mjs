import test from 'node:test';
import assert from 'node:assert/strict';
import {TTL,HOUR,MAX_BODY,shape,redact,capture,options,reserve,readBounded,digest,same} from '../workers/live-webhook/core.js';
import worker,{Hook,Registry} from '../workers/live-webhook/index.js';
test('shape hides values and preserves nested types',()=>{
  const v={event:'test',data:{ok:true,count:4,items:[{name:'a'}]},nothing:null};
  assert.deepEqual(shape(v),{event:'string',data:{ok:'boolean',count:'number',items:[{name:'string'}]},nothing:'null'});
});
test('shape mode does not include body or header and query values',()=>{
  const e=capture({method:'POST',headers:[['content-type','application/json'],['authorization','secret'],['cf-connecting-ip','1.2.3.4']],query:[['secret','hidden']],body:'{"name":"Alice"}',bytes:16,mode:'shape',at:1});
  assert.equal(e.body,null);assert.deepEqual(e.shape,{name:'string'});
  assert.equal(e.headers.authorization,'[hidden]');assert.equal(e.headers['content-type'],'[hidden]');
  assert.equal(e.headers['cf-connecting-ip'],undefined);assert.deepEqual(e.query,[['secret','[hidden]']]);
});
test('preview redacts key-based secrets and restricts header values',()=>{
  const e=capture({method:'POST',headers:[['content-type','application/json'],['x-api-key','private'],['x-custom','unknown']],query:[['token','t'],['page','1']],body:'{"token":"abc","data":{"email":"a@example.com","ok":true}}',bytes:70,mode:'preview',at:1});
  assert.deepEqual(JSON.parse(e.body),{token:'[redacted]',data:{email:'[redacted]',ok:true}});
  assert.equal(e.headers['x-api-key'],'[hidden]');assert.equal(e.headers['x-custom'],'[hidden]');
  assert.equal(e.headers['content-type'],'application/json');assert.deepEqual(e.query,[['token','[hidden]'],['page','1']]);
});
test('URL-encoded form fields and repeated values are inferred',()=>{
  const e=capture({method:'POST',headers:[['content-type','application/x-www-form-urlencoded']],query:[],body:'name=demo&tag=a&tag=b&token=secret',bytes:40,mode:'preview',at:1});
  assert.equal(e.format,'form');assert.deepEqual(e.shape,{name:'string',tag:['string'],token:'string'});
  assert.equal(JSON.parse(e.body).token,'[redacted]');
});
test('prototype keys are data, never mutate prototypes',()=>{
  const v=JSON.parse('{"__proto__":{"x":1},"constructor":"foo"}');
  assert.equal(Object.getPrototypeOf(redact(v)),Object.prototype);
  assert.equal(Object.hasOwn(shape(v),'__proto__'),true);assert.equal({}.x,undefined);
});
test('configuration accepts only bounded JSON object and permitted status',()=>{
  assert.deepEqual(options({mode:'shape',status:202}),{mode:'shape',status:202,response:{ok:true}});
  assert.throws(()=>options({mode:'preview',status:302}));
  assert.throws(()=>options({mode:'shape',status:200,response:{big:'x'.repeat(1024)}}));
  assert.throws(()=>options({mode:'shape',status:200,response:[]}));
});
test('quota allows ten creations per IP per hour, 100 active and 300 per day', () => {
  let state;
  for (let i = 0; i < 10; i++) state = reserve(state, 'ip', 1, 'id' + i).state;
  const networkLimit = reserve(state, 'ip', HOUR - 90000, 'extra');
  assert.match(networkLimit.reason, /This network reached 10/);
  assert.equal(networkLimit.retryAfter, 90);
  assert.ok(reserve(state, 'ip', HOUR, 'later').state);

  state = undefined;
  for (let i = 0; i < 100; i++) state = reserve(state, 'ip' + i, 1, 'id' + i).state;
  const activeLimit = reserve(state, 'other', 1001, 'extra');
  assert.match(activeLimit.reason, /All webhook slots/);
  assert.equal(activeLimit.retryAfter, TTL / 1000 - 1);
  assert.match(reserve(state, 'other', HOUR + 1, 'still-active').reason, /All webhook slots/);
  // A full-day session makes the active cap stricter than the daily cap.
  // Seed the daily counter independently to test that safeguard as well.
  state = {...state, daily: 300, active: []};
  const dailyLimit = reserve(state, 'next', 3 * HOUR + 1, 'extra');
  assert.match(dailyLimit.reason, /daily creation limit/);
  assert.equal(dailyLimit.retryAfter, 21 * 3600);
  assert.ok(reserve(state, 'next', 24 * HOUR, 'next-day').state);
});

test('registry returns the remaining wait time without consuming a denied reservation', async () => {
  const ctx = fakeContext(), registry = new Registry(ctx);
  const request = (id, now) => new Request('https://internal/reserve', {
    method: 'POST', body: JSON.stringify({ id, ip: 'network', now }),
  });
  for (let i = 0; i < 10; i++) assert.equal((await registry.fetch(request(String(i), 1))).status, 200);
  const response = await registry.fetch(request('extra', HOUR - 90000));
  assert.equal(response.status, 429);
  assert.equal(response.headers.get('Retry-After'), '90');
  assert.match((await response.json()).error, /Try again in about 2 minutes/);
  assert.equal((await ctx.storage.get('limits')).daily, 10);
  assert.equal((await registry.fetch(request('next-hour', HOUR))).status, 200);
});
test('bounded stream rejects oversized requests even without Content-Length',async()=>{
  await assert.rejects(readBounded(new Request('https://example.com',{method:'POST',body:'x'.repeat(MAX_BODY+1)}),MAX_BODY));
  const a=await readBounded(new Request('https://example.com',{method:'POST',body:'hello'}),MAX_BODY);assert.equal(a.length,5);
});
test('listener tokens are hashed and compared exactly',async()=>{
  const a=await digest('secret'),b=await digest('other');assert.equal(a.length,64);assert.equal(same(a,a),true);assert.equal(same(a,b),false);
});
function fakeContext(){
  const map=new Map(),sent=[],ws={readyState:1,send:v=>sent.push(JSON.parse(v)),close(){this.readyState=3;}};
  const storage={get:async k=>structuredClone(map.get(k)),put:async(k,v)=>map.set(k,structuredClone(v)),delete:async k=>map.delete(k),setAlarm:async()=>{},deleteAlarm:async()=>{},deleteAll:async()=>map.clear()};
  storage.transaction=async fn=>fn(storage);
  return {storage,map,sent,ws,getWebSockets:()=>ws.readyState===1?[ws]:[]};
}
test('hook relay stores only configuration, and stops after 50 or expiry',async()=>{
  const ctx=fakeContext(),hook=new Hook(ctx),secret='sensitive-example';
  await hook.fetch(new Request('https://internal/init',{method:'POST',body:JSON.stringify({mode:'preview',status:202,response:{ok:true},hash:'hash',expires:Date.now()+TTL,count:49})}));
  const req=()=>new Request('https://hooks.chriscyanya.com/w/abc',{method:'POST',body:JSON.stringify({message:secret})});
  assert.equal((await hook.fetch(req())).status,202);assert.equal(ctx.sent.length,1);assert.ok(ctx.sent[0].event.body.includes(secret));
  assert.equal(ctx.map.size,1);assert.equal(JSON.stringify([...ctx.map]).includes(secret),false);assert.equal((await hook.fetch(req())).status,429);
  await hook.alarm();assert.equal(ctx.map.size,0);assert.equal(ctx.ws.readyState,3);assert.equal((await hook.fetch(req())).status,410);
});
test('unknown or disconnected listeners cannot capture',async()=>{
  const ctx=fakeContext(),hook=new Hook(ctx);
  const req=()=>new Request('https://hooks.chriscyanya.com/w/abc',{method:'POST',body:'test'});
  assert.equal((await hook.fetch(req())).status,410);
  await hook.fetch(new Request('https://internal/init',{method:'POST',body:JSON.stringify({mode:'shape',status:200,response:{ok:true},hash:'hash',expires:Date.now()+TTL,count:0})}));
  ctx.ws.readyState=3;assert.equal((await hook.fetch(req())).status,409);assert.equal(ctx.sent.length,0);assert.equal((await ctx.storage.get('config')).count,0);
});
test('listener rejects wrong credential before upgrading',async()=>{
  const ctx=fakeContext(),hook=new Hook(ctx);
  await hook.fetch(new Request('https://internal/init',{method:'POST',body:JSON.stringify({mode:'shape',status:200,response:{},hash:await digest('a'.repeat(64)),expires:Date.now()+TTL,count:0})}));
  const r=await hook.fetch(new Request('https://hooks.chriscyanya.com/listen/abc',{headers:{'Sec-WebSocket-Protocol':'littletools-v1, lt.'+'b'.repeat(64)}}));
  assert.equal(r.status,403);
});
test('webhook URLs accept sub-paths like webhook.site and record the path',async()=>{
  const ctx=fakeContext(),hook=new Hook(ctx);
  await hook.fetch(new Request('https://internal/init',{method:'POST',body:JSON.stringify({mode:'shape',status:200,response:{ok:true},hash:'hash',expires:Date.now()+TTL,count:0})}));
  const id='a'.repeat(32),env={PUBLIC_HOST:'hooks.chriscyanya.com',PUBLIC_ENABLED:'true',TURNSTILE_SECRET:'s',TURNSTILE_SITE_KEY:'k',HOOKS:{idFromName:x=>x,get:()=>({fetch:r=>hook.fetch(r)})}};
  for(const p of ['','/','/chat/completions','/v1/chat/completions','/openai/v1/chat/completions']){
    const r=await worker.fetch(new Request('https://hooks.chriscyanya.com/w/'+id+p,{method:'POST',headers:{'Content-Type':'application/json'},body:'{"model":"gpt-4o-mini"}'}),env);
    assert.equal(r.status,200,p);
    assert.equal(ctx.sent.at(-1).event.path,p||'/');
  }
  const listen=await worker.fetch(new Request('https://hooks.chriscyanya.com/listen/'+id+'/extra',{headers:{Upgrade:'websocket',Origin:'https://hooks.chriscyanya.com'}}),env);
  assert.equal(listen.status,404,'listener URL must stay exact');
});
test('raw mode shows every value unredacted, but still hides the sender IP and stores nothing',async()=>{
  const e=capture({method:'POST',path:'/v1/chat/completions',headers:[['content-type','application/json'],['authorization','Bearer test-key-123'],['x-custom','abc'],['cf-connecting-ip','1.2.3.4']],query:[['token','t1'],['page','2']],body:'{"password":"hunter2","data":{"email":"a@example.com"}}',bytes:52,mode:'raw',at:1});
  assert.equal(e.headers.authorization,'Bearer test-key-123');assert.equal(e.headers['x-custom'],'abc');assert.equal(e.headers['cf-connecting-ip'],undefined);
  assert.deepEqual(e.query,[['token','t1'],['page','2']]);
  assert.deepEqual(JSON.parse(e.body),{password:'hunter2',data:{email:'a@example.com'}});
  assert.equal(e.mode,'raw');assert.equal(e.path,'/v1/chat/completions');
  assert.deepEqual(options({mode:'raw',status:200}).mode,'raw');
  const ctx=fakeContext(),hook=new Hook(ctx);
  await hook.fetch(new Request('https://internal/init',{method:'POST',body:JSON.stringify({mode:'raw',status:200,response:{ok:true},hash:'hash',expires:Date.now()+TTL,count:0})}));
  await hook.fetch(new Request('https://hooks.chriscyanya.com/w/abc',{method:'POST',headers:{Authorization:'Bearer very-secret'},body:'{"password":"hunter2"}'}));
  assert.equal(ctx.sent.at(-1).event.headers.authorization,'Bearer very-secret');
  assert.equal(JSON.stringify([...ctx.map]).includes('hunter2')||JSON.stringify([...ctx.map]).includes('very-secret'),false);
});

test('Python workbench CORS allows preflight without consuming a request and exposes relay responses',async()=>{
  const ctx=fakeContext(),hook=new Hook(ctx);
  const id='a'.repeat(32),url='https://hooks.chriscyanya.com/w/'+id+'/practice';
  const env={PUBLIC_HOST:'hooks.chriscyanya.com',PUBLIC_ENABLED:'true',TURNSTILE_SECRET:'s',TURNSTILE_SITE_KEY:'k',HOOKS:{idFromName:x=>x,get:()=>({fetch:r=>hook.fetch(r)})}};
  const origin='https://python.chriscyanya.com';
  await hook.fetch(new Request('https://internal/init',{method:'POST',body:JSON.stringify({mode:'shape',status:202,response:{ok:true},hash:'hash',expires:Date.now()+TTL,count:0})}));
  const preflight=o=>worker.fetch(new Request(url,{method:'OPTIONS',headers:{Origin:o,'Access-Control-Request-Method':'POST','Access-Control-Request-Headers':'content-type, authorization'}}),env);
  const pre=await preflight(origin);assert.equal(pre.status,204);assert.equal(pre.headers.get('Access-Control-Allow-Origin'),origin);assert.match(pre.headers.get('Access-Control-Allow-Headers'),/Authorization/);
  assert.equal((await preflight('https://unrelated.example')).status,403);assert.equal(ctx.sent.length,0);
  const post=()=>worker.fetch(new Request(url,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:'{"test":true}'}),env);
  const res=await post();assert.equal(res.status,202);assert.equal(res.headers.get('Access-Control-Allow-Origin'),origin);assert.deepEqual(await res.json(),{ok:true});assert.equal(ctx.sent.length,1);
  ctx.ws.readyState=3;const error=await post();assert.equal(error.status,409);assert.equal(error.headers.get('Access-Control-Allow-Origin'),origin);
});
