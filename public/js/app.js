import * as dimensions from './labs/dimensions.js?v=2';
// Entry point: wires up every lab and switches between them with the URL hash (#regex, #sql, …).
import * as characters from './labs/characters.js?v=2';
import * as word from './labs/word.js?v=5';
import * as raid from './labs/raid.js?v=16';
import * as color from './labs/color.js?v=3';
import * as gitGraph from './labs/git-graph.js?v=14';
import * as repotree from './labs/repotree.js?v=14';
import * as security from './labs/security.js?v=2';
import * as ipPorts from './labs/ip-ports.js?v=8';
import * as regex from './labs/regex.js?v=6';
import * as sql from './labs/sql.js?v=11';
import * as json from './labs/json.js?v=10';
import * as xml from './labs/xml.js?v=5';
import * as decode from './labs/decode.js?v=6';
import * as endpoint from './labs/endpoint.js?v=13';
import * as generate from './labs/generate.js?v=8';
import * as calc from './labs/calc.js?v=4';
import * as units from './labs/units.js?v=1';
import * as vram from './labs/vram.js?v=12';
import * as cost from './labs/cost.js?v=3';
import * as devices from './labs/devices.js?v=3';
import * as convert from './labs/convert.js?v=4';
import * as prompts from './labs/prompts.js?v=2';
import * as har from './labs/har.js?v=4';

import * as cronPlan from './labs/cron-plan.js?v=7';
import * as quick from './labs/quick.js?v=16';
import * as algorithms from './labs/algorithms.js?v=13';
import * as instagram from './labs/instagram.js?v=2';
import * as scratchpad from './scratchpad.js?v=11';
import * as aiHelp from './ai-help.js?v=6';
import * as files from './labs/files.js?v=8';
import {jsonEditor} from './pretty-json.js?v=3';

const DIFF_MODES = ['words', 'lines', 'json'];
const LABS = ['generate', 'regex', 'sql', 'python', 'json', 'decode', 'mock', 'webhook', 'endpoint', 'paste', 'calc', 'units', 'vram', 'cost', 'dimensions', 'devices', 'convert', 'prompts', 'har', 'mcp', 'diff', 'cron', 'hash', 'data', 'algorithms', 'instagram', 'ip-ports', 'security', 'files', 'tree', 'color', 'raid', 'word', 'characters', 'xml'];

