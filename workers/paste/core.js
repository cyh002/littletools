export const TTL=300000, HOUR=3600000, DAY=86400000, MAX_BYTES=8192, MAX_CIPHER=MAX_BYTES+16;
const enc=new TextEncoder();
export const hex=b=>Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,'0')).join('');
export const randomId=()=>hex(crypto.getRandomValues(new Uint8Array(16)));
export const validId=id=>typeof id==='string'&&/^[0-9a-f]{32}$/.test(id);
export function decode64(s,max){
  if(typeof s!=='string'||!s.length||s.length>Math.ceil(max*4/3)||!/^[A-Za-z0-9_-]+$/.test(s)||s.length%4===1)throw Error('Invalid encoded data');
  const raw=atob(s.replace(/-/g,'+').replace(/_/g,'/'));
  if(raw.length>max)throw Error('Encoded data too large');
  return Uint8Array.from(raw,c=>c.charCodeAt(0));
}
export function validate(v){
  if(!v||v.v!==1||Object.keys(v).some(k=>!['v','iv','ciphertext','challenge'].includes(k)))throw Error('Invalid paste');
  const iv=decode64(v.iv,12),cipher=decode64(v.ciphertext,MAX_CIPHER);
  if(iv.length!==12||cipher.length<17)throw Error('Invalid paste');
  return {v:1,iv:v.iv,ciphertext:v.ciphertext};
}
export function reserve(old,ip,now,id,mode='paste'){
  const hour=Math.floor(now/HOUR),day=Math.floor(now/DAY);
  const state={hour,day,daily:old?.day===day?old.daily:0,ips:old?.hour===hour?{...old.ips}:{},active:(old?.active||[]).filter(x=>x.expires>now)};
  const bucket=mode==='direct'?'direct:'+ip:ip;
  const limit=mode==='direct'?20:3;
  if(state.active.length>=100||state.daily>=300||(state.ips[bucket]||0)>=limit)return null;
  state.daily++;state.ips[bucket]=(state.ips[bucket]||0)+1;state.active.push({id,expires:now+TTL});
  return state;
}
export async function ipKey(secret,ip,now){
  const key=await crypto.subtle.importKey('raw',enc.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  return hex(await crypto.subtle.sign('HMAC',key,enc.encode('paste:'+Math.floor(now/HOUR)+':'+ip)));
}
export async function bounded(req,max=14336){
  const cl=req.headers.get('content-length');
  if(cl!==null&&(!/^\d+$/.test(cl)||Number(cl)>max))throw Error('too large');
  if(!req.body)throw Error('No body');
  const r=req.body.getReader(),chunks=[];let n=0;
  try{while(true){const {done,value}=await r.read();if(done)break;n+=value.byteLength;if(n>max){r.cancel().catch(()=>{});throw Error('too large');}chunks.push(value);}}
  finally{r.releaseLock();}
  const result=new Uint8Array(n);let i=0;for(const c of chunks){result.set(c,i);i+=c.length;}return result;
}
export const expired=(record,now)=>!record||record.expires<=now;

export const QUICK_WINDOW=300000;
export const validCode=code=>typeof code==='string'&&/^\d{6}$/.test(code);
export function randomCode(){
  const n=new Uint32Array(1),limit=Math.floor(4294967296/1000000)*1000000;
  do{crypto.getRandomValues(n);}while(n[0]>=limit);
  return String(n[0]%1000000).padStart(6,'0');
}
export function quickText(v){
  if(typeof v!=='string'||!v.trim()||enc.encode(v).length>MAX_BYTES)throw Error('Invalid or oversized text');
  return v;
}
export function attempt(old,ip,now){
  const window=Math.floor(now/QUICK_WINDOW);
  const next=old?.window===window?{window,total:old.total,ips:{...old.ips}}:{window,total:0,ips:{}};
  if(next.total>=100||(next.ips[ip]||0)>=5)return null;
  next.total++;next.ips[ip]=(next.ips[ip]||0)+1;return next;
}
const encode64=b=>btoa(String.fromCharCode(...b)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
async function quickKey(secret){
  const material=await crypto.subtle.importKey('raw',enc.encode(secret),'HKDF',false,['deriveKey']);
  return crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt:enc.encode('littletools-paste-quick-v1'),info:enc.encode('at-rest-encryption')},material,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
}
export async function sealQuick(text,secret){
  quickText(text);
  const iv=crypto.getRandomValues(new Uint8Array(12)),key=await quickKey(secret);
  const ciphertext=await crypto.subtle.encrypt({name:'AES-GCM',iv},key,enc.encode(text));
  return {iv:encode64(iv),ciphertext:encode64(new Uint8Array(ciphertext))};
}
export async function openQuick(record,secret){
  const key=await quickKey(secret);
  return new TextDecoder('utf-8',{fatal:true}).decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:decode64(record.iv,12)},key,decode64(record.ciphertext,MAX_CIPHER)));
}

export const validToken=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
export const newToken=()=>hex(crypto.getRandomValues(new Uint8Array(32)));
export async function tokenHash(v){if(!validToken(v))throw Error('Invalid token');return hex(await crypto.subtle.digest('SHA-256',enc.encode(v)));}
export function signal(v,type){
  if(typeof v!=='string'||enc.encode(v).length>16384||!v.startsWith('v=0')||!/^m=application /m.test(v)||/^m=(audio|video) /m.test(v)||!/^a=fingerprint:sha-256 /mi.test(v)||/^a=candidate:.* typ relay(?: |$)/mi.test(v))throw Error('Invalid data-channel SDP');
  if(!['offer','answer'].includes(type))throw Error('Invalid type');
  return v;
}

// Retry guidance without disclosing whether an untrusted pairing code exists.
export function directLimitMessage(old,ip,now){
  if((old?.active||[]).filter(x=>x.expires>now).length>=100)return 'All pairing slots are busy. Try again in 5 minutes.';
  if(old?.day===Math.floor(now/DAY)&&old.daily>=300)return 'Daily transfer limit reached. Try again after 00:00 UTC.';
  if(old?.hour===Math.floor(now/HOUR)&&(old.ips?.['direct:'+ip]||0)>=20){const mins=Math.max(1,Math.ceil((HOUR-now%HOUR)/60000));return 'Pairing creation limit reached (20/hour). Try again in '+mins+' min.';}
  return 'Pairing temporarily unavailable. Try again shortly.';
}
