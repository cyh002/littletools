export const HOUR=3600000;
export const TTL=24*HOUR, MAX_BODY=8192, MAX_REQUESTS=50;
const MAX_CREATIONS_PER_IP = 10;
export const STATUSES=[200,202,204,400,401,403,404,429,500,503];
export const METHODS=['GET','HEAD','POST','PUT','PATCH','DELETE','OPTIONS'];
const secret=/password|passwd|secret|token|authorization|cookie|api.?key|credential|private.?key|session|signature|bearer|jwt|email|phone|address|ssn|credit.?card|(?:^|[-_])ip(?:$|[-_])|forwarded|referer/i;
const enc=new TextEncoder();
export function size(s){return enc.encode(s).length;}
export function shape(v,depth=0){
  if(depth>=12)return 'depth limit';
  if(v===null)return 'null';
  if(Array.isArray(v))return v.length?[shape(v[0],depth+1)]:[];
  if(typeof v==='object')return Object.fromEntries(Object.entries(v).slice(0,100).map(([k,x])=>[k,shape(x,depth+1)]));
  return typeof v;
}
export function redact(v,depth=0){
  if(depth>=12)return '[depth limit]';
  if(Array.isArray(v))return v.map(x=>redact(x,depth+1));
  if(v!==null&&typeof v==='object')return Object.fromEntries(Object.entries(v).map(([k,x])=>[k,secret.test(k)?'[redacted]':redact(x,depth+1)]));
  return v;
}
export function capture({method,path='/',headers,query,body,bytes,mode,at}){
  // shape: names and types only. preview: selected values, key-based redaction. raw: everything as received
  // (debugging only). In every mode the values go only to the owner's open tab and are never stored.
  const raw=mode==='raw',inspect=mode==='preview'||raw;
  const visible=new Set(['content-type','content-length','accept','user-agent','x-request-id','x-event-type','x-webhook-event']);
  const h=Object.fromEntries(headers.filter(([k])=>!k.startsWith('cf-')&&!/^(true-client-ip|x-real-ip)$/i.test(k)).slice(0,100).map(([k,v])=>[k,raw?v.slice(0,4096):inspect&&visible.has(k)&&!secret.test(k)?v.slice(0,256):'[hidden]']));
  const q=query.slice(0,100).map(([k,v])=>[k,raw?v.slice(0,4096):inspect&&!secret.test(k)?v.slice(0,256):'[hidden]']);
  let parsed,format='text';
  const mime=headers.find(([k])=>k==='content-type')?.[1]?.split(';')[0].trim().toLowerCase();
  try{parsed=JSON.parse(body);format='json';}catch{}
  if(format==='text'&&mime==='application/x-www-form-urlencoded'){
    const fields=new Map();
    for(const [k,v] of new URLSearchParams(body)){
      const prior=fields.get(k);
      fields.set(k,prior===undefined?v:Array.isArray(prior)?[...prior,v]:[prior,v]);
    }
    parsed=Object.fromEntries(fields);format='form';
  }
  const structured=format!=='text';
  return {method,path:String(path).slice(0,256),at,bytes,headers:h,query:q,shape:structured?shape(parsed):null,body:raw?(format==='json'?JSON.stringify(parsed,null,2):body):inspect?(structured?JSON.stringify(redact(parsed),null,2):body):null,format,mode:raw?'raw':inspect?'preview':'shape'};
}
export function options(input){
  if(!input||!['shape','preview','raw'].includes(input.mode)||!STATUSES.includes(input.status))throw Error('Invalid session options');
  const response=input.response??{ok:true};
  if(!response||typeof response!=='object'||Array.isArray(response)||size(JSON.stringify(response))>1024)throw Error('Response must be a JSON object up to 1 KiB');
  return {mode:input.mode,status:input.status,response};
}
export function reserve(previous, ip, now, id) {
  const dayMs = 86_400_000;
  const hour = Math.floor(now / HOUR), day = Math.floor(now / dayMs);
  const state = {
    hour, day,
    ips: previous?.hour === hour ? { ...previous.ips } : {},
    daily: previous?.day === day ? previous.daily : 0,
    active: (previous?.active || []).filter(session => session.expires > now),
  };
  const networkReset = (state.ips[ip] || 0) >= MAX_CREATIONS_PER_IP ? (hour + 1) * HOUR : 0;
  const dailyReset = state.daily >= 300 ? (day + 1) * dayMs : 0;
  const slotReset = state.active.length >= 100 ? Math.min(...state.active.map(session => session.expires)) : 0;
  const reset = Math.max(networkReset, dailyReset, slotReset);
  if (reset) {
    let reason = 'All webhook slots are in use.';
    if (reset === dailyReset) reason = 'Webhooks reached the daily creation limit.';
    else if (reset === networkReset) reason = `This network reached ${MAX_CREATIONS_PER_IP} new webhook URLs this hour.`;
    return { reason, retryAfter: Math.ceil((reset - now) / 1000) };
  }
  state.ips[ip] = (state.ips[ip] || 0) + 1;
  state.daily++;
  state.active.push({ id, expires: now + TTL });
  return { state };
}
export async function readBounded(req,max){
  const length=req.headers.get('content-length');
  if(length!==null&&(!/^\d+$/.test(length)||Number(length)>max))throw Error('too large');
  if(!req.body)return new Uint8Array();
  const reader=req.body.getReader(),chunks=[];let n=0;
  try{while(true){const {done,value}=await reader.read();if(done)break;n+=value.byteLength;if(n>max){reader.cancel().catch(()=>{});throw Error('too large');}chunks.push(value);}}
  finally{reader.releaseLock();}
  const out=new Uint8Array(n);let offset=0;for(const c of chunks){out.set(c,offset);offset+=c.byteLength;}return out;
}
export const hex=b=>Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,'0')).join('');
export const random=()=>hex(crypto.getRandomValues(new Uint8Array(32)));
export const digest=async s=>hex(await crypto.subtle.digest('SHA-256',enc.encode(s)));
export async function ipKey(secret,ip,now){
  const key=await crypto.subtle.importKey('raw',enc.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  return hex(await crypto.subtle.sign('HMAC',key,enc.encode('live-hook:'+Math.floor(now/HOUR)+':'+ip)));
}
export function same(a,b){if(typeof a!=='string'||typeof b!=='string'||a.length!==b.length)return false;let d=0;for(let i=0;i<a.length;i++)d|=a.charCodeAt(i)^b.charCodeAt(i);return d===0;}
