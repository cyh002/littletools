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
  // drawSelection hides the native caret and renders a separate visible cursor.
  const checkCaret = async editor => {
    await editor.click();
    const drawn=editor.locator('..').locator('.cm-cursor').first();
    await drawn.waitFor({state:'attached'});
    for (const [colorScheme, expected] of [['dark','rgb(255, 255, 255)'],['light','rgb(17, 24, 39)']]) {
      await page.emulateMedia({colorScheme});
      const actual=await drawn.evaluate(e=>{
        const style=getComputedStyle(e);
        return {color:style.borderLeftColor,width:style.borderLeftWidth};
      });
      assert.deepEqual(actual,{color:expected,width:'2px'},colorScheme+' drawn caret');
    }
  };
  await checkCaret(code);
  // Selection is drawn behind the content: check exact mouse-selected text,
  // readable theme colors and the absence of an active-row fill during selection.
  const checkSelection = async editor => {
    const original=await editor.innerText();
    await editor.fill('machines.items()\n\nexcept Exception as e:\n    print(e)');
    const scroller=editor.locator('..');
    const boxes=scroller.locator('.cm-selectionLayer .cm-selectionBackground');
    const lines=editor.locator('.cm-line');
    const point=async (line,offset)=>lines.nth(line).evaluate((el,offset)=>{
      const walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);
      let node,remaining=offset;
      while((node=walker.nextNode())){
        if(remaining<=node.length){
          const range=document.createRange();range.setStart(node,remaining);range.collapse(true);
          const rect=range.getBoundingClientRect();return {x:rect.left,y:rect.top+rect.height/2};
        }
        remaining-=node.length;
      }
      throw Error('Selection offset out of range');
    },offset);
    const checkDrawn=async (scheme,color)=>{
      await boxes.first().waitFor({state:'visible'});
      assert.equal(await boxes.first().evaluate(e=>getComputedStyle(e).backgroundColor),color,scheme+' selection color');
      const fills=await scroller.locator('.cm-activeLine,.cm-activeLineGutter').evaluateAll(els=>els.map(e=>getComputedStyle(e).backgroundColor));
      assert.ok(fills.every(c=>c==='rgba(0, 0, 0, 0)'),scheme+' active-line fill during selection');
    };
    for(const [scheme,color] of [['dark','rgb(52, 79, 118)'],['light','rgb(201, 222, 248)']]){
      await page.emulateMedia({colorScheme:scheme});
      const word=await point(0,3);
      await page.mouse.dblclick(word.x,word.y);
      await checkDrawn(scheme,color);
      assert.equal(await page.evaluate(()=>getSelection().toString()),'machines');
      const start=await point(0,0),end=await point(0,16);
      await page.mouse.move(start.x,start.y);await page.mouse.down();
      await page.mouse.move(end.x,end.y,{steps:10});await page.mouse.up();
      await checkDrawn(scheme,color);
      assert.equal(await page.evaluate(()=>getSelection().toString()),'machines.items()');
      const first=await point(2,0),last=await point(3,12);
      await page.mouse.move(last.x,last.y);await page.mouse.down();
      await page.mouse.move(first.x,first.y,{steps:10});await page.mouse.up();
      await checkDrawn(scheme,color);
      const blank=await lines.nth(1).boundingBox();
      assert.ok(await boxes.evaluateAll((els,blank)=>els.every(e=>e.getBoundingClientRect().bottom<=blank.y+1||e.getBoundingClientRect().top>=blank.y+blank.height-1),blank),'blank row must not be selected');
      assert.equal(await page.evaluate(()=>getSelection().toString()),'except Exception as e:\n    print(e)');
    }
    await editor.fill(original);
  };
  await checkSelection(code);
  await code.press('Control+Enter'); await wait('Finished'); assert.match(await output.textContent(),/Sum: 60/);
  assert.ok(await page.locator('.cm-lineNumbers').count());
  await code.fill('if True:'); await code.press('End'); await code.press('Enter'); await code.press('Tab');
  assert.match(await code.innerText(),/if True:/);
  await code.fill('x=1'); await page.locator('#format').click(); await page.waitForFunction(()=>document.querySelector('#status').textContent==='Formatted');assert.match(await code.innerText(),/x = 1/);
  console.log('sample OK');

  // Structured output is presentation-only, with mixed logs and literal markup.
  const fixture='start\n{"large":9007199254740993,"items":[{"name":"<img src=x onerror=alert(1)>"}]}\nResponse: <root id="7"><item>hello &amp; goodbye</item></root>\nend\n';
  await code.fill('print('+JSON.stringify(fixture)+', end="")');await run.click();await wait('Finished');
  assert.equal(await output.textContent(),fixture);
  assert.equal(await output.locator('.console-structured').count(),0);
  const modes=page.locator('#script-output-views');
  await modes.getByRole('button',{name:'Formatted',exact:true}).click();
  assert.equal(await output.locator('.console-structured').count(),2);
  assert.deepEqual(await output.locator('.console-format-label').allTextContents(),['Output 1 · JSON','Output 2 · XML']);
  assert.equal(await output.getByRole('button',{name:'Copy output 1',exact:true}).count(),1);
  assert.match(await output.textContent(),/9007199254740993/);
  assert.equal(await output.locator('img').count(),0);
  const fold=output.locator('details').first();await fold.locator(':scope > summary').click();assert.equal(await fold.evaluate(e=>e.open),false);
  await modes.getByRole('button',{name:'Console',exact:true}).click();assert.equal(await output.textContent(),fixture);
  await modes.getByRole('button',{name:'Formatted',exact:true}).click();assert.equal(await fold.evaluate(e=>e.open),false);
  await code.fill('print("{invalid json}")\nprint("<broken>")');await run.click();await wait('Finished');assert.equal(await output.locator('.console-structured').count(),0);
  assert.match(await output.textContent(),/\{invalid json\}/);
  await page.setViewportSize({width:390,height:844});
  await code.fill('print(\'{"nested":{"long":"'+ 'x'.repeat(100)+'"}}\')');await run.click();await wait('Finished');
  assert.equal(await output.locator('.console-structured').count(),1);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
  await page.setViewportSize({width:1280,height:900});
  assert.equal(await modes.getByRole('button',{name:'Formatted',exact:true}).getAttribute('aria-pressed'),'true');
  await modes.getByRole('button',{name:'Console',exact:true}).click();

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
  const cellOutput=page.locator('.cell-output').first(),cellModes=page.locator('.cell-output-views').first();
  assert.equal(await cellOutput.textContent(),'{"value":[41]}\n');
  await cellModes.getByRole('button',{name:'Formatted',exact:true}).click();
  assert.equal(await cellOutput.locator('.console-structured').count(),1);
  await cellModes.getByRole('button',{name:'Console',exact:true}).click();
  assert.equal(await cellOutput.textContent(),'{"value":[41]}\n');
  await page.locator('#add-code').click();
  await checkCaret(page.locator('#cells .cm-content').last());
  await checkSelection(page.locator('#cells .cm-content').last());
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
  // The native dialog's close event resolves the checkpoint asynchronously. Wait for its save,
  // then observe the named version before editing (otherwise the edited source can be checkpointed).
  await page.waitForFunction(()=>document.querySelector('#save-status').textContent==='Saved locally');
  await page.locator('#history').click();
  const version=page.locator('.version-row').filter({hasText:'Known working'});
  await version.waitFor({state:'visible'});
  await page.locator('#close-history').click();
  // Use actual keyboard input so CodeMirror processes the edit, rather than only changing its DOM.
  await code.click();await code.press('Control+a');await page.keyboard.insertText('print("changed")');
  await page.waitForFunction(()=>document.querySelector('#code .cm-content')?.innerText==='print("changed")');
  await page.waitForFunction(()=>document.querySelector('#save-status').textContent==='Saved locally');
  await page.locator('#history').click();
  await version.getByRole('button',{name:'Compare'}).click();
  assert.match(await page.locator('#diff .diff-remove').textContent(),/recovered/);
  assert.match(await page.locator('#diff .diff-add').textContent(),/changed/);
  await version.getByRole('button',{name:'Restore'}).click();await page.locator('#decision-ok').click();
  await page.locator('#decision').waitFor({state:'hidden'});
  await page.waitForFunction(()=>document.querySelector('#code .cm-content')?.innerText.includes('recovered'));
  assert.match(await code.innerText(),/recovered/);
  await page.locator('#new-script').click();
  await code.fill('import time\ntime.sleep(2)\nprint("first independent run")');await run.click();
  await page.locator('#new-script').click();await code.fill('print("second independent run")');await run.click();await wait('Finished');assert.match(await output.textContent(),/second independent run/);
  await page.locator('#tabs [role=tab]').nth(2).click();await wait('Finished');assert.match(await output.textContent(),/first independent run/);
  await page.locator('#new-notebook').click();assert.equal(await page.locator('#tabs [role=tab]').count(),5);assert.equal(await page.locator('#new-script').isDisabled(),false);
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
