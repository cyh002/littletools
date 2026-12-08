import test from 'node:test';
import assert from 'node:assert/strict';
import {encrypt,decrypt} from '../workers/paste/assets/crypto.js';
import {TTL,HOUR,validate,reserve,bounded,expired,validId,validCode,randomCode,quickText,attempt,sealQuick,openQuick,QUICK_WINDOW} from '../workers/paste/core.js';
import worker,{PasteStore} from '../workers/paste/index.js';

test('Web Crypto round trip including unicode; key never in record',async()=>{
  const text='synthetic JSON {"message":"你好 🌱"}';
  const {key,record}=await encrypt(text);
  assert.equal(key.length,43);assert.equal(record.iv.length,16);
  assert.deepEqual(Object.keys(record).sort(),['ciphertext','iv','v']);
  assert.ok(!JSON.stringify(record).includes(text));assert.deepEqual(validate(record),record);
  assert.equal(await decrypt(record,key),text);
  const other=await encrypt('different');await assert.rejects(decrypt(record,other.key));
  const mutated={...record,ciphertext:(record.ciphertext[0]==='A'?'B':'A')+record.ciphertext.slice(1)};
  await assert.rejects(decrypt(mutated,key));
});
test('UTF-8 size bounds and invalid records',async()=>{
  await assert.rejects(encrypt(''));await assert.rejects(encrypt('x'.repeat(8193)));
  await assert.rejects(encrypt('你'.repeat(2731)));
  const {record}=await encrypt('x'.repeat(8192));assert.equal(record.ciphertext.length,10944);
  assert.deepEqual(validate(record),record);
  assert.throws(()=>validate({...record,key:'not allowed'}));
  assert.throws(()=>validate({...record,iv:'bad'}));
  assert.throws(()=>validate({...record,ciphertext:'A'.repeat(10945)}));
  assert.ok(validId('a'.repeat(32)));assert.ok(!validId('a'.repeat(31)));
});
test('creation limits and per-paste expiry',()=>{
  let state;for(let i=0;i<3;i++)state=reserve(state,'ip',1000,'id'+i);
  assert.equal(reserve(state,'ip',1001,'fourth'),null);
  assert.equal(expired({expires:1000+TTL},1000+TTL-1),false);
  assert.equal(expired({expires:1000+TTL},1000+TTL),true);
  assert.ok(reserve(state,'ip',HOUR+1000,'later'));
  let full;for(let i=0;i<100;i++)full=reserve(full,'ip'+i,1,'id'+i);
  assert.equal(reserve(full,'other',1,'blocked'),null);
  for(let h=1;h<3;h++)for(let i=0;i<100;i++)full=reserve(full,'ip'+i,h*HOUR+1,'h'+h+'i'+i);
  assert.equal(full.daily,300);assert.equal(reserve(full,'other',3*HOUR+1,'blocked'),null);
});
test('bounded input rejects streamed and declared oversized body',async()=>{
  await assert.rejects(bounded(new Request('https://example.com',{method:'POST',body:'x'.repeat(14337)})));
  await assert.rejects(bounded(new Request('https://example.com',{method:'POST',headers:{'Content-Length':'14337'},body:'x'})));
  assert.equal((await bounded(new Request('https://example.com',{method:'POST',body:'hello'}))).length,5);
});
function mock(){
  const map=new Map();let alarm=null;
  const storage={get:async k=>structuredClone(map.get(k)),put:async(k,v)=>map.set(k,structuredClone(v)),delete:async k=>map.delete(k),setAlarm:async v=>{alarm=v;},transaction:async fn=>fn()};
  return {storage,map,get alarm(){return alarm;}};
}
const req=(path,body)=>new Request('https://internal/'+path,body===undefined?{}:{method:'POST',body:JSON.stringify(body)});
test('storage accepts only one record, limits reads and removes expired ciphertext',async()=>{
  const ctx=mock(),store=new PasteStore(ctx),{record}=await encrypt('sample');
  const expires=Date.now()+TTL;
  assert.equal((await store.fetch(req('create',{...record,expires,reads:0}))).status,201);
  assert.equal(ctx.alarm,expires);
  assert.equal((await store.fetch(req('create',{...record,expires,reads:0}))).status,409);
  for(let i=0;i<30;i++){const r=await store.fetch(req('read'));assert.equal(r.status,200);assert.equal((await r.json()).ciphertext,record.ciphertext);}
  assert.equal((await store.fetch(req('read'))).status,429);
  const old=await ctx.storage.get('paste');await ctx.storage.put('paste',{...old,expires:Date.now()-1});
  assert.equal((await store.fetch(req('read'))).status,410);assert.equal(ctx.map.has('paste'),false);
});
test('alarm removes expired data and reschedules early alarm',async()=>{
  const ctx=mock(),store=new PasteStore(ctx),expires=Date.now()+TTL;
  await ctx.storage.put('paste',{expires});
  await store.alarm();assert.equal(ctx.alarm,expires);assert.equal(ctx.map.has('paste'),true);
  await ctx.storage.put('paste',{expires:Date.now()-1});
  await store.alarm();assert.equal(ctx.map.has('paste'),false);
});
test('public API disabled by default and reader excludes third-party scripts',async()=>{
  const env={PUBLIC_HOST:'paste.chriscyanya.com',PUBLIC_ENABLED:'false',ASSETS:{fetch:async req=>new Response(new URL(req.url).pathname)}};
  const base='https://paste.chriscyanya.com';
  assert.equal((await worker.fetch(new Request(base+'/api/paste/'+'a'.repeat(32)),env)).status,503);
  const reader=await worker.fetch(new Request(base+'/p/'+'a'.repeat(32)),env);
  assert.equal(await reader.text(),'/reader.html');assert.ok(!reader.headers.get('Content-Security-Policy').includes('challenges.cloudflare.com'));
  const creator=await worker.fetch(new Request(base+'/'),env);
  assert.equal(await creator.text(),'/index.html');assert.ok(creator.headers.get('Content-Security-Policy').includes('challenges.cloudflare.com'));
  assert.equal((await worker.fetch(new Request(base+'/reader.html'),env)).status,503);
});

