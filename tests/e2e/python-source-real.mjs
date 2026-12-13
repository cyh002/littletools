import {execFileSync} from 'node:child_process';
import {chromium,firefox} from 'playwright';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import assert from 'node:assert/strict';
import {parsePercent,exportPercent} from '../../workers/python/assets/embed/workspace.js';

execFileSync(process.execPath,['scripts/build-python.mjs'],{stdio:'inherit'});
const root=resolve('workers/python/assets'), headers=await readFile(resolve(root,'_headers'),'utf8');
const csp=path=>headers.split('\n').find((l,i,a)=>l.includes('Content-Security-Policy:')&&a[i-1]===path).trim().slice('Content-Security-Policy: '.length);
const allowed=['/embed/','/embed/app.js','/embed/workspace.js','/embed/console.js','/embed/style.css','/runner.js','/embed/vendor/editor.js'];
const server=createServer(async(req,res)=>{
 try{
  const path=new URL(req.url,'http://localhost').pathname;
  if(!allowed.includes(path)){res.writeHead(404);res.end();return;}
  const file=resolve(root,'.'+(path.endsWith('/')?path+'index.html':path));
  res.writeHead(200,{'Content-Type':{'.html':'text/html','.js':'text/javascript','.css':'text/css'}[extname(file)],'Content-Security-Policy':path==='/runner.js'?csp('/runner.js'):csp('/embed/*'),'X-Content-Type-Options':'nosniff'});res.end(await readFile(file));
 }catch(e){res.writeHead(500);res.end(String(e));}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const browserType=process.env.PYTHON_BROWSER==='firefox'?firefox:chromium;
let browser;
try{
 browser=await browserType.launch({headless:true,...(process.env.PYTHON_BROWSER_EXECUTABLE?{executablePath:process.env.PYTHON_BROWSER_EXECUTABLE}:{})});
 const ctx=await browser.newContext({acceptDownloads:true,viewport:{width:1280,height:900}});
 if(browserType===chromium)await ctx.grantPermissions(['clipboard-read','clipboard-write']);
 const page=await ctx.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto('http://127.0.0.1:'+server.address().port+'/embed/');
 // The script editor grows/shrinks naturally and its Run button stays pinned.
 const scriptCode=page.locator('#code .cm-content');
 const shortHeight=await page.locator('#editor-shell').evaluate(el=>el.clientHeight);
 const largeScript=Array.from({length:85},(_,i)=>'# line '+i).join('\n')+'\nprint("script-tail")';
 await scriptCode.fill(largeScript);
 await page.waitForFunction(()=>{const el=document.querySelector('#code .cm-scroller');return el.clientHeight>1400&&el.scrollHeight-el.clientHeight<=2;});
 assert.ok(await page.locator('#editor-shell').evaluate(el=>el.clientHeight)>shortHeight);
 await page.locator('#workspace-scroll').evaluate(el=>el.scrollTop=el.scrollHeight);
 assert.ok(await page.locator('#workspace-scroll').evaluate(el=>el.scrollTop>500));
 const runBounds=await page.locator('#run').boundingBox();assert.ok(runBounds&&runBounds.y>=0&&runBounds.y+runBounds.height<900);
 await page.locator('#run').click();
 await page.waitForFunction(()=>document.querySelector('#status').textContent.startsWith('Finished'),null,{timeout:145000});
 assert.match(await page.locator('#output').textContent(),/script-tail/);
 await scriptCode.fill('print("short")');
 await page.waitForFunction(()=>document.querySelector('#editor-shell').clientHeight<250);
 await page.locator('#new-notebook').click();
 const cells=page.locator('#cells .cm-content'),source=page.locator('#source-editor .cm-content');
 const btn=id=>page.locator('#'+id);
 const getDownload=async id=>{const event=page.waitForEvent('download');await btn(id).click();const d=await event;return {name:d.suggestedFilename(),text:await readFile(await d.path(),'utf8')};};
 const waitSave=()=>page.waitForFunction(()=>document.querySelector('#save-status').textContent==='Saved locally');
 const waitFinished=()=>page.waitForFunction(()=>document.querySelector('#kernel-status').textContent.startsWith('Finished')&&!document.querySelector('#run-all').disabled,null,{timeout:145000});
 await cells.first().fill('x = 41\nprint(x)');
 await btn('add-markdown').click();await page.getByLabel('Markdown source').fill('# Notes\n\n中文');await page.locator('.notebook-cell').last().getByRole('button',{name:'Preview'}).click();
 await btn('view-source').click();
 const expected=[{type:'code',code:'x = 41\nprint(x)'},{type:'markdown',code:'# Notes\n\n中文'}];
 const initial=await getDownload('source-save');assert.equal(initial.name,'notebook-2.py');assert.equal(initial.text,exportPercent(expected));
 if(browserType===chromium){await btn('source-copy').click();assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),initial.text);await btn('source-prompt').click();assert.match(await page.evaluate(()=>navigator.clipboard.readText()),/# %% \[markdown\]/);}
 await page.setViewportSize({width:390,height:844});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 const fence=String.fromCharCode(96).repeat(3);
 const pasted=fence+'python\n# %%\nx = 41\nprint(x)\n# %% [markdown]\n# # New notes\n# %%\nprint(x + 1)\n'+fence;
 await source.fill(pasted);await btn('view-notebook').click();assert.equal(await cells.count(),1);assert.equal(await btn('source-draft-indicator').isVisible(),true);
 await btn('view-source').click();assert.equal((await getDownload('source-save')).text,pasted);
 await waitSave();await page.reload();await btn('view-source').click();assert.equal((await getDownload('source-save')).text,pasted);
 await source.fill('# %% [markdown]\nnot a comment');await btn('source-apply').click();assert.match(await btn('source-status').textContent(),/Markdown cell lines/);
 await btn('view-notebook').click();assert.equal(await cells.count(),1);await btn('view-source').click();
 await btn('source-open').setInputFiles({name:'lesson.py',mimeType:'text/x-python',buffer:Buffer.from(pasted)});await btn('decision-ok').click();
 await page.waitForFunction(()=>document.querySelector('#source-status').textContent.includes('3 cells'));
 await btn('source-apply').click();assert.equal(await cells.count(),2);assert.equal(await page.locator('.cell-markdown h1').textContent(),'New notes');
 await btn('run-all').click();await waitFinished();assert.match(await page.locator('.cell-output').nth(1).textContent(),/42/);
 await btn('view-source').click();const synced=await getDownload('source-save');assert.deepEqual(parsePercent(synced.text),parsePercent(pasted));
 await source.fill('# %%\nx = 41\nprint(x)\n# %% [markdown]\n# # New notes\n# %%\nprint(x + 2)');
 await btn('source-apply').click();assert.match(await btn('kernel-status').textContent(),/kernel restarted/);
 assert.match(await page.locator('.cell-output').first().textContent(),/41/);assert.equal(await page.locator('.cell-output').nth(1).textContent(),'');
 await btn('run-all').click();await waitFinished();assert.match(await page.locator('.cell-output').nth(1).textContent(),/43/);
 const nb=JSON.parse((await getDownload('save-notebook')).text);assert.equal(nb.nbformat,4);assert.deepEqual(nb.cells.map(c=>({type:c.cell_type,code:c.source})),[{type:'code',code:'x = 41\nprint(x)'},{type:'markdown',code:'# New notes'},{type:'code',code:'print(x + 2)'}]);
 await btn('history').click();assert.ok(await page.locator('.version-row').count()>0);await btn('close-history').click();
 await btn('view-source').click();await source.fill('draft to discard');await btn('source-discard').click();assert.deepEqual(parsePercent((await getDownload('source-save')).text),nb.cells.map(c=>({type:c.cell_type,code:c.source})));
 // Notebook cells should fit source and output without manually resizing.
 await btn('view-notebook').click();
 const longCode='print("line-start")\n'+Array.from({length:38},(_,i)=>'# comment '+i).join('\n')+'\nfor i in range(45): print("row", i)\nprint("line-end")';
 await cells.first().fill(longCode);
 await page.waitForFunction(()=>{const el=document.querySelector('.cell-editor .cm-scroller');return el.clientHeight>600&&el.scrollHeight-el.clientHeight<=2;});
 await cells.first().press('Control+Enter');await waitFinished();
 const firstCell=page.locator('.notebook-cell').first();
 const firstOutput=firstCell.locator('.cell-output');
 assert.match(await firstOutput.textContent(),/line-end/);
 await page.waitForFunction(()=>{const el=document.querySelector('.cell-output');return el.clientHeight>700&&el.scrollHeight-el.clientHeight<=2;});
 const fullHeight=await firstCell.evaluate(el=>el.getBoundingClientRect().height);
 // Scroll the document pane while keeping tabs, history, import, backup and Notebook/Source visible.
 for(const size of [{width:1280,height:780},{width:390,height:650}]){
  await page.setViewportSize(size);
  const header=page.locator('#workspace-header');
  const before=await header.boundingBox();
  await page.locator('#workspace-scroll').evaluate(el=>el.scrollTop=el.scrollHeight);
  assert.ok(await page.locator('#workspace-scroll').evaluate(el=>el.scrollTop>500));
  const after=await header.boundingBox();assert.equal(after.y,before.y);
  for(const id of ['tabs','checkpoint','history','import-doc','backup','view-source','run-all','collapse-all']){
   const r=await btn(id).boundingBox();assert.ok(r&&r.y>=0&&r.y+r.height<=size.height,id+' must remain on screen');
  }
  await btn('history').click();assert.ok(await page.locator('#history-panel').isVisible());
  assert.equal(await page.locator('#workspace-scroll').evaluate(el=>el.scrollTop),0);
  await btn('close-history').click();
  await page.locator('#workspace-scroll').evaluate(el=>el.scrollTop=el.scrollHeight);
  await page.locator('#tabs [role=tab]').first().click();assert.ok(await btn('script-panel').isVisible());
  await page.locator('#tabs [role=tab]').nth(1).click();assert.ok(await btn('notebook-panel').isVisible());
  await btn('view-source').click();assert.ok(await btn('notebook-source-panel').isVisible());
  await btn('view-notebook').click();
 }
 await page.setViewportSize({width:390,height:844});

 await firstCell.locator('.cell-title').dblclick();
 assert.equal(await firstCell.locator('.cell-editor').isVisible(),false);
 assert.equal(await firstOutput.isVisible(),false);
 await firstCell.locator('.cell-title').dblclick();
 assert.equal(await firstCell.locator('.cell-editor').isVisible(),true);
 assert.equal(await firstOutput.isVisible(),true);
 await firstCell.getByRole('button',{name:'Hide cell'}).click();
 assert.equal(await firstCell.locator('.cell-editor').isVisible(),false);
 assert.equal(await firstOutput.isVisible(),false);
 await firstCell.getByRole('button',{name:'Show cell'}).click();
 assert.equal(await firstCell.locator('.cell-editor').isVisible(),true);
 assert.match(await firstOutput.textContent(),/line-end/);
 assert.equal(await firstOutput.isVisible(),true);
 await btn('collapse-all').click();
 assert.equal(await page.locator('.cell-source-region:visible').count(),0);
 assert.equal(await page.locator('.cell-result-region:visible').count(),0);
 assert.ok(await firstCell.evaluate(el=>el.getBoundingClientRect().height)<fullHeight/4);
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 await waitSave();await page.reload();
 await page.waitForSelector('#cells .notebook-cell');assert.equal(await page.locator('.cell-source-region:visible').count(),0);
 // Drag collapsed cells to a new position; retain the DOM nodes and source.
 const before=await page.locator('.notebook-cell').evaluateAll(nodes=>nodes.map(n=>n.dataset.cellId));
 const sourceGrip=page.locator('.notebook-cell').last().getByRole('button',{name:'Move cell'});
 const target=page.locator('.notebook-cell').first();
 await sourceGrip.dragTo(target,{targetPosition:{x:120,y:3}});
 assert.deepEqual(await page.locator('.notebook-cell').evaluateAll(nodes=>nodes.map(n=>n.dataset.cellId)),[before[2],before[0],before[1]]);
 await page.locator('.notebook-cell').first().getByRole('button',{name:'Move cell'}).press('End');
 assert.deepEqual(await page.locator('.notebook-cell').evaluateAll(nodes=>nodes.map(n=>n.dataset.cellId)),before);
 await page.locator('.notebook-cell').first().getByRole('button',{name:'Move cell'}).press('ArrowDown');
 assert.deepEqual(await page.locator('.notebook-cell').evaluateAll(nodes=>nodes.map(n=>n.dataset.cellId)),[before[1],before[0],before[2]]);
 await page.locator('.notebook-cell').nth(1).getByRole('button',{name:'Move cell'}).press('Home');
 assert.deepEqual(await page.locator('.notebook-cell').evaluateAll(nodes=>nodes.map(n=>n.dataset.cellId)),before);
 // Insert code and Markdown at exact boundaries, without moving either from the bottom.
 const insert=page.getByRole('group',{name:'Insert cell at position 2',exact:true});
 await insert.getByRole('button',{name:'+ Code',exact:true}).click();
 assert.equal(await page.locator('.notebook-cell').count(),4);
 assert.equal(await page.locator('.notebook-cell').nth(1).locator('.cell-editor').isVisible(),true);
 await page.locator('.notebook-cell').nth(1).locator('.cm-content').fill('print("inserted")');
 await page.getByRole('group',{name:'Insert cell at position 3',exact:true}).getByRole('button',{name:'+ Markdown',exact:true}).click();
 await page.locator('.notebook-cell').nth(2).getByLabel('Markdown source').fill('# Inserted notes');
 assert.equal(await page.locator('.notebook-cell').count(),5);
 const insertedNb=JSON.parse((await getDownload('save-notebook')).text);
 assert.equal(insertedNb.cells[1].source,'print("inserted")');
 assert.equal(insertedNb.cells[2].source,'# Inserted notes');
 await page.locator('.notebook-cell').nth(2).getByRole('button',{name:'×',exact:true}).click();
 await page.locator('.notebook-cell').nth(1).getByRole('button',{name:'×',exact:true}).click();
 await btn('expand-all').click();
 assert.equal(await page.locator('.cell-source-region:visible').count(),3);
 assert.match(await firstOutput.textContent(),/line-end/);
 assert.equal(await firstOutput.isVisible(),true);
 await page.setViewportSize({width:1280,height:900});
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 await page.screenshot({path:'/tmp/littletools-cell-fit-'+browserType.name()+'-desktop.png'});
 await page.setViewportSize({width:390,height:844});
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 await page.screenshot({path:'/tmp/littletools-cell-fit-'+browserType.name()+'-mobile.png'});
 await btn('view-source').click();
 // Exercise actual import/export at the existing 500k source cap; no execution of this fixture.
 const longLine='# '+ 'x'.repeat(97)+'\n',big=Array.from({length:5},()=>({type:'code',code:longLine.repeat(1000)}));
 assert.equal(big.reduce((n,c)=>n+c.code.length,0),500000);
 const large=exportPercent(big);await btn('source-open').setInputFiles({name:'large.py',mimeType:'text/x-python',buffer:Buffer.from(large)});
 await page.waitForFunction(()=>document.querySelector('#source-status').textContent.includes('5 cells'));
 assert.equal((await getDownload('source-save')).text,large);await btn('source-apply').click();assert.equal(await cells.count(),5);
 const largeNb=JSON.parse((await getDownload('save-notebook')).text);assert.deepEqual(largeNb.cells.map(c=>({type:c.cell_type,code:c.source})),big);
 await btn('view-source').click();assert.equal((await getDownload('source-save')).text,large);
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));assert.deepEqual(errors,[]);
 console.log('PASS '+browserType.name()+': source copy/download, paste/import, drafts, invalid input, roundtrip, real execution, kernel restart, output retention, 500k source, auto-fit, visibility, drag and keyboard reordering, insertion, pinned workspace, script auto-fit, reload and phone/desktop widths');
}finally{await browser?.close();await new Promise(r=>server.close(r));}

