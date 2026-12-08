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
export function reserve(old,ip,now,id){
  const hour=Math.floor(now/HOUR),day=Math.floor(now/DAY);
  const state={hour,day,daily:old?.day===day?old.daily:0,ips:old?.hour===hour?{...old.ips}:{},active:(old?.active||[]).filter(x=>x.expires>now)};
  if(state.active.length>=100||state.daily>=300||(state.ips[ip]||0)>=3)return null;
  state.daily++;state.ips[ip]=(state.ips[ip]||0)+1;state.active.push({id,expires:now+TTL});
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
