import {test} from 'node:test';
import assert from 'node:assert/strict';
import {topology,members,locate,compatible,addDisk,assign,setSpare,dissolve,addRole,diskAction,replace,activateSpare,expand,growSpan,step,totals} from '../public/js/labs/raid-topology.js';
import {health,capacity} from '../public/js/labs/raid-core.js';
const opts={fill:.5,speed:150};
test('starts as independent JBOD, adds a disk without changing previous layouts',()=>{
 const t=topology();assert.deepEqual(totals(t),{raw:64,spare:0,usable:64,accessible:64});assert.ok(addDisk(t,12));assert.equal(locate(t,9).d.size,12);assert.equal(members(t).length,9);
});
test('only compatible layouts for selected width; nested arrays validate divisors',()=>{
 const names=n=>compatible(n).map(o=>o.type);
 assert.deepEqual(names(1),['span','zstripe']);assert.ok(names(2).includes('raid1'));assert.ok(!names(2).includes('raid5'));
 assert.ok(names(3).includes('raid5'));assert.ok(!names(3).includes('raid6'));assert.ok(!names(5).includes('raid10'));assert.ok(names(6).includes('raid50'));assert.ok(names(8).includes('raid60'));
});
test('multiple arrays coexist, preserve physical identifiers and isolate catastrophic failure',()=>{
 const t=topology();assert.ok(assign(t,[1,3,5],'raid5',3));assert.ok(assign(t,[2,4],'raid1',2));assert.ok(setSpare(t,[7],true));
 assert.deepEqual(totals(t),{raw:64,spare:8,usable:40,accessible:40});assert.equal(new Set(members(t).map(d=>d.id)).size,8);
 assert.ok(!assign(t,[3,6],'raid1',2));diskAction(t,1,'fail');diskAction(t,3,'fail');assert.equal(health(t.pools[0].pool).state,'LOST');assert.equal(health(t.pools[1].pool).state,'ONLINE');assert.equal(totals(t).accessible,24);
 assert.ok(dissolve(t,1));assert.equal(locate(t,5).free,true);assert.equal(locate(t,1).d.state,'failed');
});
test('a spare physically joins its group while the failed original remains separate',()=>{
 const t=topology();assign(t,[1,2,3],'raid5',3);setSpare(t,[8],true);diskAction(t,1,'fail');assert.ok(activateSpare(t,1,8,opts));
 assert.equal(locate(t,1).free,true);assert.equal(locate(t,1).d.state,'failed');assert.equal(locate(t,8).p.id,1);assert.equal(locate(t,8).d.state,'rebuilding');
 assert.equal(members(t).length,8);assert.ok(step(t,1,1e12));assert.equal(health(t.pools[0].pool).state,'ONLINE');
});
test('ZFS combines mixed vdevs and auxiliary roles, and expands with an existing disk',()=>{
 const t=topology(10);assign(t,[1,2,3,4],'raidz2',4);assign(t,[5,6],'zmirror',2,1);assert.ok(addRole(t,[7],1,'cache'));
 assert.equal(t.pools.length,1);assert.equal(t.pools[0].pool.groups.length,2);assert.equal(capacity(t.pools[0].pool).usable,24);
 assert.ok(expand(t,1,8,opts));assert.equal(locate(t,8).d.state,'reserved');assert.equal(members(t).length,10);
 assert.ok(step(t,1,1e12));assert.equal(locate(t,8).p.id,1);assert.equal(members(t).length,10);assert.equal(new Set(members(t).map(d=>d.id)).size,10);
 assert.equal(t.pools[0].pool.groups[0].disks.length,5);assert.ok(dissolve(t,1,1));assert.equal(locate(t,5).free,true);
});
test('spanning consumes existing drives and physical limit remains global',()=>{
 const t=topology(60);assert.ok(!addDisk(t));assign(t,[1,2],'span',2);assert.ok(growSpan(t,1,3));assert.equal(members(t).length,60);
 assert.ok(!addDisk(t));assert.ok(!setSpare(t,[1],true));
});
