import test from 'node:test';
import assert from 'node:assert/strict';
import {endpoint,apiPath,sseMessages,mcpRequest,modelPlan,evaluate,request,MODERN} from '../public/js/labs/endpoint-core.js';
test('URL safety and base normalization',()=>{
  assert.throws(()=>endpoint('https://user:pass@example.com'));
  assert.throws(()=>endpoint('http://example.com'));
  assert.throws(()=>endpoint('javascript:alert(1)'));
  assert.equal(apiPath('https://example.com/gateway/v1/chat/completions','models'),'https://example.com/gateway/v1/models');
  assert.equal(apiPath('https://example.com/v1?api-version=1','models'),'https://example.com/v1/models?api-version=1');
});
test('model plans and validators',()=>{
  assert.equal(modelPlan('embeddings','https://example.com/v1','m','').body.input,'Synthetic embedding test');
  assert.equal(evaluate('embeddings',{data:[{embedding:[1,2]}]}),true);
  assert.equal(evaluate('chat',{choices:[{message:{content:'hello'}}]}),true);
  assert.equal(evaluate('json',{choices:[{message:{content:'{"ok":false}'}}]}),false);
  assert.equal(evaluate('models',{}),false);
});
test('SSE framing and modern MCP headers',()=>{
  const events=sseMessages('data: {"choices":[{"delta":{"content":"hi"}}]}\r\n\r\ndata: [DONE]\r\n\r\n');
  assert.equal(evaluate('stream',null,events),true);
  assert.deepEqual(sseMessages('data: {"id":1}\n'),[]);
  const m=mcpRequest('tools/call',{name:'hello'},1,MODERN);
  assert.equal(m.headers['Mcp-Name'],'hello');
  assert.equal(m.body.id,1);
  assert.equal(mcpRequest('notifications/initialized',{},null,'').body.id,undefined);
});
test('request omits cookies and rejects redirects',async()=>{
  const r=await request({url:'https://example.com/v1/models',method:'GET'},async(url,init)=>{
    assert.equal(init.credentials,'omit');assert.equal(init.redirect,'error');assert.equal(init.cache,'no-store');
    return new Response('{"data":[]}',{headers:{'content-type':'application/json'}});
  });
  assert.equal(r.status,200);assert.equal(evaluate('models',r.data),true);
});
test('response cap and SSE RPC match',async()=>{
  const a=await request({url:'https://example.com',method:'GET'},async()=>new Response('x'.repeat(140000)));
  assert.equal(a.truncated,true);assert.equal(a.raw.length,131072);
  const b=await request({url:'https://example.com/mcp',method:'POST',rpcId:2},async()=>new Response('data: {"id":1}\n\ndata: {"id":2,"result":{}}\n\n',{headers:{'content-type':'text/event-stream'}}));
  assert.equal(b.data.id,2);
});
