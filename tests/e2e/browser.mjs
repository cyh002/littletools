// Real-browser checks against the local replica: frames, Turnstile flow (stubbed widget, real
// server-side check), Mock API, Webhook WebSockets, WebRTC transfer and file download.
// Run: npm run e2e   (needs Chrome and Playwright; uses port 443)
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import https from 'node:https';
import { start, siteverify } from './replica.mjs';

const require = createRequire(import.meta.url);
let playwright;
try { playwright = require('playwright'); } catch { playwright = require('/opt/npm-tools/node_modules/playwright'); }

const TOOLS = 'https://tools.chriscyanya.com/';
// Mimics Turnstile's explicit-render API; the token names the action and the hostname it was rendered on.
const TURNSTILE = `window.turnstile=(()=>{const w=new Map();let n=0;const go=id=>{const o=w.get(id);if(o)setTimeout(()=>o.callback('pass.'+o.action+'.'+location.hostname),30);};
return{render(sel,o){const id='w'+(++n);w.set(id,o);go(id);return id;},reset(id){go(id);},remove(id){w.delete(id);}};})();`;

// Server-to-server request (as a real webhook sender would make), sent straight to the replica.
function serverPost(url, body, headers = {}) {
  const u = new URL(url);
  return new Promise((resolve, reject) => {
    const r = https.request({ host: '127.0.0.1', port: 443, servername: u.hostname, rejectUnauthorized: false, method: 'POST', path: u.pathname + u.search, headers: { Host: u.hostname, 'Content-Length': Buffer.byteLength(body), ...headers } }, res => { res.resume(); res.on('end', () => resolve(res.statusCode)); });
    r.on('error', reject); r.end(body);
  });
}
const results = [];
async function check(name, fn) {
  try { await fn(); results.push(['ok', name]); console.log('ok   ', name); }
  catch (e) { results.push(['FAIL', name, e]); console.log('FAIL ', name, '\n      ', e.message); }
}

