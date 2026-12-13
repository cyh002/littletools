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
const runnerConnect = csp('/runner.js').split(';').find(x=>x.trim().startsWith('connect-src ')).trim().split(/\s+/).slice(1);
assert.deepEqual(runnerConnect,['https://cdn.jsdelivr.net/pyodide/v0.27.7/full/','https://pypi.org','https://files.pythonhosted.org','https://mock.chriscyanya.com/m/','https://hooks.chriscyanya.com/w/','https://mcp.chriscyanya.com/s/']);
const server = createServer(async (req,res)=>{
  try {
    const path = new URL(req.url,'http://localhost').pathname;
    if (!['/embed/','/embed/app.js','/embed/workspace.js','/embed/console.js','/embed/style.css','/runner.js','/embed/vendor/editor.js','/embed/vendor/ruff/ruff_fmt_web.js','/embed/vendor/ruff/ruff_fmt_bg.js','/embed/vendor/ruff/ruff_fmt_bg.wasm'].includes(path)) {res.writeHead(404);res.end();return;}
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
  // CodeMirror draws its own caret; check it as well as the native input caret.
  const checkCaret = async editor => {
    await editor.focus();
    const drawn=editor.locator('..').locator('.cm-cursor').first();
    await drawn.waitFor({state:'attached'});
    for (const [colorScheme, expected] of [['dark','rgb(255, 255, 255)'],['light','rgb(17, 24, 39)']]) {
      await page.emulateMedia({colorScheme});
      await page.waitForFunction(({expected})=>{
        const focused=document.querySelector('.cm-editor.cm-focused');
        const cursor=focused?.querySelector('.cm-cursor');
        return cursor && getComputedStyle(cursor).borderLeftColor===expected &&
          getComputedStyle(cursor).borderLeftWidth==='2px' &&
          getComputedStyle(focused.querySelector('.cm-content')).caretColor===expected;
      },{expected});
    }
  };
  await checkCaret(code);
  await code.press('Control+Enter'); await wait('Finished'); assert.match(await output.textContent(),/Sum: 60/);
  assert.ok(await page.locator('.cm-lineNumbers').count());
  await code.fill('if True:'); await code.press('End'); await code.press('Enter'); await code.press('Tab');
  assert.match(await code.innerText(),/if True:/);
  await code.fill('x=1'); await page.locator('#format').click(); await page.waitForFunction(()=>document.querySelector('#status').textContent==='Formatted');assert.match(await code.innerText(),/x = 1/);
  console.log('sample OK');

  // Structured output is presentation-only, with mixed logs and literal markup.
  const fixture='start\n{"large":9007199254740993,"items":[{"name":"<img src=x onerror=alert(1)>"}]}\nResponse: <root id="7"><item>hello &amp; goodbye</item></root>\nend\n';
  await code.fill('print('+JSON.stringify(fixture)+', end="")');await run.click();await wait('Finished');
  assert.equal(await output.locator('.console-structured').count(),2);
  assert.match(await output.textContent(),/9007199254740993/);
  assert.equal(await output.locator('img').count(),0);
  const fold=output.locator('details').first();await fold.locator(':scope > summary').click();assert.equal(await fold.evaluate(e=>e.open),false);
  await output.getByRole('button',{name:'Raw output'}).click();assert.equal(await output.locator('.console-raw').textContent(),fixture);
  await output.getByRole('button',{name:'Formatted output'}).click();assert.equal(await fold.evaluate(e=>e.open),false);
  await code.fill('print("{invalid json}")\nprint("<broken>")');await run.click();await wait('Finished');assert.equal(await output.locator('.console-structured').count(),0);
  assert.match(await output.textContent(),/\{invalid json\}/);
  await page.setViewportSize({width:390,height:844});
  await code.fill('print(\'{"nested":{"long":"'+ 'x'.repeat(100)+'"}}\')');await run.click();await wait('Finished');
  assert.equal(await output.locator('.console-structured').count(),1);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
  await page.setViewportSize({width:1280,height:900});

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
  // Tabs, local persistence, notebook kernel and notebook round-trip.
  await page.locator('#new-notebook').click();
  const cells=page.locator('#cells .cm-content');
  await cells.first().fill('x = 41\nprint(\'{"value":[41]}\')');
  await cells.first().press('Control+Enter');
  await page.waitForFunction(()=>document.querySelector('#kernel-status').textContent.startsWith('Finished'),null,{timeout:145000});
  assert.equal(await page.locator('.cell-output').first().locator('.console-structured').count(),1);
  await page.locator('.cell-output').first().getByRole('button',{name:'Raw output'}).click();
  assert.equal(await page.locator('.cell-output').first().locator('.console-raw').textContent(),'{"value":[41]}\n');
  await page.locator('#add-code').click();
  await checkCaret(page.locator('#cells .cm-content').last());
  await cells.nth(1).fill('print(x + 1)');
  await cells.nth(1).press('Shift+Enter');
  await page.waitForFunction(()=>document.querySelectorAll('.cell-output')[1]?.textContent.includes('42'),null,{timeout:145000});
  assert.ok(await page.locator('#cells .cm-lineNumbers').count()===2);
  await page.locator('#add-markdown').click();
  await page.getByLabel('Markdown source').fill('# Notes');
  await page.locator('.notebook-cell').last().getByRole('button',{name:'Preview'}).click();
  assert.equal(await page.locator('.cell-markdown h1').textContent(),'Notes');
  const nb=page.waitForEvent('download');await page.locator('#save-notebook').click();
  const notebook=JSON.parse(await readFile(await (await nb).path(),'utf8'));
  assert.equal(notebook.nbformat,4);assert.equal(notebook.cells[1].source,'print(x + 1)');
  assert.match(notebook.cells[1].outputs[0].text,/42/);
  assert.equal(notebook.cells[0].outputs[0].text,'{"value":[41]}\n');
  await page.locator('#tabs [role=tab]').first().click();assert.match(await code.innerText(),/recovered/);
  await page.locator('#history').click();assert.ok(await page.locator('.version-row').count()>0);
  await page.locator('#tabs [role=tab]').nth(1).click();
  await page.waitForFunction(()=>document.querySelector('#save-status').textContent==='Saved locally');
  await page.reload();await page.waitForSelector('#cells .cm-content');assert.match(await page.locator('#cells .cm-content').nth(1).innerText(),/print\(x \+ 1\)/);
  assert.match(await page.locator('.cell-output').nth(1).textContent(),/42/);
  await page.locator('#restart-kernel').click();
  await page.locator('#cells .cm-content').nth(1).press('Control+Enter');
  await page.waitForFunction(()=>document.querySelector('#kernel-status').textContent.startsWith('Python error'),null,{timeout:145000});
  assert.match(await page.locator('.cell-output').nth(1).textContent(),/NameError/);
  await page.locator('#run-all').click();
  await page.waitForFunction(()=>document.querySelector('#kernel-status').textContent.startsWith('Finished')&&document.querySelectorAll('.cell-output')[1]?.textContent.includes('42')&&!document.querySelector('#run-all').disabled,null,{timeout:145000});
  await page.locator('#add-code').click();
  await page.locator('#cells .cm-content').nth(2).fill('import matplotlib.pyplot as plt\nplt.plot([1, 3, 2])');
  await page.locator('#cells .cm-content').nth(2).press('Control+Enter');
  await page.waitForSelector('.cell-files img',{timeout:145000});
  await page.waitForFunction(()=>!document.querySelector('#run-all').disabled);
  const plotNotebook=page.waitForEvent('download');await page.locator('#save-notebook').click();
  const withPlot=JSON.parse(await readFile(await (await plotNotebook).path(),'utf8'));
  assert.ok(withPlot.cells.at(-1).outputs.some(o=>o.data?.['image/png']));
  await page.locator('#tabs [role=tab]').first().click();
  await page.locator('#checkpoint').click();await page.getByLabel('Checkpoint name').fill('Known working');await page.locator('#decision-ok').click();
  await page.locator('#decision').waitFor({state:'hidden'});
  await code.fill('print("changed")');await page.locator('#history').click();
  const version=page.locator('.version-row').filter({hasText:'Known working'});
  await version.getByRole('button',{name:'Compare'}).click();assert.match(await page.locator('#diff').textContent(),/changed/);
  await version.getByRole('button',{name:'Restore'}).click();await page.locator('#decision-ok').click();
  assert.match(await code.innerText(),/recovered/);
  await page.locator('#new-script').click();
  await code.fill('import time\ntime.sleep(2)\nprint("first independent run")');await run.click();
  await page.locator('#new-script').click();await code.fill('print("second independent run")');await run.click();await wait('Finished');assert.match(await output.textContent(),/second independent run/);
  await page.locator('#tabs [role=tab]').nth(2).click();await wait('Finished');assert.match(await output.textContent(),/first independent run/);
  await page.locator('#new-notebook').click();assert.equal(await page.locator('#tabs [role=tab]').count(),5);assert.equal(await page.locator('#new-script').isDisabled(),true);
  await page.locator('#tabs [role=tab]').nth(1).click();await page.waitForFunction(()=>document.querySelector('#save-status').textContent==='Saved locally');
  await page.reload();await page.waitForSelector('.cell-files img');assert.equal(await page.locator('#tabs [role=tab]').count(),5);
  // Rename inactive and active tabs in place; no second filename field.
  assert.equal(await page.locator('#doc-name').count(),0);
  await page.locator('#tabs [role=tab]').first().dblclick();
  await page.getByRole('textbox',{name:'Rename script.py'}).fill('analysis');
  await page.getByRole('textbox',{name:'Rename script.py'}).press('Enter');
  assert.equal(await page.locator('#tabs [role=tab]').first().textContent(),'analysis.py');
  await page.locator('#tabs [role=tab]').nth(1).dblclick();
  await page.locator('.tab-name-input').fill('cancelled');await page.locator('.tab-name-input').press('Escape');
  assert.equal(await page.locator('#tabs [role=tab]').nth(1).textContent(),'notebook-2.ipynb');
  await page.locator('#tabs [role=tab]').nth(1).press('F2');
  await page.locator('.tab-name-input').fill('research');await page.locator('.tab-name-input').press('Enter');
  assert.equal(await page.locator('#tabs [role=tab]').nth(1).textContent(),'research.ipynb');
  await page.waitForFunction(()=>document.querySelector('#save-status').textContent==='Saved locally');
  await page.reload();await page.waitForSelector('#tabs [role=tab]');
  assert.equal(await page.locator('#tabs [role=tab]').first().textContent(),'analysis.py');
  assert.equal(await page.locator('#tabs [role=tab]').nth(1).textContent(),'research.ipynb');
  console.log('Inline tab rename passed');
  console.log('Notebook persistence, kernel, plot, export, history and independent executions passed');
  console.log('Python browser tests passed: '+browserType.name());
} finally {await browser.close();await new Promise(r=>server.close(r));}
