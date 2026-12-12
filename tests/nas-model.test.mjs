import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../public/js/labs/nas-model.js';
const opt={fill:.5,speed:150};
const newT=(platform='truenas',n=8)=>{const t=M.topology(platform,n);for(const d of M.members(t))d.size=8;return t;};
const q=(t,i=0)=>t.pools[i].pool;
const finish=(t,i=1)=>assert.ok(M.step(t,i,1e20));
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,`${a} != ${b}`);
test('platform gates, conservative widths and no unsupported generic hardware RAID',()=>{
 const t=newT();assert.deepEqual(M.compatible(t,[1,2]).map(o=>o.type),['zstripe','zmirror']);
 assert.equal(M.assign(t,[1,2],'raid1',2),false);assert.equal(M.assign(t,[1,2],'unraid1',2),false);
 const u=newT('unraid');assert.ok(M.compatible(u,[1,2,3,4]).some(o=>o.type==='unraid2'));assert.ok(M.compatible(u,[1,2,3,4]).some(o=>o.type==='b10'));
 assert.ok(!M.compatible(u,[1,2,3]).some(o=>o.type==='b10'));assert.ok(!M.compatible(newT('truenas',10),[1,2,3,4,5]).some(o=>o.type.startsWith('draid')));
});
test('combine only matching staged vdevs, loss isolated to the pool, no regrouping after simulation begins',()=>{
 const t=newT();assert.ok(M.assign(t,[1,2,3],'raidz1',3));assert.ok(M.assign(t,[4,5,6],'raidz1',3));
 assert.ok(M.combine(t,[{pid:1,g:0},{pid:2,g:0}]));assert.equal(t.pools.length,1);assert.equal(q(t).groups.length,2);
 assert.ok(M.assign(t,[7,8],'zmirror',2));assert.equal(M.diskAction(t,1,'fail'),false);
 t.mode='simulate';assert.equal(M.dissolve(t,1,0),false);assert.equal(M.combine(t,[{pid:1,g:0},{pid:3,g:0}]),false);
 M.diskAction(t,1,'fail');M.diskAction(t,4,'fail');assert.equal(M.health(q(t)).state,'DEGRADED');
 M.diskAction(t,2,'fail');assert.equal(M.health(q(t)).state,'LOST');assert.equal(M.capacity(q(t)).accessible,0);assert.equal(M.health(q(t,1)).state,'ONLINE');
 assert.equal(M.replace(t,1,16,opt),false);assert.equal(M.extend(t,3,7,opt),false);
});
test('sequential larger replacements only grow usable capacity after smallest member upgraded',()=>{
 const t=newT();M.assign(t,[1,2,3],'raidz1',3);t.mode='simulate';
 for(let i=1;i<=3;i++){assert.ok(M.diskAction(t,i,'disconnect'));assert.ok(M.replace(t,i,12,opt));assert.equal(M.health(q(t)).state,'DEGRADED');assert.equal(M.capacity(q(t)).usable,16);finish(t);assert.equal(M.health(q(t)).state,'ONLINE');}
 assert.equal(M.capacity(q(t)).usable,24);
});
test('pool-scoped spare becomes a member, remains vulnerable until resilver, then returns to standby after replacement',()=>{
 const t=newT();M.assign(t,[1,2,3],'raidz1',3);M.assign(t,[4,5],'zmirror',2);
 assert.ok(M.setSpare(t,[6],true,1));assert.ok(M.setSpare(t,[7],true,2));t.mode='simulate';M.diskAction(t,1,'fail');assert.equal(M.activateSpare(t,1,7,opt),false);
 assert.ok(M.activateSpare(t,1,6,opt));assert.equal(M.locate(t,6).p.id,1);assert.equal(M.locate(t,6).d.state,'rebuilding');assert.equal(M.health(q(t)).tolerance,0);
 finish(t);assert.equal(M.health(q(t)).state,'ONLINE');assert.ok(M.returnSpare(t,6,8,opt));assert.equal(M.locate(t,8).d.state,'reserved');finish(t);
 assert.equal(M.locate(t,6).d.spare,true);assert.equal(M.locate(t,6).d.spareFor,1);assert.equal(M.locate(t,8).p.id,1);assert.equal(new Set(M.members(t).map(d=>d.id)).size,8);
});
test('failure mid-resilver latches pool loss and cancels repair',()=>{
 const t=newT();M.assign(t,[1,2,3],'raidz1',3);M.setSpare(t,[4],true,1);t.mode='simulate';M.diskAction(t,1,'fail');M.activateSpare(t,1,4,opt);M.diskAction(t,2,'fail');
 assert.equal(M.health(q(t)).state,'LOST');assert.equal(q(t).job,null);assert.equal(M.step(t,1,1e20),false);
});
test('temporary disconnections can be restored without erasing data-loss state',()=>{
 const t=newT();M.assign(t,[1,2,3],'raidz1',3);t.mode='simulate';M.diskAction(t,1,'disconnect');M.diskAction(t,2,'disconnect');assert.equal(M.health(q(t)).state,'FAULTED');M.diskAction(t,1,'reconnect');M.diskAction(t,2,'reconnect');assert.equal(M.health(q(t)).state,'ONLINE');
});
test('RAIDZ expansion preserves parity, Unraid single-vdev restriction; mirror attach is not instantly redundant',()=>{
 const t=newT();M.assign(t,[1,2,3],'raidz1',3);M.assign(t,[4,5,6],'raidz1',3,1);t.mode='simulate';assert.ok(M.extend(t,1,7,opt));assert.equal(M.locate(t,7).d.state,'reserved');finish(t);assert.equal(q(t).groups[0].p,1);assert.equal(q(t).groups[0].disks.length,4);
 const u=newT('unraid');M.assign(u,[1,2,3],'raidz1',3);M.assign(u,[4,5,6],'raidz1',3,1);u.mode='simulate';assert.equal(M.extend(u,1,7,opt),false);
 const m=newT();M.assign(m,[1],'zstripe',1);m.mode='simulate';assert.ok(M.extend(m,1,2,opt));assert.equal(M.health(q(m)).tolerance,0);finish(m);assert.equal(M.health(q(m)).tolerance,1);
});
test('Unraid parity is largest, partial loss preserves surviving files, one native array',()=>{
 const t=newT('unraid');for(const [i,s] of [[1,4],[2,8],[3,12],[4,16]])M.locate(t,i).d.size=s;
 assert.ok(M.assign(t,[1,2,3,4],'unraid1',4));assert.equal(M.locate(t,4).d.role,'parity');assert.equal(M.capacity(q(t)).usable,24);assert.equal(M.assign(t,[5,6],'unraid1',2),false);
 t.mode='simulate';M.diskAction(t,1,'fail');assert.equal(M.capacity(q(t)).accessible,24);M.diskAction(t,2,'fail');assert.equal(M.health(q(t)).state,'PARTIAL LOSS');assert.equal(M.capacity(q(t)).accessible,12);assert.equal(M.replace(t,2,8,opt),false);assert.equal(M.totals(t).accessible,12);
});
test('Unraid parity upgrade, data clearing, and size validation',()=>{
 const t=newT('unraid');M.assign(t,[1,2,3],'unraid1',3);t.mode='simulate';M.locate(t,4).d.size=12;M.locate(t,5).d.size=12;
 assert.equal(M.extend(t,2,4,opt),false);assert.ok(M.addParity(t,1,5,opt));assert.equal(q(t).type,'unraid1');finish(t);assert.equal(q(t).type,'unraid2');
 assert.equal(M.extend(t,2,4,opt),false);assert.ok(M.diskAction(t,1,'disconnect'));assert.ok(M.replace(t,1,12,opt));finish(t);assert.ok(M.extend(t,2,4,opt));assert.equal(M.capacity(q(t)).usable,16);finish(t);assert.equal(M.capacity(q(t)).usable,28);
});
test('Btrfs distinct-copy capacity and conversion waits for balance',()=>{
 const t=newT('unraid');M.locate(t,1).d.size=4;M.locate(t,2).d.size=8;M.locate(t,3).d.size=12;assert.ok(M.assign(t,[1,2,3],'b1',3));near(M.capacity(q(t)).usable,12);
 const u=newT('unraid');M.assign(u,[1],'bsingle',1);u.mode='simulate';assert.ok(M.extend(u,1,2,opt));assert.equal(q(u).type,'bsingle');near(M.capacity(q(u)).usable,8);finish(u);assert.equal(q(u).type,'b1');near(M.capacity(q(u)).usable,8);
});
test('reserved device failure cancels operation, independent disk identities remain unique',()=>{
 const t=newT();M.assign(t,[1,2,3],'raidz1',3);t.mode='simulate';M.extend(t,1,4,opt);assert.ok(M.diskAction(t,4,'fail'));assert.equal(q(t).job,null);assert.equal(M.locate(t,4).d.state,'failed');assert.equal(M.health(q(t)).state,'ONLINE');assert.equal(M.members(t).length,8);
});

