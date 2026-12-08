import {TTL,HOUR,DAY,randomId,validate,reserve,ipKey,bounded,expired} from './core.js';
const basic={'Cache-Control':'no-store, max-age=0','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY','X-Robots-Tag':'noindex, nofollow, noarchive','Permissions-Policy':'camera=(), microphone=(), geolocation=()'};
const policy=creator=>"default-src 'none'; script-src 'self'"+(creator?' https://challenges.cloudflare.com':'')+"; style-src 'self'; connect-src 'self'"+(creator?' https://challenges.cloudflare.com':'')+"; frame-src "+(creator?'https://challenges.cloudflare.com':"'none'")+"; img-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none'";
function json(v,status=200){return new Response(JSON.stringify(v),{status,headers:{...basic,'Content-Security-Policy':policy(false),'Content-Type':'application/json; charset=utf-8'}});}
const fail=(s,m)=>json({error:m},s);
const ready=env=>env.PUBLIC_ENABLED==='true'&&!!env.TURNSTILE_SECRET&&!!env.TURNSTILE_SITE_KEY;
const stub=(env,id)=>env.PASTES.get(env.PASTES.idFromName(id));
export default {async fetch(req,env){
  const u=new URL(req.url),path=u.pathname;
  if(u.hostname!==env.PUBLIC_HOST)return fail(404,'Not found');
  const page=path.match(/^\/p\/([a-f0-9]{32})$/);
  if(req.method==='GET'&&(page||['/','/create.js','/read.js','/crypto.js','/style.css'].includes(path))){
    const asset=page||path==='/'?new Request(new URL(page?'/reader.html':'/index.html',u)):req;
    const r=await env.ASSETS.fetch(asset);
    // The creator has Turnstile; the reader never loads a third-party script.
    const h=new Headers(r.headers);for(const [k,v] of Object.entries(basic))h.set(k,v);
    h.set('Content-Security-Policy',policy(path==='/'));
    return new Response(r.body,{status:r.status,headers:h});
  }
  if(path==='/config'&&req.method==='GET')return json({enabled:ready(env),siteKey:ready(env)?env.TURNSTILE_SITE_KEY:null});
  if(!ready(env))return fail(503,'Pastebin is disabled');
  if(path==='/api/create'&&req.method==='POST'){
    if(req.headers.get('Origin')!==u.origin||!req.headers.get('Content-Type')?.startsWith('application/json'))return fail(403,'Origin or content type rejected');
    let input,record;
    try{input=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await bounded(req)));record=validate(input);}catch{return fail(400,'Invalid or oversized paste');}
    if(typeof input.challenge!=='string'||!input.challenge||input.challenge.length>2048)return fail(400,'Verification required');
    const ip=req.headers.get('CF-Connecting-IP');if(!ip)return fail(403,'Client address unavailable');
    let verified;
    try{verified=await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify',{method:'POST',body:new URLSearchParams({secret:env.TURNSTILE_SECRET,response:input.challenge,remoteip:ip}),signal:AbortSignal.timeout(8000)}).then(r=>r.json());}catch{return fail(503,'Verification unavailable');}
    if(verified.success!==true||verified.hostname!==env.PUBLIC_HOST||verified.action!=='create_paste')return fail(403,'Verification failed');
    const id=randomId(),now=Date.now(),expires=now+TTL;
    const limit=await stub(env,'registry').fetch('https://internal/reserve',{method:'POST',body:JSON.stringify({id,now,ip:await ipKey(env.TURNSTILE_SECRET,ip,now)})});
    if(!limit.ok)return fail(429,'Creation limit reached');
    const created=await stub(env,id).fetch('https://internal/create',{method:'POST',body:JSON.stringify({...record,expires,reads:0})});
    if(!created.ok)return fail(503,'Paste unavailable');
    return json({id,expires},201);
  }
  const read=path.match(/^\/api\/paste\/([a-f0-9]{32})$/);
  if(read&&req.method==='GET')return stub(env,read[1]).fetch('https://internal/read');
  return fail(404,'Not found');
}};
export class PasteStore {
  constructor(ctx){this.ctx=ctx;}
  async fetch(req){
    const u=new URL(req.url),s=this.ctx.storage;
    if(u.pathname==='/reserve'&&req.method==='POST'){
      const {id,ip,now}=await req.json();
      const ok=await s.transaction(async ()=>{
        const next=reserve(await s.get('limits'),ip,now,id);
        if(!next)return false;
        await s.put('limits',next);
        await s.setAlarm(Math.ceil((now+1)/HOUR)*HOUR);
        return true;
      });
      return json({ok},ok?200:429);
    }
    if(u.pathname==='/create'&&req.method==='POST'){
      const record=await req.json();
      if(expired(record,Date.now()))return fail(410,'Expired');
      const ok=await s.transaction(async ()=>{
        if(await s.get('paste'))return false;
        await s.put('paste',record);await s.setAlarm(record.expires);return true;
      });
      return json({ok},ok?201:409);
    }
    if(u.pathname==='/read'&&req.method==='GET'){
      const result=await s.transaction(async ()=>{
        const record=await s.get('paste');
        if(expired(record,Date.now())){
          if(record)await s.delete('paste');
          return {status:410};
        }
        if(record.reads>=30)return {status:429};
        record.reads++;await s.put('paste',record);
        return {status:200,data:{v:record.v,iv:record.iv,ciphertext:record.ciphertext,expires:record.expires}};
      });
      return result.status===200?json(result.data):fail(result.status,result.status===410?'Paste expired or missing':'Read limit reached');
    }
    return fail(404,'Not found');
  }
  async alarm(){
    const s=this.ctx.storage,now=Date.now();
    await s.transaction(async ()=>{
      const paste=await s.get('paste');
      if(paste){if(expired(paste,now))await s.delete('paste');else await s.setAlarm(paste.expires);return;}
      const old=await s.get('limits');if(!old)return;
      const day=Math.floor(now/DAY),hour=Math.floor(now/HOUR),active=old.active.filter(x=>x.expires>now),daily=old.day===day?old.daily:0,ips=old.hour===hour?old.ips:{};
      if(!active.length&&!daily&&!Object.keys(ips).length){await s.delete('limits');return;}
      await s.put('limits',{day,hour,active,daily,ips});await s.setAlarm(Math.ceil((now+1)/HOUR)*HOUR);
    });
  }
}
