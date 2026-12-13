import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseDimensions,volume,footprint,fit,parseMesh} from '../public/js/labs/dimensions-core.js';
const box=(w,h,l)=>({w,h,l});
test('dimension parsing, units, invalid values, volume and footprint',()=>{
 assert.deepEqual(parseDimensions('21 × 48 × 45 cm'),[210,480,450]);assert.deepEqual(parseDimensions('1x2x3','in'),[25.4,50.8,76.19999999999999]);assert.throws(()=>parseDimensions('0x2x3'));assert.throws(()=>parseDimensions('1.2.3x2x3'));
 assert.equal(volume(box(210,480,450)),45.36);assert.equal(footprint(box(210,480,450)),945);
});
test('fit tests all six orientations and exposes signed clearance',()=>{
 assert.equal(fit(box(9,2,4),box(4,9,2)).ok,false);assert.deepEqual(fit(box(9,2,4),box(4,9,2),true).gaps,[0,0,0]);assert.equal(fit(box(10,10,10),box(9,9,9),true).ok,false);
});
const encode=s=>new TextEncoder().encode(s).buffer;
test('OBJ and ASCII STL preserve bounding dimensions, including negative coordinates',()=>{
 const obj='v -1 0 0\nv 2 0 0\nv 0 3 0\nv 0 0 4\nf 1 2 3\nf -4 -2 -1';
 assert.deepEqual(parseMesh(encode(obj),'obj').dims,[3,3,4]);
 const stl='solid a\nvertex 0 0 0\nvertex 3 0 0\nvertex 0 2 4\nendsolid';
 assert.deepEqual(parseMesh(encode(stl),'stl').dims,[3,2,4]);assert.throws(()=>parseMesh(encode('garbage'),'obj'));
});
test('binary STL reads vertices and rejects malformed face indices',()=>{
 const b=new ArrayBuffer(134),d=new DataView(b);d.setUint32(80,1,true);[0,0,0,3,0,0,0,2,4].forEach((v,i)=>d.setFloat32(96+i*4,v,true));assert.deepEqual(parseMesh(b,'stl').dims,[3,2,4]);
 assert.throws(()=>parseMesh(encode('v 0 0 0\nf 1 2 3'),'obj'));
});
