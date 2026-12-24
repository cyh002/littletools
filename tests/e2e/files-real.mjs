import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createReadStream,createWriteStream} from 'node:fs';
import {readFile,mkdtemp,open,rm,stat,readdir,link} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join,resolve,extname} from 'node:path';
import {execFileSync} from 'node:child_process';
import {chromium,firefox} from 'playwright';
import {PDFDocument} from 'pdf-lib';
const M=1048576,root=resolve('public'),temp=await mkdtemp(join(tmpdir(),'lt-real-'));
const csp=(await readFile(join(root,'_headers'),'utf8')).match(/Content-Security-Policy: (.*)/)[1];
const mime={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.json':'application/json','.wasm':'application/wasm','.svg':'image/svg+xml','.png':'image/png'};
const srv=createServer(async(req,res)=>{
  try{const path=resolve(root,'.'+new URL(req.url,'http://127.0.0.1').pathname);if(path!==root&&!path.startsWith(root+'/'))throw Error('path');const file=path===root?join(root,'index.html'):path;const s=await stat(file);res.writeHead(200,{'Content-Type':mime[extname(file)]||'application/octet-stream','Content-Length':s.size,'Content-Security-Policy':csp,'X-Content-Type-Options':'nosniff'});createReadStream(file).pipe(res);}
  catch{res.writeHead(404);res.end();}
});
await new Promise(r=>srv.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+srv.address().port;
async function sha(path){const h=createHash('sha256');for await(const b of createReadStream(path))h.update(b);return h.digest('hex');}
async function fixture(path,bytes){const fd=await open(path,'w');try{await fd.truncate(bytes);for(let offset=0;offset<bytes;offset+=M){const block=Buffer.alloc(Math.min(1024,bytes-offset));block.writeUInt32LE(offset/M);await fd.write(block,0,block.length,offset);}await fd.write(Buffer.from('end'),0,3,bytes-3);}finally{await fd.close();}}
const extractCode='import sys,zipfile,os,json\np,out,n=sys.argv[1:]\nwith zipfile.ZipFile(p) as z:\n names=z.namelist(); parts=sorted(x for x in names if ".part" in x and "-of-" in x); assert len(parts)==4; assert z.testzip() is None; m=json.loads(z.read("littletools-manifest.json")); assert m["originalBytes"]==int(n); os.makedirs(out,exist_ok=True); [z.extract(x,out) for x in parts]';
async function clickDownload(page,button){try{const [dl]=await Promise.all([page.waitForEvent('download',{timeout:120000}),button.click()]);const path=await dl.path();assert.equal(await dl.failure(),null);return {dl,path};}catch(e){throw Error('Download failed: '+await page.textContent('#fi-status')+' | '+await page.textContent('#fi-summary')+' | '+e.message);}}
async function clean(page){if(await page.locator('#fi-temp').isVisible()){page.once('dialog',d=>d.accept());await page.click('#fi-temp-clear');await page.locator('#fi-temp').waitFor({state:'hidden'});}}
async function choose(page,mode,files){await page.selectOption('#fi-mode',mode);if(files)await page.locator('#fi-file').setInputFiles(files);}
const output=page=>page.locator('#fi-results .fi-output button').first();
async function largeRoundtrip(page,mb){
  const source=join(temp,'fixture-'+mb+'.bin'),partsDir=join(temp,'parts-'+mb);const bytes=mb*M;
  await fixture(source,bytes);const expected=await sha(source);
  await choose(page,'split',source);await page.selectOption('#fi-method','count');await page.fill('#fi-size','4');await page.click('#fi-run');
  const archive=await clickDownload(page,page.getByRole('button',{name:'Download all as ZIP'}));assert.equal(archive.dl.suggestedFilename(),'fixture-'+mb+'.bin.parts.zip');assert.ok((await stat(archive.path)).size>bytes);
  await clean(page);execFileSync('python3',['-c',extractCode,archive.path,partsDir,String(bytes)],{timeout:240000});await archive.dl.delete();await rm(source);
  const parts=(await readdir(partsDir)).sort().reverse().map(p=>join(partsDir,p));await choose(page,'join',parts);await page.click('#fi-run');
  const joined=await clickDownload(page,output(page));assert.equal((await stat(joined.path)).size,bytes);assert.equal(await sha(joined.path),expected);await clean(page);await joined.dl.delete();
  if(mb===(await page.evaluate(()=>navigator.userAgent.includes('Firefox/')?2048:500))){
    await choose(page,'rename',parts);await page.fill('#fi-prefix','renamed-');await page.click('#fi-run');const renamed=await clickDownload(page,page.getByRole('button',{name:'Download all as ZIP'}));
    await clean(page);const py='import sys,zipfile,hashlib,os\np,folder=sys.argv[1:]\nwith zipfile.ZipFile(p) as z:\n for n in sorted(os.listdir(folder)):\n  with z.open("renamed-"+n) as a,open(os.path.join(folder,n),"rb") as b:\n   assert hashlib.file_digest(a,"sha256").hexdigest()==hashlib.file_digest(b,"sha256").hexdigest()';
    execFileSync('python3',['-c',py,renamed.path,partsDir],{timeout:120000});await renamed.dl.delete();console.log(mb+' MiB rename ZIP: all entry SHA-256 matched');
  }
  await rm(partsDir,{recursive:true,force:true});
  console.log(mb+' MiB: real ZIP download, Python CRC extraction, reversed parts join, actual download, SHA-256 matched');
}
const asFile=(name,text,mimeType='text/plain')=>({name,mimeType,buffer:Buffer.from(text)});
// Copy history must hear Copy in every tool, not only Data: one real press each in JSON, Regex, Generate and SQL.
// Generated passwords and private Regex copies must stay out.
async function copyHistoryAcrossTools(page){
  await page.click('#scratch-toggle');await page.click('#scratch-history-button');
  if(!(await page.locator('#scratch-history-clear').isDisabled()))await page.click('#scratch-history-clear');
  await page.click('#scratch-close');
  await page.goto(origin+'/#json');await page.fill('#json-in','{"b":1,"a":[1,2]}');await page.click('#json-format');await page.click('#json-copy');
  await page.goto(origin+'/#regex');await page.fill('#pattern','\\d+');await page.click('#regex-share');
  await page.goto(origin+'/#generate');await page.selectOption('#gen-mode','uuid');await page.click('#gen-run');await page.locator('#gen-copy:not([disabled])').click();
  await page.selectOption('#gen-mode','password');await page.click('#gen-run');await page.locator('#gen-copy:not([disabled])').click();
  await page.goto(origin+'/#sql');await page.click('#sql-run');await page.locator('#sql-markdown:not([disabled])').click({timeout:60000});
  await page.click('#scratch-toggle');await page.click('#scratch-history-button');
  const sources=await page.locator('.scratch-hist-meta strong').allInnerTexts();
  assert.deepEqual(sources,['SQL · Copy as Markdown','Generate · Copy all','JSON · Copy'],JSON.stringify(sources));
  assert.match(await page.locator('.scratch-hist-text').nth(1).textContent(),/^[0-9a-f]{8}-[0-9a-f]{4}-4/);
  await page.click('#scratch-close');
  console.log('Copy history: JSON, Generate and SQL recorded; private Regex and passwords excluded');
}

// Data Profile at the advertised limit (10,000 rows × 20 columns = 200,000 cells): file load, missing-value
// settings, real CSV downloads checked row by row, the Scratchpad hand-off to Algorithms and the corner resize.
async function dataProfile(page){
  await page.goto(origin+'/#data');
  const cols=Array.from({length:20},(_,i)=>'c'+i),rows=[];
  for(let k=0;k<10000;k++)rows.push(cols.map((_,i)=>(k*7+i*13)%97===0?['NA','null','','-'][k%4]:i%2?['SG','MY','ID','TH'][(k+i)%4]:String((k*31+i*17)%1000)));
  const missing=rows.flat().filter(v=>['NA','null','','-'].includes(v)).length,complete=rows.filter(r=>!r.some(v=>['NA','null','','-'].includes(v))).length;
  await page.locator('#dx-file').setInputFiles({name:'limit.csv',mimeType:'text/csv',buffer:Buffer.from([cols,...rows].map(r=>r.join(',')).join('\n'))});
  await page.waitForFunction(()=>document.querySelectorAll('.dx-card').length===20,null,{timeout:60000});
  const summary=await page.textContent('#dx-p-summary');
  assert.match(summary,/Rows10,000/);assert.ok(summary.includes('Missing cells'+missing.toLocaleString('en-US')),summary);assert.ok(summary.includes('Complete rows'+complete.toLocaleString('en-US')),summary);
  const download=async()=>{const r=await clickDownload(page,page.locator('#dx-p-csv'));const text=(await readFile(r.path,'utf8')).replace(/^﻿/,'');await r.dl.delete();return text.trim().split('\r\n').map(l=>l.slice(1,-1).split('","'));};
  await page.click('[data-p-mode="drop"]');await page.locator('#dx-p-summary',{hasText:'Rows left'}).waitFor();
  const dropped=await download();assert.equal(dropped.length,complete+1);assert.deepEqual(dropped[0],cols);assert.ok(dropped.slice(1).every(r=>r.length===20&&r.every(v=>v&&!['NA','null','-'].includes(v))));
  await page.click('[data-p-mode="fill"]');await page.locator('#dx-p-summary',{hasText:'Missing cells0'}).waitFor();
  const filled=await download();assert.equal(filled.length,10001);assert.ok(filled.slice(1).every(r=>r.every(v=>v&&!['NA','null','-'].includes(v))));
  // Chromium headless needs explicit clipboard permission; bring the page back into focus after downloads.
  await page.bringToFront();
  await page.click('#dx-p-copy');
  await page.locator('#dx-p-copy',{hasText:'Copied'}).waitFor();
  if(await page.evaluate(()=>!navigator.userAgent.includes('Firefox/'))){
    const copied=await page.evaluate(()=>navigator.clipboard.readText());
    assert.deepEqual(copied.split('\n').map(line=>line.split(',')),filled);
  }
  await page.fill('#dx-input','name,plan,spend\nAlice,pro,10\nBob,NA,20\nCara,free,\nDan,free,40');await page.click('#dx-load');
  await page.click('[data-p-mode="drop"]');await page.click('#dx-p-copy');
  await page.goto(origin+'/#algorithms');await page.locator('#al-gallery [data-mode="split"]').click();await page.locator('#al-from').focus();
  const pick=await page.$eval('#al-from',s=>[...s.options].find(o=>o.text.includes('Copy result CSV'))?.value);assert.ok(pick,'copied result listed');
  await page.selectOption('#al-from',pick);await page.locator('#al-status',{hasText:'2 input rows'}).waitFor();
  assert.equal(await page.inputValue('#al-input'),'name,plan,spend\nAlice,pro,10\nDan,free,40');
  await page.setViewportSize({width:1280,height:900});await page.click('#scratch-toggle');
  const before=await page.locator('#scratch-panel').boundingBox(),grip=await page.locator('#scratch-resize').boundingBox();
  await page.mouse.move(grip.x+8,grip.y+8);await page.mouse.down();await page.mouse.move(grip.x-292,grip.y-192,{steps:8});await page.mouse.up();
  const after=await page.locator('#scratch-panel').boundingBox();assert.ok(Math.abs(after.width-before.width-300)<=2&&Math.abs(after.height-before.height-200)<=2,JSON.stringify([before,after]));
  await page.locator('#scratch-resize').dblclick();assert.equal(Math.round((await page.locator('#scratch-panel').boundingBox()).width),Math.round(before.width));
  await page.click('#scratch-history-button');assert.equal(await page.locator('.scratch-hist').count(),2);
  await page.locator('.scratch-hist',{hasText:'too large to keep'}).waitFor();
  await page.locator('.scratch-hist').first().getByRole('button',{name:'Keep in note'}).click();
  await page.locator('#scratch-note-tabs button').first().click();assert.match(await page.inputValue('#scratch-notes'),/^```csv Data_explorer_\d{4}\nname,plan,spend\nAlice,pro,10\nDan,free,40\n```\n$/);
  await page.click('#scratch-close');
  console.log('Data Profile: 200,000 cells, drop/fill downloads verified, copy history hand-off to Algorithms, Keep in note, diagonal resize');
}

async function smallWorkflows(page){
  const get=async()=>{const r=await clickDownload(page,output(page));const b=await readFile(r.path);await r.dl.delete();return {name:r.dl.suggestedFilename(),buffer:b,mimeType:'application/octet-stream'};};
  const run=()=>page.click('#fi-run');
  const txt=asFile('a.txt','hello');
  await choose(page,'rename',[txt,asFile('b.txt','bye')]);await page.fill('#fi-prefix','new-');await run();const renamed=await get();assert.equal(renamed.name,'new-a.txt');assert.equal(renamed.buffer.toString(),'hello');
  await choose(page,'duplicates',[txt,asFile('copy.txt','hello'),asFile('diff.txt','world')]);await run();await page.locator('#fi-results',{hasText:'1 duplicate group'}).waitFor();const report=await clickDownload(page,page.getByRole('button',{name:'Download report'}));assert.equal(JSON.parse(await readFile(report.path,'utf8'))[0].length,2);await report.dl.delete();
  await choose(page,'data-split',asFile('sample.csv','a,b\n1,"two\nlines"\n3,4','text/csv'));await page.fill('#fi-rows','1');await run();const csv=await get();assert.equal(csv.buffer.toString(),'a,b\n1,"two\nlines"\n');
  await choose(page,'data-merge',[csv,asFile('second.csv','a,b\n3,4\n')]);await run();assert.equal((await get()).buffer.toString(),'a,b\n1,"two\nlines"\n3,4\n');
  await choose(page,'data-split',asFile('rows.jsonl','{"a":1}\n{"a":2}\n'));await page.selectOption('#fi-data-format','jsonl');await page.fill('#fi-rows','1');await run();const jl=await get();assert.equal(jl.buffer.toString(),'{"a":1}\n');
  await choose(page,'data-merge',[jl,asFile('second.jsonl','{"a":2}\n')]);await run();assert.equal((await get()).buffer.toString(),'{"a":1}\n{"a":2}\n');
  await choose(page,'zip-create',[txt,asFile('b.txt','bye')]);await run();const z=await get();await choose(page,'zip-extract',z);await run();assert.equal((await get()).buffer.toString(),'hello');
  await choose(page,'inspect',txt);await run();await page.locator('#fi-results details').first().waitFor();const ins=await clickDownload(page,page.getByRole('button',{name:'Download report'}));assert.equal(JSON.parse(await readFile(ins.path,'utf8'))[0].name,'a.txt');await ins.dl.delete();
  await choose(page,'encrypt',txt);await page.fill('#fi-password','long test password');await run();const encrypted=await get();await choose(page,'decrypt',encrypted);await page.fill('#fi-password','wrong');await run();await page.locator('#fi-status',{hasText:'Wrong password'}).waitFor();await page.fill('#fi-password','long test password');await run();assert.equal((await get()).buffer.toString(),'hello');
  const src=await PDFDocument.create();src.addPage([100,200]);src.addPage([200,300]);src.addPage([300,400]);const pdf={name:'test.pdf',mimeType:'application/pdf',buffer:Buffer.from(await src.save({useObjectStreams:false}))};
  await choose(page,'pdf-merge',[pdf,{...pdf,name:'second.pdf'}]);await run();assert.equal((await PDFDocument.load((await get()).buffer)).getPageCount(),6);
  await choose(page,'pdf-pages',pdf);await page.fill('#fi-pdf-pages','3,1');await run();assert.deepEqual((await PDFDocument.load((await get()).buffer)).getPages().map(p=>p.getWidth()),[300,100]);
  await page.check('#fi-pdf-separate');await run();const zipPages=await clickDownload(page,page.getByRole('button',{name:'Download all as ZIP'}));assert.equal(zipPages.dl.suggestedFilename(),'littletools-files.zip');await zipPages.dl.delete();
  await choose(page,'pdf-rotate',pdf);await page.fill('#fi-pdf-edit-pages','2');await run();assert.deepEqual((await PDFDocument.load((await get()).buffer)).getPages().map(p=>p.getRotation().angle),[0,90,0]);
  await choose(page,'pdf-delete',pdf);await page.fill('#fi-pdf-edit-pages','2');await run();assert.deepEqual((await PDFDocument.load((await get()).buffer)).getPages().map(p=>p.getWidth()),[100,300]);
  await choose(page,'pdf-compress',pdf);await run();const optimized=await get();assert.ok(optimized.buffer.length<=pdf.buffer.length);assert.equal((await PDFDocument.load(optimized.buffer)).getPageCount(),3);
  await choose(page,'pdf-protect',pdf);await page.fill('#fi-pdf-new-password','long pdf password');await page.fill('#fi-pdf-confirm','long pdf password');await run();const locked=await get();await assert.rejects(PDFDocument.load(locked.buffer));
  await choose(page,'pdf-unlock',locked);await page.fill('#fi-pdf-old-password','wrong');await run();await page.locator('#fi-status',{hasText:'PDF operation failed'}).waitFor();
  await choose(page,'pdf-password',locked);await page.fill('#fi-pdf-old-password','long pdf password');await page.fill('#fi-pdf-new-password','new pdf password');await page.fill('#fi-pdf-confirm','new pdf password');await run();const changed=await get();
  await choose(page,'pdf-unlock',changed);await page.fill('#fi-pdf-old-password','new pdf password');await run();assert.equal((await PDFDocument.load((await get()).buffer)).getPageCount(),3);
  await choose(page,'dummy');await page.fill('#fi-dummy-size','10');await page.selectOption('#fi-dummy-unit','1');await run();let d=await clickDownload(page,page.getByRole('button',{name:'Save dummy file…'}));assert.deepEqual(await readFile(d.path),Buffer.alloc(10));await d.dl.delete();
  console.log('Every Files task exercised with actual downloads or independent report verification');
}
async function treeProject(page){
  await page.goto(origin+'/#tree');
  await page.locator('#rt-nodes button[data-node="1"]').waitFor();
  await page.click('#rt-nodes button[data-node="1"]');
  await page.fill('#rt-note','Entry point for routing');
  await page.fill('#rt-name','main.js');await page.click('#rt-rename');
  await page.click('#rt-outdent');
  assert.match(await page.textContent('#rt-output'),/main\.js  # Entry point for routing/);
  await page.uncheck('#rt-include');assert.doesNotMatch(await page.textContent('#rt-output'),/Entry point for routing/);
  await page.check('#rt-include');
  await page.getByText('Save / restore project',{exact:true}).click();
  const [dl]=await Promise.all([page.waitForEvent('download'),page.click('#rt-save')]);
  const bytes=await readFile(await dl.path()),project=JSON.parse(bytes.toString('utf8'));
  assert.equal(dl.suggestedFilename(),'tree-project.json');
  assert.equal(project.rows.find(r=>r.name==='main.js').note,'Entry point for routing');
  assert.equal(project.rows.find(r=>r.name==='main.js').depth,0);
  await dl.delete();
  page.once('dialog',d=>d.accept());await page.click('#rt-clear');
  await page.locator('#rt-status',{hasText:'0 entries'}).waitFor();
  await page.locator('#rt-load').setInputFiles({name:'tree.json',mimeType:'application/json',buffer:bytes});
  await page.locator('#rt-output',{hasText:'Entry point for routing'}).waitFor();
  await page.locator('#rt-load').setInputFiles({name:'bad.json',mimeType:'application/json',buffer:Buffer.from('{"version":99}')});
  await page.locator('#rt-status',{hasText:'Invalid Tree project file'}).waitFor();
  assert.match(await page.textContent('#rt-output'),/Entry point for routing/);
  await page.check('#rt-remember');await page.reload();
  await page.locator('#rt-output',{hasText:'Entry point for routing'}).waitFor();
  await page.getByText('Save / restore project',{exact:true}).click();
  assert.equal(await page.isChecked('#rt-remember'),true);
  await page.uncheck('#rt-remember');
  assert.equal(await page.evaluate(()=>localStorage.getItem('littletools.tree.project.v1')),null);
  const max={version:1,root:'large/',rootNote:'',rows:Array.from({length:1000},(_,i)=>({depth:0,name:'file-'+i,note:'x'.repeat(500)}))};
  page.once('dialog',d=>d.accept());
  await page.locator('#rt-load').setInputFiles({name:'max.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(max))});
  await page.locator('#rt-status',{hasText:'1000 entries'}).waitFor();
  const [large]=await Promise.all([page.waitForEvent('download'),page.click('#rt-save')]);
  assert.deepEqual(JSON.parse(await readFile(await large.path(),'utf8')),max);await large.delete();
  await page.goto(origin+'/#repotree');await page.locator('#tree').waitFor();
  console.log('Tree: actual JSON downloads and restore, notes, rename/outdent, local storage opt-in and 1,000 annotated entries verified');
}

try{
  for(const [name,engine] of [['chromium',chromium],['firefox',firefox]]){
    if(process.env.FILE_BROWSER&&name!==process.env.FILE_BROWSER)continue;
    const browser=await engine.launch({headless:true});const ctx=await browser.newContext({acceptDownloads:true,...(name==='chromium'?{permissions:['clipboard-read','clipboard-write']}:{})});const page=await ctx.newPage();const errors=[],uploads=[];
    page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});page.on('request',r=>{if(!r.url().startsWith(origin+'/')&&!r.url().startsWith('blob:')&&!r.url().startsWith('data:'))uploads.push(r.url());if(!['GET','HEAD'].includes(r.method()))uploads.push(r.method()+' '+r.url());});
    try{
      await page.goto(origin+'/#files');const max=name==='firefox'?2048:500;await page.locator('#fi-capability',{hasText:name==='firefox'?'Large local downloads: up to 2.00 GiB':'Large local downloads: up to 500.00 MiB'}).waitFor({timeout:30000});
      console.log(name+' '+browser.version());await smallWorkflows(page);
      for(const mb of (process.env.FILE_SIZES||(name==='firefox'?'500,2048':'500')).split(',').map(Number))await largeRoundtrip(page,mb);
      await choose(page,'dummy');await page.fill('#fi-dummy-size',String(max+1));await page.selectOption('#fi-dummy-unit',String(M));assert.equal(await page.locator('#fi-run').isDisabled(),true);
      await page.fill('#fi-dummy-size',String(max));await runDummy(page,max);
      const dup=join(temp,'duplicate.bin'),copy=join(temp,'duplicate-copy.bin');await fixture(dup,1024*M);await link(dup,copy);await choose(page,'duplicates',[dup,copy]);await page.click('#fi-run');await page.locator('#fi-results',{hasText:'1 duplicate group'}).waitFor({timeout:120000});const report=await clickDownload(page,page.getByRole('button',{name:'Download report'}));assert.equal(JSON.parse(await readFile(report.path,'utf8'))[0].length,2);await report.dl.delete();await rm(dup);await rm(copy);console.log('2 GiB duplicate scan: actual 1 GiB file pair, verified report');
      await dataProfile(page);
      await copyHistoryAcrossTools(page);
      await treeProject(page);
      assert.deepEqual(uploads,[]);assert.deepEqual(errors,[]);
    }finally{await ctx.close();await browser.close();}
  }
}finally{srv.close();await rm(temp,{recursive:true,force:true});}
async function runDummy(page,mb){await page.click('#fi-run');const d=await clickDownload(page,page.getByRole('button',{name:'Save dummy file…'}));assert.equal((await stat(d.path)).size,mb*M);const h=createHash('sha256'),zero=Buffer.alloc(M);for(let i=0;i<mb;i++)h.update(zero);assert.equal(await sha(d.path),h.digest('hex'));await clean(page);await d.dl.delete();console.log(mb+' MiB dummy: actual download, SHA-256 matched');}
