import test from 'node:test';
import assert from 'node:assert/strict';
import {sanitizeContextText,sanitizeQuestion,restrictFields} from '../public/js/page-context.js';
import {completionURL,readStream,DEFAULT_ENDPOINT,DEFAULT_MODEL} from '../public/js/ai-help.js';
test('default and safe URL normalization',()=>{
 assert.equal(DEFAULT_MODEL,'openrouter/free');
 assert.equal(completionURL(DEFAULT_ENDPOINT),'https://openrouter.ai/api/v1/chat/completions');
 assert.equal(completionURL('https://example.com/v1/chat/completions/'),'https://example.com/v1/chat/completions');
 for(const u of ['http://example.com/v1','https://user:pass@example.com','https://example.com?q=secret','https://example.com/#x'])assert.throws(()=>completionURL(u));
});
test('context only shares allowed fields and filters credentials and URLs',()=>{
 const data=restrictFields({source:'print(42)\nBASE = "https://private.example.com/m/opaque"',output:'42',scratchpad:'SCRATCH_SENTINEL',headers:'header-secret',endpoint:'https://hidden.example.com'},['source','output']);
 assert.deepEqual(Object.keys(data),['source','output']);assert.match(data.source,/print\(42\)/);assert.doesNotMatch(JSON.stringify(data),/private\.example|opaque|SCRATCH_SENTINEL|header-secret|hidden\.example/);
 for(const raw of ['api_key = "short-key"','{"Authorization":"Bearer abc"}','API_KEY = (\n  "short"\n)','password: example','x-api-key: value','-----BEGIN PRIVATE KEY-----\nABC\n-----END PRIVATE KEY-----','ghp_123456789012345678901234567890123456','os.getenv("KEY")'])assert.match(sanitizeContextText(raw),/omitted/);
 assert.equal(sanitizeContextText('HTTP 429 Too Many Requests'),'HTTP 429 Too Many Requests');
 assert.equal(sanitizeQuestion('Why is my API key invalid?'),'Why is my API key invalid?');
 assert.doesNotMatch(sanitizeContextText('GET https://api.example.com/private?x=y 127.0.0.1:8000'),/api\.example|127\.0\.0\.1/);
 assert.match(sanitizeContextText('a'.repeat(260000)),/too large/);
});
test('SSE split chunks, done and errors',async()=>{
 const enc=new TextEncoder();const deltas=[];
 const stream=new ReadableStream({start(c){for(const part of ['data: {"choices":[{"delta":{"content":"hel','lo"}}]}\n\ndata: [DONE]\n\n'])c.enqueue(enc.encode(part));c.close();}});
 assert.equal(await readStream(new Response(stream),x=>deltas.push(x)),'hello');assert.deepEqual(deltas,['hello']);
 await assert.rejects(readStream(new Response('data: {"error":{"message":"failed"}}\n\n'),()=>{}),/Provider streaming error/);
});