// Mock API, Webhooks and Transfer run on their own isolated origins and are embedded here.
// Frames may report their height; the focused Python frame can also request overlay shortcuts.
const frameTimers = {};
window.addEventListener('message', e => {
  const frame = [...document.querySelectorAll('iframe.tool-frame')].find(f => f.contentWindow === e.source);
  if (!frame || e.origin !== new URL(frame.dataset.src).origin) return;
  if (['littletools:scratchpad-toggle','littletools:ai-help-toggle'].includes(e.data?.type)) {
    if (frame.dataset.lab === 'python' && document.activeElement === frame && !frame.closest('[hidden]')) {
      document.getElementById(e.data.type==='littletools:ai-help-toggle'?'ai-help-toggle':'scratch-toggle').click();
    }
    return;
  }
  if (!['littletools:height', 'littletools:transfer-height'].includes(e.data?.type) || !Number.isFinite(e.data.height)) return;
  if (frame.dataset.lab !== 'python') frame.height = String(Math.max(320, Math.min(2400, Math.ceil(e.data.height))));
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
  if (id === 'inspect') id = 'json';
  if (id === 'web') id = 'color';
  if (id === 'algo') id = 'algorithms';
  if (id === 'ai') id = 'vram'; // AI defaults to Vram.
  if (!LABS.includes(id)) id = LABS[0];
  const diffMode = document.getElementById('qd-mode');
  const diffGroup = ['diff', 'instagram', 'prompts'].includes(id);
  const jsonGroup = ['json', 'xml', 'har'].includes(id);
  const calcGroup = ['calc','units'].includes(id);
  const calcHeader = document.getElementById('calc-heading');
  calcHeader.hidden = !calcGroup;
  if (calcGroup) document.getElementById(id).before(calcHeader);
  for (const link of calcHeader.querySelectorAll('[data-calc-mode]')) {
    if (link.dataset.calcMode === id) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  const aiGroup = ['vram', 'cost'].includes(id);
  const aiHeader = document.getElementById('ai-heading');
  aiHeader.hidden = !aiGroup;
  if (aiGroup) document.getElementById(id).before(aiHeader);
  for (const link of aiHeader.querySelectorAll('[data-ai-mode]')) {
    if (link.dataset.aiMode === id) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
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
  if (id === 'diff') quick.refreshDiff();
  for (const lab of document.querySelectorAll('.lab')) lab.hidden = lab.id !== id;

  updateActiveTool(id);
  aiHelp.setTool(id);
  loadFrame(id);
  quick.show(id);cronPlan.show(id);
  if (id === 'ip-ports') ipPorts.show();
  if (id === 'files') files.show();
  if (id === 'characters') characters.show();
  if (id === 'sql') sql.load(); // the SQLite WASM only downloads when someone opens SQL
}

// Search by the task, not a memorized shortcut. Keep hash routes and lab state intact.
const tools = [
  ['Generate','generate','Passwords, PINs, UUIDs, random numbers and characters','token secrets openssl random'],
  ['Regex','regex','Match, extract or replace text; credential patterns','regular expression secrets aws github ssh'],
  ['SQL','sql','Query tables and CSV data with SQLite','database spreadsheet query'],
  ['Python','python','Run scripts and Jupyter notebooks in one workspace','pyodide pandas numpy script console interpreter playground ipynb notebook jupyter'],
  ['Inspect · JSON','json','Format, minify, inspect and validate JSON','beautify tree parse'],
  ['Inspect · XML','xml','Format, minify, validate and query XML','xpath markup soap tree'],
  ['Inspect · HAR','har','Inspect browser network requests and waterfalls','http capture network latency'],
  ['Decode','decode','Decode JWT, Base64, URLs and timestamps','encode percent unix'],
  ['HTTP · Request','endpoint','Test REST, MCP and model endpoints','api curl load test latency'],
  ['HTTP · Receive · API','mock','Serve a temporary mock API','fake rest server'],
  ['HTTP · Receive · MCP','mcp','Mock an MCP server and inspect tool calls','model context protocol'],
  ['HTTP · Receive · Webhooks','webhook','Capture incoming webhook requests','callback listener'],
  ['Transfer','paste','Share encrypted text or files','paste send upload'],
  ['Calc · Math','calc','Calculate expressions and totals','calculator math budget'],
  ['Calc · Units','units','Convert physical units and data sizes','unit conversion length mass volume temperature speed area time bytes metric imperial'],
  ['AI · Vram','vram','Estimate GPU memory for model serving','llm inference kv cache vram'],
  ['AI · Cost','cost','Estimate LLM and embedding costs','tokens pricing batch'],
  ['Dimensions','dimensions','Compare physical sizes, fit and clearance in 3D','width height length volume boxes measure furniture pc case GLB STL OBJ'],
  ['Devices','devices','Test keyboard, camera, microphone and speakers','webcam mic audio'],
  ['Convert','convert','Convert images, spreadsheets and documents','pdf png jpg csv xlsx markdown'],
  ['Diff','diff','Compare words, lines or JSON','difference text compare'],
  ['Diff · Instagram','instagram','Compare followers and following','unfollow social'],
  ['Diff · Versions','prompts','Compare and save prompt versions','history prompt'],
  ['Cron','cron','Build and visualize recurring schedules','calendar timeline crontab'],
  ['Hash','hash','Hash text and files','checksum digest sha md5'],
  ['Data','data','Explore structured data and statistics','csv table chart'],
  ['Algo','algorithms','Split, sample, rank and allocate groups','algorithms random weighted decision'],
  ['Network','ip-ports','Inspect IP addresses, ports and network policies','tcp dns firewall connection ufw tailscale acl ssh scp rsync homelab'],
  ['Security','security','Inspect and work with security-related data','certificate crypto'],
  ['Files','files','Split, combine and work with files','zip pdf encrypt decrypt'],
  ['Git','git','Visualize Git operations and repository trees','commit branch merge revert'],
  ['Web · Color','color','Pick colors and explore palettes','hex rgb hsl contrast'],
  ['Raid','raid','Plan and simulate storage arrays','nas disk truenas unraid vdev'],
  ['Chars','characters','Copy emoji, rare Unicode symbols, kaomoji, ASCII art and terminal banners','emoji glyph ascii figlet ansi text art unicode border spinner kaomoji'],
  ['Words','word','Count words and inspect text frequency','writing characters sentences filler word counter']
];
const search = document.getElementById('tool-search');
const query = document.getElementById('tool-query');
const results = document.getElementById('tool-results');
const buttonNav = document.getElementById('tool-buttons');
const viewToggle = document.getElementById('tool-view-toggle');
const viewKey = 'littletools.navigation-view';
const groups = {vram:'ai',cost:'ai',json:'inspect',xml:'inspect',har:'inspect',logs:'inspect',color:'web',algorithms:'algo',units:'calc',endpoint:'http',mock:'http',mcp:'http',webhook:'http',instagram:'diff',prompts:'diff',tree:'git'};
const topRoute = id => groups[id] || id;
const seen = new Set();
for (const [name, route] of tools) {
  const group = topRoute(route);
  if (seen.has(group)) continue;
  seen.add(group);
  const link = document.createElement('a');
  link.href = '#' + group;
  link.dataset.navRoute = group;
  link.textContent = ({http:'HTTP',ai:'AI',inspect:'Inspect',web:'Web',calc:'Calc',algo:'Algo'})[group] || name;
  buttonNav.append(link);
}
function updateActiveTool(id) {
  for (const link of buttonNav.children) {
    if (link.dataset.navRoute === topRoute(id)) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
}
let navView = 'search';
try { if (localStorage.getItem(viewKey) === 'buttons') navView = 'buttons'; } catch {}
function setNavView(view) {
  navView = view;
  const buttons = view === 'buttons';
  closeSearch();
  search.hidden = buttons;
  buttonNav.hidden = !buttons;
  document.getElementById('tool-view-label').textContent = buttons ? 'Search' : 'Buttons';
  document.getElementById('tool-view-icon').setAttribute('d', buttons ? 'M21 21l-5-5 M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0z' : 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z');
  viewToggle.title = buttons ? 'Switch to search navigation' : 'Switch to button navigation';
  viewToggle.setAttribute('aria-label', viewToggle.title);
}
viewToggle.addEventListener('click', () => {
  setNavView(navView === 'buttons' ? 'search' : 'buttons');
  try { localStorage.setItem(viewKey, navView); } catch {}
});
setNavView(navView);
function closeSearch() {
  results.hidden = true;
  query.setAttribute('aria-expanded', 'false');
}
function renderSearch() {
  const q = query.value.trim().toLowerCase();
  const terms = q.split(/\s+/).filter(Boolean);
  const matches = tools.filter(t => terms.every(term => t.join(' ').toLowerCase().includes(term)));
  matches.sort((a,b) => Number(b[0].toLowerCase().startsWith(q)) - Number(a[0].toLowerCase().startsWith(q)));
  results.replaceChildren();
  for (const [name, route, description] of matches) {
    const link = document.createElement('a');
    link.href = '#' + route;
    link.dataset.toolRoute = route;
    const title = document.createElement('strong');
    title.textContent = name;
    const detail = document.createElement('span');
    detail.textContent = description;
    link.append(title, detail);
    results.append(link);
  }
  if (!matches.length) {
    const empty = document.createElement('p');
    empty.textContent = 'No matching tools. Try another search.';
    empty.setAttribute('role', 'status');
    results.append(empty);
  }
  results.hidden = false;
  query.setAttribute('aria-expanded', 'true');
}
query.addEventListener('focus', renderSearch);
query.addEventListener('input', renderSearch);
query.addEventListener('click', renderSearch);
search.addEventListener('focusout', e => { if (!search.contains(e.relatedTarget)) closeSearch(); });
document.addEventListener('pointerdown', e => { if (!search.contains(e.target)) closeSearch(); });
results.addEventListener('click', e => {
  const link = e.target.closest('a');
  if (!link) return;
  query.value = '';
  closeSearch();
  // Move focus to the chosen workspace instead of a disappearing result.
  setTimeout(() => {
    const id = link.dataset.toolRoute === 'git' ? 'tree' : link.dataset.toolRoute;
    const headerId = ({vram:'ai-heading',cost:'ai-heading',json:'json-heading',xml:'json-heading',har:'json-heading',calc:'calc-heading',units:'calc-heading'})[id] || id;
    const heading = document.querySelector('#' + headerId + ' h2');
    if (heading) { heading.tabIndex = -1; heading.focus({preventScroll:true}); }
    else query.blur();
  }, 0);
});
search.addEventListener('keydown', e => {
  const links = [...results.querySelectorAll('a')];
  const idx = links.indexOf(document.activeElement);
  if (e.key === 'Escape') { e.preventDefault(); query.focus(); closeSearch(); }
  else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    if (results.hidden) renderSearch();
    const available = [...results.querySelectorAll('a')];
    const next = e.key === 'ArrowDown' ? Math.min(idx + 1, available.length - 1) : idx - 1;
    if (next < 0) query.focus(); else available[next]?.focus();
  } else if (e.key === 'Enter' && e.target === query && !results.hidden && links.length) {
    e.preventDefault(); links[0].click();
  }
});

for (const lab of [ipPorts, regex, sql, json, xml, decode, endpoint, generate, calc, units, vram, cost, dimensions, devices, convert, prompts, har, quick, cronPlan, algorithms, instagram, security, scratchpad, aiHelp, files, repotree, gitGraph, color, raid, word, characters]) lab.init();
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
