// Drive-first topology. Every physical disk belongs to exactly one location.
import {layouts,MAX_DRIVES,disk,createPool,health,capacity,changeDisk,startRepair,startExpand,advance,appendJBOD} from './raid-core.js?v=1';
export function topology(n=8,size=8){
 return {next:n+1,nextPool:1,free:Array.from({length:n},(_,i)=>({...disk(i+1,size),spare:false})),pools:[]};
}
export function members(t){return [...t.free,...t.pools.flatMap(p=>[...p.pool.groups,...p.pool.aux].flatMap(g=>g.disks))];}
export function locate(t,id){
 const d=t.free.find(d=>d.id===id);if(d)return {d,free:true};
 for(const p of t.pools)for(const g of [...p.pool.groups,...p.pool.aux]){const d=g.disks.find(d=>d.id===id);if(d)return {d,p,g};}
 return {};
}
export function compatible(n){
 const out=[];
 for(const [type,l] of Object.entries(layouts)){
  if(type==='jbod'||n<l.min)continue;
  const widths=type==='raid50'||type==='raid60'?Array.from({length:n},(_,i)=>i+1).filter(w=>w>=l.p+2&&n%w===0&&n/w>=2):[type==='raid10'?2:n];
  for(const width of widths)try{createPool(type,n,width,8);out.push({type,width,label:l.label+((type==='raid50'||type==='raid60')?' · '+n/width+' × '+width:'')});}catch{}
 }
 return out;
}
const available=(t,ids)=>ids.length>0&&new Set(ids).size===ids.length&&ids.every(id=>t.free.some(d=>d.id===id&&d.state==='online'&&!d.spare));
const take=(t,ids)=>{const drives=ids.map(id=>t.free.find(d=>d.id===id));t.free=t.free.filter(d=>!ids.includes(d.id));return drives.map(({spare,...d})=>d);};
export function addDisk(t,size=8){if(members(t).length>=MAX_DRIVES||!Number.isFinite(size)||size<.001||size>1000)return false;t.free.push({...disk(t.next++,size),spare:false});return true;}
export function assign(t,ids,type,width,target=null,dcols=3,dsp=1){
 if(!available(t,ids))return false;
 const l=layouts[type];if(!l||type==='jbod')return false;
 const p=target===null?null:t.pools.find(p=>p.id===target);
 if(target!==null&&(!p||!layouts[p.pool.type].z||!l.z||p.pool.job||health(p.pool).state!=='ONLINE'))return false;
 const q=createPool(type,ids.length,width,8,0,dcols,dsp);
 const ds=take(t,ids);let offset=0;for(const g of q.groups){g.disks=ds.slice(offset,offset+g.disks.length);offset+=g.disks.length;}
 q.next=t.next;
 if(p)p.pool.groups.push(...q.groups);else t.pools.push({id:t.nextPool++,pool:q});
 return true;
}
export function setSpare(t,ids,spare){if(!ids.length||!ids.every(id=>t.free.some(d=>d.id===id&&d.state==='online')))return false;for(const d of t.free)if(ids.includes(d.id))d.spare=spare;return true;}
export function dissolve(t,pid,gIndex=null){
 const p=t.pools.find(p=>p.id===pid);if(!p||p.pool.job)return false;
 if(gIndex!==null&&layouts[p.pool.type].z){
  const g=[...p.pool.groups,...p.pool.aux][gIndex];if(!g)return false;
  if(p.pool.groups.includes(g)&&p.pool.groups.length===1)return dissolve(t,pid);
  p.pool.groups=p.pool.groups.filter(x=>x!==g);p.pool.aux=p.pool.aux.filter(x=>x!==g);
  t.free.push(...g.disks.map(d=>({...d,spare:false})));return true;
 }
 t.free.push(...[...p.pool.groups,...p.pool.aux].flatMap(g=>g.disks).map(d=>({...d,spare:false})));t.pools=t.pools.filter(x=>x!==p);return true;
}
export function addRole(t,ids,pid,role){
 const p=t.pools.find(p=>p.id===pid);
 if(!p||!layouts[p.pool.type].z||p.pool.job||health(p.pool).state!=='ONLINE'||!available(t,ids)||ids.length>3||!['cache','log','special'].includes(role)||role==='cache'&&ids.length!==1)return false;
 p.pool.aux.push({role,type:ids.length===1?'zstripe':'zmirror',kind:ids.length===1?'span':'mirror',z:true,p:0,disks:take(t,ids)});return true;
}
export function diskAction(t,id,action){
 const {d,p,g}=locate(t,id);if(!d)return false;
 if(p)return changeDisk(p.pool,g,d,action);
 if(action==='disconnect'&&d.state==='online')d.state='offline';
 else if(action==='reconnect'&&d.state==='offline')d.state='online';
 else if(action==='fail'&&['online','offline'].includes(d.state))d.state='failed';else return false;return true;
}
export function replace(t,id,size,opts={}){
 const {d,p,g}=locate(t,id);if(!d||!Number.isFinite(size)||size<.001||size>1000)return false;
 if(!p){if(d.state!=='failed')return false;d.state='online';d.size=size;return true;}
 if(g.role&&g.role!=='special'&&d.state==='failed'&&!g.disks.some(x=>x.state==='online')){d.size=size;d.state='online';return true;}
 return startRepair(p.pool,g,d,size,opts);
}
export function activateSpare(t,id,spareId,opts={}){
 const {d,p,g}=locate(t,id),s=t.free.find(x=>x.id===spareId&&x.spare&&x.state==='online');
 if(!p||!s||s.size<d.size||!startRepair(p.pool,g,d,s.size,opts))return false;
 // Keep physical identities: the spare becomes the member, failed original leaves the group.
 const old={...disk(d.id,d.size),state:'failed',spare:false};
 d.id=s.id;d.source='spare';p.pool.job.disk=s.id;
 t.free=t.free.filter(x=>x!==s);t.free.push(old);return true;
}
export function expand(t,id,freeId,opts){
 const {p,g}=locate(t,id),s=t.free.find(x=>x.id===freeId&&!x.spare&&x.state==='online');
 if(!p||!s||!p.pool.groups.includes(g)||!startExpand(p.pool,g,s.size,opts.fill,opts.speed))return false;
 p.pool.job.physicalId=s.id;p.pool.next=s.id; // reserved in place until completion
 s.state='reserved';return true;
}
export function growSpan(t,pid,id){
 const p=t.pools.find(p=>p.id===pid),s=t.free.find(x=>x.id===id&&x.state==='online'&&!x.spare);
 if(!p||!s||p.pool.type!=='span'||p.pool.job||health(p.pool).state!=='ONLINE')return false;
 p.pool.groups[0].disks.push(take(t,[id])[0]);return true;
}
export function step(t,pid,seconds){
 const p=t.pools.find(p=>p.id===pid);if(!p?.pool.job)return false;
 const j=p.pool.job,before=j.elapsed,done=advance(p.pool,seconds);
 if(done&&j.kind==='expand')t.free=t.free.filter(d=>d.id!==j.physicalId);
 return done||j.elapsed!==before;
}
export function totals(t){
 const raw=members(t).reduce((s,d)=>{const j=locate(t,d.id).p?.pool.job;return s+(j?.kind==='repair'&&j.disk===d.id?j.size:d.size);},0),spare=t.free.filter(d=>d.spare).reduce((s,d)=>s+d.size,0);
 const free=t.free.filter(d=>!d.spare&&d.state!=='reserved'),caps=t.pools.map(p=>capacity(p.pool));
 const usable=free.reduce((s,d)=>s+d.size,0)+caps.reduce((s,c)=>s+c.effective,0),accessible=free.filter(d=>d.state==='online').reduce((s,d)=>s+d.size,0)+caps.reduce((s,c)=>s+c.accessible,0);
 return {raw,spare,usable,accessible};
}
