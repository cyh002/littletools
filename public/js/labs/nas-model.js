// Platform-specific planning rules. The generic RAID engine remains internal.
import * as C from './raid-core.js?v=2';
import * as T from './raid-topology.js?v=3';
export const MAX_DRIVES=C.MAX_DRIVES;
export const layouts={...C.layouts,unraid0:{label:'Array · no parity',min:1},unraid1:{label:'Array · single parity',min:2},unraid2:{label:'Array · dual parity',min:3},bsingle:{label:'Btrfs Single',min:1},b0:{label:'Btrfs RAID 0',min:2},b1:{label:'Btrfs RAID 1',min:2},b1c3:{label:'Btrfs RAID 1C3',min:3},b1c4:{label:'Btrfs RAID 1C4',min:4},b10:{label:'Btrfs RAID 10',min:4}};
const native=p=>p.type.startsWith('unraid'),btrfs=p=>p.type.startsWith('b');
const custom=p=>native(p)||btrfs(p);
const good=d=>['online','distributed','copyback'].includes(d.state);
const permanent=d=>['failed','rebuilding'].includes(d.state);
const copies=p=>({b1:2,b1c3:3,b1c4:4,b10:2})[p.type]||1;
const tolerance=p=>native(p)?Number(p.type.at(-1)):copies(p)-1;
const parity=d=>d.role==='parity';
const data=p=>p.groups[0].disks.filter(d=>!parity(d));
const all=p=>p.groups[0].disks;
export const isZ=p=>!!layouts[p.type]?.z;
export const members=T.members,locate=T.locate;
export const addDisk=(t,size=4)=>T.addDisk(t,size);
export function topology(platform='',n=4){return {...T.topology(n,4),platform,mode:'design'};}
export function compatible(t,ids){
 const n=ids.length;if(!n||!t.platform||!ids.every(id=>{const x=locate(t,id);return x.free&&good(x.d)&&!x.d.spare;}))return [];
 const sizes=ids.map(id=>locate(t,id).d.size),equal=sizes.every(s=>s===sizes[0]);
 const z=T.compatible(n).filter(o=>C.layouts[o.type].z&&(t.platform!=='unraid'||o.type!=='zmirror'||n<=4)&&(!o.type.startsWith('draid')||t.platform==='truenas'&&n>=10));
 if(t.platform==='truenas')return z;
 const extra=Object.entries(layouts).filter(([k,l])=>(k.startsWith('unraid')&&!t.pools.some(p=>native(p.pool))&&n<=28+Number(k.at(-1))||k.startsWith('b'))&&n>=l.min&&(k!=='bsingle'||n===1)&&(k!=='b10'||equal&&n%2===0)&&(k!=='b0'||equal)).map(([type,l])=>({type,width:n,label:l.label}));
 return [...extra,...z];
}
function take(t,ids){const ds=ids.map(id=>t.free.find(d=>d.id===id));t.free=t.free.filter(d=>!ids.includes(d.id));return ds.map(({spare,spareFor,...d})=>d);}
function matching(p,type,width){return p.groups.every(g=>g.type===type)&&p.groups.some(g=>type==='zstripe'||g.disks.length===width);}
export function assign(t,ids,type,width,target=null,dc=3,ds=1){
 if(!compatible(t,ids).some(o=>o.type===type&&o.width===width))return false;
 if(target!==null){const p=t.pools.find(p=>p.id===target)?.pool;if(!p||!isZ(p)||!C.layouts[type]?.z||p.job||health(p).state!=='ONLINE'||!matching(p,type,width))return false;}
 if(!type.startsWith('unraid')&&!type.startsWith('b'))return T.assign(t,ids,type,width,target,dc,ds);
 if(target!==null)return false;
 let disks=take(t,ids);
 if(type.startsWith('unraid')){const n=Number(type.at(-1));disks.sort((a,b)=>b.size-a.size||a.id-b.id);disks.forEach((d,i)=>d.role=i<n?'parity':'data');}
 const pool={type,groups:[{type,kind:'custom',p:0,z:false,disks}],aux:[],spares:[],next:t.next,lost:false,job:null,lostIds:[]};
 t.pools.push({id:t.nextPool++,pool});return true;
}
export function canAdd(t,pid,o){const p=t.pools.find(x=>x.id===pid)?.pool;return !!p&&isZ(p)&&!p.job&&health(p).state==='ONLINE'&&matching(p,o.type,o.width);}
export function combine(t,refs){
 if(t.mode!=='design'||refs.length<2||new Set(refs.map(r=>r.pid)).size!==refs.length)return false;
 const ps=refs.map(r=>t.pools.find(p=>p.id===r.pid));if(ps.some(p=>!p||!isZ(p.pool)||p.pool.groups.length!==1||p.pool.aux.length||p.pool.job))return false;
 const a=ps[0],g=a.pool.groups[0];
 if(ps.some(p=>!matching(p.pool,g.type,g.disks.length)))return false;
 a.pool.groups.push(...ps.slice(1).flatMap(p=>p.pool.groups));t.pools=t.pools.filter(p=>!ps.slice(1).includes(p));
 for(const d of t.free)if(ps.slice(1).some(p=>p.id===d.spareFor))d.spareFor=a.id;
 return true;
}
export function dissolve(t,pid,g=null){
 if(t.mode!=='design')return false;
 const p=t.pools.find(p=>p.id===pid);if(!p)return false;
 const ok=T.dissolve(t,pid,g);if(ok)for(const d of t.free)if(d.spareFor===pid&&!t.pools.some(p=>p.id===pid)){d.spare=false;delete d.spareFor;}
 // Roles from a dissolved native array must not leak into another pool.
 for(const d of t.free){delete d.role;delete d.activeSpare;delete d.originalId;}
 return ok;
}
export function setSpare(t,ids,spare,pid=null){
 if(t.platform!=='truenas')return false;
 const p=t.pools.find(p=>p.id===pid);
 if(spare&&(!p||!isZ(p.pool)||p.pool.groups.some(g=>g.type.startsWith('draid'))||p.pool.job||health(p.pool).state!=='ONLINE'||ids.some(id=>locate(t,id).d?.size<Math.max(...p.pool.groups.flatMap(g=>g.disks.map(d=>d.size))))))return false;
 if(!T.setSpare(t,ids,spare))return false;
 for(const d of t.free.filter(d=>ids.includes(d.id))){if(spare)d.spareFor=pid;else delete d.spareFor;}
 return true;
}
export function addRole(t,ids,pid,role){
 if(t.platform!=='truenas'||!['cache','log','special','dedup'].includes(role))return false;
 // Dedicated dedup vdev uses the same mirrored critical-device failure domain as special.
 if(role==='dedup'){if(!T.addRole(t,ids,pid,'special'))return false;t.pools.find(p=>p.id===pid).pool.aux.at(-1).dedup=true;return true;}
 return T.addRole(t,ids,pid,role);
}
function bcapacity(p){
 const sizes=all(p).map(d=>d.size),sum=sizes.reduce((a,b)=>a+b,0);
 if(p.type==='b0'||p.type==='b10')return Math.min(...sizes)*sizes.length/copies(p);
 const c=copies(p);if(c===1)return sum;
 // Upper bound for distinct-device allocation of c copies; chunk/metadata overhead excluded.
 let lo=0,hi=sum/c;for(let i=0;i<48;i++){const mid=(lo+hi)/2;if(sizes.reduce((s,x)=>s+Math.min(x,mid),0)>=mid*c)lo=mid;else hi=mid;}return lo;
}
export function health(p){
 if(!custom(p))return C.health(p);
 const bad=all(p).filter(d=>!good(d)).length,dead=all(p).filter(permanent).length,k=tolerance(p);
 const lost=p.lost||dead>k,partial=native(p)&&(lost||bad>k),unavailable=!native(p)&&(lost||bad>k);
 return {state:lost?(native(p)?'PARTIAL LOSS':'LOST'):partial?'PARTIAL UNAVAILABLE':unavailable?'FAULTED':bad||p.job&&p.job.kind!=='scrub'?'DEGRADED':'ONLINE',lost,partial,unavailable,tolerance:Math.max(0,k-bad),bad};
}
export function capacity(p,fill=.5){
 if(!custom(p))return C.capacity(p,fill);
 const raw=all(p).reduce((s,d)=>s+d.size,0),usable=native(p)?data(p).reduce((s,d)=>s+d.size,0):p.job?.kind==='balance'?p.job.beforeCapacity:bcapacity(p),h=health(p);
 const accessible=native(p)&&(h.lost||h.bad>tolerance(p))?data(p).filter(good).filter(d=>!p.lostIds.includes(d.id)).reduce((s,d)=>s+d.size,0):h.unavailable?0:usable;
 return {raw,physical:raw,usable,effective:usable,accessible,efficiency:raw?usable/raw:0,used:usable*fill};
}
export function recommendedNetwork(read,write){
 const peak=Math.max(read,write);return [1,2.5,5,10,25,40,100].find(n=>n*112.5>=peak)??null;
}
// Fixed illustrative home-NAS reference bands; never normalize against this pool.
export function speedRating(mbps,random=false){
 const bands=random?[200,1000,10000,50000]:[100,300,600,1200];
 const i=bands.filter(x=>mbps>=x).length;
 return {label:['Limited','Everyday','Fast','Very fast','Extremely fast'][i],tone:['warn','neutral','good','good','good'][i]};
}
export function protectionRating(h,native=false){
 if(h.lost)return {label:h.partial?'Partial data loss':'Data lost',tone:'bad',note:h.partial?'Surviving files remain accessible.':'Pool data loss is permanent in this simulation.'};
 if(h.unavailable||h.partial)return {label:'Unavailable',tone:'bad',note:h.partial?'Some files are inaccessible.':'Reconnect or recover missing drives.'};
 if(!h.tolerance)return {label:h.state==='DEGRADED'?'No protection left':'Unprotected',tone:'bad',note:native?'A failed data drive loses its files.':'One more drive failure can lose the pool.'};
 return {label:h.tolerance+' drive'+(h.tolerance===1?'':'s')+' protected',tone:h.state==='DEGRADED'?'warn':'good',note:(h.state==='DEGRADED'?'Degraded · ':'')+'Can lose any '+h.tolerance+' more drive'+(h.tolerance===1?'':'s')+'.'};
}
export function perf(p,o){
 if(!custom(p))return C.perf(p,o);
 const n=native(p)?data(p).length:all(p).length,c=copies(p),h=health(p);
 const r=native(p)?o.read:(p.type==='bsingle'?o.read:n*o.read),w=native(p)?(tolerance(p)?Math.min(o.read,o.write)*(o.media==='ssd'?0.45:0.2):o.write):p.type==='bsingle'?o.write:n*o.write/c;
 const net=o.network?o.network*112.5:Infinity;
 return {read:Math.min(r,net),write:Math.min(w,net),localRead:r,localWrite:w,randR:n*o.iops,randW:native(p)?o.iops/(tolerance(p)?2:1):n*o.iops/c,available:!h.unavailable&&!h.lost&&!h.partial,nominal:h.state!=='ONLINE'};
}
function latch(p){
 const h=health(p);if(h.lost){p.lost=true;if(native(p))p.lostIds=[...new Set([...p.lostIds,...data(p).filter(permanent).map(d=>d.id)])];p.job=null;}return h;
}
export function diskAction(t,id,action){
 if(t.mode!=='simulate')return false;
 const {d,p}=locate(t,id);if(!d)return false;
 if(!p&&d.state==='reserved'&&action==='fail'){
  const owner=t.pools.find(p=>p.pool.job?.physicalId===id);if(!owner)return false;
  owner.pool.job=null;d.state='failed';return true;
 }
 if(p&&custom(p.pool)){
  if(action==='disconnect'&&d.state==='online')d.state='offline';
  else if(action==='reconnect'&&d.state==='offline')d.state='online';
  else if(action==='fail'&&['online','offline','rebuilding'].includes(d.state)){d.state='failed';d.progress=0;if(p.pool.job?.disk===d.id)p.pool.job=null;}
  else return false;const j=p.pool.job;if(j&&['clear','parityBuild'].includes(j.kind)&&action!=='reconnect'){const s=locate(t,j.physicalId).d;if(s?.state==='reserved')s.state='online';p.pool.job=null;}latch(p.pool);if(p.pool.lost&&j?.physicalId){const s=locate(t,j.physicalId).d;if(s?.state==='reserved')s.state='online';}return true;
 }
 const oldJob=p?.pool.job;
 const ok=T.diskAction(t,id,action);
 if(ok&&p&&oldJob?.kind==='spareReturn'&&oldJob.spareId===id&&action==='fail'){const s=locate(t,oldJob.disk).d;if(s?.state==='reserved')s.state='online';p.pool.job=null;}
 if(ok&&p&&health(p.pool).lost){const j=p.pool.job||oldJob;if(j?.physicalId){const s=locate(t,j.physicalId).d;if(s?.state==='reserved')s.state='online';}p.pool.job=null;}
 return ok;
}
export function replace(t,id,size,o={}){
 if(t.mode!=='simulate')return false;
 const {d,p}=locate(t,id);if(!d||!Number.isFinite(size)||size<d.size||size>1000)return false;
 if(!p)return T.replace(t,id,size,o);
 if(custom(p.pool)){
  const q=p.pool;if(q.job||health(q).lost||!['offline','failed'].includes(d.state)||health(q).bad>tolerance(q))return false;
  if(native(q)){if(parity(d)&&size<Math.max(...data(q).map(x=>x.size)))return false;if(!parity(d)&&all(q).some(x=>parity(x)&&x.size<size))return false;}
  if(btrfs(q)&&['b0','b10'].includes(q.type)&&size!==d.size)return false;
  d.state='rebuilding';d.progress=0;q.job={kind:'repair',disk:id,size,seconds:d.size*1e12/(o.speed*1e6),elapsed:0};return true;
 }
 return T.replace(t,id,size,o);
}
export function activateSpare(t,id,spareId,o={}){
 if(t.mode!=='simulate'||t.platform!=='truenas')return false;
 const {p,d}=locate(t,id),s=locate(t,spareId).d;
 if(!p||!isZ(p.pool)||!s||s.spareFor!==p.id||!s.spare)return false;
 const oldId=d.id,oldState=d.state;if(!T.activateSpare(t,id,spareId,o))return false;
 d.activeSpare=true;d.originalId=oldId;if(oldState==='offline')locate(t,oldId).d.state='offline';return true;
}
export function returnSpare(t,id,freeId,o){
 const {p,g,d}=locate(t,id),s=locate(t,freeId);
 if(t.mode!=='simulate'||!d?.activeSpare||d.state!=='online'||!s.free||s.d.spare||s.d.state!=='online'||s.d.size<d.size||p.pool.job||health(p.pool).state!=='ONLINE')return false;
 // Keep the active spare online until replacement has completed (copy from live member).
 const nd=take(t,[freeId])[0];nd.state='rebuilding';nd.progress=0;g.disks.push(nd);
 p.pool.job={kind:'spareReturn',disk:nd.id,spareId:id,group:p.pool.groups.indexOf(g),physicalId:nd.id,seconds:d.size*o.fill*1e12/(o.speed*1e6),elapsed:0};
 // The temporary replacement is not an additional logical RAIDZ member.
 g.disks.pop();t.free.push({...nd,state:'reserved'});return true;
}
export function extend(t,id,freeId,o){
 const {p,g,d}=locate(t,id),s=locate(t,freeId);
 if(!p||!s.free||s.d.spare||s.d.state!=='online'||p.pool.job||health(p.pool).state!=='ONLINE')return false;
 const q=p.pool;
 if(native(q)){
  if(data(q).length>=28||all(q).some(x=>parity(x)&&x.size<s.d.size))return false;
  if(t.mode==='simulate'&&tolerance(q)>0){s.d.state='reserved';q.job={kind:'clear',physicalId:freeId,seconds:s.d.size*1e12/(o.speed*1e6),elapsed:0};return true;}
  const nd=take(t,[freeId])[0];nd.role='data';g.disks.push(nd);return true;
 }
 if(btrfs(q)){
  if(!['bsingle','b1','b1c3','b1c4'].includes(q.type))return false;
  const beforeCapacity=capacity(q,o.fill).usable;const nd=take(t,[freeId])[0];g.disks.push(nd);
  const convert=q.type==='bsingle'&&g.disks.length>1?'b1':null;
  if(t.mode==='simulate')q.job={kind:'balance',convert,beforeCapacity,seconds:capacity(q,o.fill).used*1e12/(o.speed*1e6),elapsed:0};
  else if(convert)q.type=g.type=convert;
  return true;
 }
 if(!isZ(q)||g.role||!q.groups.includes(g)||s.d.size<Math.min(...g.disks.map(x=>x.size)))return false;
 if(g.kind==='parity'){
  if(t.platform==='unraid'&&q.groups.length!==1)return false;
  if(t.mode==='design'){g.disks.push(take(t,[freeId])[0]);return true;}
  return T.expand(t,id,freeId,o);
 }
 if(g.kind==='mirror'||g.type==='zstripe'){
  // Conservative GUI support: TrueNAS mirror attachment only; Unraid multi-vdev expansion via matched new vdevs.
  if(q.groups.length!==1||t.platform==='unraid'&&(g.type!=='zstripe'||g.disks.length!==1))return false;
  const nd=take(t,[freeId])[0];g.type='zmirror';g.kind='mirror';q.type='zmirror';
  if(t.mode==='simulate'){nd.state='rebuilding';nd.progress=0;q.job={kind:'repair',disk:nd.id,size:nd.size,seconds:d.size*o.fill*1e12/(o.speed*1e6),elapsed:0};}
  g.disks.push(nd);return true;
 }
 return false;
}
export function canExtend(t,id,freeId){const copy=structuredClone(t);return extend(copy,id,freeId,{fill:.5,speed:150});}
export function step(t,pid,seconds){
 if(t.mode!=='simulate')return false;
 const p=t.pools.find(p=>p.id===pid)?.pool,j=p?.job;if(!j||health(p).unavailable||health(p).lost||health(p).partial)return false;
 if(j.kind==='spareReturn'){
  const g=p.groups[j.group],old=g?.disks.find(d=>d.id===j.spareId),s=locate(t,j.disk).d;
  if(!old||!s||!good(old)||health(p).bad)return false;
  j.elapsed=Math.min(j.seconds,j.elapsed+seconds);
  if(j.elapsed>=j.seconds){const idx=g.disks.indexOf(old);g.disks[idx]={...s,state:'online',progress:0};delete g.disks[idx].spare; t.free=t.free.filter(d=>d.id!==s.id);t.free.push({...C.disk(old.id,old.size),spare:true,spareFor:pid});p.job=null;}return true;
 }
 if(custom(p)){
  const before=j.elapsed;j.elapsed=Math.min(j.seconds,j.elapsed+seconds);
  if(['clear','parityBuild'].includes(j.kind)&&j.elapsed>=j.seconds){const nd=take(t,[j.physicalId])[0];nd.state='online';nd.role=j.kind==='clear'?'data':'parity';all(p).push(nd);if(j.kind==='parityBuild')p.type=p.groups[0].type='unraid'+(tolerance(p)+1);p.job=null;return true;}
  if(j.kind==='repair'){const d=all(p).find(d=>d.id===j.disk);if(!d)return false;d.progress=j.seconds?j.elapsed/j.seconds:1;if(j.elapsed>=j.seconds){d.size=j.size;d.state='online';d.progress=0;p.job=null;}}
  else if(j.elapsed>=j.seconds){if(j.convert)p.type=p.groups[0].type=j.convert;p.job=null;}
  return j.elapsed!==before||!p.job;
 }
 return T.step(t,pid,seconds);
}
export function startScrub(p,fill,speed){if(custom(p)){if(p.job||health(p).lost||health(p).unavailable)return false;p.job={kind:'scrub',seconds:capacity(p,fill).used*1e12/speed/1e6,elapsed:0};return true;}return C.startScrub(p,fill,speed);}
export function totals(t){
 const raw=members(t).reduce((s,d)=>{const j=locate(t,d.id).p?.pool.job;return s+(j?.kind==='repair'&&j.disk===d.id?j.size:d.size);},0);
 const caps=t.pools.map(p=>capacity(p.pool));return {raw,spare:t.free.filter(d=>d.spare).reduce((s,d)=>s+d.size,0),unallocated:t.free.filter(d=>!d.spare&&d.state==='online').reduce((s,d)=>s+d.size,0),usable:caps.reduce((s,c)=>s+c.effective,0),accessible:caps.reduce((s,c)=>s+c.accessible,0)};
}
export const memory=C.memory;

