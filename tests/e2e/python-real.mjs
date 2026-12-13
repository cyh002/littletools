import {execFileSync} from 'node:child_process';
import { chromium, firefox } from 'playwright';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, resolve } from 'node:path';
import assert from 'node:assert/strict';
execFileSync(process.execPath,['scripts/build-python.mjs'],{stdio:'inherit'});
const root = resolve('workers/python/assets');
const headers = await readFile(resolve(root,'_headers'),'utf8');
const csp = path => headers.split('\n').find((line,i,all)=>line.includes('Content-Security-Policy:')&&all[i-1]===path).trim().split(': ').slice(1).join(': ');
const server = createServer(async (req,res)=>{
  try {
    const path = new URL(req.url,'http://localhost').pathname;
    if (!['/embed/','/embed/app.js','/embed/style.css','/runner.js','/embed/vendor/editor.js','/embed/vendor/ruff/ruff_fmt_web.js','/embed/vendor/ruff/ruff_fmt_bg.js','/embed/vendor/ruff/ruff_fmt_bg.wasm'].includes(path)) {res.writeHead(404);res.end();return;}
    const file=resolve(root,'.'+(path.endsWith('/')?path+'index.html':path));
    const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.wasm':'application/wasm'}[extname(file)];
    const policy=path==='/runner.js'?csp('/runner.js'):csp('/embed/*');
    res.writeHead(200,{'Content-Type':mime,'Content-Security-Policy':policy,'X-Content-Type-Options':'nosniff'});
    res.end(await readFile(file));
  } catch(e) {res.writeHead(500);res.end(String(e));}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const base='http://127.0.0.1:'+server.address().port;
const browserType=process.env.PYTHON_BROWSER==='firefox'?firefox:chromium;
const browser=await browserType.launch({headless:true, ...(process.env.PYTHON_BROWSER_EXECUTABLE?{executablePath:process.env.PYTHON_BROWSER_EXECUTABLE}:{})});
try {
  const page=await browser.newPage({acceptDownloads:true,viewport:{width:390,height:844}});
  page.on('console',m=>{if(m.type()==='error'||m.type()==='warning')console.log('browser:',m.text().slice(0,400));});
  page.on('pageerror',e=>console.log('pageerror:',e.message));
  await page.goto(base+'/embed/');
  const code=page.locator('#code .cm-content'), run=page.locator('#run'), status=page.locator('#status'), output=page.locator('#output');
  const wait = async expected => {await page.waitForFunction(x=>document.querySelector('#status').textContent.startsWith(x),expected,{timeout:145000});};
  await code.press('Control+Enter'); await wait('Finished'); assert.match(await output.textContent(),/Sum: 60/);
  assert.ok(await page.locator('.cm-lineNumbers').count());
  await code.fill('if True:'); await code.press('End'); await code.press('Enter'); await code.press('Tab');
  assert.match(await code.innerText(),/if True:/);
  await code.fill('x=1'); await page.locator('#format').click(); await page.waitForFunction(()=>document.querySelector('#status').textContent==='Formatted');assert.match(await code.innerText(),/x = 1/);
  console.log('sample OK');
  await code.fill('import pandas as pd\nprint(pd.Series([1,2,3]).sum())'); await run.click(); await wait('Finished');assert.match(await output.textContent(),/6/);
  console.log('pandas OK');
  await page.locator('summary').click();await page.locator('#packages').fill('humanize==4.12.3');
  await code.fill('import humanize\nprint(humanize.intcomma(1234567))');await run.click();await wait('Finished');assert.match(await output.textContent(),/1,234,567/);
  console.log('PyPI OK');
  await page.locator('#packages').fill('');
  const bytes=Buffer.alloc(5*1024*1024,97);
  await page.locator('#files').setInputFiles({name:'input.bin',mimeType:'application/octet-stream',buffer:bytes});
  await code.fill('from pathlib import Path\nPath("result.bin").write_bytes(Path("input.bin").read_bytes())');
  await run.click();await wait('Finished'); const download=page.waitForEvent('download');await page.getByRole('button',{name:'Download result.bin'}).click();const file=await download;assert.deepEqual(await readFile(await file.path()),bytes);
  console.log('5 MiB download verified');
  await page.locator('#clear-files').click();
  await code.fill('from js import fetch\ntry:\n    await fetch("https://example.com/")\n    print("NETWORK ALLOWED")\nexcept Exception:\n    print("NETWORK BLOCKED")');
  await run.click();await wait('Finished');assert.match(await output.textContent(),/NETWORK BLOCKED/);
  console.log('worker network restriction verified');
  await code.fill('raise ValueError("test error")');await run.click();await wait('Python error');assert.match(await output.textContent(),/test error/);
  await code.fill('while True: pass');await run.click();await wait('Running');await page.locator('#stop').click();await wait('Stopped');
  await code.fill('print("recovered")');await run.click();await wait('Finished');assert.match(await output.textContent(),/recovered/);
  await page.setViewportSize({width:1280,height:900});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await page.setViewportSize({width:390,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  console.log('Python browser tests passed: '+browserType.name());
} finally {await browser.close();await new Promise(r=>server.close(r));}
