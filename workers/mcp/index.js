import {workbench} from './workbench.js';
import {config,rpc,metadata,redact,TTL,MAX_CALLS,MAX_CONFIG,MAX_BODY,MAX_EDITS} from './core.js';
import {HOUR,reserve,prune,readBounded,random,digest,ipKey,same,turnstile} from '../shared/limits.js';
const base={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'};
const api={...base,'Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'; sandbox",'X-Frame-Options':'DENY'};
const cors={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'Content-Type, Accept, Authorization, X-Lab-Token, MCP-Protocol-Version, Mcp-Method, Mcp-Name','Access-Control-Allow-Methods':'GET, POST, OPTIONS, DELETE'};
const json=(body,status=200,extra={})=>new Response(body===null?null:JSON.stringify(body),{status,headers:{...api,'Content-Type':'application/json; charset=utf-8',...extra}});
const err=(status,error,extra)=>json({error},status,extra);
const on=e=>e.PUBLIC_ENABLED==='true'&&!!e.TURNSTILE_SECRET&&!!e.TURNSTILE_SITE_KEY;
const stub=(ns,id)=>ns.get(ns.idFromName(id));
const read=async(req,n)=>JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await readBounded(req,n)));
export default {async fetch(req,env){
 const u=new URL(req.url),p=u.pathname;
 if(u.hostname!==env.PUBLIC_HOST)return err(404,'Unknown host');
 if(p==='/workbench')return workbench(req,env);
 if(req.method==='GET'&&['/','/embed/','/app.js','/style.css','/console.js','/console.css'].includes(p)){
  const res=await env.ASSETS.fetch(p==='/'||p==='/embed/'?new Request(new URL('/index.html',u)):req),h=new Headers(res.headers);
  for(const [k,v] of Object.entries(base))h.set(k,v);
  h.set('Content-Security-Policy',"default-src 'none'; script-src 'self' https://challenges.cloudflare.com; style-src 'self'; connect-src 'self' https://challenges.cloudflare.com wss://mcp.chriscyanya.com; frame-src https://challenges.cloudflare.com; base-uri 'none'; form-action 'none'; object-src 'none'; frame-ancestors "+(p==='/embed/'?'https://tools.chriscyanya.com':"'none'"));
  if(p!=='/embed/')h.set('X-Frame-Options','DENY');else h.delete('X-Frame-Options');
  return new Response(res.body,{status:res.status,headers:h});
 }
 if(p==='/version')return json({service:'mcp',sha:env.BUILD_SHA||'unknown'});
 if(p==='/config'&&req.method==='GET')return json({enabled:on(env),siteKey:on(env)?env.TURNSTILE_SITE_KEY:null});
 if(!on(env))return err(503,'MCP Lab switched off');
 if(u.search)return err(400,'Query strings not supported');
 const m=p.match(/^\/s\/([a-f0-9]{32})\/mcp$/);
 if(m){
  if(req.method==='OPTIONS')return json(null,204,cors);
  return stub(env.SESSIONS,m[1]).fetch(req);
 }
 if(req.headers.get('Origin')!==u.origin)return err(403,'Origin rejected');
 if(p==='/api/create'&&req.method==='POST'){
  let input,c;try{input=await read(req,MAX_CONFIG+4096);c=config(input.config);}catch(e){return err(400,e.message);}
  const ip=req.headers.get('CF-Connecting-IP'),problem=await turnstile(env,input.challenge,ip,'create_mcp');
  if(problem)return err(problem==='Verification unavailable'?503:403,problem);
  const id=random(16),owner=random(),client=random(),now=Date.now();
  const ok=await stub(env.REGISTRY,'global').fetch('https://internal/reserve',{method:'POST',body:JSON.stringify({id,ip:await ipKey(env.TURNSTILE_SECRET,'mcp',ip,now),now})});
  if(!ok.ok)return err(429,'Session creation limit');
  const made=await stub(env.SESSIONS,id).fetch('https://internal/init',{method:'POST',body:JSON.stringify({c,owner:await digest(owner),client:await digest(client),expires:now+TTL,count:0,edits:0})});
  if(!made.ok)return err(503,'Cannot create session');
  return json({id,owner,client,expires:now+TTL},201);
 }
 const s=p.match(/^\/(api\/session|listen)\/([a-f0-9]{32})$/);
 if(!s)return err(404,'Not found');
 if(s[1]==='listen'&&(req.method!=='GET'||req.headers.get('Upgrade')?.toLowerCase()!=='websocket'))return err(403,'WebSocket required');
 if(s[1]==='api/session'&&!['PUT','DELETE'].includes(req.method))return err(405,'Method not allowed');
 return stub(env.SESSIONS,s[2]).fetch(req);
}};
export class Registry{
 constructor(ctx){this.ctx=ctx;}
 async fetch(req){
  const {id,ip,now}=await req.json();
  const ok=await this.ctx.storage.transaction(async tx=>{const v=reserve(await tx.get('limits'),ip,now,id,{ttl:TTL,perIp:5,daily:100,active:30});if(!v)return false;await tx.put('limits',v);return true;});
  if(ok)await this.ctx.storage.setAlarm(Math.ceil((now+1)/HOUR)*HOUR);
  return json({ok},ok?200:429);
 }
 async alarm(){const now=Date.now(),s=this.ctx.storage;const keep=await s.transaction(async tx=>{const v=prune(await tx.get('limits'),now);if(!v){await tx.delete('limits');return false;}await tx.put('limits',v);return true;});if(keep)await s.setAlarm(Math.ceil((now+1)/HOUR)*HOUR);}
}
export class Session{
 constructor(ctx){this.ctx=ctx;}
 async fetch(req){
  const u=new URL(req.url),s=this.ctx.storage;
  if(u.hostname==='internal'&&u.pathname==='/init'){
   if(await s.get('config'))return err(409,'Exists');
   const v=await req.json();await s.put('config',v);await s.setAlarm(v.expires);return json({ok:true});
  }
  const v=await s.get('config');
  if(!v||v.expires<=Date.now())return err(410,'Session expired',cors);
  if(u.pathname.startsWith('/listen/')){
   const offered=(req.headers.get('Sec-WebSocket-Protocol')||'').split(',').map(x=>x.trim()),tok=offered.find(x=>/^lt\.[a-f0-9]{64}$/.test(x));
   if(!tok||!offered.includes('littletools-v1')||!same(await digest(tok.slice(3)),v.owner))return err(403,'Invalid listener');
   if(this.ctx.getWebSockets().some(w=>w.readyState===1))return err(409,'Listener already connected');
   const [a,b]=Object.values(new WebSocketPair());this.ctx.acceptWebSocket(b);
   b.send(JSON.stringify({type:'ready',expires:v.expires,count:v.count}));
   return new Response(null,{status:101,webSocket:a,headers:{'Sec-WebSocket-Protocol':'littletools-v1'}});
  }
  if(u.pathname.startsWith('/api/session/')){
   const token=req.headers.get('Authorization')||'';
   if(!/^Bearer [a-f0-9]{64}$/.test(token)||!same(await digest(token.slice(7)),v.owner))return err(403,'Not your session');
   if(req.method==='DELETE'){await this.alarm();return json(null,204);}
   let c;try{c=config(await read(req,MAX_CONFIG));}catch(e){return err(400,e.message);}
   const ok=await s.transaction(async tx=>{const n=await tx.get('config');if(!n||n.expires<=Date.now()||n.edits>=MAX_EDITS)return false;n.c=c;n.edits++;await tx.put('config',n);return true;});
   return ok?json({ok:true}):err(429,'Edit limit');
  }
  const ws=this.ctx.getWebSockets().find(w=>w.readyState===1);
  if(!ws)return err(409,'No live inspector connected',cors);
  const next=await s.transaction(async tx=>{const n=await tx.get('config');if(!n||n.expires<=Date.now()||n.count>=MAX_CALLS)return null;n.count++;await tx.put('config',n);return n;});
  if(!next)return err(429,'Session request limit',cors);
  const start=Date.now(),c=next.c;let msg=null,r;
  const origin=req.headers.get('Origin');
  const authorization=req.headers.get('Authorization')||'';
  const auth=c.auth==='bearer'?(/^Bearer [a-f0-9]{64}$/.test(authorization)?authorization.slice(7):''):req.headers.get('X-Lab-Token')||'';
  if(origin&&origin!==u.origin&&origin!=='https://tools.chriscyanya.com'&&origin!=='https://python.chriscyanya.com')r={status:403,body:{error:'Origin rejected'}};
  else if(c.auth!=='none'&&(!/^[a-f0-9]{64}$/.test(auth)||!same(await digest(auth),next.client)))r={status:401,body:{error:'Invalid diagnostic credential'}};
  else if(req.method!=='POST')r={status:405,body:{error:'POST only; standalone SSE not supported'}};
  else {
   try{const bytes=await readBounded(req,MAX_BODY);try{msg=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{r={status:400,body:{jsonrpc:'2.0',id:null,error:{code:-32700,message:'Parse error'}}};}}catch{r={status:413,body:{error:'Body too large'}};}
   if(!r)r=rpc(c,msg);
  }
  if(c.delay&&req.method==='POST')await new Promise(resolve=>setTimeout(resolve,c.delay));
  const stream=c.sse&&r.status===200&&r.body!==null&&r.raw===undefined;
  const body=r.raw!==undefined?r.raw:r.body===null?null:stream?'event: message\ndata: '+JSON.stringify(r.body)+'\n\n':JSON.stringify(r.body);
  const headers={...api,...cors,'Content-Type':stream?'text/event-stream':'application/json; charset=utf-8',...(r.status===405?{Allow:'POST, OPTIONS'}:{}),...(r.status===401&&c.auth==='bearer'?{'WWW-Authenticate':'Bearer'}:{}),...(r.status===429?{'Retry-After':'5'}:{})};
  try{ws.send(JSON.stringify({type:'trace',count:next.count,at:new Date().toISOString(),method:req.method,headers:metadata(req.headers),request:redact(msg),status:r.status,response:r.raw!==undefined?'[raw experimental response; inspect configured override]':redact(r.body),responseType:headers['Content-Type'],ms:Date.now()-start}));}catch{}
  return new Response(body,{status:r.status,headers});
 }
 async alarm(){for(const w of this.ctx.getWebSockets())try{w.close(1000,'Session ended');}catch{}await this.ctx.storage.deleteAll();await this.ctx.storage.deleteAlarm();}
 webSocketMessage(w){w.close(1008,'Read-only');}
 webSocketClose(w){try{w.close();}catch{}}
 webSocketError(w){try{w.close();}catch{}}
}