export function selectParity(t,id,oldId){
 if(t.mode!=='design')return false;const a=locate(t,id),b=locate(t,oldId);
 if(!a.p||a.p!==b.p||!native(a.p.pool)||parity(a.d)||!parity(b.d))return false;
 const ds=data(a.p.pool).filter(d=>d!==a.d).concat(b.d);
 if([a.d,...all(a.p.pool).filter(d=>parity(d)&&d!==b.d)].some(d=>d.size<Math.max(...ds.map(x=>x.size))))return false;
 a.d.role='parity';b.d.role='data';return true;
}
export function replaceWith(t,id,freeId,o){
 if(t.mode!=='simulate')return false;
 const a=locate(t,id),b=locate(t,freeId);
 const oldState=a.d?.state;if(!a.p||!b.free||b.d.spare||b.d.state!=='online'||!replace(t,id,b.d.size,o))return false;
 const d=a.d,j=a.p.pool.job;if(!j||j.kind!=='repair')return false;
 const old={...C.disk(d.id,d.size),state:oldState==='offline'?'offline':'failed',spare:false};
 d.id=b.d.id;j.disk=b.d.id;t.free=t.free.filter(x=>x!==b.d);t.free.push(old);return true;
}
export function canReplace(t,id,size){return replace(structuredClone(t),id,size,{fill:.5,speed:150});}
export function canReturn(t,id,freeId){return returnSpare(structuredClone(t),id,freeId,{fill:.5,speed:150});}

export function addParity(t,pid,freeId,o){
 const p=t.pools.find(p=>p.id===pid)?.pool,s=locate(t,freeId);
 if(!p||!native(p)||tolerance(p)>=2||p.job||health(p).state!=='ONLINE'||!s.free||s.d.spare||s.d.state!=='online'||s.d.size<Math.max(...data(p).map(d=>d.size)))return false;
 if(t.mode==='simulate'){s.d.state='reserved';p.job={kind:'parityBuild',physicalId:freeId,seconds:s.d.size*1e12/(o.speed*1e6),elapsed:0};return true;}
 const d=take(t,[freeId])[0];d.role='parity';all(p).push(d);p.type=p.groups[0].type='unraid'+(tolerance(p)+1);return true;
}
export function canAddParity(t,pid,id){return addParity(structuredClone(t),pid,id,{speed:150});}
