import test from 'node:test';
import assert from 'node:assert/strict';
import {makeDoc,newCell,checkpoint,restore,exportNotebook,importNotebook,exportWorkspace,importWorkspace,validateWorkspace} from '../workers/python/assets/embed/workspace.js';
test('checkpoint deduplication, pruning and non-destructive restore',()=>{
 const d=makeDoc('script','test.py','a=1');
 checkpoint(d,'Starting point');checkpoint(d);assert.equal(d.versions.length,1);
 for(let i=0;i<35;i++){d.code='a='+i;checkpoint(d);}
 assert.equal(d.versions.filter(v=>!v.name).length,30);
 assert.equal(d.versions.filter(v=>v.name).length,1);
 restore(d,d.versions[0]);assert.equal(d.code,'a=1');assert.ok(d.versions.some(v=>v.snap.code==='a=34'));
});
test('notebook import/export retains code, markdown and plain output without HTML',()=>{
 const d=makeDoc('notebook','test.ipynb');d.cells[0].code='x=42';d.cells[0].output='42';d.cells[0].count=1;d.cells.push(newCell('markdown','# Note'));
 const raw=exportNotebook(d);assert.equal(raw.nbformat,4);assert.equal(raw.cells[1].cell_type,'markdown');
 raw.cells[0].outputs.push({output_type:'display_data',data:{'text/html':'<script>alert(1)</script>'}});
 const again=importNotebook(raw,'test.ipynb');assert.equal(again.cells[0].code,'x=42');assert.equal(again.cells[0].output.trim(),'42');assert.equal(again.cells[1].code,'# Note');
 assert.throws(()=>importNotebook({nbformat:3,cells:[]},'old.ipynb'));
});
test('workspace backup roundtrip includes attachment bytes and separate documents',async()=>{
 const a=makeDoc('script','a.py','print(1)'),b=makeDoc('notebook','b.ipynb','print(2)');
 a.files.push(new File(['hello'],'input.txt'));checkpoint(a,'first');const raw=await exportWorkspace({docs:[a,b],active:b.id});
 const restored=importWorkspace(raw);assert.equal(restored.active,b.id);assert.equal(restored.docs[0].versions[0].name,'first');assert.equal(await restored.docs[0].files[0].text(),'hello');assert.equal(restored.docs[1].cells[0].id,b.cells[0].id);
 assert.throws(()=>validateWorkspace({docs:[a,a],active:a.id}));
});
