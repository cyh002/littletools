import {sanitizeQuestion} from './page-context.js?v=1';
const labels={
 openrouter_free_tier_per_minute:'Account per-minute free-model limit',
 openrouter_free_tier_daily:'Account daily free-model quota',
 upstream_provider_shared_pool:'Upstream provider rate-limited',
 openrouter_in_flight_budget:'Concurrent spending limit',
 openrouter_key_limit:'API key usage limit',
 openrouter_credits:'Insufficient credits'
};
const statuses={400:'Invalid request',401:'Authentication failed',402:'Payment or budget limit',403:'Access denied',404:'Endpoint or model not found',408:'Request timed out',413:'Request too large',422:'Invalid request parameters',429:'Rate limited (source not specified)',500:'Provider server error',502:'Upstream error',503:'Provider unavailable',504:'Provider timed out'};
const own=(o,k)=>o&&typeof o==='object'&&Object.hasOwn(o,k)?o[k]:undefined;
function displayText(value,key,limit=1000){
 if(typeof value!=='string'||value.length>16000)return '';
 // Never render raw response metadata, headers, user IDs, or unfiltered provider text.
 const safe=sanitizeQuestion(key?value.split(key).join('[credential omitted]'):value);
 return safe.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g,' ').trim().slice(0,limit);
}
function numeric(value){return (typeof value==='number'||typeof value==='string'&&/^\d+(?:\.\d+)?$/.test(value))&&Number.isFinite(Number(value))&&Number(value)>=0?Number(value):null;}
function headerValue(headers,name){
 if(headers?.get)return headers.get(name);
 if(!headers||typeof headers!=='object')return null;
 const k=Object.keys(headers).find(k=>k.toLowerCase()===name.toLowerCase());return k?headers[k]:null;
}
function retryAfter(value,now){
 const n=numeric(value);if(n!==null)return now+n*1000;
 if(typeof value==='string'){const parsed=Date.parse(value);if(Number.isFinite(parsed))return parsed;}
 return null;
}
export function describeError({status=0,error,headers,credential='',now=Date.now()}={}){
 const metadata=own(error,'metadata'),bodyHeaders=own(metadata,'headers');
 const getHeader=name=>headerValue(headers,name)??headerValue(bodyHeaders,name);
 const code=numeric(own(error,'code')),http=Number.isInteger(status)&&status>=400&&status<=599?status:0;
 const effective=http||(Number.isInteger(code)&&code>=400&&code<=599?code:0);
 const rawSource=own(metadata,'limit_source');
 const source=typeof rawSource==='string'&&Object.hasOwn(labels,rawSource)?rawSource:'';
 const title=(source?labels[source]:statuses[effective])||'AI endpoint error';
 const reset=numeric(getHeader('X-RateLimit-Reset'));
 const seconds=numeric(own(metadata,'retry_after_seconds'));
 // OpenRouter reset is epoch milliseconds; epoch seconds are also used by some compatible services.
 const resetAt=reset!==null&&reset>=1000000000?(reset<100000000000?reset*1000:reset):null;
 const times=[retryAfter(getHeader('Retry-After'),now),seconds!==null?now+seconds*1000:null,resetAt].filter(t=>Number.isFinite(t)&&t>now&&t<=now+30*86400000);
 const retryAt=times.length?Math.max(...times):null;
 const limit=numeric(getHeader('X-RateLimit-Limit')),remaining=numeric(getHeader('X-RateLimit-Remaining'));
 return {title:(http?'HTTP '+http:effective?'API error '+effective:'AI error')+' — '+title,
  message:displayText(own(error,'message'),credential),source,
  provider:displayText(own(metadata,'provider_name'),credential,120),
  hint:displayText(own(metadata,'remedy_hint'),credential),
  retryAt,limit,remaining,
  retryable:effective===408||effective===429||effective>=500||source==='openrouter_in_flight_budget'};
}
export class ProviderError extends Error{
 constructor(details){super(details.title);this.name='ProviderError';this.details=details;}
}
export async function readProviderError(response,credential=''){
 // Bound untrusted error bodies even when content length is not exposed by CORS.
 const reader=response.body?.getReader();let raw='',data;
 if(reader){const decoder=new TextDecoder();let bytes=0;
  try{while(true){const {done,value}=await reader.read();if(done){raw+=decoder.decode();break;}bytes+=value.byteLength;if(bytes>65536){raw='';break;}raw+=decoder.decode(value,{stream:true});}
   try{data=JSON.parse(raw);}catch{} // HTML, plain text, or oversized bodies are not displayed.
  }catch{}finally{await reader.cancel().catch(()=>{});}
 }
 return new ProviderError(describeError({status:response.status,error:own(data,'error'),headers:response.headers,credential}));
}
