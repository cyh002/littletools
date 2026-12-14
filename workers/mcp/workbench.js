// Private agent workbench. No public proxy; reuse existing DOs and their quotas.
import {readBounded, random, digest, same, size} from '../shared/limits.js';
import {endpoints, MAX_ENDPOINTS, TTL as MOCK_TTL} from '../mock/core.js';
import {options, TTL as HOOK_TTL, METHODS as HOOK_METHODS} from '../live-webhook/core.js';

const MOCK='https://mock.chriscyanya.com', HOOK='https://hooks.chriscyanya.com';
const ID=/^[a-f0-9]{32}$/, TOKEN=/^[a-f0-9]{64}$/;
const versions=['2025-11-25','2025-06-18','2025-03-26'];
const info={name:'littletools-workbench',version:'0.1.0'};
const headers={'Cache-Control':'no-store','Content-Type':'application/json; charset=utf-8','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'; sandbox"};
const json=(v,status=200,extra={})=>new Response(v===null?null:JSON.stringify(v),{status,headers:{...headers,...extra}});
const rpcError=(id,code,message)=>({jsonrpc:'2.0',id,error:{code,message}});
const ok=(id,result)=>({jsonrpc:'2.0',id,result});
const obj=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const str=(description,extra={})=>({type:'string',description,...extra});
const ident=str('Temporary session ID',{pattern:'^[a-f0-9]{32}$'});
const owner=str('Disposable session owner credential; never a production token',{pattern:'^[a-f0-9]{64}$'});
const routes={type:'array',minItems:1,maxItems:MAX_ENDPOINTS,items:{type:'object',additionalProperties:false,required:['method','path','status','body'],properties:{method:{enum:['GET','POST','PUT','PATCH','DELETE']},path:str('Literal route path'),description:str('Optional owner-only route description',{maxLength:240}),status:{enum:[200,201,202,204,400,401,403,404,409,422,429,500,502,503]},body:{}}}};
const method={enum:HOOK_METHODS};
const schema=(properties,required=[])=>({type:'object',properties,required,additionalProperties:false});
const tool=(name,description,properties,required,readOnlyHint=false,destructiveHint=false)=>({name,description,inputSchema:schema(properties,required),annotations:{readOnlyHint,destructiveHint,openWorldHint:!name.startsWith('json_')}});
export const tools=[
 tool('mock_create','Create a temporary public synthetic REST API. Only fictional data. Expires in 24 hours.',{endpoints:routes},['endpoints']),
 tool('mock_list_endpoints','Inspect an owned mock session, including its configured routes and request count.',{id:ident,token:owner},['id','token'],true),
 tool('mock_update_response','Replace all routes in an owned mock session; use list first if you need to retain other routes.',{id:ident,token:owner,endpoints:routes},['id','token','endpoints'],false,true),
 tool('mock_delete_endpoint','Delete the entire owned mock session, not just one route.',{id:ident,token:owner},['id','token'],false,true),
 tool('webhook_create','Create a temporary public webhook. It accepts traffic only while a live listener is attached. No history is stored.',{mode:{enum:['shape','preview']},status:{enum:[200,202,204,400,401,403,404,429,500,503]},response:{type:'object'}},[]),
 tool('webhook_wait','Attach to an owned webhook and wait up to 10 seconds for one incoming request. No browser may be listening at the same time. No backlog.',{id:ident,token:owner},['id','token']),
 tool('webhook_probe','Attach a listener, send a synthetic POST to the owned webhook, and return the captured event and HTTP response. No backlog.',{id:ident,token:owner,body:{}},['id','token']),
 tool('http_request','Send a bounded diagnostic request ONLY to LittleTools temporary mock or webhook URLs. No upstream proxy, arbitrary headers, redirects or production credentials.',{url:str('Exact HTTPS mock.chriscyanya.com/m/<id>/... or hooks.chriscyanya.com/w/<id>/... URL'),method,body:{}},['url','method']),
 tool('json_validate','Parse and validate JSON text; return parsed data or a parse error.',{text:str('JSON text')},['text'],true),
 tool('json_extract','Extract one value using an RFC 6901 JSON Pointer (empty string selects the root).',{data:{},pointer:str('JSON Pointer')},['data','pointer'],true)
];
const definitions=new Map(tools.map(t=>[t.name,t]));
const stub=(ns,id)=>{if(!ns)throw Error('Required service binding unavailable');return ns.get(ns.idFromName(id));};
function checkOwner(a){if(!ID.test(a.id)||!TOKEN.test(a.token)||typeof a.id!=='string'||typeof a.token!=='string')throw Error('Invalid disposable session ID or token');}
function bodyLimit(v,n){const s=JSON.stringify(v);if(s===undefined||size(s)>n)throw Error('JSON body too large or invalid');return s;}
export function target(value){
 if(typeof value!=='string'||value.length>2048||/[\x00-\x20\\]/.test(value))throw Error('Invalid URL');
 const u=new URL(value);
 if(u.protocol!=='https:'||u.username||u.password||u.port||u.hash)throw Error('Use an exact HTTPS lab URL');
 const m=u.origin===MOCK?/^\/m\/[a-f0-9]{32}(\/[A-Za-z0-9._~/-]*)?$/:u.origin===HOOK?/^\/w\/[a-f0-9]{32}(\/[A-Za-z0-9._~/-]*)?$/:null;
 if(!m||!m.test(u.pathname)||u.pathname.length>512||u.pathname.split('/').some(x=>x==='.'||x==='..'))throw Error('Only LittleTools temporary lab URLs are permitted');
 return u;
}
export function extract(data,pointer){
 if(typeof pointer!=='string'||pointer.length>2048||(pointer!==''&&!pointer.startsWith('/')))throw Error('Invalid JSON Pointer');
 for(const key of pointer===''?[]:pointer.slice(1).split('/')){
  if(/~(?![01])/.test(key))throw Error('Invalid JSON Pointer escape');
  const k=key.replace(/~1/g,'/').replace(/~0/g,'~');
  if(data===null||typeof data!=='object'||(Array.isArray(data)&&!/^(0|[1-9]\d*)$/.test(k))||!Object.hasOwn(data,k))throw Error('JSON Pointer not found');
  data=data[k];
 }
 return data;
}
async function fetchBounded(fetcher,url,init={}){
 const response=await fetcher(url,{...init,redirect:'manual',signal:AbortSignal.timeout(8000)});
 // Older Workers runtimes lack redirect:error. Never follow or disclose redirect destinations.
 if(response.status>=300&&response.status<400){if(response.body)await response.body.cancel().catch(()=>{});throw Error('Lab redirect rejected');}
 const raw=new TextDecoder().decode(await readBounded(response,24576));
 let body=raw;try{body=JSON.parse(raw);}catch{}
 return {status:response.status,body:raw===''?null:body,contentType:response.headers.get('content-type'),remaining:response.headers.get('x-mock-remaining')};
}
async function enabled(fetcher,origin){
 const r=await fetchBounded(fetcher,origin+'/config');
 if(r.status!==200||r.body?.enabled!==true)throw Error('Target lab is disabled or unavailable');
}
async function objectResult(response){
 const raw=await readBounded(response,24576);
 if(!response.ok)throw Error('Lab operation rejected (HTTP '+response.status+')');
 return raw.length?JSON.parse(new TextDecoder().decode(raw)):{ok:true};
}
async function reserve(ns,id,kind,now){
 // A single owner quota bucket in the SAME public registry, not a quota bypass.
 // Fixed input keeps the bucket stable even when the owner's bearer key rotates.
 const key=await digest('littletools-private-workbench:'+kind+':'+Math.floor(now/3600000));
 const r=await stub(ns,'global').fetch('https://internal/reserve',{method:'POST',body:JSON.stringify({id,ip:key,now})});
 if(!r.ok)throw Error('Lab creation quota reached or unavailable (HTTP '+r.status+')');
}
async function create(env,fetcher,kind,a){
 const mock=kind==='mock',origin=mock?MOCK:HOOK,ns=mock?env.WORKBENCH_MOCKS:env.WORKBENCH_HOOKS,registry=mock?env.WORKBENCH_MOCK_REGISTRY:env.WORKBENCH_HOOK_REGISTRY;
 const cfg=mock?{endpoints:endpoints(a.endpoints),edits:0}:options({mode:a.mode??'shape',status:a.status??200,response:a.response??{ok:true}});
 if(!mock&&!['shape','preview'].includes(cfg.mode))throw Error('Raw capture is not available through MCP');
 await enabled(fetcher,origin);
 const id=random(16),token=random(),now=Date.now(),expires=now+(mock?MOCK_TTL:HOOK_TTL);
 await reserve(registry,id,kind,now);
 const r=await stub(ns,id).fetch('https://internal/init',{method:'POST',body:JSON.stringify({...cfg,hash:await digest(token),expires,count:0})});
 await objectResult(r);
 return {id,token,expires,url:origin+(mock?'/m/':'/w/')+id,...(mock?{endpoints:cfg.endpoints}:{mode:cfg.mode,status:cfg.status,notice:'No requests accepted without a live listener. Use webhook_probe or webhook_wait.'})};
}
async function manageMock(env,fetcher,a,method){
 checkOwner(a);
 const payload=method==='PUT'?bodyLimit({endpoints:endpoints(a.endpoints)},24576):undefined;
 await enabled(fetcher,MOCK);
 return objectResult(await stub(env.WORKBENCH_MOCKS,a.id).fetch(new Request(MOCK+'/api/session/'+a.id,{method,headers:{Authorization:'Bearer '+a.token,'Content-Type':'application/json'},body:payload})));
}
async function request(fetcher,a){
 const u=target(a.url);
 if(!HOOK_METHODS.includes(a.method))throw Error('Unsupported HTTP method');
 if(['GET','HEAD'].includes(a.method)&&Object.hasOwn(a,'body'))throw Error('GET and HEAD cannot have a body');
 const body=Object.hasOwn(a,'body')?bodyLimit(a.body,8192):undefined;
 const start=Date.now();
 const r=await fetchBounded(fetcher,u.href,{method:a.method,headers:body===undefined?{}:{'Content-Type':'application/json'},body});
 return {...r,ms:Date.now()-start};
}
async function listen(env,fetcher,a,probe){
 checkOwner(a);
 const body=probe?bodyLimit(Object.hasOwn(a,'body')?a.body:{event:'littletools.test'},8192):undefined;
 await enabled(fetcher,HOOK);
 const url=HOOK+'/listen/'+a.id;
 const r=await stub(env.WORKBENCH_HOOKS,a.id).fetch(new Request(url,{headers:{Upgrade:'websocket','Sec-WebSocket-Protocol':'littletools-v1, lt.'+a.token,Origin:HOOK}}));
 const ws=r.webSocket;
 if(r.status!==101||!ws)throw Error('Webhook listener rejected (HTTP '+r.status+'); close any existing browser listener');
 const path='/mcp-probe-'+random(8);
 let timer,settle,event,http;
 const wait=new Promise((resolve,reject)=>{
  let ready=false;
  settle=resolve;
  timer=setTimeout(()=>resolve({timedOut:true,...(http?{http}:{})}),10000);
  ws.addEventListener('message',e=>{
   try{
    const v=JSON.parse(e.data);
    if(v.type==='ready'&&!ready){
     ready=true;
     if(probe)fetchBounded(fetcher,HOOK+'/w/'+a.id+path,{method:'POST',headers:{'Content-Type':'application/json'},body}).then(x=>{http=x;if(event)resolve({event,http});},reject);
    }else if(v.type==='request'&&(!probe||v.event?.path===path)){
     if(v.event?.mode==='raw'){reject(Error('Raw capture is not available through MCP'));return;}
     event=v.event;
     if(!probe)resolve({event,count:v.count});else if(http)resolve({event,http});
    }
   }catch{reject(Error('Invalid webhook event'));}
  });
  ws.addEventListener('close',()=>resolve({closed:true}));
  ws.addEventListener('error',()=>reject(Error('Webhook connection failed')));
 });
 try{ws.accept();return await wait;}
 finally{clearTimeout(timer);settle?.({closed:true});try{ws.close(1000,'Finished');}catch{}}
}
export async function execute(name,a,env,fetcher=fetch){
 switch(name){
 case 'mock_create':return create(env,fetcher,'mock',a);
 case 'mock_list_endpoints':return manageMock(env,fetcher,a,'GET');
 case 'mock_update_response':return manageMock(env,fetcher,a,'PUT');
 case 'mock_delete_endpoint':return manageMock(env,fetcher,a,'DELETE');
 case 'webhook_create':return create(env,fetcher,'hook',a);
 case 'webhook_wait':return listen(env,fetcher,a,false);
 case 'webhook_probe':return listen(env,fetcher,a,true);
 case 'http_request':return request(fetcher,a);
 case 'json_validate':if(typeof a.text!=='string')throw Error('Expected JSON text');return {valid:true,data:JSON.parse(a.text)};
 case 'json_extract':return {value:extract(a.data,a.pointer)};
 default:throw Error('Unknown tool');
 }
}
export async function workbench(req,env,fetcher=fetch){
 // Deliberately independent of the public mock-MCP toggle; fail closed without a strong key.
 if(env.WORKBENCH_ENABLED!=='true'||typeof env.WORKBENCH_TOKEN!=='string'||!TOKEN.test(env.WORKBENCH_TOKEN))return json({error:'Workbench disabled'},503);
 const auth=req.headers.get('Authorization')||'';
 if(!/^Bearer [a-f0-9]{64}$/.test(auth)||!same(await digest(auth.slice(7)),await digest(env.WORKBENCH_TOKEN)))return json({error:'Unauthorized'},401,{'WWW-Authenticate':'Bearer'});
 const u=new URL(req.url);
 if(u.search||req.headers.has('Origin')&&req.headers.get('Origin')!==u.origin)return json({error:'Origin or query rejected'},403);
 if(req.method!=='POST')return json({error:'POST only; no standalone SSE'},405,{Allow:'POST'});
 const version=req.headers.get('MCP-Protocol-Version');
 if(version&&!versions.includes(version))return json({error:'Unsupported protocol version; use legacy initialize'},400);
 let m;
 try{const bytes=await readBounded(req,32768);try{m=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{return json(rpcError(null,-32700,'Parse error'),400);}}catch{return json({error:'Request too large'},413);}
 const id=m?.id??null;
 if(!obj(m)||m.jsonrpc!=='2.0'||typeof m.method!=='string'||(Object.hasOwn(m,'id')&&(id===null||typeof id!=='string'&&!Number.isSafeInteger(id))))return json(rpcError(null,-32600,'Invalid Request'),400);
 if(!Object.hasOwn(m,'id'))return json(null,202); // Notifications have no response or side effects.
 if(m.method==='initialize'){
  if(!obj(m.params)||typeof m.params.protocolVersion!=='string')return json(rpcError(id,-32602,'Missing protocolVersion'));
  return json(ok(id,{protocolVersion:versions.includes(m.params.protocolVersion)?m.params.protocolVersion:versions[0],capabilities:{tools:{}},serverInfo:info,instructions:'Synthetic test data only. Never submit real credentials or customer payloads. Temporary lab URLs are public; owner tokens are disposable.'}));
 }
 if(m.method==='ping')return json(ok(id,{}));
 if(m.method==='tools/list')return json(ok(id,{tools}));
 if(m.method!=='tools/call')return json(rpcError(id,-32601,'Method not found'));
 const def=definitions.get(m.params?.name),a=m.params?.arguments??{};
 if(!def||!obj(a)||Object.keys(a).some(k=>!Object.hasOwn(def.inputSchema.properties,k))||def.inputSchema.required.some(k=>!Object.hasOwn(a,k)))return json(rpcError(id,-32602,'Unknown tool or invalid arguments'));
 try{
  const result=await execute(def.name,a,env,fetcher);
  return json(ok(id,{content:[{type:'text',text:JSON.stringify(result)}],structuredContent:result}));
 }catch(e){
  // Never echo a fetch exception (may include capability URLs) or untrusted JSON parser input.
  const message=e instanceof SyntaxError?'Invalid JSON':String(e?.message||'Operation failed');
  const safe=/^(Lab |Target lab |Required service |Invalid |JSON |Unsupported |Only LittleTools |Use an exact |GET and HEAD |Raw capture |Webhook |Expected |Add 1 to |Paths use |Each endpoint |Duplicate endpoint |Responses exceed |Response must)/.test(message)?message.slice(0,240):'Operation failed';
  return json(ok(id,{isError:true,content:[{type:'text',text:safe}]}));
 }
}