test('short codes preserve leading zeros; attempts include unsuccessful lookups',()=>{
  assert.ok(validCode('000001'));assert.ok(!validCode('12345'));assert.ok(!validCode(123456));
  for(let i=0;i<100;i++)assert.ok(validCode(randomCode()));
  assert.throws(()=>quickText(' '));assert.throws(()=>quickText('x'.repeat(8193)));
  let s;for(let i=0;i<5;i++)s=attempt(s,'ip',1);
  assert.equal(attempt(s,'ip',1),null);assert.ok(attempt(s,'ip',QUICK_WINDOW));
  s=undefined;for(let i=0;i<100;i++)s=attempt(s,'ip'+i,1);
  assert.equal(attempt(s,'another',1),null);
});
test('quick transfers encrypted at rest with server-controlled key',async()=>{
  const text='hello 你好',record=await sealQuick(text,'test secret');
  assert.notEqual(record.ciphertext,text);assert.equal(await openQuick(record,'test secret'),text);
  await assert.rejects(openQuick(record,'different secret'));
});
test('quick codes redeem exactly once, share creation quota, and expire',async()=>{
  const ctx=mock(),store=new PasteStore(ctx),record=await sealQuick('example','secret');
  const create=()=>store.fetch(req('quick-create',{ip:'sender',record}));
  const a=await create();assert.equal(a.status,201);const first=await a.json();
  assert.ok(validCode(first.code));assert.ok(first.expires>Date.now());assert.ok(ctx.alarm<=first.expires);
  const read=()=>store.fetch(req('quick-receive',{ip:'receiver',code:first.code}));
  const received=await read();assert.equal(received.status,200);
  assert.equal(await openQuick(await received.json(),'secret'),'example');
  assert.equal((await read()).status,410);assert.equal(ctx.map.has('quick:'+first.code),false);
  const b=await (await create()).json();assert.notEqual(b.code,first.code);
  const old=await ctx.storage.get('quick:'+b.code);await ctx.storage.put('quick:'+b.code,{...old,expires:Date.now()-1});
  assert.equal((await store.fetch(req('quick-receive',{ip:'receiver',code:b.code}))).status,410);
  assert.equal((await create()).status,201);assert.equal((await create()).status,429);
  for(let i=0;i<2;i++)await read();assert.equal((await read()).status,429);
});
test('registry alarm deletes unredeemed expired quick payloads',async()=>{
  const ctx=mock(),store=new PasteStore(ctx);
  const record=await sealQuick('example','secret'),r=await store.fetch(req('quick-create',{ip:'sender',record})),v=await r.json();
  const state=await ctx.storage.get('limits');state.active[0].expires=Date.now()-1;
  await ctx.storage.put('limits',state);
  await store.alarm();assert.equal(ctx.map.has('quick:'+v.code),false);
  assert.equal((await ctx.storage.get('limits')).active.length,0);
});

