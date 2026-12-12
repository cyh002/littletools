// Live owner-only smoke test; uses disposable synthetic data. No tokens in output.
import assert from 'node:assert/strict';
const url='https://mcp.chriscyanya.com/workbench',token=process.env.LITTLETOOLS_MCP_TOKEN;
if(!/^[a-f0-9]{64}$/.test(token||''))throw Error('Set LITTLETOOLS_MCP_TOKEN privately');
let id=0;
async function rpc(method,params,auth=token){
 const r=await fetch(url,{method:'POST',headers:{Authorization:'Bearer '+auth,Accept:'application/json, text/event-stream','Content-Type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:++id,method,params}),signal:AbortSignal.timeout(25000),redirect:'error'});
 if(!r.ok)throw Error('MCP HTTP '+r.status+' during '+(params?.name??method));
 const v=await r.json();if(v.error||v.result?.isError){const detail=v.error?.message??v.result?.content?.[0]?.text??'Unknown error';throw Error('MCP rejected '+(params?.name??method)+': '+String(detail).replace(/[a-f0-9]{32,}/gi,'[redacted]').slice(0,240));}return v.result;
}
const call=async(name,args)=>(await rpc('tools/call',{name,arguments:args})).structuredContent;
assert.equal((await rpc('initialize',{protocolVersion:'2025-11-25',capabilities:{},clientInfo:{name:'workbench-smoke',version:'1'}})).protocolVersion,'2025-11-25');
assert.equal((await rpc('tools/list',{})).tools.length,10);
let mock;
try{
 mock=await call('mock_create',{endpoints:[{method:'GET',path:'/orders',status:200,body:{order:'test'}}]});
 assert.equal((await call('mock_list_endpoints',{id:mock.id,token:mock.token})).endpoints.length,1);
 assert.deepEqual((await call('http_request',{url:mock.url+'/orders',method:'GET'})).body,{order:'test'});
 await call('mock_update_response',{id:mock.id,token:mock.token,endpoints:[{method:'GET',path:'/orders',status:429,body:{error:'synthetic'}}]});
 assert.equal((await call('http_request',{url:mock.url+'/orders',method:'GET'})).status,429);
}finally{if(mock)await call('mock_delete_endpoint',{id:mock.id,token:mock.token});}
const hook=await call('webhook_create',{mode:'shape'});
const probe=await call('webhook_probe',{id:hook.id,token:hook.token,body:{order:'test'}});
assert.equal(probe.http?.status,200);assert.equal(probe.event?.shape?.order,'string');
const rejected=await fetch(url,{method:'POST',headers:{Authorization:'Bearer '+'0'.repeat(64),'Content-Type':'application/json'},body:'{}',redirect:'error'});
assert.equal(rejected.status,401);
console.log('Live workbench smoke passed: discovery, mock create/list/request/edit/delete, webhook capture, unauthorized rejection.');
