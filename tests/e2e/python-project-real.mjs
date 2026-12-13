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
 const btn=id=>page.locator('#'+id);
 const tabs=page.locator('#tabs [role=tab]');
 const code=page.locator('#code .cm-content'),text=page.getByRole('textbox',{name:'File contents'});
 const select=async name=>{await page.getByRole('tab',{name,exact:true}).click();};
 const rename=async name=>{await page.locator('#tabs [aria-selected=true]').press('F2');await page.locator('.tab-name-input').fill(name);await page.locator('.tab-name-input').press('Enter');assert.equal(await page.locator('#tabs [aria-selected=true]').textContent(),name);};
 const saved=()=>page.waitForFunction(()=>document.querySelector('#save-status').textContent==='Saved locally');
 const run=async()=>{await btn('run').click();await page.waitForFunction(()=>!document.querySelector('#run').disabled&&document.querySelector('#status').textContent.startsWith('Finished'),null,{timeout:145000});return btn('output').textContent();};
 const getDownload=async id=>{const event=page.waitForEvent('download');await btn(id).click();const d=await event;return {name:d.suggestedFilename(),text:await readFile(await d.path(),'utf8')};};
 // Migrate an old workspace through the same IndexedDB path used in production.
 await page.waitForFunction(()=>document.querySelector('#save-status').textContent==='Saved locally');
 await page.evaluate(async()=>{
  const db=await new Promise((resolve,reject)=>{const req=indexedDB.open('littletools-python-workspace',1);req.onsuccess=()=>resolve(req.result);req.onerror=reject;});
  const doc=(id,name,code)=>({id,kind:'script',name,code,cells:[],packages:'',files:[],versions:[],output:'',status:'Ready',error:false});
  await new Promise((resolve,reject)=>{const tx=db.transaction('workspace','readwrite');tx.objectStore('workspace').put({docs:[doc('old1','main.py','print("old")'),doc('old2','main.py','value=7')],active:'old1'},'current');tx.oncomplete=resolve;tx.onerror=reject;});db.close();
 });
 await page.reload();await page.waitForSelector('#tabs [role=tab]');
 assert.deepEqual(await tabs.allTextContents(),['main.py','main-2.py']);
 await select('main-2.py');await rename('scripts/client.py');await code.fill('def value(): return 41');
 await btn('new-file').click();await rename('.env');await text.fill('VALUE=1');
 await btn('new-file').click();await rename('settings/config.yml');await text.fill('answer: 42');
 await btn('import-doc').setInputFiles({name:'config.json',mimeType:'application/json',buffer:Buffer.from('{"label":"demo"}')});
 await page.waitForFunction(()=>document.querySelector('#tabs [aria-selected=true]').textContent==='config.json');
 assert.equal(await text.inputValue(),'{"label":"demo"}');
 const configExport=await getDownload('save-text');assert.equal(configExport.name,'config.json');assert.equal(configExport.text,'{"label":"demo"}');
 await select('main.py');
 await code.fill('from scripts.client import value\nfrom pathlib import Path\nimport json\nprint(value())\nprint(Path(".env").read_text())\nprint(Path("settings/config.yml").read_text())\nprint(json.load(open("config.json"))["label"])\nprint(__file__)\nPath(".env").write_text("RUNTIME ONLY")\nPath("scripts/client.py").write_text("def value(): return -999")\nPath("result.txt").write_text("result")');
 let result=await run();assert.match(result,/41/);assert.match(result,/VALUE=1/);assert.match(result,/answer: 42/);assert.match(result,/demo/);assert.match(result,/\/work\/main.py/);
 const downloadEvent=page.waitForEvent('download');await page.getByRole('button',{name:'Download result.txt'}).click();assert.equal(await readFile(await (await downloadEvent).path(),'utf8'),'result');
 await select('.env');assert.equal(await text.inputValue(),'VALUE=1');await select('scripts/client.py');assert.match(await code.innerText(),/41/);
 await code.fill('def value(): return 99');await select('main.py');
 result=await run();assert.match(result,/99/);assert.match(result,/VALUE=1/);
 // Active script nested, root cwd, sibling import, manual package declaration.
 await btn('new-script').click();await rename('scripts/entry.py');
 await code.fill('from client import value\nfrom pathlib import Path\nfrom dotenv import load_dotenv\nimport os\nload_dotenv(".env")\nprint(value(), os.getenv("VALUE"), Path.cwd(), __file__)');
 await page.getByText('Packages and examples',{exact:true}).click();await btn('packages').fill('python-dotenv');
 result=await run();assert.match(result,/99 1 \/work \/work\/scripts\/entry.py/);
 // Duplicate and traversal are rejected without losing the tab.
 await page.locator('#tabs [aria-selected=true]').press('F2');await page.locator('.tab-name-input').fill('../escape.py');await page.locator('.tab-name-input').press('Enter');assert.equal(await page.locator('.tab-name-input').count(),1);await page.locator('.tab-name-input').fill('main.py');await page.locator('.tab-name-input').press('Enter');assert.equal(await page.locator('.tab-name-input').count(),1);await page.locator('.tab-name-input').press('Escape');
 await select('main.py');await btn('files').setInputFiles({name:'config.json',mimeType:'application/json',buffer:Buffer.from('{}')});await btn('run').click();assert.match(await btn('status').textContent(),/Attachment conflicts/);await btn('clear-files').click();
 // Notebooks stay independent and keep persistent state.
 await btn('new-notebook').click();await rename('lesson.ipynb');
 const cells=page.locator('#cells .cm-content');await cells.first().fill('from pathlib import Path\nprint(Path(".env").exists(), Path("scripts/client.py").exists())\nx = 7');
 await cells.first().press('Control+Enter');await page.waitForFunction(()=>document.querySelector('#kernel-status').textContent.startsWith('Finished'),null,{timeout:145000});
 assert.match(await page.locator('.cell-output').first().textContent(),/False False/);
 await btn('add-code').click();await cells.last().fill('print(x)');await cells.last().press('Control+Enter');await page.waitForFunction(()=>document.querySelectorAll('.cell-output')[1]?.textContent.includes('7'),null,{timeout:145000});
 // Fill all twelve slots and confirm responsive geometry and disabled create buttons.
 for(let i=await tabs.count();i<12;i++){await btn('new-file').click();await rename('data/file-'+i+'.txt');await text.fill('data '+i);}
 assert.equal(await tabs.count(),12);for(const id of ['new-script','new-notebook','new-file'])assert.equal(await btn(id).isDisabled(),true);
 await page.setViewportSize({width:1280,height:900});const rows=await tabs.evaluateAll(els=>els.map(e=>Math.round(e.getBoundingClientRect().top)));assert.equal(new Set(rows).size,2);assert.equal(rows.filter(y=>y===rows[0]).length,6);
 await page.screenshot({path:'/tmp/littletools-project-'+browserType.name()+'-desktop.png'});
 await page.setViewportSize({width:390,height:844});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await page.screenshot({path:'/tmp/littletools-project-'+browserType.name()+'-mobile.png'});
 await saved();await page.reload();await page.waitForSelector('#tabs [role=tab]');assert.equal(await tabs.count(),12);await select('.env');assert.equal(await text.inputValue(),'VALUE=1');
 const backup=await getDownload('backup');const raw=JSON.parse(backup.text);assert.equal(raw.version,2);assert.equal(raw.docs.length,12);assert.equal(raw.docs.find(d=>d.name==='scripts/client.py').code,'def value(): return 99');
 await btn('import-doc').setInputFiles({name:backup.name,mimeType:'application/json',buffer:Buffer.from(backup.text)});await btn('decision-ok').click();await page.waitForFunction(()=>document.querySelectorAll('#tabs [role=tab]').length===12);await select('main.py');assert.match(await code.innerText(),/scripts.client/);
 assert.deepEqual(errors,[]);
 console.log('PASS '+browserType.name()+': legacy migration, nested imports, dotenv, config reads, disposable writes, attachment collision, notebook isolation, 12 slots, responsive rows and backup roundtrip');
}finally{await browser?.close();await new Promise(r=>server.close(r));}