test('direct pairing only permits its selected receiver and sender, consumes signaling',async()=>{
  const ctx=mock(),store=new PasteStore(ctx);
  const started=await store.fetch(req('direct-start',{ip:'sender-ip',hash:'sender-hash',offer:'offer'}));
  assert.equal(started.status,201);const {code,expires}=await started.json();
  assert.ok(validCode(code));assert.ok(expires>Date.now());
  assert.equal((await store.fetch(req('quick-receive',{code,ip:'other'}))).status,410);
  assert.equal((await store.fetch(req('direct-poll',{code,hash:'wrong'}))).status,403);
  const joined=await store.fetch(req('direct-join',{code,ip:'recipient-ip',hash:'recipient-hash'}));
  assert.equal(joined.status,200);assert.equal((await joined.json()).offer,'offer');
  assert.equal((await store.fetch(req('direct-join',{code,ip:'second-ip',hash:'second'}))).status,410);
  assert.equal((await store.fetch(req('direct-answer',{code,hash:'sender-hash',answer:'bad'}))).status,403);
  assert.equal((await store.fetch(req('direct-answer',{code,hash:'recipient-hash',answer:'answer'}))).status,200);
  const answer=await store.fetch(req('direct-poll',{code,hash:'sender-hash'}));
  assert.equal((await answer.json()).answer,'answer');assert.equal(ctx.map.has('direct:'+code),false);
  assert.equal((await store.fetch(req('direct-poll',{code,hash:'sender-hash'}))).status,410);
});
test('direct pairing shares quotas, caps polling and cleans expired offers',async()=>{
  const ctx=mock(),store=new PasteStore(ctx);
  const start=()=>store.fetch(req('direct-start',{ip:'sender',hash:'sender',offer:'offer'}));
  const a=await (await start()).json();
  for(let i=0;i<80;i++)assert.equal((await store.fetch(req('direct-poll',{code:a.code,hash:'sender'}))).status,200);
  assert.equal((await store.fetch(req('direct-poll',{code:a.code,hash:'sender'}))).status,429);
  for(let i=1;i<20;i++)assert.equal((await start()).status,201);
  const limited=await start();assert.equal(limited.status,429);assert.match((await limited.json()).error,/20\/hour/);
  const old=await ctx.storage.get('limits');old.active.forEach(v=>v.expires=Date.now()-1);await ctx.storage.put('limits',old);
  await store.alarm();assert.equal([...ctx.map.keys()].some(k=>k.startsWith('direct:')),false);
});
test('direct route is disabled when paste service is disabled',async()=>{
  const env={PUBLIC_HOST:'paste.chriscyanya.com',PUBLIC_ENABLED:'false',ASSETS:{fetch:async req=>new Response(new URL(req.url).pathname)}};
  const base='https://paste.chriscyanya.com';
  assert.equal((await worker.fetch(new Request(base+'/api/paste/direct/start',{method:'POST'}),env)).status,503);
  assert.equal(await (await worker.fetch(new Request(base+'/direct'),env)).text(),'/direct.html');
});

test('only designated transfer embed routes permit LittleTools framing',async()=>{
  const env={PUBLIC_HOST:'paste.chriscyanya.com',PUBLIC_ENABLED:'false',ASSETS:{fetch:async req=>new Response(new URL(req.url).pathname,{headers:{'X-Frame-Options':'DENY'}})}};
  const base='https://paste.chriscyanya.com';
  for(const [path,asset] of [['/embed/','/index.html'],['/embed/direct','/direct.html']]){
    const response=await worker.fetch(new Request(base+path),env);
    assert.equal(await response.text(),asset);
    assert.equal(response.headers.get('X-Frame-Options'),null);
    assert.match(response.headers.get('Content-Security-Policy'),/frame-ancestors https:\/\/tools\.chriscyanya\.com;/);
  }
  for(const path of ['/','/direct','/p/'+'a'.repeat(32),'/api/paste/'+'a'.repeat(32)]){
    const response=await worker.fetch(new Request(base+path),env);
    assert.equal(response.headers.get('X-Frame-Options'),'DENY');
    assert.match(response.headers.get('Content-Security-Policy'),/frame-ancestors 'none'/);
  }
});

test('direct sessions have independent hourly allowance while preserving paste and global limits',()=>{
  let state;const now=1000;
  for(let i=0;i<3;i++)state=reserve(state,'ip',now,'p'+i);
  assert.equal(reserve(state,'ip',now,'blocked'),null);
  for(let i=0;i<20;i++){state=reserve(state,'ip',now,'d'+i,'direct');assert.ok(state);}
  assert.equal(reserve(state,'ip',now,'blocked','direct'),null);
  assert.equal(state.daily,23);assert.equal(state.active.length,23);
  assert.ok(reserve(state,'ip',HOUR+now,'new','direct'));
});
