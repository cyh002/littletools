import {test} from 'node:test';
import assert from 'node:assert/strict';
import {layouts,createPool,health,capacity,perf,memory,changeDisk,startRepair,startExpand,advance,addGroup,appendJBOD,addAux,startScrub,deviceCount} from '../public/js/labs/raid-core.js';
const mk=(type='raidz2',n=6,w=6,s=8,sp=1)=>createPool(type,n,w,s,sp);
const fail=(p,g,i)=>changeDisk(p,p.groups[g],p.groups[g].disks[i],'fail');
test('all layouts build at supported minimum, capacity finite',()=>{
 for(const [t,l] of Object.entries(layouts)){
  const n=l.min,w=t==='raid50'?3:t==='raid60'?4:n;
  const p=createPool(t,n,w,8,0,3,1);
  assert.equal(health(p).state,'ONLINE',t);assert.ok(capacity(p).usable>0,t);assert.equal(deviceCount(p),n);
 }
});
test('RAIDZ2 two losses survive, third permanent failure latches',()=>{
 const p=mk();assert.equal(capacity(p).usable,32);assert.equal(capacity(p).physical,56);
 fail(p,0,0);fail(p,0,1);assert.equal(health(p).state,'DEGRADED');assert.equal(health(p).tolerance,0);
 fail(p,0,2);assert.equal(health(p).state,'LOST');assert.equal(capacity(p).accessible,0);
 assert.equal(startRepair(p,p.groups[0],p.groups[0].disks[0],8),false);
});
test('temporary catastrophe is recoverable by reconnecting originals',()=>{
 const p=mk(),g=p.groups[0];for(let i=0;i<3;i++)changeDisk(p,g,g.disks[i],'disconnect');
 assert.equal(health(p).state,'FAULTED');changeDisk(p,g,g.disks[2],'reconnect');assert.equal(health(p).state,'DEGRADED');
 for(let i=0;i<2;i++)changeDisk(p,g,g.disks[i],'reconnect');assert.equal(health(p).state,'ONLINE');
});
test('hot spare remains unavailable until completion; another failure during recovery',()=>{
 const p=mk('raidz1',6,6),g=p.groups[0];fail(p,0,0);
 assert.equal(startRepair(p,g,g.disks[0],8,{spare:true}),true);assert.equal(p.spares.length,0);
 assert.equal(health(p).state,'DEGRADED');advance(p,p.job.seconds/2);assert.equal(g.disks[0].progress,.5);
 fail(p,0,1);assert.equal(health(p).state,'LOST');assert.equal(advance(p,1e12),false);
});
test('resilver completes, and replacing all members grows smallest-disk capacity',()=>{
 const p=mk('raid1',2,2,8,0),g=p.groups[0];
 for(const d of g.disks){changeDisk(p,g,d,'disconnect');assert.equal(startRepair(p,g,d,12),true);advance(p,p.job.seconds);assert.equal(d.state,'online');}
 assert.equal(capacity(p).usable,12);
});
test('RAID10 failure domains differ from RAID01',()=>{
 const p=mk('raid10',4,2);fail(p,0,0);fail(p,1,0);assert.equal(health(p).state,'DEGRADED');fail(p,0,1);assert.equal(health(p).state,'LOST');
 const q=mk('raid01',4,4);fail(q,0,0);fail(q,0,1);assert.equal(health(q).state,'DEGRADED');fail(q,0,2);assert.equal(health(q).state,'LOST');
});
test('JBOD independent and concatenated behave differently',()=>{
 const p=mk('jbod',3,3,8,0);fail(p,0,0);assert.equal(health(p).partial,true);assert.equal(capacity(p).accessible,16);
 const q=mk('span',3,3,8,0);assert.equal(appendJBOD(q,12),true);assert.equal(capacity(q).usable,36);fail(q,0,0);assert.equal(health(q).state,'LOST');
});
test('RAIDZ expansion retains parity level and estimates old allocation overhead',()=>{
 const p=mk(),g=p.groups[0];assert.equal(startExpand(p,g,8,.5,150),true);
 advance(p,p.job.seconds);assert.equal(g.disks.length,7);assert.equal(g.p,2);assert.equal(capacity(p).usable,40);assert.ok(capacity(p).effective<40);
 assert.equal(addGroup(p,'zmirror',2,12),true);assert.equal(p.groups.length,2);assert.equal(health(p).tolerance,1);
});
test('dRAID reserved spare and copyback',()=>{
 const p=mk('draid2',6,6),g=p.groups[0];assert.equal(capacity(p).usable,24);
 fail(p,0,0);assert.equal(startRepair(p,g,g.disks[0],8,{distributed:true}),true);advance(p,p.job.seconds);
 assert.equal(g.disks[0].state,'distributed');assert.equal(health(p).tolerance,2);
 assert.equal(startRepair(p,g,g.disks[0],8),true);advance(p,p.job.seconds);assert.equal(g.disks[0].state,'online');
});
test('cache failure nonfatal; complete special vdev failure catastrophic; scrub no degradation',()=>{
 const p=mk();assert.equal(addAux(p,'cache',1,1),true);assert.equal(addAux(p,'special',2,1),true);
 changeDisk(p,p.aux[0],p.aux[0].disks[0],'fail');assert.equal(health(p).state,'ONLINE');
 assert.equal(startScrub(p,.5,150),true);assert.equal(health(p).state,'ONLINE');advance(p,p.job.seconds);
 changeDisk(p,p.aux[1],p.aux[1].disks[0],'fail');assert.equal(health(p).state,'DEGRADED');
 changeDisk(p,p.aux[1],p.aux[1].disks[1],'fail');assert.equal(health(p).state,'LOST');
});
test('throughput and memory estimates have correct units and network cap',()=>{
 const p=mk(),v=perf(p,{read:200,write:180,iops:100,network:1});assert.equal(v.read,112.5);assert.equal(v.write,112.5);assert.equal(v.localRead,800);assert.equal(v.randR,100);
 const m=memory({ram:16,workload:'home',apps:0,cache:1024,block:128,unique:1,dedup:true});
 assert.equal(m.l2,.78125);assert.equal(m.ddt,2.5);assert.equal(m.target,11.28125);
});
test('60 total device limit and invalid layouts',()=>{
 assert.throws(()=>mk('raid10',5,2));assert.throws(()=>mk('raid50',6,4));assert.throws(()=>mk('raidz2',60,6,8,1));
 const p=mk('zstripe',60,1,8,0);assert.equal(deviceCount(p),60);assert.equal(addGroup(p,'zmirror',2,8),false);
});
