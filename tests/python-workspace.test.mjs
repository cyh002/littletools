import test from 'node:test';
import assert from 'node:assert/strict';
import {makeDoc,newCell,checkpoint,restore,exportNotebook,importNotebook,exportWorkspace,importWorkspace,validateWorkspace,exportPercent,parsePercent,applyPercent,MAX_SOURCE_TEXT,MAX_NOTEBOOK_SOURCE,MAX_CODE,MAX_TABS,validDocName,checkDocName,projectSnapshot,availableName} from '../workers/python/assets/embed/workspace.js';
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

test('percent source roundtrip preserves cell type, whitespace, markers and Unicode',()=>{
 const cells=[{type:'code',code:'x = "你好"\n\n# %% literal comment\n# %\\% literal escape\n'},{type:'markdown',code:'# Title\n\n  indented\n%% [markdown]\n# heading\n'},{type:'code',code:''},{type:'markdown',code:''}];
 const text=exportPercent(cells);
 assert.deepEqual(parsePercent(text),cells);
 assert.deepEqual(parsePercent(text.replaceAll('\n','\r\n')),cells);
 assert.deepEqual(parsePercent('print(1)'),[{type:'code',code:'print(1)'}]);
 assert.deepEqual(parsePercent('```python\n# %% [markdown]\n# # Title\n# %%\nprint(42)\n```'),[{type:'markdown',code:'# Title'},{type:'code',code:'print(42)'}]);
 assert.throws(()=>parsePercent('# %% [raw]\nanything'),/unsupported cell type/);
 assert.throws(()=>parsePercent('# %% [markdown]\nuncommented'),/Markdown cell lines/);
});
test('source apply checkpoints, retains identical outputs and never mutates on invalid input',()=>{
 const d=makeDoc('notebook','test.ipynb','x=41');const first=d.cells[0];first.output='old';first.count=1;
 const old=newCell('code','print(x)');old.output='41';d.cells.push(old);
 assert.equal(applyPercent(d,exportPercent(d.cells)),false);assert.equal(d.versions.length,0);
 assert.throws(()=>applyPercent(d,'# %% [raw]\nx'));assert.equal(d.cells[0],first);
 assert.equal(applyPercent(d,'# %%\nx=41\n# %% [markdown]\n# Notes\n# %%\nprint(x+1)'),true);
 assert.equal(d.cells[0],first);assert.equal(d.cells[0].output,'old');assert.equal(d.cells[2].output,'');assert.notEqual(d.cells[2].id,old.id);
 assert.equal(d.versions.length,1);restore(d,d.versions[0]);assert.equal(d.cells[1].code,'print(x)');
});
test('percent source limits and source drafts survive workspace backup',async()=>{
 const d=makeDoc('notebook','large.ipynb');d.cells=Array.from({length:5},()=>newCell('markdown','\n'.repeat(MAX_CODE)));
 const text=exportPercent(d.cells);assert.ok(text.length<=MAX_SOURCE_TEXT);assert.equal(parsePercent(text).reduce((n,c)=>n+c.code.length,0),MAX_NOTEBOOK_SOURCE);
 assert.throws(()=>parsePercent('x'.repeat(MAX_CODE+1)),/100,000/);
 assert.throws(()=>parsePercent(Array.from({length:61},()=> '# %%\nx').join('\n')),/60 cells/);
 assert.throws(()=>parsePercent(exportPercent([...d.cells,newCell('code','x')])),/500,000/);
 d.sourceDraft='# %%\nprint("unapplied")';
 const again=importWorkspace(await exportWorkspace({docs:[d],active:d.id}));assert.equal(again.docs[0].sourceDraft,d.sourceDraft);
});

test('notebook visibility persists locally and in backup without affecting notebook export',async()=>{
 const d=makeDoc('notebook','hidden.ipynb','print(1)');d.cells[0].sourceHidden=true;d.cells[0].outputHidden=true;d.cells[0].output='1';
 const again=importWorkspace(await exportWorkspace({docs:[d],active:d.id})).docs[0];
 assert.equal(again.cells[0].sourceHidden,true);assert.equal(again.cells[0].outputHidden,true);
 const cell=exportNotebook(again).cells[0];assert.equal(cell.source,'print(1)');assert.equal(cell.outputs[0].text,'1');assert.equal(cell.sourceHidden,undefined);
});

test('project filenames reject traversal, duplicates and file/directory collisions',()=>{
 for(const path of ['../x.py','a/../x.py','/x.py','a//x.py','a\\x.py','a/./x.py','a /x.py','a.py/'])assert.equal(validDocName('script',path),false,path);
 assert.equal(validDocName('script','scripts/client.py'),true);
 assert.equal(validDocName('text','.env'),true);
 assert.equal(validDocName('text','settings/config.yml'),true);
 assert.equal(validDocName('notebook','notes/a.ipynb'),false);
 const a=makeDoc('script','main.py');
 assert.throws(()=>checkDocName(makeDoc('script','main.py'),[a]),/conflict/);
 assert.throws(()=>checkDocName(makeDoc('text','main.py/config.txt'),[a]),/conflict/);
 assert.equal(availableName('script','main.py',[a]),'main-2.py');
});
test('script project snapshot includes only editable project tabs and rejects conflicting attachments',()=>{
 const a=makeDoc('script','main.py','import scripts.client'),b=makeDoc('script','scripts/client.py','x=1'),c=makeDoc('text','.env','X=ok'),n=makeDoc('notebook','n.ipynb','secret=1');
 const snap=projectSnapshot(a,[a,b,c,n]);
 assert.deepEqual(snap.map(f=>f.name),['main.py','scripts/client.py','.env']);
 b.code='x=2';assert.equal(new TextDecoder().decode(snap[1].bytes),'x=1');
 a.files.push(new File(['conflict'],'scripts'));assert.throws(()=>projectSnapshot(a,[a,b,c,n]),/Attachment conflicts/);
});
test('legacy workspace migration preserves duplicate documents, new backups restore all twelve tabs',async()=>{
 const a=makeDoc('script','same.py','a=1'),b=makeDoc('script','same.py','a=2');
 const migrated=validateWorkspace({docs:[a,b],active:b.id});
 assert.equal(migrated.docs[0].name,'same.py');assert.equal(migrated.docs[1].name,'same-2.py');assert.equal(migrated.docs[1].code,'a=2');
 const docs=[...migrated.docs,...Array.from({length:MAX_TABS-2},(_,i)=>makeDoc('text','config/'+i+'.yml','x: '+i))];
 const ws={projectVersion:1,docs,active:b.id};const raw=await exportWorkspace(ws);assert.equal(raw.version,2);
 const restored=importWorkspace(raw);assert.equal(restored.docs.length,12);assert.deepEqual(restored.docs.map(d=>d.name),docs.map(d=>d.name));
 assert.throws(()=>validateWorkspace({...ws,docs:[...docs,makeDoc('script','overflow.py')]}),/1–12/);
 assert.throws(()=>validateWorkspace({projectVersion:1,docs:[a,b],active:a.id}),/conflict/);
});
