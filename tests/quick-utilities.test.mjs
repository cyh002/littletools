import test from 'node:test';
import assert from 'node:assert/strict';
import {compareText,parseCron,nextCron,digestHex,checksumMatches,splitUrl,buildUrl,dataRows,selectRows,dataObjects} from '../public/js/labs/quick-core.js';
import {toCSV} from '../public/js/csv.js';

test('JSON diff ignores key order, not array order',()=>{
  assert.ok(compareText('{"b":2,"a":1}','{"a":1,"b":2}','json').ops.every(o=>o.type==='eq'));
  assert.ok(compareText('[1,2]','[2,1]','json').ops.some(o=>o.type!=='eq'));
  assert.throws(()=>compareText('{','{}','json'),/Before/);
  assert.throws(()=>compareText('x'.repeat(200001),'','lines'),/200,000/);
});
test('diff reconstructs both inputs and bounded fallback',()=>{
  const a='hello old world\n',b='hello new world\n';
  const {ops}=compareText(a,b,'words');
  assert.equal(ops.filter(o=>o.type!=='add').map(o=>o.text).join(''),a);
  assert.equal(ops.filter(o=>o.type!=='del').map(o=>o.text).join(''),b);
  assert.ok(ops.some(o=>o.type==='add'));
  assert.ok(ops.some(o=>o.type==='del'));
});
test('cron validates fields, ranges, steps, names and Sunday alias',()=>{
  assert.throws(()=>parseCron('0 0 * *'),/5 fields/);
  assert.throws(()=>parseCron('60 * * * *'),/0–59/);
  assert.throws(()=>parseCron('*/0 * * * *'),/Invalid step/);
  assert.throws(()=>parseCron('0 0 * * FRI-MON'),/ascend/);
  assert.deepEqual(parseCron('*/15 9-10 * JAN 0,7')[0].values,[0,15,30,45]);
  assert.deepEqual(parseCron('*/15 9-10 * JAN 0,7')[4].values,[0]);
});
test('cron is UTC, strictly after start, handles weekends and leap days',()=>{
  const iso=(e,t,n)=>nextCron(e,new Date(t),n).map(x=>x.toISOString());
  assert.deepEqual(iso('0 9 * * MON-FRI','2026-12-11T09:00:00Z',2),['2026-12-14T09:00:00.000Z','2026-12-15T09:00:00.000Z']);
  assert.deepEqual(iso('0 0 29 FEB *','2027-01-01T00:00:00Z',2),['2028-02-29T00:00:00.000Z','2032-02-29T00:00:00.000Z']);
  assert.deepEqual(iso('0 0 31 FEB *','2026-01-01T00:00:00Z',1),[]);
  assert.deepEqual(iso('0 0 1 * MON','2026-12-01T00:00:00Z',2),['2026-12-07T00:00:00.000Z','2026-12-14T00:00:00.000Z']);
});
test('SHA-256 known digest; checksum case and format',async()=>{
  const h=await digestHex('SHA-256',new TextEncoder().encode('abc'));
  assert.equal(h,'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  assert.equal(checksumMatches(h,h.toUpperCase()),true);
  assert.equal(checksumMatches(h,'0'.repeat(64)),false);
  assert.equal(checksumMatches(h,''),null);
  assert.throws(()=>checksumMatches(h,'abc'),/64/);
  await assert.rejects(()=>digestHex('MD5',new Uint8Array()),/Unsupported/);
});
test('URL builder preserves duplicate keys and encoded values, rejects unsafe schemes and credentials',()=>{
  const parsed=splitUrl('https://example.com/a?k=a%26b&k=2#hello%20world');
  assert.deepEqual(parsed.params,[['k','a&b'],['k','2']]);
  const u=new URL(buildUrl(parsed.base,parsed.params,parsed.fragment));
  assert.deepEqual([...u.searchParams],parsed.params);
  assert.equal(u.hash,'#hello%20world');
  assert.throws(()=>splitUrl('javascript:alert(1)'),/HTTP/);
  assert.throws(()=>splitUrl('https://user:pw@example.com'),/credentials/);
  assert.throws(()=>buildUrl('https://example.com?a=1',[]),/own fields/);
});
test('data CSV/TSV parsing, filter, numeric sorting and safe export',()=>{
  const d=dataRows('name,qty,region\n"Hello, world",10,SG\nCable,2,SG\nMouse,9,MY');
  assert.deepEqual(selectRows(d,'sg',2,1).map(r=>r[1]),['2','10']);
  assert.deepEqual(dataRows('name\tqty\nCable\t2').rows,[['Cable','2']]);
  assert.throws(()=>dataRows('x,x\n1,2'),/unique/);
  assert.throws(()=>dataRows('x,y\n1'),/width/);
  assert.match(toCSV([['=1+1','+cmd','-1','@x']]),/"'=1\+1"/);
});
test('JSON data preserves types, nested cells and prototype-like keys',()=>{
  const d=dataRows('[{"name":"one","qty":2,"nested":{"ok":true},"__proto__":"value"},{"name":"two","qty":null}]');
  const rows=selectRows(d,'one');
  const out=dataObjects(d.columns,rows);
  assert.equal(out[0].qty,2);
  assert.deepEqual(out[0].nested,{ok:true});
  assert.equal(Object.hasOwn(out[0],'__proto__'),true);
  assert.equal(out[0].__proto__,'value');
  assert.throws(()=>dataRows('[1,2]'),/array of objects/);
});
