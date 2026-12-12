// Entry point: wires up every lab and switches between them with the URL hash (#regex, #sql, …).
import * as word from './labs/word.js?v=5';
import * as raid from './labs/raid.js?v=16';
import * as color from './labs/color.js?v=3';
import * as gitGraph from './labs/git-graph.js?v=14';
import * as repotree from './labs/repotree.js?v=14';
import * as security from './labs/security.js?v=2';
import * as ipPorts from './labs/ip-ports.js?v=7';
import * as regex from './labs/regex.js?v=6';
import * as sql from './labs/sql.js?v=11';
import * as json from './labs/json.js?v=10';
import * as xml from './labs/xml.js?v=5';
import * as decode from './labs/decode.js?v=6';
import * as endpoint from './labs/endpoint.js?v=9';
import * as generate from './labs/generate.js?v=8';
import * as calc from './labs/calc.js?v=4';
import * as vram from './labs/vram.js?v=12';
import * as cost from './labs/cost.js?v=3';
import * as devices from './labs/devices.js?v=3';
import * as convert from './labs/convert.js?v=4';
import * as prompts from './labs/prompts.js?v=2';
import * as har from './labs/har.js?v=4';

import * as cronPlan from './labs/cron-plan.js?v=7';
import * as quick from './labs/quick.js?v=10';
import * as algorithms from './labs/algorithms.js?v=7';
import * as instagram from './labs/instagram.js?v=2';
import * as scratchpad from './scratchpad.js?v=5';
import * as files from './labs/files.js?v=8';
import {jsonEditor} from './pretty-json.js?v=3';

const DIFF_MODES = ['words', 'lines', 'json'];
const LABS = ['generate', 'regex', 'sql', 'json', 'decode', 'mock', 'webhook', 'endpoint', 'paste', 'calc', 'vram', 'cost', 'devices', 'convert', 'prompts', 'har', 'mcp', 'diff', 'cron', 'hash', 'data', 'algorithms', 'instagram', 'ip-ports', 'security', 'files', 'tree', 'color', 'raid', 'word', 'xml'];

// Mock API, Webhooks and Transfer run on their own isolated origins and are embedded here.
// A frame may only tell us its height; anything else is ignored.
const frameTimers = {};
window.addEventListener('message', e => {
  const frame = [...document.querySelectorAll('iframe.tool-frame')].find(f => f.contentWindow === e.source);
  if (!frame || e.origin !== new URL(frame.dataset.src).origin) return;
  if (!['littletools:height', 'littletools:transfer-height'].includes(e.data?.type) || !Number.isFinite(e.data.height)) return;
  frame.height = String(Math.max(320, Math.min(2400, Math.ceil(e.data.height))));
  clearTimeout(frameTimers[frame.dataset.lab]);
  document.querySelector('.frame-status[data-for="' + frame.dataset.lab + '"]').hidden = true;
});
function loadFrame(id) {
  const frame = document.querySelector('iframe.tool-frame[data-lab="' + id + '"]');
  if (!frame || frame.src) return;
  frame.src = frame.dataset.src;
  frameTimers[id] = setTimeout(() => {
    const status = document.querySelector('.frame-status[data-for="' + id + '"]');
    if (!status.hidden) status.textContent = 'This tool did not load. Reload the page to try again.';
  }, 12000);
}
function show() {
  // The hash can carry lab state after a "?", e.g. #regex?p=…
  let id = location.hash.slice(1).split('?')[0];
  if (id === 'repotree' || id === 'git') id = 'tree'; // Legacy bookmark.
  if (id === 'http') id = 'endpoint'; // HTTP defaults to Request.
  if (!LABS.includes(id)) id = LABS[0];
  const diffMode = document.getElementById('qd-mode');
  const diffGroup = ['diff', 'instagram', 'prompts'].includes(id);
  const jsonGroup = ['json', 'xml', 'har'].includes(id);
  const receiveGroup = ['mock', 'mcp', 'webhook'].includes(id);
  const httpGroup = receiveGroup || id === 'endpoint';
  if (id === 'diff') {
    const requested = new URLSearchParams(location.hash.split('?')[1] || '').get('mode');
    diffMode.value = DIFF_MODES.includes(requested) ? requested : (DIFF_MODES.includes(diffMode.value) ? diffMode.value : 'lines');
  } else if (id === 'instagram') diffMode.value = 'instagram';
  else if (id === 'prompts') diffMode.value = 'versions';
  const groupHeader = document.getElementById('diff-heading');
  const httpHeader = document.getElementById('http-heading');
  const receiveModes = document.getElementById('receive-modes');
  groupHeader.hidden = !diffGroup;
  const jsonHeader = document.getElementById('json-heading');
  jsonHeader.hidden = !jsonGroup;
  if (jsonGroup) document.getElementById(id).before(jsonHeader);
  for (const link of jsonHeader.querySelectorAll('[data-json-mode]')) {
    if (link.dataset.jsonMode === id) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  httpHeader.hidden = !httpGroup;
  receiveModes.hidden = !receiveGroup;
  if (diffGroup) document.getElementById(id).before(groupHeader);
  if (httpGroup) document.getElementById(id).before(httpHeader);
  for (const link of httpHeader.querySelectorAll('[data-http-direction]')) {
    if (httpGroup && link.dataset.httpDirection === (receiveGroup ? 'receive' : 'request')) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  for (const link of receiveModes.querySelectorAll('[data-mock-mode]')) {
    if (link.dataset.mockMode === id) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  const navId = diffGroup ? 'diff' : httpGroup ? 'http' : jsonGroup ? 'json' : id;
  if (id === 'diff') quick.refreshDiff();
  for (const lab of document.querySelectorAll('.lab')) lab.hidden = lab.id !== id;
  for (const t of document.querySelectorAll('[data-tab]')) {
    if (t.dataset.tab === navId) {
      t.setAttribute('aria-current', 'page');
      t.scrollIntoView({ block: 'nearest', inline: 'nearest' }); // keeps the key visible in the phone's scrolling row
    }
    else t.removeAttribute('aria-current');
  }
  loadFrame(id);
  quick.show(id);cronPlan.show(id);
  if (id === 'ip-ports') ipPorts.show();
  if (id === 'files') files.show();
  if (id === 'sql') sql.load(); // the SQLite WASM only downloads when someone opens SQL
}

// Number keys 1-9, 0 (the tenth), V, C, D, X, P and H jump between labs, unless you're typing in a field
// or testing keys on the Devices keyboard.
document.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName) || document.activeElement?.closest?.('[data-capture-keys]')) return;
  if (e.key === 'v' || e.key === 'V') { location.hash = 'vram'; return; }
  if (e.key === 'c' || e.key === 'C') { location.hash = 'cost'; return; }
  if (e.key === 'd' || e.key === 'D') { location.hash = 'devices'; return; }
  if (e.key === 'x' || e.key === 'X') { location.hash = 'convert'; return; }
  if (e.key === 'p' || e.key === 'P') { location.hash = 'prompts'; return; }
  if (e.key === 'h' || e.key === 'H') { location.hash = 'har'; return; }
  if (e.key === 'm' || e.key === 'M') { location.hash = 'mcp'; return; }
  const quickKeys={f:'diff',n:'cron',b:'hash',t:'data',a:'algorithms',i:'instagram',u:'ip-ports',s:'security',l:'files',r:'git',k:'color',j:'raid'};
  if (Object.hasOwn(quickKeys,e.key.toLowerCase())) { location.hash=quickKeys[e.key.toLowerCase()]; return; }
  if (!/^\d$/.test(e.key)) return;
  const n = e.key === '0' ? 10 : Number(e.key);
  if (n >= 1 && n <= LABS.length) location.hash = LABS[n - 1];
});