const mf = await start({ sha: 'e2e-sha' });
const browser = await playwright.chromium.launch({
  executablePath: process.env.CHROME || '/usr/bin/google-chrome',
  args: ['--host-resolver-rules=MAP *.chriscyanya.com 127.0.0.1', '--ignore-certificate-errors', '--no-proxy-server', '--disable-features=WebRtcHideLocalIpsWithMdns', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
});
async function context() {
  const c = await browser.newContext({ acceptDownloads: true, permissions: ['clipboard-read', 'clipboard-write'] });
  await c.route('https://challenges.cloudflare.com/turnstile/v0/api.js*', r => r.fulfill({ contentType: 'text/javascript', body: TURNSTILE }));
  await c.route('https://static.cloudflareinsights.com/**', r => r.abort());
  return c;
}
async function openTool(page, route, term = route) {
  await page.locator('#tool-query').fill(term);
  await page.locator('[data-tool-route="' + route + '"]').click();
}
const errors = [];
function watch(page, label) {
  page.on('console', m => { if (m.type() === 'error') errors.push(label + ': ' + m.text()); });
  page.on('pageerror', e => errors.push(label + ' pageerror: ' + e.message));
}
const frameOf = (page, host) => page.frameLocator('iframe[data-src^="https://' + host + '/"]');

try {
  const ctx = await context();
  const page = await ctx.newPage();
  watch(page, 'tools');

  await check('LittleTools loads and shows the deployed version', async () => {
    await page.goto(TOOLS);
    const { sha } = JSON.parse(await readFile(new URL('../../public/version.json', import.meta.url), 'utf8'));
    await page.waitForFunction(s => document.getElementById('version').textContent === s, sha.slice(0, 7));
  });

  await check('Navigation: switch search and buttons, grouped routes and remembered layout', async () => {
    await page.goto(TOOLS + '#generate');
    await page.evaluate(() => localStorage.removeItem('littletools.navigation-view'));
    await page.reload();
    await page.locator('#tool-query').waitFor();
    await page.click('#tool-view-toggle');
    assert.equal(await page.locator('#tool-search').isVisible(),false);
    await page.locator('#tool-buttons').waitFor();
    assert.equal(await page.locator('#tool-buttons a[aria-current="page"]').textContent(),'Generate');
    assert.equal(await page.locator('#tool-buttons [data-nav-route="http"]').count(),1);
    assert.equal(await page.locator('#tool-buttons [data-nav-route="ai"]').count(),1);
    await page.locator('#tool-buttons [data-nav-route="ai"]').click();
    await page.locator('#vram').waitFor();
    assert.equal(await page.locator('#tool-buttons a[aria-current="page"]').textContent(),'AI');
    await page.locator('[data-ai-mode="cost"]').click();
    await page.locator('#cost').waitFor();
    assert.equal(await page.locator('[data-ai-mode="cost"]').getAttribute('aria-current'),'page');
    assert.equal(await page.locator('#tool-buttons a[aria-current="page"]').textContent(),'AI');
    await page.locator('[data-ai-mode="vram"]').click();
    await page.locator('#vram').waitFor();
    for (const [route, label] of [['raid','Raid'],['characters','Chars'],['word','Words']]) {
      assert.equal(await page.locator('#tool-buttons [data-nav-route="' + route + '"]').textContent(),label);
    }
    await page.locator('#tool-buttons [data-nav-route="calc"]').click();
    await page.locator('#calc').waitFor();
    await page.locator('[data-calc-mode="units"]').click();
    await page.locator('#units').waitFor();
    await page.selectOption('#unit-category','Temperature');
    await page.selectOption('#unit-from','°C');
    await page.selectOption('#unit-to','°F');
    await page.fill('#unit-amount','100');
    assert.equal(await page.locator('#unit-result').textContent(),'212 °F');
    assert.equal(await page.locator('#tool-buttons a[aria-current="page"]').textContent(),'Calc');
    await page.locator('#tool-buttons [data-nav-route="web"]').click();
    await page.locator('#color').waitFor();
    assert.equal(await page.locator('#tool-buttons a[aria-current="page"]').textContent(),'Web');
    await page.locator('#tool-buttons [data-nav-route="algo"]').click();
    await page.locator('#algorithms').waitFor();
    assert.equal(await page.locator('#tool-buttons a[aria-current="page"]').textContent(),'Algo');
    await page.locator('#tool-buttons [data-nav-route="inspect"]').click();
    assert.equal(await page.locator('#ai-heading').isVisible(),false);
    await page.fill('#json-in','{"keep":true}');
    await page.locator('[data-json-mode="xml"]').click();
    assert.equal(await page.locator('#tool-buttons a[aria-current="page"]').textContent(),'Inspect');
    await page.click('#tool-view-toggle');
    await page.locator('#tool-query').waitFor();
    assert.equal(await page.locator('#tool-buttons').isVisible(),false);
    await openTool(page,'json');
    assert.equal(await page.inputValue('#json-in'),'{"keep":true}');
    await page.click('#tool-view-toggle');
    await page.reload();
    await page.locator('#tool-buttons').waitFor();
    assert.equal(await page.locator('#tool-search').isVisible(),false);
    await page.click('#tool-view-toggle');
    await page.locator('#tool-query').waitFor();
    await page.evaluate(() => localStorage.removeItem('littletools.navigation-view'));
    await page.goto(TOOLS + '#generate');
  });

  await check('Generate: password counts, validation and clipboard', async () => {
    await page.locator('#generate').waitFor();
    await page.keyboard.press('2');
    assert.equal(await page.locator('#generate').isVisible(), true);
    assert.equal(await page.locator('#gen-mode').inputValue(), 'password');
    await openTool(page, 'regex', 'regex');
    await page.waitForURL('**/#regex');
    await openTool(page, 'sql', 'sql');
    await page.waitForURL('**/#sql');
    await openTool(page, 'generate', 'password');
    await page.waitForURL('**/#generate');
    const output = page.locator('#gen-output');
    const generate = page.getByRole('button', { name: 'Generate', exact: true });
    await page.locator('#gen-length').fill('24');
    await page.locator('#gen-upper').fill('5');
    await page.locator('#gen-digits').fill('3');
    await page.locator('#gen-symbols').fill('2');
    assert.equal(await page.locator('#gen-lower').textContent(), '14');
    await page.locator('#gen-unambiguous').check();
    await page.locator('#gen-quantity').fill('3');
    await generate.click();
    const values = await output.inputValue();
    const passwords = values.split('\n');
    assert.equal(passwords.length, 3);
    for (const password of passwords) {
      assert.equal(password.length, 24);
      assert.equal(password.replace(/[^A-Z]/g, '').length, 5);
      assert.equal(password.replace(/[^a-z]/g, '').length, 14);
      assert.equal(password.replace(/\D/g, '').length, 3);
      assert.equal(password.replace(/[A-Za-z0-9]/g, '').length, 2);
      assert.doesNotMatch(password, /[Il1O0]/);
    }
    await page.locator('#gen-copy').click();
    await page.locator('#gen-status', { hasText: 'Copied all values.' }).waitFor();
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), values);
    await page.locator('#gen-clear').click();
    assert.equal(await output.inputValue(), '');
    await page.locator('#gen-length').fill('6');
    await generate.click();
    assert.equal(await output.inputValue(), '');
    assert.match(await page.locator('#gen-error').textContent(), /exceed the password length/);
  });

  await check('Word Counter: cleanup, frequency and exact generated text', async () => {
    await page.goto(TOOLS+'#word');
    await page.fill('#wc-source','Um, hello   world');
    await page.click('[data-wc-lens="cleanup"]');
    await page.click('[data-wc-op="spaces"]');
    assert.equal(await page.inputValue('#wc-source'),'Um, hello world');
    await page.click('#wc-undo');assert.equal(await page.inputValue('#wc-source'),'Um, hello   world');
    await page.click('[data-wc-lens="frequency"]');
    assert.equal(await page.locator('#wc-legend').count(),0);
    const rank=page.locator('#wc-ranks button[data-wc-rank="hello"]');
    await rank.click();assert.equal(await rank.getAttribute('aria-pressed'),'true');
    assert.equal(await page.locator('#wc-view .wc-selected').count(),1);
    await rank.click();assert.equal(await rank.getAttribute('aria-pressed'),'false');
    assert.equal(await page.locator('#wc-view .wc-selected').count(),0);
    assert.equal(await page.locator('#wc-ranks .wc-rank-bar').count(),3);
    await page.click('[data-wc-lens="generate"]');
    await page.fill('#wc-gen-words','17');await page.fill('#wc-gen-quantity','3');
    await page.locator('#wc-generate summary').click();
    await page.check('#wc-gen-letters');await page.check('#wc-gen-digits');await page.check('#wc-gen-symbols');
    await page.click('#wc-gen-run');
    const texts=(await page.inputValue('#wc-source')).split('\n');assert.equal(texts.length,3);
    for(const s of texts){assert.equal(s.split(' ').length,17);assert.match(s,/[A-Z]\d[^A-Za-z0-9]\.$/);}
    assert.equal(await page.locator('#wc-gen-output').count(),0);
    assert.equal(await page.locator('#wc-gen-actions').isVisible(),false);
    await page.click('#wc-undo');assert.equal(await page.inputValue('#wc-source'),'Um, hello   world');
    await page.check('#wc-gen-append');await page.click('#wc-gen-run');
    const appended=await page.inputValue('#wc-source');assert.ok(appended.startsWith('Um, hello   world\n'));assert.equal(appended.split('\n').length,4);
    await page.uncheck('#wc-gen-append');
    await page.fill('#wc-gen-words','10000');await page.fill('#wc-gen-quantity','11');await page.click('#wc-gen-run');
    assert.match(await page.textContent('#wc-gen-status'),/100,000 words/);
    await page.fill('#wc-gen-quantity','10');await page.click('#wc-gen-run');
    assert.equal(await page.inputValue('#wc-source'),appended);
    assert.match(await page.textContent('#wc-gen-status'),/editor limit/);
    const pendingDownload=page.waitForEvent('download');await page.click('#wc-gen-download');
    const download=await pendingDownload;assert.equal(download.suggestedFilename(),'littletools-text.txt');
    const large=(await readFile(await download.path(),'utf8')).split('\n');
    assert.equal(large.length,10);assert.ok(large.every(s=>s.split(' ').length===10000));
  });

  await check('Generate: exact random character counts', async () => {
    await page.goto(TOOLS+'#generate');
    await page.fill('#gen-quantity','3');
    await page.selectOption('#gen-mode','characters');await page.fill('#gen-char-count','64');await page.check('#gen-char-symbols');
    await page.getByRole('button',{name:'Generate',exact:true}).click();
    for(const s of (await page.inputValue('#gen-output')).split('\n')){assert.equal(s.length,64);assert.match(s,/[a-z]/);assert.match(s,/[A-Z]/);assert.match(s,/\d/);assert.match(s,/[^a-zA-Z0-9]/);}
    await page.uncheck('#gen-char-lower');await page.uncheck('#gen-char-upper');await page.uncheck('#gen-char-digits');await page.uncheck('#gen-char-symbols');
    await page.getByRole('button',{name:'Generate',exact:true}).click();assert.match(await page.textContent('#gen-error'),/Choose at least one/);
  });

  await check('Git: history-preserving revert, reset, HEAD and multi-commit rewrite', async () => {
    await page.goto(TOOLS+'#git');await page.click('#gg-sample');
    const node=id=>page.locator('[data-commit='+id+']');
    await node('e').dragTo(node('d'));
    assert.match(await page.inputValue('#gg-commands'),/git revert --no-edit 'e'/);
    assert.equal(await page.locator('.gg-equivalent').innerText(),'≈ d');
    assert.equal(await page.locator('.gg-node').count(),6);
    assert.equal(await page.locator('.gg-head-node').getAttribute('data-commit'),'preview-6');
    await page.selectOption('#gg-op','reset');
    assert.equal(await page.locator('.gg-head-node').getAttribute('data-commit'),'d');
    assert.ok(await node('e').evaluate(e=>e.classList.contains('gg-faded')));
    await page.click('#gg-undo');
    await page.locator('.gg-head-pin').dragTo(node('d'));
    assert.match(await page.inputValue('#gg-commands'),/switch --detach 'd'/);
    await page.click('#gg-head-apply');
    assert.equal(await page.locator('.gg-head-node').getAttribute('data-commit'),'d');
    await page.click('#gg-multi');await node('d').click();await node('e').click();await page.click('#gg-multi');
    await page.selectOption('#gg-op','fixup');assert.match(await page.inputValue('#gg-todo'),/fixup e/);
    await page.click('#gg-copy-todo');assert.match(await page.evaluate(()=>navigator.clipboard.readText()),/fixup e/);
    await page.click('#gg-undo');page.once('dialog',d=>d.accept());await page.click('#gg-sample');
  });

  await check('Git: record and navigate a multi-step plan, resolve generated IDs', async () => {
    await page.goto(TOOLS+'#git');await page.click('#gg-sample');
    const node=id=>page.locator('[data-commit='+id+']');
    await node('e').dragTo(node('d'));await page.click('#gg-head-apply');
    assert.equal(await page.textContent('#gg-history-count'),'1 / 1');
    assert.equal(await node('preview-6').getAttribute('draggable'),'true');
    await node('preview-6').click();await page.selectOption('#gg-op','create');await page.fill('#gg-value','hotfix');
    assert.match(await page.inputValue('#gg-commands'),/gg_commit_preview_6/);
    await page.click('#gg-head-apply');assert.equal(await page.textContent('#gg-history-count'),'2 / 2');
    const sequence=await page.inputValue('#gg-sequence');assert.match(sequence,/git revert --no-edit 'e'[\s\S]*git switch -c 'hotfix'/);
    await page.click('#gg-copy-sequence');assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),sequence);
    await page.click('#gg-history-back');assert.equal(await page.textContent('#gg-history-count'),'1 / 2');
    assert.doesNotMatch(await page.inputValue('#gg-sequence'),/switch -c 'hotfix'/);
    await page.click('#gg-history-next');assert.equal(await page.textContent('#gg-history-count'),'2 / 2');
    await page.locator('#gg-history-list button').first().click();assert.equal(await page.locator('.gg-node').count(),5);
    page.once('dialog',d=>d.accept());await page.click('#gg-sample');
  });

  await check('Git: drag any commit onto an intermediate commit and copy instructions', async () => {
    await page.goto(TOOLS+'#git');await page.click('#gg-sample');
    assert.equal(await page.locator('.gg-node[draggable=true]').count(),5);
    await page.locator('[data-commit=c]').dragTo(page.locator('[data-commit=d]'));
    assert.equal(await page.textContent('#gg-connection'),'c → d');
    assert.match(await page.inputValue('#gg-commands'),/git switch -c 'git-plan-d' 'd'/);
    await page.selectOption('#gg-op','cherry-pick');
    await page.click('#gg-copy');assert.match(await page.evaluate(()=>navigator.clipboard.readText()),/git cherry-pick 'c'/);
    await page.click('#gg-undo');
    await page.locator('[data-commit=d]').click();await page.locator('[data-commit=c]').click();
    assert.equal(await page.textContent('#gg-connection'),'d → c');
    await page.selectOption('#gg-op','rebase');
    assert.match(await page.inputValue('#gg-commands'),/git switch -c 'git-plan-d' 'd'/);
    await page.click('#gg-undo');
  });

  await check('Color dual themes, export and Tree clipboard history', async () => {
    await page.goto(TOOLS+'#color');
    assert.ok(await page.locator('#cl-tab-picker').isVisible());
    assert.ok(await page.locator('#cl-tab-web').isHidden());
    await page.selectOption('#cl-palette-kind','seasonal');
    await page.getByRole('button',{name:'Winter',exact:true}).click();
    await page.getByRole('button',{name:'Bright',exact:true}).click();
    assert.equal(await page.locator('.cl-harmony-color').count(),10);
    await page.locator('.cl-harmony-color').first().click();
    assert.equal(await page.inputValue('#cl-hex'),'#004DF0');
    await page.click('#cl-season-generate');
    assert.equal(await page.locator('.cl-harmony-color').count(),10);
    const png=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=c.height=2;const x=c.getContext('2d');x.fillStyle='#FF6600';x.fillRect(0,0,2,2);return c.toDataURL().split(',')[1];});
    await page.locator('#cl-image').setInputFiles({name:'test.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')});
    await page.locator('#cl-image-preview').click();
    assert.equal(await page.inputValue('#cl-hex'),'#FF6600');
    await page.click('#cl-photo-copy');
    await page.locator('#cl-photo-copy',{hasText:'Copied'}).waitFor();
    assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),'#FF6600');
    await page.click('[data-cl-tab=web]');
    await page.getByRole('button',{name:'Edit accent',exact:true}).click();
    assert.equal(await page.inputValue('#cl-hex'),'#A07800');
    await page.fill('#cl-hex','#123456');
    assert.equal(await page.locator('#cl-native').inputValue(),'#123456');
    await page.getByRole('button',{name:'Copy accent',exact:true}).click();
    await page.getByRole('button',{name:'Copy accent',exact:true}).filter({hasText:'Copied'}).waitFor();
    assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),'#123456');
    await page.click('[data-cl-tab=advanced]');
    await page.selectOption('#cl-format','json');
    const tokens=JSON.parse(await page.locator('#cl-output').inputValue());
    assert.equal(tokens.light.accent,'#123456');
    assert.equal(tokens.dark.accent,'#D4A600');
    await page.click('#cl-copy-all');
    await page.click('#scratch-toggle');
    await page.click('#scratch-history-button');
    assert.match(await page.locator('#scratch-history-list').innerText(),/#123456/);
    await page.click('#scratch-close');
    await openTool(page, 'git');
    await page.click('#gg-mode-tree');
    // Navigate by hash rather than reload to preserve tab-only History.
    await page.click('#rt-copy');
    await page.locator('#rt-copy',{hasText:'Copied'}).waitFor();
    const plain=await page.locator('#rt-output').innerText();
    assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),plain);
    await page.click('#rt-markdown');
    await page.locator('#rt-markdown',{hasText:'Copied'}).waitFor();
    assert.match(await page.evaluate(()=>navigator.clipboard.readText()),/^\x60\x60\x60/);
    await page.click('#scratch-toggle');
    await page.click('#scratch-history-button');
    assert.match(await page.locator('#scratch-history-list').innerText(),/Git · Copy tree/);
    assert.match(await page.locator('#scratch-history-list').innerText(),/Git · Copy Markdown/);
    await page.click('#scratch-close');
    await page.evaluate(()=>{navigator.clipboard.writeText=async()=>{throw Error('denied');};document.execCommand=()=>false;});
    await page.click('#rt-copy');
    await page.locator('#rt-manual').waitFor();
    assert.equal(await page.locator('#rt-manual').inputValue(),plain);
    await page.reload();
  });


  await check('AI Help: defaults, streamed chat, active context only, and no credentials or Scratchpad content', async () => {
    const calls=[];let rateLimited=false;
    await page.route('https://openrouter.ai/api/v1/chat/completions',async route=>{
      if(route.request().method()==='OPTIONS'){await route.fulfill({status:204,headers:{'access-control-allow-origin':'https://tools.chriscyanya.com','access-control-allow-methods':'POST, OPTIONS','access-control-allow-headers':'authorization, content-type'}});return;}
      calls.push({body:route.request().postDataJSON(),auth:(await route.request().allHeaders()).authorization});
      if(rateLimited){
       await route.fulfill({status:429,headers:{'access-control-allow-origin':'https://tools.chriscyanya.com','content-type':'application/json'},body:JSON.stringify({error:{code:429,message:'Free provider is busy',metadata:{limit_source:'upstream_provider_shared_pool',provider_name:'Example Provider',raw:'RAW_SECRET_SENTINEL'}}})});return;
      }
      await route.fulfill({status:200,headers:{'access-control-allow-origin':'https://tools.chriscyanya.com','content-type':'text/event-stream'},body:'data: {"choices":[{"delta":{"content":"Hello from test"}}]}\n\ndata: [DONE]\n\n'});
    });
    await page.goto(TOOLS+'#endpoint');await page.fill('#ep-url','https://private.example.com/v1');await page.selectOption('#ep-auth','bearer');await page.fill('#ep-secret','ENDPOINT_CREDENTIAL_SENTINEL');
    await page.locator('#endpoint summary',{hasText:'Additional headers'}).click();
    await page.fill('#ep-headers','{"x-test":"HEADER_SENTINEL"}');
    await page.click('#scratch-toggle');await page.fill('#scratch-notes','SCRATCH_SENTINEL');await page.click('#scratch-close');
    const search=page.locator('#tool-query');await search.focus();await page.keyboard.press('Alt+Shift+A');
    const aiPanel=page.locator('#ai-help-panel'),grip=page.locator('#ai-help-resize');
    await aiPanel.waitFor();
    assert.match(await page.locator('#ai-help-toggle').textContent(),/ALT \+ SHIFT \+ A/);
    const original=await aiPanel.boundingBox(),corner=await grip.boundingBox();
    await page.mouse.move(corner.x+8,corner.y+8);await page.mouse.down();await page.mouse.move(corner.x-82,corner.y-62,{steps:6});await page.mouse.up();
    const expanded=await aiPanel.boundingBox();assert.ok(expanded.width>original.width+50&&expanded.height>original.height+30);
    await grip.focus();await page.keyboard.press('ArrowLeft');assert.ok((await aiPanel.boundingBox()).width>expanded.width);
    await page.keyboard.press('Alt+Shift+A');assert.equal(await aiPanel.isVisible(),false);assert.equal(await page.evaluate(()=>document.activeElement.id),'tool-query');
    await page.keyboard.press('Alt+Shift+A');await aiPanel.waitFor();assert.ok((await aiPanel.boundingBox()).width>expanded.width);
    await grip.dblclick();assert.ok(Math.abs((await aiPanel.boundingBox()).width-original.width)<2);
    assert.equal(await page.inputValue('#ai-help-provider'),'gemini');assert.equal(await page.inputValue('#ai-help-endpoint'),'https://generativelanguage.googleapis.com/v1beta');assert.equal(await page.inputValue('#ai-help-model'),'gemini-4-hydrogen');
    await page.selectOption('#ai-help-provider','openrouter');assert.equal(await page.inputValue('#ai-help-endpoint'),'https://openrouter.ai/api/v1');assert.equal(await page.inputValue('#ai-help-model'),'openrouter/free');
    await page.fill('#ai-help-key','synthetic-test-key');await page.locator('#ai-help-config-form button[type=submit]').click();
    await page.fill('#ai-help-prompt','Explain the diagnostics');await page.locator('#ai-help-prompt').press('End');await page.locator('#ai-help-prompt').press('Shift+Enter');
    assert.match(await page.inputValue('#ai-help-prompt'),/\n$/);assert.equal(calls.length,0);
    await page.locator('#ai-help-prompt').press('Enter');
    await page.locator('#ai-help-messages .assistant',{hasText:'Hello from test'}).waitFor();await page.waitForFunction(()=>!document.querySelector('#ai-help-send').disabled);
    assert.equal(calls.length,1);assert.equal(calls[0].auth,'Bearer synthetic-test-key');
    const first=JSON.stringify(calls[0].body);assert.match(calls[0].body.messages.at(-1).content,/"tool":"endpoint"/);assert.doesNotMatch(first,/private\.example|ENDPOINT_CREDENTIAL_SENTINEL|HEADER_SENTINEL|SCRATCH_SENTINEL|synthetic-test-key/);
    assert.doesNotMatch(await page.evaluate(()=>JSON.stringify(localStorage)),/synthetic-test-key/);
    await page.evaluate(()=>location.hash='json');await page.locator('#json').waitFor();
    assert.equal(await page.locator('#ai-help-messages article').count(),0);
    await page.fill('#json-in','{"sample":42,"link":"https://internal.example.com/v1"}');
    await page.fill('#ai-help-prompt','What is the sample?');await page.locator('#ai-help-prompt').press('Enter');await page.waitForFunction(()=>!document.querySelector('#ai-help-send').disabled);
    assert.equal(calls.length,2);const second=JSON.stringify(calls[1].body);assert.match(second,/sample/);assert.doesNotMatch(second,/internal\.example|Explain the diagnostics|SCRATCH_SENTINEL/);
    rateLimited=true;
    await page.fill('#ai-help-prompt','Try a rate-limited request');await page.locator('#ai-help-prompt').press('Enter');
    const err=page.locator('.ai-help-error').last();await err.waitFor();assert.match(await err.innerText(),/HTTP 429.*Upstream provider/);
    assert.match(await err.innerText(),/Free provider is busy/);assert.match(await err.innerText(),/Example Provider/);
    assert.doesNotMatch(await err.innerText(),/RAW_SECRET_SENTINEL/);assert.equal(calls.length,3);
    rateLimited=false;await err.getByRole('button',{name:'Retry'}).click();await page.waitForFunction(()=>!document.querySelector('#ai-help-send').disabled);
    assert.equal(calls.length,4);assert.match(await page.locator('#ai-help-messages .assistant').last().innerText(),/Hello from test/);
    await page.fill('#ai-help-prompt','/clear');await page.locator('#ai-help-prompt').press('Enter');
    assert.equal(await page.locator('#ai-help-messages article').count(),0);assert.equal(calls.length,4);
    assert.match(await page.locator('#ai-help-status').textContent(),/New chat started/);
    await page.click('#ai-help-tab-config');await page.selectOption('#ai-help-provider','gemini');
    assert.equal(await page.inputValue('#ai-help-key'),'');assert.equal(await page.inputValue('#ai-help-model'),'gemini-4-hydrogen');
    const geminiURL='https://generativelanguage.googleapis.com/v1beta/models/gemini-4-hydrogen:streamGenerateContent?alt=sse';
    const googleCalls=[];
    await page.route(geminiURL,async route=>{
      if(route.request().method()==='OPTIONS'){await route.fulfill({status:204,headers:{'access-control-allow-origin':'https://tools.chriscyanya.com','access-control-allow-methods':'POST, OPTIONS','access-control-allow-headers':'x-goog-api-key, content-type'}});return;}
      googleCalls.push({body:route.request().postDataJSON(),headers:await route.request().allHeaders()});
      await route.fulfill({status:200,headers:{'access-control-allow-origin':'https://tools.chriscyanya.com','content-type':'text/event-stream'},body:'data: {"candidates":[{"content":{"parts":[{"thought":true,"text":"HIDDEN_THOUGHT"},{"text":"Gemini test answer"}]}}]}\n\n'});
    });
    await page.fill('#ai-help-key','google-test-key');await page.locator('#ai-help-config-form button[type=submit]').click();
    await page.fill('#ai-help-prompt','New question');await page.locator('#ai-help-prompt').press('Enter');await page.waitForFunction(()=>!document.querySelector('#ai-help-send').disabled);
    assert.equal(googleCalls.length,1);assert.equal(googleCalls[0].headers['x-goog-api-key'],'google-test-key');assert.equal(googleCalls[0].headers.authorization,undefined);
    assert.equal(googleCalls[0].body.contents.length,1);assert.match(await page.locator('#ai-help-messages .assistant').last().innerText(),/Gemini test answer/);
    assert.doesNotMatch(await page.locator('#ai-help-messages').innerText(),/HIDDEN_THOUGHT/);
    // Remember is opt-in; verify reload, destination isolation, and explicit forgetting.
    await page.click('#ai-help-tab-config');assert.equal(await page.isChecked('#ai-help-remember-key'),false);
    await page.check('#ai-help-remember-key');await page.locator('#ai-help-config-form button[type=submit]').click();
    await page.reload();await page.click('#ai-help-toggle');assert.equal(await page.locator('#ai-help-chat').isVisible(),true);
    await page.fill('#ai-help-prompt','After reload');await page.locator('#ai-help-prompt').press('Enter');await page.waitForFunction(()=>!document.querySelector('#ai-help-send').disabled);
    assert.equal(googleCalls.length,2);assert.equal(googleCalls[1].headers['x-goog-api-key'],'google-test-key');
    assert.doesNotMatch(JSON.stringify(googleCalls[1].body),/google-test-key|synthetic-test-key/);
    await page.click('#ai-help-tab-config');
    assert.equal(await page.inputValue('#ai-help-key'),'google-test-key');assert.equal(await page.isChecked('#ai-help-remember-key'),true);
    await page.fill('#ai-help-endpoint','https://other.example.com/v1beta');assert.equal(await page.inputValue('#ai-help-key'),'');
    await page.selectOption('#ai-help-provider','openrouter');assert.equal(await page.inputValue('#ai-help-key'),'');
    await page.selectOption('#ai-help-provider','gemini');assert.equal(await page.inputValue('#ai-help-key'),'google-test-key');
    await page.click('#ai-help-forget-key');assert.equal(await page.inputValue('#ai-help-key'),'');
    assert.doesNotMatch(await page.evaluate(()=>JSON.stringify(localStorage)),/google-test-key/);
    await page.reload();await page.click('#ai-help-toggle');assert.equal(await page.locator('#ai-help-config').isVisible(),true);
    assert.equal(await page.inputValue('#ai-help-key'),'');
    await page.unroute(geminiURL);
    await page.click('#ai-help-close');
    // Check a real isolated mock frame: only fixed metadata may cross the parent boundary.
    await page.evaluate(()=>location.hash='mock');await page.locator('#mock').waitFor();
    const mock=frameOf(page,'mock.chriscyanya.com');await mock.locator('#rows .endpoint').first().waitFor();
    await mock.getByLabel('Path',{exact:true}).first().fill('/PRIVATE_ROUTE_SENTINEL');
    await mock.getByLabel('JSON response',{exact:true}).first().fill('{"api_key":"MOCK_BODY_SENTINEL"}');
    const snap=await page.evaluate(async()=> (await import('/js/page-context.js?v=1')).getPageContext());
    assert.equal(snap.tool,'mock');assert.ok(Number(snap.fields.routeCount)>0);
    assert.doesNotMatch(JSON.stringify(snap),/PRIVATE_ROUTE_SENTINEL|MOCK_BODY_SENTINEL/);
    await page.unroute('https://openrouter.ai/api/v1/chat/completions');
    await page.evaluate(()=>localStorage.removeItem('littletools.ai-help.config.v1'));await page.reload();
  });

  await check('Scratchpad: non-modal navigation, tasks, clipboard and opt-in persistence', async () => {
    await page.goto(TOOLS+'#generate');
    const toggle=page.locator('#scratch-toggle'),search=page.locator('#tool-query');
    assert.ok((await toggle.textContent()).includes('Scratchpad (ALT + SHIFT + S)'));
    await page.waitForFunction(()=>typeof document.querySelector('#scratch-toggle').onclick==='function');
    await search.focus();await page.keyboard.press('Alt+Shift+S');
    await page.locator('#scratch-panel').waitFor();
    assert.equal(await page.evaluate(()=>document.activeElement.id),'scratch-notes');
    await page.fill('#scratch-notes','Synthetic endpoint note');
    await page.keyboard.press('Alt+Shift+S');
    assert.equal(await page.locator('#scratch-panel').isVisible(),false);
    assert.equal(await page.evaluate(()=>document.activeElement.id),'tool-query');
    await page.keyboard.press('Alt+Shift+S');
    assert.equal(await page.inputValue('#scratch-notes'),'Synthetic endpoint note');
    await page.locator('[data-scratch-view="todo"]').click();
    await page.fill('#scratch-new','Verify sample');await page.click('#scratch-add');
    await openTool(page, 'json');await page.waitForURL('**/#json');
    assert.equal(await page.locator('#scratch-panel').isVisible(),true);
    await page.locator('[data-task-check]').check();assert.equal(await page.locator('#scratch-progress').textContent(),'0 open / 1 tasks');
    await page.click('#scratch-copy');assert.match(await page.evaluate(()=>navigator.clipboard.readText()),/Synthetic endpoint note\n\n- \[x\] Verify sample/);
    assert.equal(await page.evaluate(()=>localStorage.getItem('littletools.scratchpad.v1')),null);
    await page.check('#scratch-remember');await page.reload();await page.click('#scratch-toggle');
    assert.equal(await page.inputValue('#scratch-notes'),'Synthetic endpoint note');
    await page.uncheck('#scratch-remember');assert.equal(await page.evaluate(()=>localStorage.getItem('littletools.scratchpad.v1')),null);
    await page.keyboard.press('Escape');assert.equal(await page.locator('#scratch-panel').isVisible(),false);
    await page.reload();await page.click('#scratch-toggle');assert.equal(await page.inputValue('#scratch-notes'),'');await page.click('#scratch-close');
  });

  await check('Scratchpad: table tabs, spreadsheet paste, raw CSV, clipboard and storage', async () => {
    await page.goto(TOOLS+'#generate');
    await page.evaluate(()=>localStorage.removeItem('littletools.scratchpad.v1'));await page.reload();
    await page.click('#scratch-toggle');await page.fill('#scratch-notes','Original note');
    await page.click('#scratch-note-add');
    await page.fill('#scratch-name','Orders.csv');await page.locator('#scratch-name').press('Enter');
    const root=page.locator('#scratch-table'),cell=(r,c)=>root.locator('[data-cell="'+r+','+c+'"]'),btn=name=>root.getByRole('button',{name,exact:true});
    await cell(0,0).focus();
    await page.evaluate(()=>navigator.clipboard.writeText('Name\tPrice\r\nCoffee, iced\t0012'));
    await page.keyboard.press('Control+v');
    assert.equal(await cell(1,0).inputValue(),'Coffee, iced');assert.equal(await cell(1,1).inputValue(),'0012');
    await cell(0,0).fill('Item');await cell(0,0).press('Tab');
    assert.equal(await page.evaluate(()=>document.activeElement.dataset.cell),'0,1');
    await btn('Add row').click();assert.equal(await root.locator('[data-cell]').count(),6);
    await btn('Undo').click();assert.equal(await root.locator('[data-cell]').count(),4);
    await btn('Redo').click();assert.equal(await root.locator('[data-cell]').count(),6);
    await btn('Select row 3').click();assert.equal(await root.locator('.scratch-cell-selected').count(),2);await btn('Delete row').click();assert.equal(await root.locator('[data-cell]').count(),4);
    await btn('Add column').click();assert.equal(await root.locator('[data-cell]').count(),6);
    await btn('Select column C').click();assert.equal(await root.locator('.scratch-cell-selected').count(),2);await btn('Delete column').click();assert.equal(await root.locator('[data-cell]').count(),4);
    await btn('Copy').click();assert.match(await page.evaluate(()=>navigator.clipboard.readText()),/"Coffee, iced","0012"/);
    await root.getByRole('combobox',{name:'Copy format'}).selectOption('tsv');await root.getByRole('button',{name:/Copy|Copied/}).click();assert.match(await page.evaluate(()=>navigator.clipboard.readText()),/Coffee, iced\t0012/);
    await btn('Select row 2').click();await btn('Insert before').click();assert.equal(await root.locator('[data-cell]').count(),6);
    await btn('Select row 2').click();await btn('Delete row').click();assert.equal(await root.locator('[data-cell]').count(),4);
    assert.equal(await cell(1,1).inputValue(),'0012');
    const grip=root.getByRole('separator',{name:'Resize column A'});
    const oldWidth=(await cell(0,0).boundingBox()).width;await grip.press('ArrowRight');
    assert.ok((await cell(0,0).boundingBox()).width>oldWidth);
    await cell(1,1).focus();assert.equal(await root.locator('.scratch-cell-selected').count(),1);
    assert.ok(await cell(1,1).evaluate(el=>el.classList.contains('scratch-cell-selected')));
    for(let i=0;i<6;i++)await page.locator('#scratch-resize').press('Shift+ArrowLeft');
    const dims=await root.evaluate(el=>{const grid=el.querySelector('.scratch-table-grid'),table=grid.querySelector('table');return {grid:grid.clientWidth,table:table.getBoundingClientRect().width,index:table.querySelector('tbody th').getBoundingClientRect().width};});
    assert.ok(dims.index<50);assert.ok(dims.table<dims.grid);
    await page.screenshot({path:'.wrangler/e2e/desktop-scratch-table.png',fullPage:true});
    await btn('Raw CSV').click();const raw=root.getByRole('textbox',{name:'Raw CSV'}),good=await raw.inputValue();
    await page.locator('[data-note-index="1"]').press('F2');await page.fill('#scratch-name','Orders.txt');await page.locator('#scratch-name').press('Enter');
    assert.equal(await page.inputValue('#scratch-notes'),good);
    await page.locator('[data-note-index="1"]').press('F2');await page.fill('#scratch-name','Orders.CSV');await page.locator('#scratch-name').press('Enter');
    assert.equal(await cell(1,1).inputValue(),'0012');
    await btn('Raw CSV').click();
    await raw.fill('"oops');await btn('Table').click();assert.equal(await raw.inputValue(),'"oops');assert.ok(await raw.isVisible());
    await raw.fill(Array.from({length:100},()=>Array(10).fill('x').join(',')).join('\n'));
    await btn('Table').click();assert.equal(await root.locator('[data-cell]').count(),1000);
    await btn('Raw CSV').click();await raw.fill(good);await btn('Table').click();
    await page.locator('[data-note-index="0"]').click();assert.equal(await page.inputValue('#scratch-notes'),'Original note');
    await page.locator('[data-note-index="1"]').click();await page.check('#scratch-remember');await page.reload();await page.click('#scratch-toggle');
    assert.equal(await cell(1,1).inputValue(),'0012');
    await page.uncheck('#scratch-remember');await page.click('#scratch-close');await page.reload();
  });

  await check('Scratchpad: note tabs, highlighted Markdown, local beautification and migration', async () => {
    await page.goto(TOOLS+'#generate');
    await page.evaluate(()=>localStorage.setItem('littletools.scratchpad.v1',JSON.stringify({notes:'Legacy note',tasks:[]})));
    await page.reload();await page.click('#scratch-toggle');
    assert.equal(await page.inputValue('#scratch-notes'),'Legacy note');
    await page.click('#scratch-note-add');await page.fill('#scratch-name','API snippets');await page.locator('#scratch-name').press('Enter');
    const fence='\x60'.repeat(3);
    const source='## Example\n'+fence+'json\n{"x":1,"ok":true}\n'+fence+'\n'+fence+'sql\nselect a,b from t where id=1;\n'+fence+'\n'+fence+'yaml\nfoo: {a: 1,b: 2}\n'+fence+'\n'+fence+'python\nx={"a":1}\n'+fence+'\n<img src=x onerror="window.scratchInjected=1">';
    await page.fill('#scratch-notes',source);await page.click('#scratch-beautify');
    await page.locator('#scratch-status',{hasText:'4 formatted'}).waitFor();
    const formatted=await page.inputValue('#scratch-notes');assert.match(formatted,/"x": 1/);assert.match(formatted,/SELECT/);assert.match(formatted,/x = \{"a": 1\}/);assert.match(formatted,/a: 1, b: 2|a: 1\n/);
    await page.click('#scratch-preview-button');await page.locator('#scratch-preview .hljs').first().waitFor();assert.equal(await page.locator('#scratch-preview .scratch-code').count(),4);
    assert.equal(await page.locator('#scratch-preview img').count(),0);assert.equal(await page.evaluate(()=>window.scratchInjected),undefined);
    await page.locator('[data-note-index="0"]').click();await page.click('#scratch-edit');assert.equal(await page.inputValue('#scratch-notes'),'Legacy note');
    await page.locator('[data-note-index="1"]').click();assert.equal(await page.inputValue('#scratch-notes'),formatted);
    await page.locator('[data-note-index="1"]').dblclick();await page.fill('#scratch-name','Factory API');await page.locator('#scratch-name').press('Enter');
    assert.equal(await page.locator('[data-note-index="1"]').textContent(),'Factory API');assert.equal(await page.inputValue('#scratch-notes'),formatted);
    await page.locator('[data-note-index="1"]').press('F2');await page.fill('#scratch-name','Cancelled');await page.locator('#scratch-name').press('Escape');
    assert.equal(await page.locator('[data-note-index="1"]').textContent(),'Factory API');assert.equal(await page.locator('#scratch-panel').isVisible(),true);
    await page.fill('#scratch-notes','one\ntwo');await page.locator('#scratch-notes').selectText();
    await page.locator('#scratch-notes').press('Tab');assert.equal(await page.inputValue('#scratch-notes'),'    one\n    two');
    await page.locator('#scratch-notes').press('Shift+Tab');assert.equal(await page.inputValue('#scratch-notes'),'one\ntwo');
    await page.fill('#scratch-notes',formatted);
    await page.reload();await page.click('#scratch-toggle');assert.equal(await page.inputValue('#scratch-notes'),formatted);
    assert.equal(await page.locator('[data-note-index="1"]').textContent(),'Factory API');
    await page.uncheck('#scratch-remember');await page.click('#scratch-close');await page.reload();
  });

  await check('Generate: inclusive integer bounds, PINs, UUIDs and random byte encodings', async () => {
    await page.goto(TOOLS + '#generate');
    const mode = page.locator('#gen-mode');
    const output = page.locator('#gen-output');
    const generate = page.getByRole('button', { name: 'Generate', exact: true });
    await mode.selectOption('integer');
    await page.locator('#gen-quantity').fill('3');
    await page.locator('#gen-min').fill('-9007199254740991');
    await page.locator('#gen-max').fill('-9007199254740989');
    await page.locator('#gen-unique').check();
    await generate.click();
    assert.deepEqual((await output.inputValue()).split('\n').sort(), [
      '-9007199254740989', '-9007199254740990', '-9007199254740991',
    ]);
    await page.locator('#gen-max').fill('-9007199254740990');
    await generate.click();
    assert.equal(await output.inputValue(), '');
    assert.match(await page.locator('#gen-error').textContent(), /exceeds the number of distinct integers/);

    await mode.selectOption('pin');
    await generate.click();
    assert.match(await output.inputValue(), /^\d{6}(?:\n\d{6}){2}$/);

    await mode.selectOption('uuid');
    await generate.click();
    for (const uuid of (await output.inputValue()).split('\n')) {
      assert.match(uuid, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    }

    await mode.selectOption('openssl');
    await page.locator('#gen-bytes').fill('16');
    for (const [encoding, pattern] of [
      ['hex', /^[0-9a-f]{32}$/], ['base64', /^[A-Za-z0-9+/]{22}==$/], ['base64url', /^[A-Za-z0-9_-]{22}$/],
    ]) {
      await page.locator('#gen-encoding').selectOption(encoding);
      await generate.click();
      for (const token of (await output.inputValue()).split('\n')) assert.match(token, pattern);
    }
    assert.equal(await page.locator('#gen-command').textContent(), "openssl rand -base64 16 | tr -d '\\n=' | tr '/+' '_-'");
  });

  await check('Regex and SQL accept pasted documents', async () => {
    await page.goto(TOOLS + '#regex');
    await page.locator('#pattern').fill('TARGET_ONLY');
    const csv = 'id,name\n' + '1,Sample Co\n'.repeat(3000) + '2,TARGET_ONLY';
    await page.evaluate(text => navigator.clipboard.writeText(text), csv);
    await page.locator('#sample').selectText();
    await page.keyboard.press('Control+v');
    await page.locator('#regex-status', { hasText: '1 match' }).waitFor();
    assert.equal(await page.locator('#regex-highlight mark').textContent(), 'TARGET_ONLY');
    assert.equal(new URL(page.url()).hash, '#regex');
    await page.locator('#regex-clear').click();
    assert.equal(await page.locator('#sample').inputValue(), '');
    await page.locator('#regex-secret-catalogue > summary').click();
    await page.locator('#regex-credential-search').fill('GitHub classic');
    await page.getByRole('button',{name:'GitHub classic PAT',exact:true}).click();
    await page.locator('#sample').fill('ghp_'+'A'.repeat(36)+'\nAKIA'+'A'.repeat(16));
    await page.locator('#regex-status',{hasText:'1 match'}).waitFor();
    await page.getByRole('button',{name:'Copy GitHub classic PAT regex'}).click();
    assert.match(await page.evaluate(()=>navigator.clipboard.readText()),/ghp_/);
    await page.locator('#regex-all-secrets').click();
    await page.locator('#regex-status',{hasText:'2 matches'}).waitFor();
    assert.equal(await page.locator('#regex-highlight mark').count(),2);
    await page.locator('#regex-share').click();
    const share = new URL(await page.evaluate(()=>navigator.clipboard.readText()));
    assert.equal(new URLSearchParams(share.hash.split('?')[1]).has('t'),false);
    assert.equal(new URLSearchParams(share.hash.split('?')[1]).has('r'),false);

    await page.goto(TOOLS + '#sql');
    await page.locator('#sql-status', { hasText: 'Done' }).waitFor();
    await page.locator('#csv-text').fill('id,company,note\n1,"Sample, Ltd","First line\nSecond line"');
    await page.locator('#table-name').fill('pasted_customers');
    await page.locator('#sql-import-text').click();
    await page.locator('#sql-import-status', { hasText: 'Done' }).waitFor();
    assert.match(await page.locator('#sql-results').textContent(), /Sample, LtdFirst line\nSecond line/);
    await page.locator('#query').fill('SELECT id + 1 AS next_id FROM pasted_customers;');
    await page.locator('#sql-run').click();
    await page.locator('#sql-results', { hasText: 'next_id' }).waitFor();
    assert.equal(await page.locator('#sql-results td').textContent(), '2');
  });

  await check('Calc: key 0, live answers, click to copy, pasted column, share link', async () => {
    await page.goto(TOOLS + '#generate');
    await openTool(page, 'calc', 'calc');
    await page.waitForURL('**/#calc');
    const results = page.locator('#calc-results > div');
    await page.locator('#calc-results', { hasText: '$1,640.49' }).waitFor();
    assert.equal(await results.nth(5).textContent(), '$114,750.00');
    await page.locator('#calc-in').fill('seats = 300\nprice = $45\nseats * price\n15% off prev\n3 +');
    assert.equal(await results.nth(3).textContent(), '$11,475.00');
    assert.match(await page.locator('#calc-status').textContent(), /^Line 5:/);
    await results.nth(2).click();
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), '$13,500.00');
    await page.locator('#calc-col').fill('Amount\n$1,200\n(89.99)\n350.50');
    await page.locator('#calc-col-out', { hasText: '$1,460.51' }).waitFor();
    assert.match(await page.locator('#calc-col-status').textContent(), /3 numbers, 1 non-number cell skipped/);
    await page.locator('#calc-add').click();
    assert.match(await page.locator('#calc-in').inputValue(), /pasted = \$1460\.51\n$/);
    await page.locator('#calc-in').fill('a = 6\na * 7');
    await page.locator('#calc-share').click();
    const shared = await page.evaluate(() => navigator.clipboard.readText());
    const other = await ctx.newPage();
    await other.goto(shared);
    await other.locator('#calc-results', { hasText: '42' }).waitFor();
    await other.close();
  });

  await check('VRAM: key V, default verdict, FP8 on two GPUs, pasted config.json', async () => {
    await page.goto(TOOLS + '#generate');
    await openTool(page, 'vram', 'vram');
    await page.waitForURL('**/#vram');
    await page.locator('#vr-out .verdict.bad', { hasText: '4× H100 80GB would fit' }).waitFor();
    assert.equal(await page.locator('#vr-advanced').getAttribute('open'), null); // advanced starts closed
    assert.equal(await page.locator('#vr-quant').isVisible(), false);
    assert.equal(await page.locator('.vr-grid-head > b').textContent(), '10/15');
    await page.locator('#vr-gpus').selectOption('2');
    assert.notEqual(await page.locator('.vr-grid-head > b').textContent(), '10/15');
    await page.locator('#vr-gpus').selectOption('1');
    await page.locator('.vr-grid-model', { hasText: 'Llama 3.1 8B' }).locator('xpath=following-sibling::button[1]').click();
    assert.equal(await page.locator('#vr-preset').inputValue(), 'llama-3.1-8b');
    await page.locator('#vr-out .vr-banner.ok').waitFor();
    await page.locator('#vr-preset').selectOption('llama-3.3-70b');
    await page.locator('#vram summary', { hasText: 'Advanced settings' }).click();
    await page.locator('#vr-quant').selectOption('bf16');
    await page.locator('#vr-quant').selectOption('fp8');
    await page.locator('#vr-gpus').selectOption('2');
    await page.locator('#vr-kv').selectOption('fp8');
    await page.locator('#vr-out .vr-banner.ok').waitFor();
    assert.equal(await page.locator('.vr-stats b').first().textContent(), '14');
    assert.equal(await page.locator('.vr-option').count(), 6);
    assert.equal(await page.locator('.vr-chart .dot').count(), 8);
    await page.locator('.vr-option', { hasText: '4-bit AWQ' }).filter({ hasText: 'cache FP8' }).click();
    assert.equal(await page.locator('#vr-quant').inputValue(), 'awq4');
    await page.locator('.vr-banner.ok').waitFor();
    await page.locator('#vram summary', { hasText: "Paste a model's config.json" }).click();
    await page.locator('#vr-config').fill(JSON.stringify({ model_type: 'llama', num_hidden_layers: 32, hidden_size: 4096, num_attention_heads: 32, num_key_value_heads: 8, intermediate_size: 14336, vocab_size: 128256, max_position_embeddings: 131072 }));
    await page.locator('#vr-config-apply').click();
    assert.equal(await page.locator('#vr-params').inputValue(), '8.03');
    await page.locator('#vr-out', { hasText: 'pasted config.json' }).waitFor();
    assert.equal(await page.locator('#vram .ai-box').getAttribute('open'), null);
    await page.locator('#vram .ai-box > summary').click();
    await page.locator('#vr-ai-json').fill('```json\n' + JSON.stringify({
      hardware: { gpu_name: 'RTX 3090', memory_gib_per_gpu: 24, count: 2, server: 'llamacpp', usable_fraction: 0.95 },
      workload: { tokens_per_request: 16384, concurrent_requests: 4, kv_cache_dtype: 'q8_0' },
      model: { name: 'Qwen3 32B AWQ', params_billion: 32.8, weight_format: 'awq4', bits_per_weight: 4.6, config: { model_type: 'qwen3', num_hidden_layers: 64, hidden_size: 5120, num_attention_heads: 64, num_key_value_heads: 8, head_dim: 128, intermediate_size: 25600, vocab_size: 151936, max_position_embeddings: 40960 } },
    }) + '\n```');
    await page.locator('#vr-ai-apply').click();
    await page.locator('#vr-ai-result.ok', { hasText: '✓ Filled in. 2× RTX 3090 · Qwen3 32B AWQ · 16k tokens × 4.' }).waitFor();
    assert.equal(await page.locator('#vr-gpu').inputValue(), 'rtx-3090');
    assert.equal(await page.locator('#vr-gpus').inputValue(), '2');
    assert.equal(await page.locator('#vr-ctx').inputValue(), '16384');
    await page.locator('#vr-detail-title', { hasText: 'Qwen3 32B AWQ' }).waitFor();
    // A bad reply changes nothing and gives an error list to paste back to the AI.
    await page.locator('#vr-ai-json').fill('{"hardware": {"memory_gib_per_gpu": "24GB", "count": 2, "server": "vllm"}, "workload": {"tokens_per_request": 8192, "concurrent_requests": 1}, "model": {"weight_format": "q4_k_m", "config": {"num_hidden_layers": 32, "hidden_size": 4096, "num_attention_heads": 32}}}');
    await page.locator('#vr-ai-apply').click();
    await page.locator('#vr-ai-result.bad .ai-report', { hasText: '1. hardware.memory_gib_per_gpu: must be a number, without units. Got "24GB".' }).waitFor();
    await page.locator('#vr-ai-copy-error').waitFor();
    assert.equal(await page.locator('#vr-ctx').inputValue(), '16384');
  });

  await check('Cost: key C, bad JSON rejected, embedding JSON fills in, percentile row, feedback saved', async () => {
    await page.goto(TOOLS + '#generate');
    await openTool(page, 'cost', 'cost');
    await page.waitForURL('**/#cost');
    await page.locator('#co-out-box .co-tiles').waitFor();
    assert.equal(await page.locator('#cost .ai-box').getAttribute('open'), null);
    await page.locator('#cost .ai-box > summary').click();
    await page.fill('#co-ai-json', '{"mode":"generation","model":{"name":"X"},"pricing":{"input_per_mtok":"$3"}}');
    await page.click('#co-ai-apply');
    await page.locator('#co-ai-result.bad .ai-report', { hasText: 'pricing.input_per_mtok: must be a number' }).waitFor();
    await page.locator('#co-ai-copy-error').waitFor();
    await page.fill('#co-ai-json', JSON.stringify({ mode: 'embedding', model: { name: 'embed-small', context_tokens: 8191 }, pricing: { input_per_mtok: 0.02 } }));
    await page.click('#co-ai-apply');
    await page.locator('#co-ai-result.ok', { hasText: 'embed-small' }).waitFor();
    if (await page.locator('#co-out').isVisible()) throw new Error('output tokens still shown in embedding mode');
    await page.locator('#co-out-box tr', { hasText: 'P95' }).click();
    if (await page.inputValue('#co-pc') !== '95') throw new Error('percentile row did not select');
    await page.locator('#co-feedback summary').click();
    await page.fill('#co-fb-note', 'e2e note');
    await page.click('#co-fb-save');
    await page.locator('#co-fb-count', { hasText: '1 on Cost' }).waitFor();
    await page.evaluate(() => localStorage.removeItem('littletools:feedback'));
  });

  await check('SQL imports spreadsheet clipboard cells and CSV files', async () => {
    await page.goto(TOOLS + '#sql');
    const input = page.locator('#csv-text');
    const cells = 'id\tcompany\tnote\tqty\r\n1\tSample, Ltd\t"First line\nSecond line"\t3\r\n2\tAnother Co\t\t\r\n';
    await page.locator('#table-name').fill('spreadsheet_cells');
    await page.evaluate(text => navigator.clipboard.writeText(text), cells);
    await input.selectText();
    await page.keyboard.press('Control+v');
    await page.locator('#sql-import-text').click();
    await page.locator('#sql-schema .sq-name', { hasText: 'spreadsheet_cells' }).waitFor();
    assert.deepEqual(await page.locator('#sql-results td').allTextContents(), [
      '1', 'Sample, Ltd', 'First line\nSecond line', '3', '2', 'Another Co', '', 'NULL',
    ]);

    await page.locator('#csv-format').selectOption('tsv');
    await page.locator('#table-name').fill('uploaded_csv');
    await page.getByText('Import a file', { exact: true }).click();
    await page.locator('#csv-file').setInputFiles({
      name: 'numbers.csv', mimeType: 'text/csv', buffer: Buffer.from('id,note\n7,"with\ta tab"'),
    });
    await page.locator('#sql-schema .sq-name', { hasText: 'uploaded_csv' }).waitFor();
    assert.deepEqual(await page.locator('#sql-results td').allTextContents(), ['7', 'with\ta tab']);
  });

  await check('SQL generates a sample table, exports the full CSV and queries the same rows', async () => {
    await page.goto(TOOLS + '#sql');
    await page.locator('#sq-add-view').click();
    await page.locator('#sq-count').fill('137');
    await page.locator('#sq-generate').click();
    assert.equal(await page.locator('#sq-preview tbody tr').count(), 5);
    const downloading = page.waitForEvent('download');
    await page.locator('#sq-csv').click();
    const file = await downloading;
    const csv = await readFile(await file.path(), 'utf8');
    assert.equal(csv.split('\r\n').length, 138);
    assert.equal(file.suggestedFilename(), 'sample_orders.csv');
    await page.locator('#sq-open').click();
    await page.locator('#query').fill('SELECT COUNT(*) AS generated_count FROM sample_orders;');
    await page.locator('#sql-run').click();
    await page.locator('#sql-results th', { hasText: 'generated_count' }).waitFor();
    assert.equal(await page.locator('#sql-results td').textContent(), '137');
  });

  await check('Mock API: paste routes, create, try, edit, CORS from another origin, delete', async () => {
    await page.goto(TOOLS + '#mock');
    const f = frameOf(page, 'mock.chriscyanya.com');
    await f.locator('#setup-state', { hasText: 'Ready.' }).waitFor();
    await page.waitForFunction(() => document.querySelector('.frame-status[data-for="mock"]').hidden);
    const info = f.locator('#http-help button');
    await info.hover();
    await f.locator('#http-status-reference:popover-open').waitFor();
    await info.click();
    await f.getByRole('searchbox',{name:'Search HTTP status codes'}).fill('403');
    assert.match(await f.locator('.hs-rows').innerText(),/Forbidden/);
    await f.getByRole('button',{name:'4xx Client error'}).click();
    assert.match(await f.locator('.hs-guide').innerText(),/permissions/);
    await f.getByRole('button',{name:'Close HTTP status reference'}).click();
    await f.locator('#http-status-reference').waitFor({state:'hidden'});
    await f.locator('#route-editor summary').click();
    await f.locator('#routes-text').fill('GET,/customers/{\n  "customers":[{"name":"Sample Co","tier":"fixture"}]\n}\nPOST,/orders,201,{"id":"order_fixture"}');
    await f.locator('#routes-apply').click();
    await f.locator('#routes-status', { hasText: 'Loaded 2 endpoints' }).waitFor();
    await f.locator('#routes-text').fill('GET,/invalid,{"body":}');
    await f.locator('#routes-apply').click();
    await f.locator('#routes-status', { hasText: 'Line 1' }).waitFor();
    assert.equal(await f.locator('.endpoint').count(), 2);
    await f.locator('#routes-load').click();
    assert.match(await f.locator('#routes-text').inputValue(), /POST,\/orders,201,\{"id":"order_fixture"\}/);
    const firstTwo = await f.locator('#routes-text').inputValue();
    const thirty = [firstTwo, ...Array.from({length:28}, (_,i)=>'GET,/extra'+i+',200,{"ok":true}')].join('\n');
    await f.locator('#routes-text').fill(thirty);
    await f.locator('#routes-apply').click();
    await f.locator('#routes-status', {hasText:'Loaded 30 endpoints'}).waitFor();
    assert.equal(await f.locator('.endpoint').count(),30);
    assert.equal(await f.locator('#add').isDisabled(),true);
    await f.locator('#routes-text').fill(thirty+'\nGET,/overflow,200,{}');
    await f.locator('#routes-apply').click();
    await f.locator('#routes-status', {hasText:'1 to 30 endpoints'}).waitFor();
    assert.equal(await f.locator('.endpoint').count(),30);
    await f.locator('#create').click();
    await f.locator('#session:not([hidden])').waitFor();
    const base = await f.locator('#base').inputValue();
    assert.match(base, /^https:\/\/mock\.chriscyanya\.com\/m\/[a-f0-9]{32}$/);
    await f.locator('.item', { hasText: '/customers' }).getByRole('button', { name: 'Try' }).click();
    await f.locator('#preview', { hasText: 'HTTP 200' }).waitFor();
    await f.locator('#response-help button').click();
    assert.match(await f.locator('.hs-context').innerText(),/200 OK/);
    await f.getByRole('button',{name:'Close HTTP status reference'}).click();
    assert.match(await f.locator('#preview').textContent(), /"tier": "fixture"/);
    assert.equal(await f.locator('#preview .console-structured').count(),1);
    await f.locator('#preview').getByRole('button',{name:'Raw output'}).click();
    assert.match(await f.locator('#preview .console-raw').textContent(),/"tier":\s*"fixture"/);
    await f.locator('#edit').click();
    await f.locator('.endpoint').first().locator('select').nth(1).selectOption('503');
    await f.locator('.endpoint').first().getByRole('textbox',{name:'JSON response',exact:true}).fill('{"error":"maintenance"}');
    await f.locator('#save').click();
    await f.locator('#state', { hasText: 'Saved.' }).waitFor();
    // A visitor's own app (here: the LittleTools page, a different origin) can call it.
    const r = await page.evaluate(async u => { const x = await fetch(u + '/customers'); return { s: x.status, b: await x.json() }; }, base);
    assert.deepEqual(r, { s: 503, b: { error: 'maintenance' } });
    const post = await page.evaluate(async u => (await fetch(u + '/orders', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer test' }, body: '{}' })).status, base);
    assert.equal(post, 201);
    assert.equal(await page.evaluate(async u => (await fetch(u + '/extra27')).status, base), 200);
    await f.locator('#meta', { hasText: /\d+ \/ 100 requests/ }).waitFor();
    await f.locator('#delete').click();
    await f.locator('#delete').click();
    await f.locator('#setup-state', { hasText: 'Deleted' }).waitFor();
    assert.equal(await page.evaluate(async u => (await fetch(u + '/customers')).status, base), 410);
    assert.ok(siteverify.some(v => v.action === 'create_mock' && v.hostname === 'mock.chriscyanya.com'));
  });

  await check('Webhooks: live redacted JSON tree, pasted sample, and formatted response', async () => {
    await page.goto(TOOLS + '#webhook');
    const f = frameOf(page, 'hooks.chriscyanya.com');
    await f.locator('#setup-state', { hasText: 'Ready.' }).waitFor();
    await f.locator('#http-help button').click();
    await f.getByRole('button',{name:'5xx Server error'}).click();
    assert.match(await f.locator('.hs-rows').innerText(),/503/);
    await f.getByRole('button',{name:'Close HTTP status reference'}).click();
    await ctx.route('https://hooks.chriscyanya.com/create', route => route.fulfill({
      status: 429, headers: { 'Retry-After': '90' },
      json: { error: 'This network reached 10 new webhook URLs this hour. Try again in about 2 minutes.' },
    }), { times: 1 });
    await f.locator('#create').click();
    await f.locator('#setup-error', { hasText: 'Try again in about 2 minutes.' }).waitFor();
    await f.locator('#setup-state', { hasText: 'Ready.' }).waitFor();
    assert.equal(await f.locator('#setup-error').isVisible(), true);
    await f.locator('#mode').selectOption('preview');
    await f.locator('#response').fill('{"reply":{"accepted":true}}');
    await f.locator('#create').click();
    await f.locator('#state', { hasText: 'Listening' }).waitFor();
    const url = await f.locator('#url').inputValue();
    assert.match(url, /^https:\/\/hooks\.chriscyanya\.com\/w\/[a-f0-9]{32}$/);
    const status = await serverPost(url + '?page=2', JSON.stringify({ event: 'order.paid', data: { items: [{ id: 1 }], password: 'hunter2' } }), { 'Content-Type': 'application/json' });
    assert.equal(status, 200);
    await f.locator('#count', { hasText: '1 / 50' }).waitFor();
    const detail = await f.locator('#detail').textContent();
    assert.match(detail, /order\.paid/);
    assert.match(detail, /\[redacted\]/);
    assert.doesNotMatch(detail, /hunter2/);
    const bodyPanel = f.locator('#detail > details').last();
    const tree = bodyPanel.getByRole('region', { name: 'Body preview JSON tree' });
    await tree.locator('.json-number', { hasText: '1' }).waitFor();
    await bodyPanel.getByRole('button', { name: 'Collapse all' }).click();
    assert.equal(await tree.locator('details[open]').count(), 0);
    await bodyPanel.getByRole('button', { name: 'Raw output' }).click();
    assert.match(await bodyPanel.locator('.console-raw').innerText(), /"password":\s*"\[redacted\]"/);
    await bodyPanel.getByRole('button', { name: 'Formatted output' }).click();
    await bodyPanel.getByRole('button', { name: 'Expand all' }).click();
    await tree.locator('.json-number', { hasText: '1' }).waitFor();
    await f.locator('summary', { hasText: 'Edit sample JSON' }).click();
    await f.locator('#sample-body').fill('{"order":}');
    await f.locator('#sample').click();
    await f.locator('#sample-status', { hasText: 'valid JSON sample body' }).waitFor();
    await f.locator('#sample-body').fill('{"event":"fixture.created","order":{"id":42}}');
    await f.locator('#sample').click();
    await f.locator('#count', { hasText: '2 / 50' }).waitFor();
    await f.locator('#sample-result-title', { hasText: 'HTTP 200' }).waitFor();
    await f.locator('#sample-result-title button').click();
    assert.match(await f.locator('.hs-context').innerText(),/200 OK/);
    await f.getByRole('button',{name:'Close HTTP status reference'}).click();
    await f.getByRole('region', { name: 'Sample response JSON tree' }).locator('.json-boolean', { hasText: 'true' }).waitFor();
    await f.getByRole('region', { name: 'Body preview JSON tree' }).locator('.json-number', { hasText: '42' }).waitFor();
  });

  await check('Transfer: send text + a 5 MiB file, receive by code on another browser, download, single use', async () => {
    const other = await context();
    const recv = await other.newPage();
    watch(recv, 'receiver');
    await page.goto(TOOLS + '#paste');
    const a = frameOf(page, 'paste.chriscyanya.com');
    await a.locator('#state', { hasText: 'Ready.' }).waitFor();
    await a.locator('#text').fill('hello from device A');
    const bytes = Buffer.alloc(5 * 1024 * 1024, 7);
    await a.locator('#file').setInputFiles({ name: 'notes.bin', mimeType: 'application/octet-stream', buffer: bytes });
    await a.locator('#go').click();
    await a.locator('#sent:not([hidden])').waitFor({ timeout: 30000 });
    const code = (await a.locator('#code').textContent()).replace(/\s/g, '');
    assert.match(code, /^\d{6}$/);
    await recv.goto(TOOLS + '#paste');
    const b = frameOf(recv, 'paste.chriscyanya.com');
    await b.locator('#receive-tab').click();
    await b.locator('#state', { hasText: 'Ready.' }).waitFor();
    await b.locator('#code-in').fill(code);
    await b.locator('#go').click();
    await b.locator('#received', { hasText: 'hello from device A' }).waitFor({ timeout: 30000 });
    const [download] = await Promise.all([recv.waitForEvent('download'), b.locator('#download').click()]);
    assert.equal(download.suggestedFilename(), 'notes.bin');
    assert.deepEqual(await readFile(await download.path()), bytes);
    await b.locator('#again-receive').click();
    await b.locator('#state', { hasText: 'Ready.' }).waitFor();
    await b.locator('#code-in').fill(code);
    await b.locator('#go').click();
    await b.locator('#state', { hasText: 'already used' }).waitFor();
    await other.close();
  });

  await check('Devices: key D, keys turn green without switching tools, fake camera and mic run, stop on leaving', async () => {
    await page.goto('about:blank'); // a fresh load, so no field or embedded frame from an earlier test still has focus
    await page.goto(TOOLS + '#generate');
    await openTool(page, 'devices', 'devices');
    await page.waitForURL('**/#devices');
    await page.click('#dev-kb');
    for (const k of ['a', '1', 'c', 'Tab', 'Space']) await page.keyboard.press(k);
    assert.equal(new URL(page.url()).hash, '#devices'); // 1 and c went to the test, not the tab router
    assert.equal(await page.textContent('#dev-kb-count'), '5');
    await page.locator('#dev-kb .kb-key.ok[title="KeyA"]').waitFor();
    await page.click('#dev-cam-start');
    await page.waitForFunction(() => document.getElementById('dev-pill-cam').classList.contains('ok'));
    await page.click('#dev-mic-start');
    await page.waitForFunction(() => document.getElementById('dev-pill-mic').classList.contains('ok'));
    await page.click('#dev-mic-rec');
    await page.waitForTimeout(1200);
    await page.click('#dev-mic-rec');
    await page.locator('#dev-mic-play:not([disabled])').waitFor();
    await page.evaluate(() => { location.hash = 'generate'; });
    await page.waitForFunction(() => !document.getElementById('dev-cam-video').srcObject);
  });

  await check('Prompts: key P, save two versions, word diff, history survives reload', async () => {
    await page.evaluate(() => { location.hash = 'generate'; });
    await openTool(page, 'prompts', 'versions');
    await page.waitForURL('**/#prompts');
    await page.fill('#ph-text', 'Answer in English. Be friendly.');
    await page.click('#ph-save');
    await page.fill('#ph-text', 'Answer in French. Be friendly.');
    await page.locator('#ph-stats', { hasText: 'draft' }).waitFor();
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+Enter' : 'Control+Enter');
    await page.locator('#ph-stats', { hasText: 'v1 → v2' }).waitFor();
    assert.equal(await page.textContent('#ph-diff del'), 'English');
    assert.equal(await page.textContent('#ph-diff ins'), 'French');
    await page.reload();
    await page.locator('#ph-prompt option', { hasText: '(2)' }).waitFor({ state: 'attached' });
  });

  await check('HAR: key H, sample, status filter, route, expired-token hint', async () => {
    await page.goto(TOOLS + '#generate');
    await openTool(page, 'har', 'har');
    await page.waitForURL('**/#har');
    assert.equal(await page.locator('#tool-buttons').isVisible(), false);
    await page.locator('#json-heading').waitFor({state:'visible'});
    await page.click('#hr-sample');
    await page.locator('#hr-summary', { hasText: '6errors' }).waitFor();
    assert.match(await page.textContent('.hr-hint'), /Not found/);
    assert.match(await page.textContent('#hr-third-summary'), /No other sites were contacted besides example\.test/);
    await page.click('.hr-seg.hr-4xx');
    assert.equal(await page.locator('#hr-list .hr-row').count(), 4);
    await page.click('#hr-reset');
    await page.click('#hr-routes tr:first-child');
    assert.equal(await page.locator('#hr-list .hr-row').count(), 3);
    await page.click('#hr-reset');
    await page.click('#hr-list .hr-row:has-text("/api/v1/usage")');
    assert.match(await page.textContent('.hr-hint'), /expired 10 min/);
  });

  await check('JSON/HAR: shared navigation, file detection, paste and preserved input', async () => {
    await page.goto(TOOLS + '#json');
    await page.locator('#json-in').fill('{"keep":true}');
    await page.click('#json-format');
    const capture = JSON.stringify({log:{version:'1.2',creator:{name:'test',version:'1'},entries:[]}});
    await page.locator('#json-file').setInputFiles({name:'capture.json',mimeType:'application/json',buffer:Buffer.from(capture)});
    await page.waitForURL('**/#har');
    await page.locator('#hr-view').waitFor({state:'visible'});
    assert.match(await page.textContent('#hr-status'), /capture\.json/);
    await page.locator('[data-json-mode="json"]').click();
    assert.equal(await page.locator('#json-in').inputValue(), '{"keep":true}');
    await page.locator('#json-in').evaluate((el, capture) => {
      const data = new DataTransfer(); data.setData('text/plain',capture);
      el.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));
    }, capture);
    await page.waitForURL('**/#har');
    assert.match(await page.textContent('#hr-status'), /pasted\.har/);
    assert.equal(await page.locator('#har').getAttribute('data-no-history'), '');
    await page.locator('[data-json-mode="json"]').click();
    assert.equal(await page.locator('#json-in').inputValue(), '{"keep":true}');
  });

  await check('XML: shared navigation, live validation, XPath, whitespace and exact download', async () => {
    await openTool(page, 'xml');
    await page.locator('[data-json-mode="json"]').click();
    await page.locator('[data-json-mode="xml"]').click();
    const original='<root><item id="a">One &amp; two</item><item id="b">3</item></root>';
    const valid=()=>page.waitForFunction(()=>document.querySelector('#xml-status').textContent==='Valid XML.');
    await page.fill('#xml-in',original); await valid();
    await page.locator('#xml-tree').waitFor();
    await page.fill('#xml-path','//item/@id');
    assert.equal(await page.textContent('#xml-path-out'),'a\nb');
    await page.click('#xml-view'); assert.match(await page.inputValue('#xml-out'),/\n  <item/);
    await page.click('#xml-minify'); assert.equal(await page.inputValue('#xml-out'),original);
    await page.click('#xml-copy'); assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),original);
    const pending=page.waitForEvent('download'); await page.click('#xml-download');
    const file=await pending; assert.equal(file.suggestedFilename(),'data.xml');
    assert.equal(await readFile(await file.path(),'utf8'),original);
    await page.fill('#xml-in','<root><bad></root>');
    await page.waitForFunction(()=>document.querySelector('#xml-status').dataset.error==='true');
    assert.ok(await page.locator('#xml-download').isDisabled());
    await page.fill('#xml-in','<!DOCTYPE root [<!ENTITY x SYSTEM "https://example.invalid/xxe">]><root>&x;</root>');
    await page.waitForFunction(()=>document.querySelector('#xml-status').textContent.includes('DOCTYPE'));
    const mixed='<root><p>Hello <b>world</b> !</p><keep xml:space="preserve"> <x/> </keep><![CDATA[a<b]]></root>';
    await page.fill('#xml-in',mixed); await valid(); await page.click('#xml-minify');
    assert.equal(await page.inputValue('#xml-out'),mixed);
    await page.locator('#xml-file').setInputFiles({name:'input.xml',mimeType:'application/xml',buffer:Buffer.from('<root xmlns="urn:example"><item>ok</item></root>')});
    await page.waitForFunction(()=>document.querySelector('#xml-in').value.includes('urn:example')); await valid();
    await page.fill('#xml-path','//default:item/text()'); assert.equal(await page.textContent('#xml-path-out'),'ok');
    const saved=await page.inputValue('#xml-in');
    await page.locator('[data-json-mode="json"]').click(); await page.locator('[data-json-mode="xml"]').click();
    assert.equal(await page.inputValue('#xml-in'),saved);
    const max='<r>'+'x'.repeat(1048576-7)+'</r>';
    await page.fill('#xml-in',max); await valid(); await page.click('#xml-minify');
    const pendingMax=page.waitForEvent('download'); await page.click('#xml-download');
    assert.equal(await readFile(await (await pendingMax).path(),'utf8'),max);
    await page.fill('#xml-in',max+' ');
    await page.waitForFunction(()=>document.querySelector('#xml-status').textContent.includes('1 MiB'));
    assert.ok(await page.locator('#xml-download').isDisabled());
    await page.fill('#xml-in',original); await valid();
  });

  await check('JSON: colored native editor, raw/tree switch and exact copy', async () => {
    await page.goto(TOOLS + '#json');
    await page.locator('#json-in').fill('{"name":"sample","n":42,"ok":true,"nil":null}');
    await page.click('#json-format');
    await page.locator('#json-in').locator('..').locator('.json-editor-layer .json-key').first().waitFor();
    assert.equal(await page.locator('#json-in').inputValue(), '{"name":"sample","n":42,"ok":true,"nil":null}');
    await page.getByRole('button', {name:'Show raw',exact:true}).click();
    await page.locator('#json-out').waitFor({state:'visible'});
    // Live auto-format must preserve the user's chosen raw view.
    await page.locator('#json-in').fill('{"name":"sample","n":43,"ok":true,"nil":null}');
    await page.locator('#json-out').locator('..').locator('.json-editor-layer .json-number', {hasText:'43'}).waitFor();
    await page.locator('#json-in').fill('{"name":"sample","n":42,"ok":true,"nil":null}');
    await page.locator('#json-out').locator('..').locator('.json-editor-layer .json-number', {hasText:'42'}).waitFor();
    const parsed=JSON.parse(await page.locator('#json-out').inputValue());
    assert.deepEqual(parsed,{name:'sample',n:42,ok:true,nil:null});
    await page.getByRole('button', {name:'Show tree',exact:true}).click();
    await page.locator('#json-out').locator('..').waitFor({state:'hidden'});
  });

  await check('Endpoint: only relevant auth and REST body controls are visible', async () => {
    await page.goto(TOOLS + '#endpoint');
    await page.locator('#ep-http-help button').click();
    await page.getByRole('button',{name:'No response'}).click();
    assert.match(await page.locator('.hs-rows').innerText(),/DNS/);
    await page.keyboard.press('Escape');
    await page.locator('#http-status-reference').waitFor({state:'hidden'});
    await page.selectOption('#ep-auth','none');
    assert.equal(await page.locator('#ep-secret').isVisible(),false);
    await page.selectOption('#ep-auth','bearer');
    assert.equal(await page.locator('#ep-secret').isVisible(),true);
    assert.equal(await page.locator('#ep-key-name').isVisible(),false);
    await page.selectOption('#ep-auth','key');
    assert.equal(await page.locator('#ep-key-name').isVisible(),true);
    await page.selectOption('#ep-auth','none');
    await page.locator('#endpoint summary',{hasText:'REST request'}).click();
    await page.selectOption('#ep-method','GET');
    assert.equal(await page.locator('#ep-body').isVisible(),false);
    await page.selectOption('#ep-method','POST');
    assert.equal(await page.locator('#ep-body').isVisible(),true);
    await page.locator('#ep-body').fill('{"test":true}');
    await page.locator('#ep-body').locator('..').locator('.json-boolean').waitFor();
  });

  await check('Quick tools: diff, cron, checksum, URL and data', async () => {
    await page.goto(TOOLS+'#diff');
    await page.click('#qd-sample');
    assert.ok(await page.locator('#qd-left del').count());
    assert.ok(await page.locator('#qd-right ins').count());
    await page.goto(TOOLS+'#cron');
    await page.fill('#qc-expression','0 9 * * MON-FRI');
    await page.fill('#qc-start','2026-12-11T09:00:00Z');
    await page.locator('#qc-runs .quick-run').first().locator('time[datetime="2026-12-14T09:00:00.000Z"]').waitFor();
    assert.equal(await page.locator('#qc-runs .quick-run').count(),10);
    await page.goto(TOOLS+'#hash');
    await page.fill('#qh-text','abc');
    await page.click('#qh-run');
    await page.waitForFunction(()=>document.getElementById('qh-result').value.startsWith('ba7816bf'));
    await page.fill('#qh-expected','ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    await page.locator('#qh-match',{hasText:'✓ Match'}).waitFor();
    await page.goto(TOOLS+'#http'); // HTTP defaults to Request
    await page.locator('#endpoint').waitFor();
    assert.equal(await page.locator('#http-heading').isVisible(),true);
    assert.equal(await page.locator('#receive-modes').isVisible(),false);
    await page.locator('[data-http-direction="receive"]').click();
    await page.locator('#mock').waitFor();
    assert.equal(await page.locator('#receive-modes a').count(),3);
    await page.locator('[data-mock-mode="webhook"]').click();
    await page.locator('#webhook').waitFor();
    assert.equal(await page.locator('[data-mock-mode="webhook"][aria-current="page"]').count(),1);
    await page.locator('[data-mock-mode="mcp"]').click();
    await page.locator('#mcp').waitFor();
    await page.locator('[data-http-direction="request"]').click();
    await page.locator('#endpoint').waitFor();
    assert.equal(await page.locator('#ep-http-reference').getAttribute('href'),'https://dumps.chriscyanya.com/explorables/http-status.html');
    await page.goto(TOOLS+'#decode');
    await page.locator('.quick-url > summary').click();
    await page.fill('#ub-source','https://example.com/a?k=1&k=2');
    await page.click('#ub-import');
    assert.equal(await page.locator('#ub-params .url-param').count(),2);
    await page.locator('#ub-params [data-value]').first().fill('a&b');
    assert.equal(await page.inputValue('#ub-result'),'https://example.com/a?k=a%26b&k=2');
    await page.goto(TOOLS+'#data');
    await page.click('#dx-sample');
    await page.fill('#dx-filter','SG');
    await page.locator('#dx-count',{hasText:'2 / 4 rows'}).waitFor();
    assert.equal(await page.locator('#dx-table tbody tr').count(),2);
    await page.click('#dx-copy');
    const output=JSON.parse(await page.evaluate(()=>navigator.clipboard.readText()));
    assert.equal(output.length,2);
    assert.ok(output.every(r=>r.region==='SG'));
  });

  await check('Algorithms: live split, interactive classification and task switching', async () => {
    await page.goto(TOOLS+'#algorithms');
    assert.equal(await page.locator('#al-gallery .al-card:visible').count(),14);
    assert.equal(await page.locator('#al-workspace').isVisible(),false);
    await page.fill('#al-search','money');
    assert.ok(await page.locator('#al-gallery .al-card:visible').count()>=2);
    await page.fill('#al-search','zzzz-no-match');
    assert.equal(await page.locator('#al-empty').isVisible(),true);
    await page.fill('#al-search','');
    await page.locator('#al-gallery [data-mode="split"]').click();
    await page.locator('#al-results .al-tile',{hasText:'Dataset A'}).waitFor();
    assert.match(await page.textContent('#al-results'),/Dataset A7/);
    await page.locator('#al-controls input[type=range]').fill('50');
    assert.match(await page.textContent('#al-results'),/Dataset A5/);
    await page.locator('#al-results button',{hasText:'Copy CSV'}).first().click();
    assert.equal((await page.evaluate(()=>navigator.clipboard.readText())).split('\r\n').length,6);
    for(const mode of ['rank','fuzzy','pref','budget','groups','eval']){
      await page.locator('#al-back').click();await page.locator('#al-gallery [data-mode="'+mode+'"]').click();
      assert.ok(await page.locator('#al-results table').count(),mode+' has results');
    }
    const before=await page.textContent('#al-results .al-matrix');
    await page.locator('#al-controls input[type=range]').fill('80');
    assert.notEqual(await page.textContent('#al-results .al-matrix'),before);
    await page.locator('#al-controls select').first().selectOption('counts');
    assert.equal(await page.locator('#al-source').isVisible(),false);
    assert.match(await page.textContent('#al-results .al-matrix'),/85/);
    await page.locator('#al-back').click();await page.locator('#al-gallery [data-mode="split"]').click();
    assert.equal(await page.locator('#al-controls input[type=range]').inputValue(),'50');
    await page.fill('#al-input','a,b\n1');
    await page.locator('#al-status[data-error="true"]').waitFor();
    assert.equal(await page.locator('#al-results table').count(),0);
  });

  await check('Algorithms: next ROI modes have live controls and export', async () => {
    await page.goto(TOOLS+'#algorithms');
    const results=page.locator('#al-results');
    const choose=async mode=>{if(await page.locator('#al-workspace').isVisible())await page.locator('#al-back').click();await page.locator('#al-gallery [data-mode="'+mode+'"]').click();assert.equal(await page.locator('#al-status').getAttribute('data-error'),'false',mode);assert.ok(await results.locator('button',{hasText:'Copy CSV'}).count(),mode+' export');};
    const change=async (selector,value)=>{const before=await results.textContent();await page.locator(selector).first().fill(value);assert.notEqual(await results.textContent(),before);};
    await choose('availability');await change('#al-controls input[type=range]','2');
    await choose('proportional');await change('#al-controls input[type=number]','101');
    await choose('expense');const before=await results.textContent();await page.locator('#al-controls select').last().selectOption('weighted');assert.notEqual(await results.textContent(),before);
    await choose('voting');const votes=await results.textContent();await page.locator('#al-controls select').last().selectOption('plurality');assert.notEqual(await results.textContent(),votes);
    await choose('monte');await change('#al-controls input[type=number]','650');
    await choose('outlier');await change('#al-controls input[type=range]','5');
    await choose('ab');await change('#al-controls input[type=range]','30');
    await page.locator('#al-results button',{hasText:'Copy CSV'}).first().click();assert.match(await page.evaluate(()=>navigator.clipboard.readText()),/Visitors per arm/);
  });

  await check('IP & Ports: detected address, results and retry after rate limiting', async () => {
    const api = '**/api/ip-ports/';
    const request = { network: { asn: 64500, organization: 'Example Broadband' }, place: { city: 'Portland', postalCode: '97201', country: 'US', timezone: 'America/Los_Angeles' }, edge: { colo: 'PDX', rttMs: 9, httpProtocol: 'HTTP/2' }, headers: { 'user-agent': 'Mozilla/5.0 test' } };
    let connections=0;
    await page.route(api + 'connection', route => route.fulfill({ json: ++connections===1?{ ip: '203.0.113.8', location: 'Portland, US', request }:{ip:'198.51.100.7',location:'Singapore, SG',request:{...request,network:{asn:64501,organization:'M247 Europe'}}} }));
    let checks = 0;
    await page.route(api + 'check?**', route => {
      assert.equal(route.request().method(), 'POST');
      assert.equal(new URL(route.request().url()).searchParams.get('target'), '203.0.113.8');
      return ++checks === 1
        ? route.fulfill({ status: 429, json: { error: 'Try again in a minute.' } })
        : route.fulfill({ json: { target: '203.0.113.8', rows: [{ port: 22, result: 'Timed out' }] } });
    });
    await page.goto(TOOLS + '#ip-ports');
    await page.click('#hl-public');
    await page.locator('#ip-address', { hasText: '203.0.113.8' }).waitFor();
    await page.locator('[data-ip-preset="ai"]').click();assert.equal(await page.inputValue('#ip-ports-list'),'11434, 8000, 1234');
    await page.fill('#ip-ports-list', '22');
    await page.click('#ip-run');
    await page.locator('#ip-status', { hasText: 'Try again' }).waitFor();
    await page.click('#ip-run');
    await page.locator('#ip-rows td', { hasText: 'Timed out' }).waitFor();
    await page.locator('#ex-summary', { hasText: 'Example Broadband (AS64500)' }).waitFor();
    await page.locator('#ex-checks li').first().waitFor();
    await page.locator('#ex-bits', { hasText: /^\d+$/ }).waitFor();
    await page.locator('#ex-groups', { hasText: 'Canvas ID' }).waitFor();
    assert.match(await page.textContent('#ex-groups'), /97201/);
    await page.click('#ex-baseline');await page.locator('#ex-vpn-checks',{hasText:'Public IP unchanged'}).waitFor();
    await page.click('#ip-refresh');await page.locator('#ip-address',{hasText:'198.51.100.7'}).waitFor();
    await page.locator('#ex-vpn-checks',{hasText:'Public IP changed'}).waitFor();
    assert.equal(await page.inputValue('#ip-target'),'198.51.100.7');assert.equal(await page.locator('#ip-results').isVisible(),false);
    assert.match(await page.textContent('#ex-vpn-checks'),/Datacenter or VPN network/);
    await page.click('#ex-baseline-clear');assert.match(await page.textContent('#ex-vpn-checks'),/No baseline comparison/);
    await page.unroute(api + 'connection');
    await page.unroute(api + 'check?**');
  });

  await check('IP & Ports: bounded latency baseline and DNS/PTR lookup',async()=>{
    const endpoint='**/api/ip-ports/connection';let ip='203.0.113.8',requests=0;
    await page.route(endpoint,route=>{requests++;return route.fulfill({json:{ip,request:{edge:{colo:'SIN'}}}});});
    await page.route('https://cloudflare-dns.com/dns-query?**',route=>{const q=new URL(route.request().url()).searchParams;assert.equal(route.request().headers().accept,'application/dns-json');return route.fulfill({headers:{'Access-Control-Allow-Origin':'*'},json:{Status:0,Answer:[{name:q.get('name'),type:q.get('type')==='PTR'?12:1,TTL:60,data:q.get('type')==='PTR'?'host.example.':'192.0.2.1'}]}});});
    // Force a new document: the previous check is already on #ip-ports.
    await page.goto(TOOLS+'?network-test=1#ip-ports');await page.click('#hl-public');await page.locator('#ip-address',{hasText:ip}).waitFor({timeout:10000});
    await page.click('#ip-latency-run');await page.locator('#ip-latency-status',{hasText:'HTTPS timing'}).waitFor();assert.equal(requests,6);assert.match(await page.textContent('#ip-latency-result'),/5\/5/);
    await page.click('#ex-baseline');ip='198.51.100.7';await page.click('#ip-refresh');await page.locator('#ip-address',{hasText:ip}).waitFor();await page.click('#ip-latency-run');await page.locator('#ip-latency-result .ip-compare').waitFor();assert.equal(requests,12);
    await page.fill('#ip-dns-name','example.com');await page.click('#ip-dns-run');await page.locator('#ip-dns-results',{hasText:'192.0.2.1'}).waitFor();
    await page.click('#ip-dns-own');assert.equal(await page.inputValue('#ip-dns-name'),ip);assert.equal(await page.inputValue('#ip-dns-type'),'PTR');await page.click('#ip-dns-run');await page.locator('#ip-dns-results',{hasText:'host.example.'}).waitFor();assert.match(await page.textContent('#ip-dns-results'),/7.100.51.198.in-addr.arpa/);
    await page.fill('#ip-dns-name','not an IP');await page.click('#ip-dns-run');assert.match(await page.textContent('#ip-dns-status'),/valid IPv4 or IPv6/);
    await page.unroute(endpoint);await page.unroute('https://cloudflare-dns.com/dns-query?**');
  });

  await check('Instagram: multi-file exports, searchable results, HTML inert and clear', async () => {
    await page.goto(TOOLS+'#instagram');
    await page.click('#ig-sample');
    assert.equal(await page.textContent('#ig-notBack-count'),'1');
    assert.equal(await page.textContent('#ig-mutual-count'),'2');
    await page.locator('[data-ig-category="fans"]').click();
    assert.match(await page.textContent('#ig-list'),/sample_mina/);
    const follower=n=>({string_list_data:[{value:n}]});
    const files=[
      {name:'followers_1.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify([follower('alice')]))},
      {name:'followers_2.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify([follower('bob')]))},
      {name:'following.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({relationships_following:[follower('alice'),follower('carol')]}))}
    ];
    await page.locator('#ig-files').setInputFiles(files);
    await page.locator('#ig-status',{hasText:'Compared selected files'}).waitFor();
    assert.match(await page.textContent('#ig-list'),/@carol/);
    await page.fill('#ig-search','car');
    await page.click('#ig-copy');
    assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),'carol');
    await page.locator('#ig-files').setInputFiles([files[1],files[2]]);
    await page.locator('#ig-status',{hasText:'Missing or duplicate'}).waitFor();
    assert.equal(await page.locator('#ig-results').isVisible(),false);
    await page.locator('#ig-files').setInputFiles([
      {name:'followers_1.html',mimeType:'text/html',buffer:Buffer.from('<a href="https://www.instagram.com/alice/">alice</a><script>window.igInjected=true</script>')},
      {name:'following.html',mimeType:'text/html',buffer:Buffer.from('<a href="https://www.instagram.com/_u/bob">bob</a>')}
    ]);
    await page.locator('#ig-status',{hasText:'Compared selected files'}).waitFor();
    assert.match(await page.textContent('#ig-list'),/@bob/);
    assert.equal(await page.evaluate(()=>window.igInjected),undefined);
    await page.click('#ig-clear');
    assert.equal(await page.locator('#ig-results').isVisible(),false);
  });

  await check('Security: explicit padded prefix lookup, DNS and OSV results', async () => {
    await page.route('https://api.pwnedpasswords.com/range/**', async r => {
      assert.equal(new URL(r.request().url()).pathname, '/range/5BAA6');
      assert.equal(r.request().headers()['add-padding'], 'true');
      await r.fulfill({headers:{'access-control-allow-origin':'*'},body:'1E4C9B93F3F0682250B6CF8331B7EE68FD8:42'});
    });
    await page.route('https://dns.google/resolve?**', r => r.fulfill({headers:{'access-control-allow-origin':'*'},json:{Status:0,Answer:[]}}));
    await page.route('https://api.osv.dev/v1/query', r => r.fulfill({headers:{'access-control-allow-origin':'*'},json:{vulns:[{id:'OSV-test'}]}}));
    await page.goto(TOOLS+'#security');
    await page.fill('#sec-password','password'); await page.click('#sec-run');
    await page.waitForFunction(()=>document.querySelector('#sec-status').textContent.includes('42'));
    assert.equal(await page.inputValue('#sec-password'),'');
    await page.selectOption('#sec-mode','dns');await page.fill('#sec-domain','example.com');await page.click('#sec-run');
    await page.waitForFunction(()=>document.querySelector('#sec-status').textContent.includes('DNS results'));
    await page.selectOption('#sec-mode','osv');await page.fill('#sec-package','lodash');await page.fill('#sec-version','4.17.20');await page.click('#sec-run');
    await page.waitForFunction(()=>document.querySelector('#sec-status').textContent.includes('1 known advisory'));
    await page.click('#sec-clear');assert.equal(await page.locator('#sec-result').textContent(),'');
  });

  await check('Files: split, join, rename, duplicates, CSV and dummy preparation',async()=>{
    await page.goto(TOOLS+'?files-test=1#files');
    const input=page.locator('#fi-file'),run=()=>page.click('#fi-run'),sample={name:'sample.bin',mimeType:'application/octet-stream',buffer:Buffer.from('abcdefghijk')};
    await input.setInputFiles(sample);await page.selectOption('#fi-method','count');await page.fill('#fi-size','3');await run();
    assert.equal(await page.locator('#fi-results .fi-output').count(),3);
    const [dl]=await Promise.all([page.waitForEvent('download'),page.locator('#fi-results .fi-output button').first().click()]);assert.equal(dl.suggestedFilename(),'sample.bin.part0001-of-0003');assert.equal((await readFile(await dl.path())).toString(),'abcd');
    const [archive]=await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name:'Download all as ZIP'}).click()]);assert.equal(archive.suggestedFilename(),'sample.bin.parts.zip');
    const zip=await import('@zip.js/zip.js');const reader=new zip.ZipReader(new zip.BlobReader(new Blob([await readFile(await archive.path())])));
    const entries=await reader.getEntries();assert.equal(entries.length,4);assert.deepEqual(entries.slice(0,3).map(e=>e.filename),['sample.bin.part0001-of-0003','sample.bin.part0002-of-0003','sample.bin.part0003-of-0003']);
    const contents=await Promise.all(entries.map(e=>e.getData(new zip.TextWriter(),{checkSignature:true})));assert.equal(contents.slice(0,3).join(''),'abcdefghijk');assert.equal(JSON.parse(contents[3]).originalBytes,11);await reader.close();
    await page.selectOption('#fi-mode','join');await input.setInputFiles([['0003','ijk'],['0001','abcd'],['0002','efgh']].map(([n,s])=>({name:'sample.bin.part'+n+'-of-0003',mimeType:'application/octet-stream',buffer:Buffer.from(s)})));await run();
    const [joined]=await Promise.all([page.waitForEvent('download'),page.locator('#fi-results .fi-output button').click()]);assert.equal((await readFile(await joined.path())).toString(),'abcdefghijk');
    await page.selectOption('#fi-mode','rename');await input.setInputFiles(sample);await page.fill('#fi-prefix','new-');await run();assert.match(await page.textContent('#fi-results'),/new-sample.bin/);
    await page.selectOption('#fi-mode','duplicates');await input.setInputFiles([sample,{...sample,name:'copy.bin'}]);await run();await page.locator('#fi-results',{hasText:'1 duplicate group'}).waitFor();
    await page.selectOption('#fi-mode','data-split');await input.setInputFiles({name:'sample.csv',mimeType:'text/csv',buffer:Buffer.from('a,b\n1,"two\nlines"\n3,4')});await page.fill('#fi-rows','1');await run();await page.locator('#fi-results .fi-output').first().waitFor();assert.equal(await page.locator('#fi-results .fi-output').count(),2);
    assert.equal(await page.getByRole('button',{name:'Download all as ZIP'}).isVisible(),true);
    const [csv]=await Promise.all([page.waitForEvent('download'),page.locator('#fi-results .fi-output button').first().click()]);assert.equal((await readFile(await csv.path())).toString(),'a,b\n1,"two\nlines"\n');
    await page.selectOption('#fi-mode','dummy');await page.fill('#fi-dummy-size','10');await page.selectOption('#fi-dummy-unit','1');await run();assert.match(await page.textContent('#fi-results'),/10 B/);
    const [dummy]=await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name:'Save dummy file…'}).click()]);assert.deepEqual(await readFile(await dummy.path()),Buffer.alloc(10));
  });

  await check('Files: PDF selection, ZIP roundtrip, signature and password encryption',async()=>{
    await page.goto(TOOLS+'?file-extra=1#files');const input=page.locator('#fi-file'),run=()=>page.click('#fi-run');
    const {PDFDocument}=await import('pdf-lib');const source=await PDFDocument.create();source.addPage([100,200]);source.addPage([200,300]);source.addPage([300,400]);
    const pdf={name:'sample.pdf',mimeType:'application/pdf',buffer:Buffer.from(await source.save())};
    const getDownload=async()=>{await page.locator('#fi-results .fi-output button').first().waitFor();const [d]=await Promise.all([page.waitForEvent('download'),page.locator('#fi-results .fi-output button').first().click()]);return {name:d.suggestedFilename(),buffer:await readFile(await d.path())};};
    await page.selectOption('#fi-mode','pdf-pages');await input.setInputFiles(pdf);await page.fill('#fi-pdf-pages','3,1');await run();let d=await getDownload();const reordered=await PDFDocument.load(d.buffer);assert.deepEqual(reordered.getPages().map(p=>p.getWidth()),[300,100]);
    await page.selectOption('#fi-mode','pdf-merge');await input.setInputFiles([pdf,{...pdf,name:'second.pdf'}]);await run();d=await getDownload();assert.equal((await PDFDocument.load(d.buffer)).getPageCount(),6);
    const txt={name:'test.txt',mimeType:'text/plain',buffer:Buffer.from('hello file')};
    await page.selectOption('#fi-mode','zip-create');await input.setInputFiles([txt,{...txt,name:'other.txt'}]);await run();d=await getDownload();assert.equal(d.name,'archive.zip');
    await page.selectOption('#fi-mode','zip-extract');await input.setInputFiles({...d,mimeType:'application/zip'});await run();await page.locator('#fi-results .fi-output').first().waitFor();assert.equal(await page.locator('#fi-results .fi-output').count(),2);d=await getDownload();assert.equal(d.buffer.toString(),'hello file');
    await page.selectOption('#fi-mode','inspect');await input.setInputFiles({...pdf,name:'fake.txt'});await run();await page.locator('#fi-results details',{hasText:'Signature'}).waitFor();assert.match(await page.textContent('#fi-results'),/PDF/);
    await page.selectOption('#fi-mode','encrypt');await input.setInputFiles(txt);await page.fill('#fi-password','a long test password');await run();d=await getDownload();assert.equal(d.name,'encrypted.ltenc');assert.equal(await page.inputValue('#fi-password'),'');
    await page.selectOption('#fi-mode','decrypt');await input.setInputFiles({...d,mimeType:'application/octet-stream'});await page.fill('#fi-password','wrong password');await run();await page.locator('#fi-status',{hasText:'Wrong password'}).waitFor();
    await page.fill('#fi-password','a long test password');await run();d=await getDownload();assert.equal(d.name,'test.txt');assert.equal(d.buffer.toString(),'hello file');
  });

  await check('Files: PDF AES-256 protect, change password, unlock, rotate, delete and optimize',async()=>{
    await page.goto(TOOLS+'?pdf-security-test=1#files');
    const {PDFDocument}=await import('pdf-lib'),src=await PDFDocument.create();src.addPage([100,200]);src.addPage([200,300]);src.addPage([300,400]);
    const plain={name:'test.pdf',mimeType:'application/pdf',buffer:Buffer.from(await src.save({useObjectStreams:false}))};
    const input=page.locator('#fi-file'),run=()=>page.click('#fi-run');
    const get=async()=>{const b=page.locator('#fi-results .fi-output button').first();try{await b.waitFor({timeout:30000});}catch(e){throw Error('PDF '+await page.inputValue('#fi-mode')+': '+await page.textContent('#fi-status')+' | '+e.message);}const [dl]=await Promise.all([page.waitForEvent('download'),b.click()]);return {name:dl.suggestedFilename(),mimeType:'application/pdf',buffer:await readFile(await dl.path())};};
    const choose=async(m,f)=>{await page.selectOption('#fi-mode',m);await input.setInputFiles(f);};
    const pw='test password 123!',next='changed password 456!';
    await choose('pdf-protect',plain);await page.fill('#fi-pdf-new-password',pw);await page.fill('#fi-pdf-confirm',pw);await run();const protectedFile=await get();assert.equal(protectedFile.name,'test-protected.pdf');await assert.rejects(PDFDocument.load(protectedFile.buffer));assert.equal(await page.inputValue('#fi-pdf-new-password'),'');
    await choose('pdf-unlock',protectedFile);await page.fill('#fi-pdf-old-password','wrong');await run();await page.waitForFunction(()=>document.querySelector('#fi-status').dataset.error==='true',{},{timeout:30000});assert.match(await page.textContent('#fi-status'),/PDF operation failed/);assert.equal(await page.locator('#fi-results .fi-output').count(),0);
    await choose('pdf-password',protectedFile);await page.fill('#fi-pdf-old-password',pw);await page.fill('#fi-pdf-new-password',next);await page.fill('#fi-pdf-confirm',next);await run();const changed=await get();
    await choose('pdf-unlock',changed);await page.fill('#fi-pdf-old-password',next);await run();const unlocked=await get();assert.equal((await PDFDocument.load(unlocked.buffer)).getPageCount(),3);
    await choose('pdf-rotate',plain);await page.fill('#fi-pdf-edit-pages','2');await run();assert.deepEqual((await PDFDocument.load((await get()).buffer)).getPages().map(p=>p.getRotation().angle),[0,90,0]);
    await choose('pdf-delete',plain);await page.fill('#fi-pdf-edit-pages','2');await run();assert.deepEqual((await PDFDocument.load((await get()).buffer)).getPages().map(p=>p.getWidth()),[100,300]);
    await choose('pdf-compress',plain);await run();const compressed=await get();assert.ok(compressed.buffer.length<=plain.buffer.length);assert.equal((await PDFDocument.load(compressed.buffer)).getPageCount(),3);
  });

  await check('No console or CSP errors across all tools', async () => {
    const real = errors.filter(e => !/favicon|status of (503|410|429) /.test(e)); // These responses are expected in the checks above.
    if (real.length) console.log(real.join('\n'));
    assert.deepEqual(real, []);
  });

  await check('Phone width: frames fit without horizontal scrolling', async () => {
    const phone = await browser.newContext({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true });
    await phone.route('https://challenges.cloudflare.com/turnstile/v0/api.js*', r => r.fulfill({ contentType: 'text/javascript', body: TURNSTILE }));
    const p = await phone.newPage();
    for (const tab of ['mock', 'webhook', 'paste', 'dimensions', 'devices', 'prompts', 'har', 'diff', 'cron', 'hash', 'data', 'algorithms', 'decode', 'instagram', 'ip-ports', 'security', 'files', 'tree', 'color']) {
      await p.goto(TOOLS + '#' + tab);
      if (['mock','webhook','paste'].includes(tab)) await p.waitForFunction(t => document.querySelector('.frame-status[data-for="' + t + '"]').hidden, tab);
      const wide = await p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
      assert.equal(wide, false, tab + ' overflows');
      await p.screenshot({ path: '.wrangler/e2e/phone-' + tab + '.png', fullPage: true });
    }
    await p.goto(TOOLS+'#generate');await p.click('#scratch-toggle');
    assert.equal(await p.locator('#scratch-panel').isVisible(),true);
    assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth+1),false);
    await p.click('#scratch-note-add');await p.fill('#scratch-name','Long note title for testing mobile');await p.locator('#scratch-name').press('Enter');
    assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth+1),false);
    await p.locator('[data-note-index="1"]').dblclick();await p.fill('#scratch-name','Mobile renamed');await p.locator('#scratch-name').press('Enter');
    assert.equal(await p.locator('[data-note-index="1"]').textContent(),'Mobile renamed');
    assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth+1),false);
    await p.click('#scratch-note-add');await p.fill('#scratch-name','mobile.csv');await p.locator('#scratch-name').press('Enter');
    await p.locator('#scratch-table [data-cell="0,0"]').fill('Mobile');
    assert.equal(await p.locator('#scratch-table [data-cell="0,0"]').inputValue(),'Mobile');
    await p.locator('#scratch-table').getByRole('button',{name:'Add column'}).click();
    await p.locator('#scratch-table').getByRole('button',{name:'Add column'}).click();
    assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth+1),false);
    assert.ok(await p.locator('.scratch-table-grid').evaluate(el=>el.scrollWidth>el.clientWidth));

    await p.screenshot({path:'.wrangler/e2e/phone-scratchpad.png',fullPage:true});
    await p.click('#ai-help-toggle');assert.equal(await p.locator('#scratch-panel').isVisible(),false);
    assert.equal(await p.locator('#ai-help-panel').isVisible(),true);
    assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth+1),false);
    await p.screenshot({path:'.wrangler/e2e/phone-ai-help.png',fullPage:true});
    await phone.close();
  });

  for (const tab of ['mock', 'webhook', 'paste']) { await page.goto(TOOLS + '#' + tab); await page.waitForTimeout(800); await page.screenshot({ path: '.wrangler/e2e/desktop-' + tab + '.png', fullPage: true }); }
} finally {
  await browser.close();
  await mf.dispose();
}
const failed = results.filter(r => r[0] === 'FAIL');
console.log('\n' + (results.length - failed.length) + '/' + results.length + ' browser checks passed');
process.exit(failed.length ? 1 : 0);
