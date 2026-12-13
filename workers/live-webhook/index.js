import {TTL,HOUR,MAX_BODY,MAX_REQUESTS,METHODS,size,capture,options,reserve,readBounded,random,digest,ipKey,same} from './core.js';
const SECURITY={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY','Content-Security-Policy':"default-src 'none'; script-src 'self' https://challenges.cloudflare.com; style-src 'self'; connect-src 'self' https://challenges.cloudflare.com wss://hooks.chriscyanya.com; frame-src https://challenges.cloudflare.com; img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none'"};
function json(v,status=200,extra={}){return new Response(status===204?null:JSON.stringify(v),{status,headers:{...SECURITY,'Content-Type':'application/json; charset=utf-8',...extra}});}
const err=(status,message,extra)=>json({error:message},status,extra);
const origin=env=>'https://'+env.PUBLIC_HOST;
const enabled=env=>env.PUBLIC_ENABLED==='true'&&!!env.TURNSTILE_SECRET&&!!env.TURNSTILE_SITE_KEY;
const stub=(ns,id)=>ns.get(ns.idFromName(id));
const PYTHON_ORIGIN='https://python.chriscyanya.com';
const hookCors=(req,u)=>{const o=req.headers.get('Origin');return o===u.origin||o===PYTHON_ORIGIN?{'Access-Control-Allow-Origin':o,'Vary':'Origin'}:{'Vary':'Origin'};};
const withHookCors=(res,req,u)=>{const h=new Headers(res.headers);for(const [k,v] of Object.entries(hookCors(req,u)))h.set(k,v);return new Response(res.body,{status:res.status,headers:h});};
export default {async fetch(req,env){
  const u=new URL(req.url);
  if(u.hostname!==env.PUBLIC_HOST)return err(404,'Not found');
  const embedded=u.pathname==='/embed/';
  if(req.method==='GET'&&(embedded||['/','/app.js','/style.css','/embed.js','/json-view.js','/http-status.js','/http-status.css','/console.js','/console.css'].includes(u.pathname))){
    const res=await env.ASSETS.fetch(embedded?new Request(new URL('/',u)):req);const h=new Headers(res.headers);
    for(const [k,v] of Object.entries(SECURITY))h.set(k,v);
    // Only /embed/ may be framed, and only by LittleTools.
    if(embedded){h.delete('X-Frame-Options');h.set('Content-Security-Policy',SECURITY['Content-Security-Policy'].replace("frame-ancestors 'none'",'frame-ancestors https://tools.chriscyanya.com'));}
    return new Response(res.body,{status:res.status,headers:h});
  }
  if(u.pathname==='/version')return json({service:'hooks',sha:env.BUILD_SHA||'unknown'});
  if(u.pathname==='/config'&&req.method==='GET')return json({enabled:enabled(env),siteKey:enabled(env)?env.TURNSTILE_SITE_KEY:null});
  if(!enabled(env))return u.pathname.startsWith('/w/')?withHookCors(err(503,'Public inspector is not enabled'),req,u):err(503,'Public inspector is not enabled');
  if(u.pathname==='/create'&&req.method==='POST'){
    if(req.headers.get('Origin')!==origin(env))return err(403,'Origin rejected');
    let input,opts;
    try{input=JSON.parse(new TextDecoder().decode(await readBounded(req,4096)));opts=options(input);}catch{return err(400,'Invalid options or oversized request');}
    if(typeof input.challenge!=='string'||input.challenge.length>2048||!input.challenge)return err(400,'Complete verification first');
    const ip=req.headers.get('CF-Connecting-IP');
    if(!ip)return err(403,'Client address unavailable');
    let verified;
    try{
      const r=await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify',{method:'POST',body:new URLSearchParams({secret:env.TURNSTILE_SECRET,response:input.challenge,remoteip:ip}),signal:AbortSignal.timeout(8000)});
      verified=await r.json();
    }catch{return err(503,'Verification unavailable');}
    if(!verified.success||verified.hostname!==env.PUBLIC_HOST||verified.action!=='create_hook')return err(403,'Verification failed');
    const id=random().slice(0,32),token=random(),now=Date.now();
    const key=await ipKey(env.TURNSTILE_SECRET,ip,now);
    const allowed=await stub(env.REGISTRY,'global').fetch('https://internal/reserve',{method:'POST',body:JSON.stringify({id,ip:key,now})});
    if(allowed.status===429)return allowed;
    if(!allowed.ok)return err(503,'Webhook creation is temporarily unavailable. Try again.');
    const initialized=await stub(env.HOOKS,id).fetch('https://internal/init',{method:'POST',body:JSON.stringify({...opts,hash:await digest(token),expires:now+TTL,count:0})});
    if(!initialized.ok)return err(503,'Session unavailable');
    return json({id,token,expires:now+TTL},201);
  }
  // Webhook URLs accept any sub-path (/w/<id>/v1/chat/completions), like webhook.site, so tools that
  // append a path to a base URL still reach the session. The listener URL stays exact.
  const m=u.pathname.match(/^\/(w|listen)\/([a-f0-9]{32})(\/[^?#]{0,512})?$/);
  if(!m)return err(404,'Not found');
  if(m[1]==='listen'){
    if(m[3])return err(404,'Not found');
    if(req.method!=='GET'||req.headers.get('Upgrade')?.toLowerCase()!=='websocket'||req.headers.get('Origin')!==origin(env)||u.search)return err(403,'WebSocket rejected');
    return stub(env.HOOKS,m[2]).fetch(req);
  }
  if(req.method==='OPTIONS'&&req.headers.has('Access-Control-Request-Method')){
    const cors=hookCors(req,u);
    if(!cors['Access-Control-Allow-Origin'])return err(403,'Origin rejected',cors);
    return new Response(null,{status:204,headers:{...SECURITY,...cors,'Access-Control-Allow-Methods':METHODS.join(', '),'Access-Control-Allow-Headers':'Content-Type, Authorization, Accept, X-API-Key'}});
  }
  if(!METHODS.includes(req.method))return withHookCors(err(405,'Method not supported'),req,u);
  if(u.search.length>4096)return withHookCors(err(414,'Query too large'),req,u);
  return withHookCors(await stub(env.HOOKS,m[2]).fetch(req),req,u);
}};
export class Registry {
  constructor(ctx){this.ctx=ctx;}
  async fetch(req){
    const {id,ip,now}=await req.json();
    const result=await this.ctx.storage.transaction(async tx=>{
      const reservation=reserve(await tx.get('limits'),ip,now,id);
      if(reservation.state)await tx.put('limits',reservation.state);
      return reservation;
    });
    if(!result.state){
      const hours=result.retryAfter>3600;
      const amount=Math.ceil(result.retryAfter/(hours?3600:60));
      const unit=hours?'hour':'minute';
      return err(429,`${result.reason} Try again in about ${amount} ${unit}${amount===1?'':'s'}.`,{'Retry-After':String(result.retryAfter)});
    }
    await this.ctx.storage.setAlarm(Math.ceil((now+1)/HOUR)*HOUR);
    return json({ok:true});
  }
  async alarm(){
    const now=Date.now();
    const keep=await this.ctx.storage.transaction(async tx=>{
      const old=await tx.get('limits');if(!old)return false;
      const active=old.active.filter(x=>x.expires>now);
      const day=Math.floor(now/86400000),daily=old.day===day?old.daily:0;
      const hour=Math.floor(now/HOUR),ips=old.hour===hour?old.ips:{};
      if(!active.length&&!daily&&!Object.keys(ips).length){await tx.delete('limits');return false;}
      await tx.put('limits',{hour,day,daily,ips,active});return true;
    });
    if(keep)await this.ctx.storage.setAlarm(Math.ceil((now+1)/HOUR)*HOUR);
  }
}
export class Hook {
  constructor(ctx){this.ctx=ctx;}
  async fetch(req){
    const u=new URL(req.url),s=this.ctx.storage;
    if(u.hostname==='internal'&&u.pathname==='/init'&&req.method==='POST'){
      const cfg=await req.json();
      if(await s.get('config'))return err(409,'Already exists');
      await s.put('config',cfg);await s.setAlarm(cfg.expires);return json({ok:true});
    }
    const cfg=await s.get('config');
    if(!cfg||cfg.expires<=Date.now())return err(410,'Session expired or unknown');
    if(u.pathname.startsWith('/listen/')){
      const protocols=(req.headers.get('Sec-WebSocket-Protocol')||'').split(',').map(x=>x.trim());
      const tok=protocols.find(x=>/^lt\.[a-f0-9]{64}$/.test(x));
      if(!tok||!protocols.includes('littletools-v1')||!same(await digest(tok.slice(3)),cfg.hash))return err(403,'Invalid listener credential');
      if(this.ctx.getWebSockets().some(ws=>ws.readyState===1))return err(409,'Listener already connected');
      const pair=new WebSocketPair(),client=pair[0],server=pair[1];
      this.ctx.acceptWebSocket(server);
      server.send(JSON.stringify({type:'ready',count:cfg.count,expires:cfg.expires}));
      return new Response(null,{status:101,webSocket:client,headers:{'Sec-WebSocket-Protocol':'littletools-v1'}});
    }
    if(!u.pathname.startsWith('/w/'))return err(404,'Not found');
    if(req.method==='OPTIONS'&&req.headers.has('Access-Control-Request-Method')&&req.headers.get('Origin')===u.origin){
      return new Response(null,{status:204,headers:{...SECURITY,'Access-Control-Allow-Origin':u.origin,'Access-Control-Allow-Methods':METHODS.join(', '),'Access-Control-Allow-Headers':'Content-Type'}});
    }
    if(!this.ctx.getWebSockets().some(ws=>ws.readyState===1))return err(409,'No browser listening; request discarded');
    if(cfg.count>=MAX_REQUESTS)return err(429,'Session request limit reached');
    const headers=[...req.headers.entries()];
    if(headers.reduce((n,[k,v])=>n+size(k)+size(v),0)>16384)return err(431,'Headers too large');
    let raw;
    try{raw=await readBounded(req,MAX_BODY);}catch{return err(413,'Body too large');}
    const event=capture({method:req.method,path:u.pathname.replace(/^\/w\/[a-f0-9]{32}/,'')||'/',headers,query:[...u.searchParams],body:new TextDecoder().decode(raw),bytes:raw.length,mode:cfg.mode,at:Date.now()});
    // Reserve atomically after reading the bounded body. No incoming request content is ever written to storage.
    const next=await s.transaction(async tx=>{
      const latest=await tx.get('config');
      if(!latest||latest.expires<=Date.now()||latest.count>=MAX_REQUESTS)return null;
      latest.count++;await tx.put('config',latest);return latest;
    });
    if(!next)return err(429,'Session expired or request limit reached');
    const ws=this.ctx.getWebSockets().find(w=>w.readyState===1);
    if(!ws)return err(409,'No browser listening; request discarded');
    try{ws.send(JSON.stringify({type:'request',count:next.count,event}));}catch{return err(409,'Listener disconnected; request discarded');}
    if(req.method==='HEAD'||next.status===204)return new Response(null,{status:next.status,headers:{...SECURITY,'Content-Type':'application/json; charset=utf-8'}});
    return json(next.response,next.status);
  }
  async alarm(){
    for(const ws of this.ctx.getWebSockets())try{ws.close(1000,'Session expired');}catch{}
    await this.ctx.storage.deleteAll();await this.ctx.storage.deleteAlarm();
  }
  webSocketMessage(ws){try{ws.close(1008,'Read-only listener');}catch{}}
  webSocketClose(ws,code,reason){try{ws.close(1000,'Closed');}catch{}}
  webSocketError(ws){try{ws.close(1011,'Connection error');}catch{}}
}