for (const lab of [ipPorts, regex, sql, json, xml, decode, endpoint, generate, calc, vram, cost, devices, convert, prompts, har, quick, cronPlan, algorithms, instagram, security, scratchpad, files, repotree, gitGraph, color, raid, word]) lab.init();
for (const id of ['vr-ai-json','vr-config','co-ai-json']) jsonEditor(document.getElementById(id));
document.getElementById('qd-mode').addEventListener('change', e => {
  const mode = e.target.value;
  location.hash = mode === 'instagram' ? 'instagram' : mode === 'versions' ? 'prompts' : 'diff?mode=' + mode;
});
// Recognize complete HAR captures before handing them to the general JSON
// editor, so imported capture content never enters JSON copy history.
const jsonInput = document.getElementById('json-in');
const jsonFile = document.getElementById('json-file');
function isHarText(text) {
  try { return Array.isArray(JSON.parse(text.replace(/^\uFEFF/, '') )?.log?.entries); }
  catch { return false; }
}
function openHar(text, name) {
  location.hash = 'har';
  show(); // Make the waterfall visible before it measures its width.
  har.load(text, name);
}
async function openJsonFile(file) {
  if (!file) return;
  try {
    const text = await file.text();
    if (/\.har$/i.test(file.name) || isHarText(text)) openHar(text, file.name);
    else {
      jsonInput.value = text.replace(/^\uFEFF/, '');
      jsonInput.dispatchEvent(new Event('input', { bubbles: true }));
      document.getElementById('json-format').click();
    }
  } catch {
    document.getElementById('json-status').textContent = 'Could not read the file.';
  }
}
document.getElementById('json-open').onclick = () => jsonFile.click();
jsonFile.addEventListener('change', () => { const file = jsonFile.files[0]; jsonFile.value = ''; openJsonFile(file); });
jsonInput.addEventListener('paste', e => {
  const text = e.clipboardData?.getData('text/plain');
  if (text && isHarText(text)) { e.preventDefault(); openHar(text, 'pasted.har'); }
});
const jsonPanel = document.getElementById('json');
jsonPanel.addEventListener('dragover', e => { if (Array.from(e.dataTransfer?.types || []).includes('Files')) e.preventDefault(); });
jsonPanel.addEventListener('drop', e => {
  const file = e.dataTransfer?.files[0];
  if (file) { e.preventDefault(); openJsonFile(file); }
});
window.addEventListener('hashchange', show);
show();

// Deployed build, so production can be checked against GitHub.
fetch('/version.json', { cache: 'no-store' }).then(r => r.ok ? r.json() : null).then(v => {
  if (v?.sha) document.getElementById('version').textContent = v.sha.slice(0, 7);
}).catch(() => {});
