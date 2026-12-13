import test from 'node:test';
import assert from 'node:assert/strict';
import {sanitizeContextText,sanitizeQuestion,restrictFields} from '../public/js/page-context.js';
import {describeError,readProviderError,ProviderError} from '../public/js/ai-help-errors.js?v=1';
import {credentialScope,rememberedKey,saveRememberedKey} from '../public/js/ai-help-credentials.js?v=1';
import {PROVIDERS,initialConfig,requestPlan,responseText} from '../public/js/ai-help-providers.js?v=1';
import {completionURL,readStream,DEFAULT_ENDPOINT,DEFAULT_MODEL} from '../public/js/ai-help.js';
test('default and safe URL normalization',()=>{
 assert.equal(DEFAULT_MODEL,'gemini-4-hydrogen');
 assert.equal(DEFAULT_ENDPOINT,'https://generativelanguage.googleapis.com/v1beta');
 assert.equal(completionURL(PROVIDERS.openrouter.endpoint),'https://openrouter.ai/api/v1/chat/completions');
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
 await assert.rejects(readStream(new Response('data: {"error":{"message":"failed"}}\n\n'),()=>{}),/AI error/);
});

test('rate limits use documented sources, safe details and retry timing',async()=>{
 const now=1797000000000;
 const upstream=describeError({status:429,now,credential:'fake-test-key',error:{message:'Provider busy; fake-test-key',metadata:{limit_source:'upstream_provider_shared_pool',provider_name:'Example Provider',retry_after_seconds:59,raw:'PRIVATE_RAW_SENTINEL',headers:{Authorization:'HEADER_SENTINEL'}}}});
 assert.match(upstream.title,/HTTP 429.*Upstream provider/);assert.equal(upstream.provider,'Example Provider');assert.equal(upstream.retryAt,now+59000);assert.doesNotMatch(JSON.stringify(upstream),/fake-test-key|PRIVATE_RAW_SENTINEL|HEADER_SENTINEL/);
 const account=describeError({status:429,now,error:{metadata:{limit_source:'openrouter_free_tier_per_minute',headers:{'X-RateLimit-Reset':String(now+60000),'X-RateLimit-Limit':'20','X-RateLimit-Remaining':'0'}}}});
 assert.match(account.title,/per-minute/);assert.equal(account.limit,20);assert.equal(account.remaining,0);assert.equal(account.retryAt,now+60000);
 const daily=describeError({status:429,now,error:{metadata:{limit_source:'openrouter_free_tier_daily'}}});assert.match(daily.title,/daily/);assert.equal(daily.retryAt,null);
 assert.match(describeError({status:429}).title,/source not specified/);
 assert.equal(describeError({status:429,now,headers:new Headers({'Retry-After':'30'})}).retryAt,now+30000);
 assert.equal(describeError({status:429,now,headers:new Headers({'Retry-After':new Date(now+40000).toUTCString()})}).retryAt,now+40000);
 const error=await readProviderError(new Response('<html>PRIVATE_SENTINEL</html>',{status:502}));
 assert.ok(error instanceof ProviderError);assert.doesNotMatch(JSON.stringify(error.details),/PRIVATE_SENTINEL/);
 const streamed=new Response('data: {"error":{"code":429,"message":"Busy","metadata":{"limit_source":"upstream_provider_shared_pool"}}}\n\n');
 await assert.rejects(readStream(streamed,()=>{}),e=>e instanceof ProviderError&&e.details.source==='upstream_provider_shared_pool');
});

test('provider presets, legacy config migration, native Gemini request and SSE',async()=>{
 assert.equal(initialConfig(null).provider,'gemini');
 assert.deepEqual(initialConfig({endpoint:PROVIDERS.openrouter.endpoint,model:'openrouter/free'}),{provider:'openrouter',endpoint:PROVIDERS.openrouter.endpoint,model:'openrouter/free'});
 assert.equal(initialConfig({provider:'gemini',endpoint:'https://example.com/v1beta',model:'custom-model'}).endpoint,'https://example.com/v1beta');
 const plan=requestPlan({provider:'gemini',endpoint:DEFAULT_ENDPOINT,model:DEFAULT_MODEL},'test-key','system',[{role:'user',content:'prior'},{role:'assistant',content:'answer'}],{role:'user',content:'question'});
 assert.equal(plan.url,'https://generativelanguage.googleapis.com/v1beta/models/gemini-4-hydrogen:streamGenerateContent?alt=sse');
 assert.equal(plan.headers['x-goog-api-key'],'test-key');assert.equal(plan.headers.Authorization,undefined);assert.deepEqual(plan.body.contents.map(m=>m.role),['user','model','user']);
 assert.equal(plan.body.systemInstruction.parts[0].text,'system');assert.equal(plan.body.tools,undefined);
 assert.throws(()=>requestPlan({provider:'gemini',endpoint:DEFAULT_ENDPOINT,model:'a/b'},'','',[],{role:'user',content:''}));
 const openai=requestPlan({provider:'openrouter',endpoint:PROVIDERS.openrouter.endpoint,model:PROVIDERS.openrouter.model},'test-key','system',[],{role:'user',content:'question'});
 assert.equal(openai.headers.Authorization,'Bearer test-key');assert.equal(openai.body.model,'openrouter/free');assert.equal(openai.protocol,'openai');
 const s=new Response('data: {"candidates":[{"content":{"parts":[{"thought":true,"text":"hidden"},{"text":"hel"}]}}]}\n\ndata: {"candidates":[{"content":{"parts":[{"text":"lo"}]}}]}\n\n');
 assert.equal(await readStream(s,()=>{},'','gemini'),'hello');
 assert.equal(responseText({candidates:[{content:{parts:[{text:'hello'}]}}]},'gemini'),'hello');
});

test('remembered keys are opt-in and scoped to exact provider and normalized endpoint',()=>{
 const m=new Map();const storage={getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k)};
 const a={provider:'gemini',endpoint:'https://generativelanguage.googleapis.com/v1beta'},b={provider:'gemini',endpoint:'https://other.example.com/v1beta'},c={provider:'custom',endpoint:a.endpoint};
 assert.equal(rememberedKey(storage,a),'');saveRememberedKey(storage,a,'fake-key',false);assert.equal(m.size,0);
 saveRememberedKey(storage,a,'fake-key',true);assert.equal(rememberedKey(storage,a),'fake-key');
 assert.equal(rememberedKey(storage,{...a,endpoint:a.endpoint+'/'}),'fake-key');
 assert.equal(rememberedKey(storage,b),'');assert.equal(rememberedKey(storage,c),'');
 saveRememberedKey(storage,b,'other-key',true);saveRememberedKey(storage,a,'',false);
 assert.equal(rememberedKey(storage,a),'');assert.equal(rememberedKey(storage,b),'other-key');
 assert.throws(()=>credentialScope({...a,endpoint:'https://example.com/?key=secret'}));
 assert.equal(rememberedKey({getItem(){throw Error('disabled')}},a),'');
});
