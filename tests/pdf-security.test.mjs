import test from 'node:test';import assert from 'node:assert/strict';import create from '@neslinesli93/qpdf-wasm';import {PDFDocument} from 'pdf-lib';import {qpdfArgs,pdfPassword,selectionForEdit} from '../public/js/labs/pdf-security-core.js';
async function q(bytes,args,expect=0){const m=await create({noInitialRun:true});m.FS.writeFile('/input.pdf',bytes);const code=m.callMain(args);assert.equal(code,expect);return expect===0?m.FS.readFile('/output.pdf'):null;}
test('QPDF AES-256 protection, password replacement and known-password decryption',async()=>{
  const d=await PDFDocument.create();d.addPage([100,200]);d.addPage([300,400]);const b=await d.save();
  const pass='strong test 密碼123',next='new password 123!';
  const locked=await q(b,qpdfArgs('pdf-protect',{newPassword:pass,confirmPassword:pass}));await assert.rejects(PDFDocument.load(locked));
  await q(locked,qpdfArgs('pdf-unlock',{oldPassword:'wrong'}),2);
  const probe=await create({noInitialRun:true});probe.FS.writeFile('/input.pdf',locked);assert.equal(probe.callMain(['--password='+pass,'--is-encrypted','/input.pdf']),0);
  const changed=await q(locked,qpdfArgs('pdf-password',{oldPassword:pass,newPassword:next,confirmPassword:next}));
  await q(changed,qpdfArgs('pdf-unlock',{oldPassword:pass}),2);
  const clear=await q(changed,qpdfArgs('pdf-unlock',{oldPassword:next}));assert.deepEqual((await PDFDocument.load(clear)).getPages().map(p=>p.getWidth()),[100,300]);
});
test('structural optimization yields a readable PDF',async()=>{const d=await PDFDocument.create();d.addPage();const out=await q(await d.save(),qpdfArgs('pdf-compress'));assert.equal((await PDFDocument.load(out)).getPageCount(),1);});
test('password and page validation, no arbitrary command arguments',()=>{assert.throws(()=>pdfPassword('x',true));assert.throws(()=>pdfPassword('界'.repeat(43)));assert.throws(()=>qpdfArgs('pdf-protect',{newPassword:'strong password',confirmPassword:'mismatch'}));assert.ok(qpdfArgs('pdf-unlock',{oldPassword:'@/test'}).includes('--password=@/test'));assert.deepEqual(selectionForEdit([1,1,0],3,'rotate'),[1,0]);assert.throws(()=>selectionForEdit([0,1],2,'delete'));});