test('new NAS enclosures start with four free drives and can grow',()=>{
 for(const platform of ['', 'truenas', 'unraid']){
  const t=M.topology(platform);
  assert.equal(M.members(t).length,4);assert.ok(M.members(t).every(d=>d.size===4));
  assert.equal(t.pools.length,0);
  assert.ok(M.addDisk(t,8));
  assert.equal(M.members(t).length,5);
 }
});

test('network sizing and native array sequential estimate',()=>{
 const o={read:180,write:160,iops:100,media:'hdd'};
 for(const [type,r,w,net] of [['raidz1',540,480,5],['raidz2',360,320,5],['zstripe',720,640,10],['unraid1',180,32,2.5]]){
  const t=M.topology(type.startsWith('unraid')?'unraid':'truenas');
  assert.ok(M.assign(t,[1,2,3,4],type,4));
  const f=M.perf(q(t),o);assert.equal(f.localRead,r);assert.equal(f.localWrite,w);assert.equal(M.recommendedNetwork(r,w),net);
 }
 assert.equal(M.recommendedNetwork(112.5,90),1);
 assert.equal(M.recommendedNetwork(112.6,90),2.5);
 assert.equal(M.recommendedNetwork(1126,90),25);
 assert.equal(M.recommendedNetwork(11251,90),null);
});

test('fixed qualitative speed bands and protection labels reflect consequences',()=>{
 assert.equal(M.speedRating(100).label,'Everyday');
 assert.equal(M.speedRating(2200).label,'Extremely fast');
 assert.equal(M.speedRating(100,true).label,'Limited');
 assert.equal(M.speedRating(200000,true).label,'Extremely fast');
 const t=M.topology('truenas');assert.ok(M.assign(t,[1,2,3,4],'zstripe',4));
 assert.equal(M.protectionRating(M.health(q(t))).label,'Unprotected');
 const u=M.topology('truenas');assert.ok(M.assign(u,[1,2,3,4],'raidz1',4));
 assert.equal(M.protectionRating(M.health(q(u))).label,'1 drive protected');
 u.mode='simulate';M.diskAction(u,1,'fail');
 assert.equal(M.protectionRating(M.health(q(u))).label,'No protection left');
 M.diskAction(u,2,'fail');assert.equal(M.protectionRating(M.health(q(u))).label,'Data lost');
});
