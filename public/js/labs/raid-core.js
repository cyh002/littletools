// Deterministic storage planning model, not a filesystem or controller emulator.
export const layouts = {
 jbod:{label:'JBOD · independent disks',min:1,kind:'independent'},
 span:{label:'JBOD · concatenated volume',min:1,kind:'span'},
 raid0:{label:'RAID 0 · stripe',min:2,kind:'stripe'},
 raid1:{label:'RAID 1 · mirror',min:2,kind:'mirror'},
 raid3:{label:'RAID 3 · dedicated parity',min:3,kind:'parity',p:1},
 raid4:{label:'RAID 4 · dedicated parity',min:3,kind:'parity',p:1},
 raid5:{label:'RAID 5 · distributed parity',min:3,kind:'parity',p:1},
 raid6:{label:'RAID 6 · dual parity',min:4,kind:'parity',p:2},
 raid10:{label:'RAID 10 · striped mirrors',min:4,kind:'mirror',nested:true},
 raid01:{label:'RAID 0+1 · mirrored stripes',min:4,kind:'01'},
 raid50:{label:'RAID 50 · striped RAID 5',min:6,kind:'parity',p:1,nested:true},
 raid60:{label:'RAID 60 · striped RAID 6',min:8,kind:'parity',p:2,nested:true},
 zstripe:{label:'ZFS · striped single disks',min:1,kind:'span',z:true},
 zmirror:{label:'ZFS · mirror vdevs',min:2,kind:'mirror',z:true,nested:true},
 raidz1:{label:'ZFS · RAIDZ1',min:3,kind:'parity',p:1,z:true,nested:true},
 raidz2:{label:'ZFS · RAIDZ2',min:4,kind:'parity',p:2,z:true,nested:true},
 raidz3:{label:'ZFS · RAIDZ3',min:5,kind:'parity',p:3,z:true,nested:true},
 draid1:{label:'ZFS · dRAID1',min:5,kind:'draid',p:1,z:true,nested:true},
 draid2:{label:'ZFS · dRAID2',min:6,kind:'draid',p:2,z:true,nested:true},
 draid3:{label:'ZFS · dRAID3',min:7,kind:'draid',p:3,z:true,nested:true}
};
export const MAX_DRIVES=60;
export const clamp=(v,min,max)=>Math.min(max,Math.max(min,v));
const good=d=>['online','distributed','copyback'].includes(d.state);
const gone=d=>['failed','rebuilding'].includes(d.state);
const minSize=g=>Math.min(...g.disks.map(d=>d.size));
export function disk(id,size){return {id,size,state:'online',progress:0,source:null};}
export function createPool(type,count,width,size,spares=0,dcols=3,dsp=1){
 const l=layouts[type]; if(!l||!Number.isInteger(count)||count<l.min||count+spares>MAX_DRIVES||!Number.isInteger(spares)||spares<0||!(size>0))throw Error('Invalid drive count or size.');
 let widths=[count];
 if(type==='zstripe') widths=Array(count).fill(1);
 else if(type==='raid10'){if(count%2)throw Error('RAID 10 needs an even drive count.');widths=Array(count/2).fill(2);}
 else if(type==='raid01'){if(count%2)throw Error('RAID 0+1 needs two equally sized stripes.');}
 else if(l.nested){const min=l.kind==='mirror'?2:l.kind==='draid'?dcols+l.p+dsp:l.p+1;
 if(!Number.isInteger(width)||width<min||count%width||((type==='raid50'||type==='raid60')&&count/width<2))throw Error('Drive count must divide into valid equal-width groups (two or more for RAID 50/60).');
 widths=Array(count/width).fill(width);}
 if(l.kind==='draid'&&(!Number.isInteger(dcols)||dcols<1||!Number.isInteger(dsp)||dsp<0||dsp>=count))throw Error('Invalid distributed spare or data columns.');
 let next=1;
 const groups=widths.map(n=>({type,kind:l.kind,p:l.p||0,z:!!l.z,dcols,dsp:l.kind==='draid'?dsp:0,disks:Array.from({length:n},()=>disk(next++,size)),oldRatio:null,oldUsed:0}));
 return {type,groups,aux:[],spares:Array.from({length:spares},()=>disk(next++,size)),next,lost:false,job:null};
}
function available(g,permanent=false){
 const bad=d=>permanent?gone(d):!good(d);
 if(g.kind==='01'){const n=g.disks.length/2;return !g.disks.slice(0,n).some(bad)||!g.disks.slice(n).some(bad);}
 const n=g.disks.filter(bad).length;
 if(g.kind==='independent')return n<g.disks.length;
 if(g.kind==='mirror')return n<g.disks.length;
 return n<=g.p;
}
function tolerance(g){
 const n=g.disks.filter(d=>!good(d)).length;
 if(g.kind==='01')return n?0:1;
 if(g.kind==='mirror')return Math.max(0,g.disks.length-1-n);
 return Math.max(0,g.p-n);
}
export function health(pool){
 const independent=pool.type==='jbod';
 const critical=[...pool.groups,...pool.aux.filter(g=>g.role==='special')];
 const unavailable=critical.some(g=>!available(g));
 const all=critical.flatMap(g=>g.disks);
 const bad=all.filter(d=>!good(d)).length;
 const partial=independent&&bad>0&&bad<all.length;
 const lost=pool.lost||(!independent&&critical.some(g=>!available(g,true)));
 return {state:lost?'LOST':unavailable?'FAULTED':bad||(pool.job&&pool.job.kind!=='scrub')||all.some(d=>d.state==='distributed')?'DEGRADED':'ONLINE',lost,partial,unavailable:lost||unavailable,tolerance:Math.min(...critical.map(tolerance)),bad};
}
export function latch(pool){if(health(pool).lost)pool.lost=true;return pool;}
export function groupCapacity(g){
 const n=g.disks.length,s=minSize(g);
 if(g.kind==='span'||g.kind==='independent')return g.disks.reduce((a,d)=>a+d.size,0);
 if(g.kind==='mirror')return s;
 if(g.kind==='01')return n/2*s;
 if(g.kind==='draid')return (n-g.dsp)*g.dcols/(g.dcols+g.p)*s;
 return (n-g.p)*s;
}
export function capacity(pool,fill=0.5){
 const all=pool.groups.flatMap(g=>g.disks), raw=all.reduce((s,d)=>s+d.size,0), spare=pool.spares.reduce((s,d)=>s+d.size,0);
 const aux=pool.aux.reduce((s,g)=>s+g.disks.reduce((a,d)=>a+d.size,0),0);
 const usable=pool.groups.reduce((s,g)=>s+groupCapacity(g),0);
 const retained=pool.groups.reduce((s,g)=>s+(g.oldRatio?g.oldUsed*Math.max(0,(g.disks.length-g.p)/g.disks.length/g.oldRatio-1):0),0);
 const effective=Math.max(0,usable-retained);
 const accessible=pool.type==='jbod'?all.filter(good).reduce((s,d)=>s+d.size,0):health(pool).unavailable?0:effective;
 return {raw,spare,aux,usable,effective,retained,accessible,overhead:raw-usable,physical:raw+spare+aux,efficiency:effective/(raw+spare+aux),used:effective*fill};
}
export function perf(pool,opts){
 const {read,write,iops,network=0}=opts; const h=health(pool);
 let seqR=0,seqW=0,randR=0,randW=0;
 for(const g of pool.groups){
 const n=g.disks.length,p=g.p;
 let r=n,w=n,rr=n,rw=n;
 if(g.kind==='independent'||g.kind==='span'&&!g.z){r=w=rr=rw=1;}
 else if(g.kind==='mirror'){r=n;w=1;rw=1;}
 else if(g.kind==='01'){r=n;w=n/2;rw=n/2;}
 else if(g.kind==='parity'||g.kind==='draid'){
 const data=g.kind==='draid'?(n-g.dsp)*g.dcols/(g.dcols+p):n-p;
 r=w=data;
 if(g.z){rr=rw=g.kind==='draid'?Math.max(1,(n-g.dsp)/(g.dcols+p)):1;}
 else{rw=n/(p===2?6:4);if(g.type==='raid3'||g.type==='raid4')rw=Math.min(rw,0.5);}
 }
 seqR+=r*read;seqW+=w*write;randR+=rr*iops;randW+=rw*iops;
 }
 const cap=network>0?network*112.5:Infinity;
 // Estimates describe healthy, balanced, uncached workloads, never guarantee degraded I/O.
 return {read:Math.min(seqR,cap),write:Math.min(seqW,cap),localRead:seqR,localWrite:seqW,randR,randW,available:!h.unavailable&&!h.partial,nominal:h.state!=='ONLINE'};
}
export function memory({ram,workload,apps,cache,block,unique,dedup}){
 const base={home:8,multi:16,heavy:32}[workload]||8;
 const l2=cache*1024*1024/block*100/1024**3; // GiB cache, KiB blocks, ~100 bytes per header, GiB output
 const ddt=dedup?unique*1024**4/(block*1024)*320/1024**3:0;
 return {base,l2,ddt,target:base+apps+l2+ddt,ok:ram>=base+apps+l2+ddt};
}
export function changeDisk(pool,g,d,action){
 if(pool.lost)return false;
 if(action==='disconnect'&&d.state==='online')d.state='offline';
 else if(action==='reconnect'&&d.state==='offline')d.state='online';
 else if(action==='fail'&&['online','offline','rebuilding','copyback'].includes(d.state)){
 if(pool.job?.disk===d.id)pool.job=null;
 if(d.state==='copyback'){d.state='distributed';d.progress=0;d.source=null;return true;}
 d.state='failed';d.progress=0;d.source=null;
 }else return false;
 latch(pool);return true;
}
export function startRepair(pool,g,d,size,{spare=false,distributed=false,fill=.5,speed=150}={}){
 if(pool.job||health(pool).unavailable||pool.type==='jbod'||(g.role&&g.role!=='special'&&!g.disks.some(good))||!['failed','offline','distributed'].includes(d.state))return false;
 const copyback=d.state==='distributed';
 if(distributed&&(g.kind!=='draid'||copyback||g.disks.filter(x=>['distributed','copyback'].includes(x.state)).length>=g.dsp))return false;
 if(!distributed&&size<d.size)return false;
 if(spare){const idx=pool.spares.findIndex(x=>x.size>=d.size&&x.state==='online');if(idx<0)return false;size=pool.spares[idx].size;pool.spares.splice(idx,1);}
 const bytes=d.size*(g.z?fill:1)*1e12;
 d.state=copyback?'copyback':'rebuilding';d.progress=0;d.source=distributed?'distributed':spare?'spare':'replacement';
 pool.job={kind:'repair',disk:d.id,size:distributed?d.size:size,seconds:bytes/(speed*1e6),elapsed:0};
 return true;
}
export function startExpand(pool,g,size,fill,speed){
 if(pool.job||health(pool).state!=='ONLINE'||deviceCount(pool)>=MAX_DRIVES||size<minSize(g))return false;
 if(!g.z||g.kind!=='parity')return false;
 pool.job={kind:'expand',group:pool.groups.indexOf(g),size,seconds:groupCapacity(g)*fill*1e12/(speed*1e6),elapsed:0,fill};return true;
}
export function advance(pool,seconds){
 const job=pool.job;if(!job||health(pool).unavailable)return false;
 if(job.kind==='expand'&&pool.groups.some(g=>g.disks.some(d=>!good(d))))return false;
 job.elapsed=Math.min(job.seconds,job.elapsed+seconds);
 if(job.kind==='repair'){
 const d=[...pool.groups,...pool.aux].flatMap(g=>g.disks).find(d=>d.id===job.disk);
 d.progress=job.seconds?job.elapsed/job.seconds:1;
 if(job.elapsed>=job.seconds){d.size=job.size;d.state=d.source==='distributed'?'distributed':'online';d.progress=0;d.source=null;pool.job=null;return true;}
 }else if(job.kind==='scrub'&&job.elapsed>=job.seconds){pool.job=null;return true;}else if(job.kind==='expand'&&job.elapsed>=job.seconds){
 const g=pool.groups[job.group];const n=g.disks.length;
 // Conservative legacy allocation approximation, retained across repeat expansion.
 const old=groupCapacity(g)*job.fill;
 if(!g.oldRatio){g.oldRatio=(n-g.p)/n;g.oldUsed=old;}
 else g.oldUsed=Math.max(g.oldUsed,old);
 g.disks.push(disk(pool.next++,job.size));pool.job=null;return true;
 }
 return false;
}
export function addGroup(pool,type,width,size,dcols=3,dsp=1){
 if(pool.job||health(pool).state!=='ONLINE'||!layouts[pool.type].z||!layouts[type]?.z)return false;
 if(deviceCount(pool)+width>MAX_DRIVES)return false;
 const newPool=createPool(type,width,width,size,0,dcols,dsp);
 for(const g of newPool.groups){for(const d of g.disks)d.id=pool.next++;pool.groups.push(g);}return true;
}
export function appendJBOD(pool,size){
 if(!['jbod','span'].includes(pool.type)||pool.job||health(pool).state!=='ONLINE'||deviceCount(pool)>=MAX_DRIVES||!(size>0))return false;
 pool.groups[0].disks.push(disk(pool.next++,size));return true;
}

export const deviceCount=pool=>[...pool.groups,...pool.aux].reduce((s,g)=>s+g.disks.length,0)+pool.spares.length;
export function addAux(pool,role,width,size){
 if(!layouts[pool.type].z||pool.job||health(pool).state!=='ONLINE'||!['cache','log','special'].includes(role)||!Number.isInteger(width)||width<1||width>3||deviceCount(pool)+width>MAX_DRIVES||!(size>0))return false;
 if(role==='cache'&&width!==1)return false;
 pool.aux.push({role,type:width===1?'zstripe':'zmirror',kind:width===1?'span':'mirror',z:true,p:0,disks:Array.from({length:width},()=>disk(pool.next++,size))});
 return true;
}
export function startScrub(pool,fill,speed){
 if(!layouts[pool.type].z||pool.job||health(pool).unavailable)return false;
 pool.job={kind:'scrub',seconds:capacity(pool,fill).used*1e12/(speed*1e6),elapsed:0};return true;
}
