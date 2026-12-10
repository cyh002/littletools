import test from 'node:test';import assert from 'node:assert/strict';import * as zip from '@zip.js/zip.js';
import {zipPlan,writeZip,ZIP_LIMIT} from '../public/js/labs/files-zip.js';
const items=[{name:'example.part0001-of-0002',blob:new Blob(['abc'])},{name:'example.part0002-of-0002',blob:new Blob(['def'])}];
test('stored ZIP round trips with exact bytes and manifest',async()=>{
  const plan=zipPlan(items,{version:1,originalName:'example',originalBytes:6});
  const out=await writeZip(plan,zip,new zip.BlobWriter('application/zip'));
  assert.ok(out.size<plan.estimated);
  const reader=new zip.ZipReader(new zip.BlobReader(out));
  try{const es=await reader.getEntries();assert.deepEqual(es.map(e=>e.filename),[...items.map(x=>x.name),'littletools-manifest.json']);assert.ok(es.every(e=>e.compressionMethod===0));const vals=await Promise.all(es.map(e=>e.getData(new zip.TextWriter(),{checkSignature:true})));assert.deepEqual(vals.slice(0,2),['abc','def']);assert.equal(JSON.parse(vals[2]).originalBytes,6);assert.equal(JSON.parse(vals[2]).entries.length,2);}finally{await reader.close();}
});
test('ZIP streaming uses a writable sink and leaves ownership of closing to caller',async()=>{
  const chunks=[];let closed=false;const stream=new WritableStream({write(c){chunks.push(c.slice());},close(){closed=true;}});
  await writeZip(zipPlan(items),zip,stream);assert.equal(closed,false);assert.equal(stream.locked,false);const w=stream.getWriter();await w.close();assert.equal(closed,true);
  const reader=new zip.ZipReader(new zip.BlobReader(new Blob(chunks)));try{const es=await reader.getEntries();assert.equal(await es[1].getData(new zip.TextWriter(),{checkSignature:true}),'def');}finally{await reader.close();}
});
test('ZIP plan rejects unsafe and colliding names, preserves manifest collisions and bounded size',()=>{
  assert.throws(()=>zipPlan([{name:'../evil',blob:new Blob()}]));assert.throws(()=>zipPlan([{name:'A',blob:new Blob()},{name:'a',blob:new Blob()}]));
  const p=zipPlan([{name:'littletools-manifest.json',blob:new Blob()}],{version:1});assert.equal(p.entries[1].name,'littletools-manifest-1.json');
  assert.ok(zipPlan([{name:'large',blob:{size:ZIP_LIMIT}}]).estimated>ZIP_LIMIT);
  assert.throws(()=>zipPlan([{name:'too-big',blob:{size:17*1024**3}}]));
});
test('aborted ZIP does not start writing',async()=>{const c=new AbortController();c.abort();await assert.rejects(writeZip(zipPlan(items),zip,new zip.BlobWriter(),{signal:c.signal}),{name:'AbortError'});});
