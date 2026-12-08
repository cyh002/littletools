// Browser-only endpoint diagnostics. No credentials or responses are persisted.
export const LEGACY = '2025-11-25';
export const MODERN = '2026-07-28';
export function endpoint(value) {
  const u = new URL(value.trim());
  if (u.username || u.password || u.hash) throw Error('Do not put credentials or fragments in the URL.');
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && ['localhost','127.0.0.1'].includes(u.hostname))) throw Error('Use HTTPS or HTTP localhost.');
  return u;
}
export function apiPath(base, path) {
  const u = endpoint(base);
  u.pathname = u.pathname.replace(/\/+$/, '').replace(/\/(?:chat\/completions|models|embeddings|responses)$/, '') + '/' + path;
  return u.href;
}
export function sseMessages(raw) {
  return raw.split(/\r?\n\r?\n/).filter((_, i, a) => i < a.length-1).flatMap(event => {
    const data = event.split(/\r?\n/).filter(l=>l.startsWith('data:')).map(l=>l.slice(5).replace(/^ /,'')).join('\n');
    if (data === '[DONE]') return ['[DONE]'];
    try { return [JSON.parse(data)]; } catch { return []; }
  });
}
export function mcpRequest(method, params, id, version) {
  const body = {jsonrpc:'2.0',method,params:{...params}};
  if (id !== null) body.id = id;
  if (version === MODERN) body.params._meta = {'io.modelcontextprotocol/clientInfo':{name:'littletools',version:'1.0'}};
  const headers = {Accept:'application/json, text/event-stream','Content-Type':'application/json'};
  if (version) headers['MCP-Protocol-Version']=version;
  if (version===MODERN) {
    headers['Mcp-Method']=method;
    if (method==='tools/call') headers['Mcp-Name']=params.name;
  }
  return {body,headers};
}
export function classify(code) {
  if(code===401) return 'Authentication rejected (check token or scheme).';
  if(code===403) return 'Forbidden (scope, policy, WAF or permissions).';
  if(code===404) return 'Not found (check base path, deployment or route).';
  if(code===405) return 'Method not allowed.';
  if(code===429) return 'Rate limit or quota reached.';
  if(code>=500) return 'Server or upstream gateway error.';
  if(code>=400) return 'Request rejected; inspect response.';
  return 'HTTP response received.';
}
export function evaluate(kind, data, events=[]) {
  const msg=data?.choices?.[0]?.message;
  if(kind==='models') return Array.isArray(data?.data)&&data.data.every(m=>typeof m?.id==='string');
  if(kind==='chat') return typeof msg?.content==='string' && msg.content.length>0;
  if(kind==='responses') return Array.isArray(data?.output);
  if(kind==='tools') return msg?.tool_calls?.some(t=>t.function?.name==='sample_lookup')===true;
  if(kind==='json') { try { const v=JSON.parse(msg?.content); return v.ok===true; } catch { return false; } }
  if(kind==='embeddings') return Array.isArray(data?.data?.[0]?.embedding)&&data.data[0].embedding.length>0&&data.data[0].embedding.every(Number.isFinite);
  if(kind==='stream') return events.includes('[DONE]')&&events.some(e=>typeof e?.choices?.[0]?.delta?.content==='string'&&e.choices[0].delta.content.length>0);
  return true;
}
export function modelPlan(kind,base,model,prompt) {
  if(kind==='models') return {url:apiPath(base,'models'),method:'GET'};
  if(!model.trim()) throw Error('Enter a model ID or discover models first.');
  const common={model:model.trim(),messages:[{role:'user',content:prompt||'Reply with the word hello.'}]};
  let body=common, path='chat/completions';
  if(kind==='stream') body={...common,stream:true};
  if(kind==='tools') body={...common,messages:[{role:'user',content:'Call sample_lookup with query hello. Do not answer directly.'}],tools:[{type:'function',function:{name:'sample_lookup',description:'Synthetic lookup. No external action.',parameters:{type:'object',properties:{query:{type:'string'}},required:['query']}}}],tool_choice:{type:'function',function:{name:'sample_lookup'}}};
  if(kind==='json') body={...common,messages:[{role:'user',content:'Return JSON with exactly one property ok set to true.'}],response_format:{type:'json_object'}};
  if(kind==='embeddings') {path='embeddings';body={model:model.trim(),input:'Synthetic embedding test'};}
  if(kind==='responses') {path='responses';body={model:model.trim(),input:prompt||'Reply with hello.'};}
  return {url:apiPath(base,path),method:'POST',body};
}
export async function request({url,method,body,headers={},signal,rpcId},fetcher=fetch) {
  const target=endpoint(url);
  const ctl=new AbortController();
  const abort=()=>ctl.abort();
  if(signal?.aborted) abort();
  signal?.addEventListener('abort',abort,{once:true});
  const timer=setTimeout(abort,25000);
  const start=performance.now();
  try {
    const h=new Headers(headers);
    if(body!==undefined&&!h.has('Content-Type')) h.set('Content-Type','application/json');
    const res=await fetcher(target.href,{method,headers:h,body:body===undefined?undefined:JSON.stringify(body),signal:ctl.signal,redirect:'error',credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer'});
    const ttfb=Math.round(performance.now()-start);
    const type=res.headers.get('content-type')||'';
    const stream=type.includes('text/event-stream');
    const decoder=new TextDecoder();
    let raw='',bytes=0,truncated=false,events=[];
    if(res.body) {
      const reader=res.body.getReader();
      try {
        while(true) {
          const {done,value}=await reader.read();
          if(done){raw+=decoder.decode();break;}
          const room=131072-bytes;
          bytes+=value.byteLength;
          raw+=decoder.decode(value.subarray(0,Math.max(0,room)),{stream:true});
          if(stream) {
            events=sseMessages(raw);
            if(events.includes('[DONE]')||(rpcId!==undefined&&events.some(e=>e?.id===rpcId))) break;
          }
          if(bytes>=131072){truncated=true;break;}
        }
      } finally {reader.cancel().catch(()=>{});}
    }
    if(stream) events=sseMessages(raw);
    let data=null;
    if(stream) data=rpcId!==undefined?events.find(e=>e?.id===rpcId):null;
    else try{data=JSON.parse(raw);}catch{}
    return {status:res.status,ok:res.ok,ttfb,ms:Math.round(performance.now()-start),type,raw,data,events,truncated,session:res.headers.get('mcp-session-id'),headers:[...res.headers.keys()]};
  } finally {clearTimeout(timer);signal?.removeEventListener('abort',abort);}
}
