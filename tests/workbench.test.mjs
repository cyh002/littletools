import test from 'node:test';
import assert from 'node:assert/strict';
import {workbench,target,extract,execute,tools} from '../workers/mcp/workbench.js';
const token='a'.repeat(64), env={WORKBENCH_ENABLED:'true',WORKBENCH_TOKEN:token};
const req=(payload,extra={})=>new Request('https://mcp.chriscyanya.com/workbench',{method:'POST',headers:{Authorization:'Bearer '+token,...extra},body:JSON.stringify(payload)});
const rpc=(method,params={},id=1)=>({jsonrpc:'2.0',id,method,params});
const call=(name,args)=>rpc('tools/call',{name,arguments:args});
const endpoint={method:'GET',path:'/orders',status:200,body:{ok:true}};
test('disabled and authenticated boundaries',async()=>{
 assert.equal((await workbench(req(rpc('tools/list')),{})).status,503);
 assert.equal((await workbench(req(rpc('tools/list'),{Authorization:'Bearer '+'b'.repeat(64)}),env)).status,401);
 assert.equal((await workbench(req(rpc('tools/list'),{Origin:'https://evil.example'}),env)).status,403);
 assert.equal((await workbench(new Request('https://mcp.chriscyanya.com/workbench',{headers:{Authorization:'Bearer '+token}}),env)).status,405);
 assert.equal((await workbench(req(rpc('tools/list'),{'MCP-Protocol-Version':'2026-07-28'}),env)).status,400);
});
test('initialize, discovery, notification, call and invalid args',async()=>{
 const init=await (await workbench(req(rpc('initialize',{protocolVersion:'2025-11-25'})),env)).json();
 assert.equal(init.result.protocolVersion,'2025-11-25');
 assert.equal((await (await workbench(req(rpc('tools/list')),env)).json()).result.tools.length,tools.length);
 assert.equal((await workbench(req({jsonrpc:'2.0',method:'notifications/initialized'}),env)).status,202);
 const result=await (await workbench(req(call('json_extract',{data:{a:[1]},pointer:'/a/0'})),env)).json();
 assert.equal(result.result.structuredContent.value,1);
 assert.equal((await (await workbench(req(call('json_extract',{pointer:'/a'})),env)).json()).error.code,-32602);
 assert.equal((await (await workbench(req(call('json_validate',{text:'{bad'})),env)).json()).result.isError,true);
 assert.equal((await workbench(req(call('json_validate',{text:'x'.repeat(40000)})),env)).status,413);
});
test('fixed destinations and pointer restrictions',()=>{
 const id='a'.repeat(32);
 assert.equal(target('https://mock.chriscyanya.com/m/'+id+'/orders').origin,'https://mock.chriscyanya.com');
 for(const u of ['https://127.0.0.1/m/'+id,'https://mock.chriscyanya.com.evil.com/m/'+id,'https://mock.chriscyanya.com/api/create','https://mock.chriscyanya.com/m/'+id+'/../../config','https://mock.chriscyanya.com@evil.com/m/'+id,'https://hooks.chriscyanya.com/w/'+id+'/%2fsecret','http://hooks.chriscyanya.com/w/'+id])assert.throws(()=>target(u));
 assert.equal(extract({'a/b':{'~':2}},'/a~1b/~0'),2);
 assert.throws(()=>extract({},'/constructor'));
 assert.throws(()=>extract([1],'/length'));
 assert.throws(()=>extract({},'/~2'));
});
test('existing registry and DO used for create, no upstream credentials',async()=>{
 const calls=[];
 const ns={idFromName:x=>x,get:id=>({fetch:async(url,init)=>{calls.push({id,url:String(url),data:JSON.parse(init.body)});return Response.json({ok:true});}})};
 const fake=async(url,init)=>{assert.equal(url,'https://mock.chriscyanya.com/config');assert.equal(init.redirect,'manual');assert.equal(init.headers,undefined);return Response.json({enabled:true});};
 const a=await execute('mock_create',{endpoints:[endpoint]},{...env,WORKBENCH_MOCKS:ns,WORKBENCH_MOCK_REGISTRY:ns},fake);
 assert.equal(calls[0].id,'global');assert.equal(calls[1].id,a.id);
 assert.equal(calls[1].data.hash.length,64);assert.notEqual(calls[1].data.hash,a.token);
 assert.equal(calls[1].data.endpoints[0].path,'/orders');
 assert.equal(a.expires-calls[0].data.now,86400000);
});
test('no raw webhook creation, disabled labs or quota bypass',async()=>{
 let called=0;
 const ns={idFromName:x=>x,get:()=>({fetch:async()=>{called++;return new Response(null,{status:429});}})};
 await assert.rejects(execute('webhook_create',{mode:'raw'},env),/Raw capture/);
 await assert.rejects(execute('mock_create',{endpoints:[endpoint]},{...env,WORKBENCH_MOCKS:ns,WORKBENCH_MOCK_REGISTRY:ns},async()=>Response.json({enabled:false})),/disabled/);
 assert.equal(called,0);
 await assert.rejects(execute('mock_create',{endpoints:[endpoint]},{...env,WORKBENCH_MOCKS:ns,WORKBENCH_MOCK_REGISTRY:ns},async()=>Response.json({enabled:true})),/quota/);
 assert.equal(called,1);
});
test('request returns HTTP failures and rejects arbitrary destinations before fetch',async()=>{
 const id='b'.repeat(32),url='https://mock.chriscyanya.com/m/'+id+'/orders';
 const r=await execute('http_request',{url,method:'GET'},env,async(u,init)=>{assert.equal(u,url);assert.equal(init.redirect,'manual');return Response.json({error:'synthetic'},{status:429});});
 assert.equal(r.status,429);assert.equal(r.body.error,'synthetic');
 await assert.rejects(execute('http_request',{url:'https://example.org/',method:'GET'},env,()=>assert.fail('must not fetch')));
 await assert.rejects(execute('http_request',{url,method:'POST',body:'x'.repeat(9000)},env,()=>assert.fail('must not fetch')));
});

