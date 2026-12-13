import test from 'node:test';
import assert from 'node:assert/strict';
import {upstream,normalize,onRequest} from '../functions/api/ai-search.js';
import {searchWeb} from '../public/js/ai-help-search.js';
test('keyed requests use fixed endpoints and distinct auth',()=>{
 const e=upstream('exa','exa-key','q'),b=upstream('brave','brave-key','q&url=https://example.org'),t=upstream('tavily','tavily-key','q');
 assert.equal(e.url,'https://api.exa.ai/search');assert.equal(e.headers['x-api-key'],'exa-key');
 assert.equal(new URL(b.url).hostname,'api.search.brave.com');assert.equal(new URL(b.url).searchParams.get('q'),'q&url=https://example.org');assert.equal(b.headers['X-Subscription-Token'],'brave-key');
 assert.equal(t.url,'https://api.tavily.com/search');assert.equal(t.headers.Authorization,'Bearer tavily-key');
 assert.throws(()=>upstream('custom','key','q'));
});
test('normalize only bounded HTTP sources',()=>{
 const results=normalize('brave',{web:{results:[{title:'a',url:'javascript:alert(1)'},{title:'b',url:'https://example.org',description:'x'.repeat(3000)}]}});
 assert.equal(results.length,1);assert.equal(results[0].content.length,2500);
});
test('reject cross-origin requests and unknown providers',async()=>{
 const url='https://tools.example.org/api/ai-search';
 const make=(origin,provider)=>new Request(url,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({provider,key:'key',query:'q'})});
 assert.equal((await onRequest({request:make('https://evil.example','exa')})).status,403);
 assert.equal((await onRequest({request:make('https://tools.example.org','custom')})).status,400);
});
test('keyless MCP uses initialize, notification and only search call',async()=>{
 const calls=[];
 const fetcher=async(url,init)=>{assert.equal(new URL(url).hostname,'mcp.exa.ai');const body=JSON.parse(init.body);calls.push(body);assert.equal(init.headers.Authorization,undefined);
  if(body.method==='notifications/initialized')return new Response(null,{status:202});
  const result=body.method==='initialize'?{protocolVersion:'2025-03-26'}:{content:[{type:'text',text:'Title: Example\nURL: https://example.org'}]};
  return Response.json({jsonrpc:'2.0',id:body.id,result});
 };
 const text=await searchWeb('exa-mcp','','q',new AbortController().signal,fetcher);
 assert.match(text,/example.org/);assert.deepEqual(calls.map(c=>c.method),['initialize','notifications/initialized','tools/call']);assert.equal(calls[2].params.name,'web_search_exa');
});
test('keyed browser request sends only provider key and question to same origin',async()=>{
 const value=await searchWeb('tavily','key','q',new AbortController().signal,async(url,init)=>{
  assert.equal(url,'/api/ai-search');assert.deepEqual(JSON.parse(init.body),{provider:'tavily',key:'key',query:'q'});
  return Response.json({results:[{url:'https://example.org',title:'example',content:'text'}]});
 });assert.match(value,/example.org/);
});
