import {TTL,HOUR,DAY,randomId,validate,reserve,ipKey,bounded,expired,validCode,randomCode,quickText,attempt,sealQuick,openQuick,QUICK_WINDOW,validToken,newToken,tokenHash,signal,creationLimit} from './core.js';
const basic={'Cache-Control':'no-store, max-age=0','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY','X-Robots-Tag':'noindex, nofollow, noarchive','Permissions-Policy':'camera=(), microphone=(), geolocation=()'};
const policy=(creator,embedded=false)=>"default-src 'none'; script-src 'self'"+(creator?' https://challenges.cloudflare.com':'')+"; style-src 'self'; connect-src 'self'"+(creator?' https://challenges.cloudflare.com':'')+"; frame-src "+(creator?'https://challenges.cloudflare.com':"'none'")+"; img-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors "+(embedded?"https://tools.chriscyanya.com":"'none'")+"; object-src 'none'";
function json(v,status=200){return new Response(JSON.stringify(v),{status,headers:{...basic,'Content-Security-Policy':policy(false),'Content-Type':'application/json; charset=utf-8'}});}
const fail=(s,m)=>json({error:m},s);
const ready=env=>env.PUBLIC_ENABLED==='true'&&!!env.TURNSTILE_SECRET&&!!env.TURNSTILE_SITE_KEY;
const stub=(env,id)=>env.PASTES.get(env.PASTES.idFromName(id));
async function verify(input,req,env,action){
  if(typeof input?.challenge!=='string'||!input.challenge||input.challenge.length>2048)return {error:fail(400,'Verification required')};
  const ip=req.headers.get('CF-Connecting-IP');if(!ip)return {error:fail(403,'Client address unavailable')};
  let verified;
  try{verified=await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify',{method:'POST',body:new URLSearchParams({secret:env.TURNSTILE_SECRET,response:input.challenge,remoteip:ip}),signal:AbortSignal.timeout(8000)}).then(r=>r.json());}catch{return {error:fail(503,'Verification unavailable')};}
  if(verified.success!==true||verified.hostname!==env.PUBLIC_HOST||verified.action!==action)return {error:fail(403,'Verification failed')};
  return {ip};
}
const originOK=(req,u)=>req.headers.get('Origin')===u.origin&&req.headers.get('Content-Type')?.startsWith('application/json');
export default {async fetch(req,env){
  const u=new URL(req.url),path=u.pathname;
  if(u.hostname!==env.PUBLIC_HOST)return fail(404,'Not found');
  const page=path.match(/^\/p\/([a-f0-9]{32})$/);
  const embedded=path==='/embed/'||path==='/embed/direct';
  if(req.method==='GET'&&(embedded||page||['/','/read.js','/crypto.js','/style.css','/direct','/direct.js','/direct-core.js','/embed.js'].includes(path))){
    const asset=embedded||page||path==='/'||path==='/direct'?new Request(new URL(page?'/reader.html':'/direct.html',u)):req;
    const r=await env.ASSETS.fetch(asset);
    // The creator has Turnstile; the reader never loads a third-party script.
    const h=new Headers(r.headers);for(const [k,v] of Object.entries(basic))h.set(k,v);
    if(embedded)h.delete('X-Frame-Options');
    h.set('Content-Security-Policy',policy(embedded||path==='/'||path==='/direct',embedded));
    return new Response(r.body,{status:r.status,headers:h});
  }
  if(path==='/version')return json({service:'paste',sha:env.BUILD_SHA||'unknown'});
  if(path==='/config'&&req.method==='GET')return json({enabled:ready(env),siteKey:ready(env)?env.TURNSTILE_SITE_KEY:null});
  if(!ready(env))return fail(503,'Pastebin is disabled');
  if(path==='/api/create'&&req.method==='POST'){
    if(!originOK(req,u))return fail(403,'Origin or content type rejected');
    let input,record,quick;
    try{
      input=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await bounded(req,55000)));
      quick=input?.mode==='quick';
      if(!quick&&new TextEncoder().encode(JSON.stringify(input)).length>14336)throw Error('Too large');
      if(quick)quickText(input.text);else record=validate(input);
    }catch{return fail(400,'Invalid or oversized paste');}
    const checked=await verify(input,req,env,'create_paste');
    if(checked.error)return checked.error;
    const now=Date.now(),ip=await ipKey(env.TURNSTILE_SECRET,checked.ip,now);
    if(quick){
      const encrypted=await sealQuick(input.text,env.TURNSTILE_SECRET);
      const r=await stub(env,'registry').fetch('https://internal/quick-create',{method:'POST',body:JSON.stringify({ip,record:encrypted})});
      return r;
    }
    const id=randomId(),expires=now+TTL;
    const limit=await stub(env,'registry').fetch('https://internal/reserve',{method:'POST',body:JSON.stringify({id,now,ip})});
    if(!limit.ok)return fail(429,'Creation limit reached');
    const created=await stub(env,id).fetch('https://internal/create',{method:'POST',body:JSON.stringify({...record,expires,reads:0})});
    if(!created.ok)return fail(503,'Paste unavailable');
    return json({id,expires},201);
  }
  if(path==='/api/paste/receive'&&req.method==='POST'){
    if(!originOK(req,u))return fail(403,'Origin or content type rejected');
    let input;try{input=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await bounded(req,4096)));if(!validCode(input.code))throw Error();}catch{return fail(400,'Enter six digits');}
    const checked=await verify(input,req,env,'receive_paste');if(checked.error)return checked.error;
    const ip=await ipKey(env.TURNSTILE_SECRET,checked.ip,Date.now());
    const r=await stub(env,'registry').fetch('https://internal/quick-receive',{method:'POST',body:JSON.stringify({ip,code:input.code})});
    if(!r.ok)return r;
    const record=await r.json();
    try{const text=await openQuick(record,env.TURNSTILE_SECRET);return expired(record,Date.now())?fail(410,'Paste expired'):json({text,expires:record.expires});}
    catch{return fail(410,'Paste unavailable');}
  }
  const direct=path.match(/^\/api\/paste\/direct\/(start|join|answer|poll)$/);
  if(direct&&req.method==='POST'){
    if(!originOK(req,u))return fail(403,'Origin or content type rejected');
    const op=direct[1];let input,body={};
    try{
      input=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await bounded(req,40000)));
      if(op==='start')body.offer=signal(input.offer,'offer');
      else {if(!validCode(input.code))throw Error();body.code=input.code;}
      if(op==='answer')body.answer=signal(input.answer,'answer');
      if(op==='answer'||op==='poll')body.hash=await tokenHash(input.token);
    }catch{return fail(400,'Invalid signaling request');}
    let token;
    if(op==='start'||op==='join'){
      const checked=await verify(input,req,env,op==='start'?'create_paste':'receive_paste');if(checked.error)return checked.error;
      body.ip=await ipKey(env.TURNSTILE_SECRET,checked.ip,Date.now());token=newToken();body.hash=await tokenHash(token);
    }
    const result=await stub(env,'registry').fetch('https://internal/direct-'+op,{method:'POST',body:JSON.stringify(body)});
    if(!result.ok||!token)return result;
    return json({...await result.json(),token},result.status);
  }
  const read=path.match(/^\/api\/paste\/([a-f0-9]{32})$/);
  if(read&&req.method==='GET')return stub(env,read[1]).fetch('https://internal/read');
  return fail(404,'Not found');
}};
async function cleanRegistry(tx,old,now){
  for(const item of old?.active||[])if(item.expires<=now&&item.code)await tx.delete((item.direct?'direct:':'quick:')+item.code);
}
async function armRegistry(tx,state,now,attempts){
  const next=[Math.ceil((now+1)/HOUR)*HOUR,...(state?.active||[]).filter(x=>x.code&&x.expires>now).map(x=>x.expires)];
  if(attempts)next.push((attempts.window+1)*QUICK_WINDOW);
  await tx.setAlarm(Math.min(...next));
}
export class PasteStore {
  constructor(ctx){this.ctx=ctx;}
  async fetch(req){
    const u=new URL(req.url),s=this.ctx.storage;
    if(u.pathname==='/reserve'&&req.method==='POST'){
      const {id,ip,now}=await req.json();
      const ok=await s.transaction(async ()=>{
      const tx=s; // SQLite-backed storage: operations on ctx.storage participate in this transaction.
        const old=await tx.get('limits'),next=reserve(old,ip,now,id);
        if(!next)return false;
        await cleanRegistry(tx,old,now);await tx.put('limits',next);
        await armRegistry(tx,next,now,await tx.get('attempts'));
        return true;
      });
      return json({ok},ok?200:429);
    }
    if(u.pathname==='/quick-create'&&req.method==='POST'){
      const {ip,record}=await req.json();
      const result=await s.transaction(async ()=>{
      const tx=s; // SQLite-backed storage: operations on ctx.storage participate in this transaction.
        const now=Date.now(),old=await tx.get('limits');
        const next=reserve(old,ip,now,randomId());if(!next)return null;
        await cleanRegistry(tx,old,now);
        const used=new Set(next.active.map(x=>x.code));let code;
        for(let i=0;i<32;i++){const candidate=randomCode();if(!used.has(candidate)){code=candidate;break;}}
        if(code===undefined)return null;
        const expires=now+TTL;next.active.at(-1).code=code;
        await tx.put('quick:'+code,{...record,expires});
        await tx.put('limits',next);await armRegistry(tx,next,now,await tx.get('attempts'));
        return {code,expires};
      });
      return result?json(result,201):fail(429,'Creation limit reached');
    }
    if(u.pathname==='/quick-receive'&&req.method==='POST'){
      const {ip,code}=await req.json();
      if(!validCode(code))return fail(400,'Invalid code');
      const result=await s.transaction(async ()=>{
      const tx=s; // SQLite-backed storage: operations on ctx.storage participate in this transaction.
        const now=Date.now(),next=attempt(await tx.get('attempts'),ip,now);
        if(!next)return {status:429};
        await tx.put('attempts',next);await armRegistry(tx,await tx.get('limits'),now,next);
        const record=await tx.get('quick:'+code);
        if(!record||record.expires<=now){if(record)await tx.delete('quick:'+code);return {status:410};}
        // Atomic single-use delivery. The reservation prevents reissuing this code before expiry.
        await tx.delete('quick:'+code);return {status:200,record};
      });
      return result.status===200?json(result.record):fail(result.status,result.status===429?'Too many attempts. Try again later.':'Code not found, expired or already received.');
    }
    if(u.pathname.startsWith('/direct-')&&req.method==='POST'){
      const op=u.pathname.slice(8),input=await req.json();
      const result=await s.transaction(async ()=>{
        const tx=s,now=Date.now(),old=await tx.get('limits');
        if(op==='start'){
          const next=reserve(old,input.ip,now,randomId(),true);if(!next)return {status:429,error:creationLimit(old,input.ip,now,true)};
          await cleanRegistry(tx,old,now);
          const used=new Set(next.active.map(x=>x.code));let code;
          for(let i=0;i<32;i++){const c=randomCode();if(!used.has(c)){code=c;break;}}
          if(code===undefined)return {status:429};
          const expires=now+TTL;Object.assign(next.active.at(-1),{code,direct:true});
          await tx.put('direct:'+code,{offer:input.offer,sender:input.hash,expires,polls:0});
          await tx.put('limits',next);await armRegistry(tx,next,now,await tx.get('attempts'));
          return {status:201,data:{code,expires}};
        }
        if(!validCode(input.code))return {status:400};
        const key='direct:'+input.code;
        if(op==='join'){
          const next=attempt(await tx.get('attempts'),input.ip,now);if(!next)return {status:429,error:'Too many code-entry attempts. Try again in five minutes.'};
          await tx.put('attempts',next);await armRegistry(tx,old,now,next);
          const p=await tx.get(key);
          if(expired(p,now)||p.receiver)return {status:410};
          p.receiver=input.hash;await tx.put(key,p);
          return {status:200,data:{offer:p.offer,expires:p.expires}};
        }
        const p=await tx.get(key);
        if(expired(p,now))return {status:410};
        if(op==='answer'){
          if(p.receiver!==input.hash||p.answer)return {status:403};
          p.answer=input.answer;delete p.offer;await tx.put(key,p);return {status:200,data:{ok:true}};
        }
        if(op==='poll'){
          if(p.sender!==input.hash)return {status:403};
          if(p.polls>=80)return {status:429,error:'Pairing timed out. Start a new session.'};
          p.polls++;
          if(p.answer){await tx.delete(key);return {status:200,data:{answer:p.answer}};}
          await tx.put(key,p);return {status:200,data:{answer:null}};
        }
        return {status:404};
      });
      return result.data?json(result.data,result.status):fail(result.status,result.error||(result.status===429?'Too many pairings. Try again in five minutes.':result.status===403?'Pairing credential rejected':'Pairing unavailable or expired'));
    }
    if(u.pathname==='/create'&&req.method==='POST'){
      const record=await req.json();
      if(expired(record,Date.now()))return fail(410,'Expired');
      const ok=await s.transaction(async ()=>{
      const tx=s; // SQLite-backed storage: operations on ctx.storage participate in this transaction.
        if(await tx.get('paste'))return false;
        await tx.put('paste',record);await tx.setAlarm(record.expires);return true;
      });
      return json({ok},ok?201:409);
    }
    if(u.pathname==='/read'&&req.method==='GET'){
      const result=await s.transaction(async ()=>{
      const tx=s; // SQLite-backed storage: operations on ctx.storage participate in this transaction.
        const record=await tx.get('paste');
        if(expired(record,Date.now())){
          if(record)await tx.delete('paste');
          return {status:410};
        }
        if(record.reads>=30)return {status:429};
        record.reads++;await tx.put('paste',record);
        return {status:200,data:{v:record.v,iv:record.iv,ciphertext:record.ciphertext,expires:record.expires}};
      });
      return result.status===200?json(result.data):fail(result.status,result.status===410?'Paste expired or missing':'Read limit reached');
    }
    return fail(404,'Not found');
  }
  async alarm(){
    const s=this.ctx.storage;
    await s.transaction(async ()=>{
      const tx=s; // SQLite-backed storage: operations on ctx.storage participate in this transaction.
      const now=Date.now(),paste=await tx.get('paste');
      if(paste){if(expired(paste,now))await tx.delete('paste');else await tx.setAlarm(paste.expires);return;}
      const old=await tx.get('limits');await cleanRegistry(tx,old,now);
      const day=Math.floor(now/DAY),hour=Math.floor(now/HOUR);
      const state={day,hour,active:(old?.active||[]).filter(x=>x.expires>now),daily:old?.day===day?old.daily:0,ips:old?.hour===hour?old.ips:{},directIps:old?.hour===hour?old.directIps||{}:{}};
      let attempts=await tx.get('attempts');if(attempts&&attempts.window!==Math.floor(now/QUICK_WINDOW)){await tx.delete('attempts');attempts=null;}
      if(!state.active.length&&!state.daily&&!Object.keys(state.ips).length&&!Object.keys(state.directIps).length){if(old)await tx.delete('limits');if(!attempts)return;}
      else await tx.put('limits',state);
      await armRegistry(tx,state,now,attempts);
    });
  }
}