test('mock management passes only disposable owner credentials to existing DO',async()=>{
 const id='b'.repeat(32),owner='c'.repeat(64);
 const ns={idFromName:x=>x,get:()=>({fetch:async req=>{
  assert.equal(req.headers.get('Authorization'),'Bearer '+owner);
  assert.equal(req.method,'PUT');
  assert.deepEqual((await req.json()).endpoints,[endpoint]);
  return Response.json({endpoints:[endpoint]});
 }})};
 const out=await execute('mock_update_response',{id,token:owner,endpoints:[endpoint]},{...env,WORKBENCH_MOCKS:ns},async()=>Response.json({enabled:true}));
 assert.equal(out.endpoints.length,1);
});
test('webhook probe captures a configured HTTP failure without discarding its event',async()=>{
 const id='b'.repeat(32),owner='c'.repeat(64);
 let closed=false,send;
 const ws={addEventListener:(type,fn)=>{if(type==='message')send=value=>fn({data:JSON.stringify(value)});},accept(){queueMicrotask(()=>send({type:'ready'}));},close(){closed=true;}};
 const ns={idFromName:x=>x,get:()=>({fetch:async req=>{
  assert.equal(req.headers.get('Sec-WebSocket-Protocol'),'littletools-v1, lt.'+owner);
  return {status:101,webSocket:ws};
 }})};
 const fake=async(url,init)=>{
  if(url.endsWith('/config'))return Response.json({enabled:true});
  const path=new URL(url).pathname.slice(3+32);
  assert.equal(init.body,JSON.stringify({test:1}));
  setTimeout(()=>send({type:'request',event:{path,mode:'shape',shape:{test:'number'}}}),5);
  return Response.json({error:'synthetic'},{status:500});
 };
 const r=await execute('webhook_probe',{id,token:owner,body:{test:1}},{...env,WORKBENCH_HOOKS:ns},fake);
 assert.equal(r.http.status,500);assert.deepEqual(r.event.shape,{test:'number'});assert.equal(closed,true);
});
test('raw browser webhook sessions cannot return raw payloads through MCP',async()=>{
 let send,closed=false;
 const ws={addEventListener:(type,fn)=>{if(type==='message')send=value=>fn({data:JSON.stringify(value)});},accept(){queueMicrotask(()=>{send({type:'ready'});send({type:'request',event:{mode:'raw',body:'secret'}});});},close(){closed=true;}};
 const ns={idFromName:x=>x,get:()=>({fetch:async()=>({status:101,webSocket:ws})})};
 await assert.rejects(execute('webhook_wait',{id:'b'.repeat(32),token:'c'.repeat(64)},{...env,WORKBENCH_HOOKS:ns},async()=>Response.json({enabled:true})),/Raw capture/);
 assert.equal(closed,true);
});

test('redirect responses are rejected without contacting their destination',async()=>{
 const url='https://mock.chriscyanya.com/m/'+'b'.repeat(32)+'/orders';
 let calls=0;
 for(const status of [301,302,303,307,308]){
  await assert.rejects(execute('http_request',{url,method:'GET'},env,async(u,init)=>{
   calls++;assert.equal(u,url);assert.equal(init.redirect,'manual');
   return new Response(null,{status,headers:{Location:'https://example.org/private'}});
  }),/Lab redirect rejected/);
 }
 assert.equal(calls,5);
});
