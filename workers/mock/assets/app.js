// Mock API page. The owner token lives only in this tab's memory.
import { METHODS, STATUSES, MAX_BYTES, MAX_ENDPOINTS, parseRoutes, formatRoutes } from './endpoints.js?v=2';

import { statusHelp } from './http-status.js?v=1';

const $ = id => document.getElementById(id);
const enc = new TextEncoder();
$('http-help').append(statusHelp());
const AI_PROMPT = `Generate up to ${MAX_ENDPOINTS} LittleTools mock API routes for [describe the API]. Use synthetic JSON fixtures. Return exactly one fenced plain-text code block (opening fence: three backticks followed by text; closing fence: three backticks), containing ONLY routes in METHOD,/path,STATUS,JSON format. Write one complete route on each physical line, with real newline separators. Each response must be compact, valid JSON, with double-quoted JSON keys and strings. Do not add Markdown hard breaks, trailing backslashes, literal newline escape separators, bullets, numbering, CSV quoting, a header row, comments, or prose. Each non-204 line must end at the final character of its JSON value. Before responding, check each JSON body parses independently and every method/path pair is unique. Supported methods: ${METHODS.join(', ')}. Supported statuses: ${STATUSES.join(', ')}. Each path is literal, starts with / and has at most six segments using letters, digits, hyphens, dots, underscores or tildes. Keep total JSON bodies under 16 KiB. Use an empty body for 204.\n\nExample:\nGET,/customers,200,{"customers":[{"id":1,"name":"Sample Co"}]}\nPOST,/orders,201,{"id":"ord_demo_001"}`;
const EXAMPLE = [
  { method: 'GET', path: '/customers', status: 200, body: { customers: [{ id: 1, name: 'Sample Co', status: 'active' }] } },
  { method: 'POST', path: '/orders', status: 201, body: { id: 'ord_demo_001', status: 'created' } },
];
let challenge = '', widget = null, session = null, timer = null, poll = null, busy = false, deleteArmed = false;
const say = (id, t) => { $(id).textContent = t; };
function el(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) if (k in n) n[k] = v; else n.setAttribute(k, v);
  n.append(...kids);
  return n;
}
const opts = (list, value) => list.map(x => el('option', { value: String(x), textContent: String(x), selected: String(x) === String(value) }));

function endpointRow(e = { method: 'GET', path: '/items', status: 200, body: { items: [] } }) {
  const row = el('div', { className: 'endpoint' });
  const method = el('select', { 'aria-label': 'Method' }, ...opts(METHODS, e.method));
  const path = el('input', { value: e.path, spellcheck: false, autocomplete: 'off', 'aria-label': 'Path', placeholder: '/customers' });
  const status = el('select', { 'aria-label': 'Status' }, ...opts(STATUSES, e.status));
  const remove = el('button', { type: 'button', className: 'secondary icon', textContent: '×', title: 'Remove endpoint', 'aria-label': 'Remove endpoint' });
  const body = el('textarea', { rows: 4, spellcheck: false, 'aria-label': 'JSON response', value: e.status === 204 ? '' : JSON.stringify(e.body, null, 2) });
  const note = el('p', { className: 'field-state' });
  remove.onclick = () => { row.remove(); sync(); };
  for (const x of [method, path, status, body]) x.addEventListener('input', sync);
  row.append(el('div', { className: 'line' }, method, path, status, remove), body, note);
  return row;
}

function addRow() {
  if ($('rows').children.length >= MAX_ENDPOINTS) return;
  $('rows').append(endpointRow());
  sync();
}

function replaceRows(list) {
  $('rows').replaceChildren(...list.map(endpointRow));
  sync();
}

// Reads the editor; returns {list} or {error}.
function read() {
  const list = [];
  for (const row of $('rows').children) {
    const [method, path, status] = row.querySelectorAll('select, input');
    const text = row.querySelector('textarea').value.trim(), note = row.querySelector('.field-state');
    const code = Number(status.value);
    let body = null;
    note.textContent = '';
    if (code !== 204) {
      try { body = JSON.parse(text); } catch (e) { note.textContent = 'Invalid JSON: ' + e.message; return { error: 'Fix the highlighted JSON.' }; }
    }
    list.push({ method: method.value, path: path.value.trim(), status: code, body });
  }
  if (!list.length) return { error: 'Add at least one endpoint.' };
  const bytes = enc.encode(JSON.stringify(list.map(e => e.body))).length;
  if (bytes > MAX_BYTES) return { error: 'Responses exceed 16 KiB in total.' };
  return { list, bytes };
}
function sync() {
  const r = read();
  say('bytes', r.list ? r.bytes.toLocaleString() + ' / 16,384 bytes' : '');
  $('add').disabled = busy || $('rows').children.length >= MAX_ENDPOINTS;
  $('create').disabled = busy || !challenge || !!r.error;
  $('save').disabled = busy || !!r.error;
  $('routes-apply').disabled = busy;
  $('routes-load').disabled = busy;
  return r;
}

function routesStatus(message, isError = false) {
  say('routes-status', message);
  $('routes-status').dataset.error = String(isError);
}

function applyRoutes() {
  try {
    const list = parseRoutes($('routes-text').value);
    replaceRows(list);
    routesStatus(`Loaded ${list.length} ${list.length === 1 ? 'endpoint' : 'endpoints'} into the editor.`);
  } catch (error) {
    routesStatus(error.message, true);
  }
}

function loadRoutes() {
  try {
    const { list, error } = read();
    if (error) throw Error(error);
    $('routes-text').value = formatRoutes(list);
    routesStatus('Current endpoints loaded as text.');
  } catch (error) {
    routesStatus(error.message, true);
  }
}

function verification(siteKey) {
  widget = window.turnstile.render('#challenge', {
    sitekey: siteKey, action: 'create_mock',
    callback: t => { challenge = t; sync(); say('setup-state', 'Ready.'); },
    'expired-callback': () => { challenge = ''; sync(); say('setup-state', 'Verification expired.'); },
    'error-callback': () => { challenge = ''; sync(); say('setup-state', 'Verification failed. Reload to retry.'); },
  });
}
async function call(path, method, body) {
  const headers = { 'Content-Type': 'application/json' };
  if (session) headers.Authorization = 'Bearer ' + session.token;
  const r = await fetch(path, { method, headers, body: body ? JSON.stringify(body) : undefined, credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(15000) });
  const v = r.status === 204 ? null : await r.json().catch(() => ({}));
  if (!r.ok) throw Error(v?.error || 'Request failed (' + r.status + ')');
  return v;
}

async function create() {
  const r = sync();
  if (r.error || !challenge) return;
  busy = true; sync(); say('setup-state', 'Creating…');
  try {
    const v = await call('/api/create', 'POST', { challenge, endpoints: r.list });
    session = v;
    show();
  } catch (e) { say('setup-state', e.message); }
  finally {
    busy = false; challenge = '';
    if (widget !== null) window.turnstile.reset(widget);
    sync();
  }
}
const base = () => location.origin + '/m/' + session.id;
const quote = s => "'" + String(s).replace(/'/g, "'\\''") + "'";
function curl(e) {
  const args = ['curl -i -X ' + e.method + ' ' + quote(base() + e.path)];
  if (!['GET', 'DELETE'].includes(e.method)) args.push("-H 'Content-Type: application/json'", "--data '{}'");
  return args.join(' ');
}
async function copy(text, label) {
  try { await navigator.clipboard.writeText(text); say('state', label + ' copied.'); }
  catch { say('state', 'Clipboard unavailable; select and copy manually.'); }
}
async function tryIt(e) {
  say('preview', 'Calling ' + e.method + ' ' + e.path + '…');
  try {
    const r = await fetch(base() + e.path, { method: e.method, credentials: 'omit', cache: 'no-store', headers: e.method === 'GET' || e.method === 'DELETE' ? {} : { 'Content-Type': 'application/json' }, body: e.method === 'GET' || e.method === 'DELETE' ? undefined : '{}', signal: AbortSignal.timeout(10000) });
    const text = await r.text();
    let shown = text;
    try { shown = JSON.stringify(JSON.parse(text), null, 2); } catch {}
    $('response-help').replaceChildren(statusHelp(r.status));
    say('preview', 'HTTP ' + r.status + ' · ' + e.method + ' ' + e.path + '\n\n' + (shown || '(empty body)'));
    const left = r.headers.get('X-Mock-Remaining');
    if (left !== null) { session.count = 100 - Number(left); meta(); }
  } catch { say('preview', 'Request failed. Check your connection.'); }
}
function list() {
  const root = $('list');
  root.replaceChildren();
  for (const e of session.endpoints) {
    root.append(el('div', { className: 'item' },
      el('span', { className: 'method m-' + e.method.toLowerCase(), textContent: e.method }),
      el('code', { textContent: e.path }),
      statusHelp(e.status, String(e.status)),
      el('span', { className: 'grow' }),
      Object.assign(el('button', { type: 'button', className: 'small', textContent: 'Try' }), { onclick: () => tryIt(e) }),
      Object.assign(el('button', { type: 'button', className: 'small secondary', textContent: 'URL' }), { onclick: () => copy(base() + e.path, 'URL') }),
      Object.assign(el('button', { type: 'button', className: 'small secondary', textContent: 'cURL' }), { onclick: () => copy(curl(e), 'cURL') }),
    ));
  }
}
function meta() {
  if (!session) return;
  const left = Math.max(0, Math.ceil((session.expires - Date.now()) / 1000));
  if (!left) return end('Mock API expired.');
  say('meta', session.count + ' / 100 requests · ' + Math.floor(left / 60) + 'm ' + String(left % 60).padStart(2, '0') + 's left');
}
async function refresh() {
  if (!session || document.hidden) return;
  try { Object.assign(session, await call('/api/session/' + session.id, 'GET')); meta(); }
  catch (e) { if (/expired|unknown/.test(e.message)) end('Mock API expired.'); }
}
function show() {
  $('editor').hidden = true; $('session').hidden = false;
  $('base').value = base();
  list(); meta(); say('state', '');
  clearInterval(timer); clearInterval(poll);
  timer = setInterval(meta, 1000);
  poll = setInterval(refresh, 30000);
}
function end(message) {
  clearInterval(timer); clearInterval(poll);
  session = null; deleteArmed = false;
  $('session').hidden = true; $('editor').hidden = false;
  $('create-box').hidden = false; $('save-box').hidden = true;
  say('editor-title', 'Endpoints');
  say('setup-state', message);
  sync();
}
function edit() {
  replaceRows(session.endpoints);
  $('create-box').hidden = true; $('save-box').hidden = false;
  say('editor-title', 'Edit endpoints');
  $('session').hidden = true; $('editor').hidden = false;
  say('setup-state', 'Same URL, new responses. 50 edits per session.');
  sync();
}
async function save() {
  const r = sync();
  if (r.error) return say('setup-state', r.error);
  busy = true; sync();
  try { Object.assign(session, await call('/api/session/' + session.id, 'PUT', { endpoints: r.list })); show(); say('state', 'Saved.'); }
  catch (e) { say('setup-state', e.message); }
  finally { busy = false; sync(); }
}
async function remove() {
  if (!deleteArmed) { deleteArmed = true; say('delete', 'Click again to delete'); setTimeout(() => { deleteArmed = false; say('delete', 'Delete now'); }, 4000); return; }
  try { await call('/api/session/' + session.id, 'DELETE'); } catch {}
  say('delete', 'Delete now');
  end('Deleted. Create another when ready.');
}

$('add').onclick = () => addRow();
$('routes-apply').onclick = applyRoutes;
$('routes-load').onclick = loadRoutes;
$('routes-text').oninput = () => routesStatus('');
$('routes-prompt').onclick = async () => {
  try { await navigator.clipboard.writeText(AI_PROMPT); routesStatus('AI prompt copied.'); }
  catch { routesStatus('Could not copy the prompt. The route format is shown above the editor.', true); }
};
$('create').onclick = create;
$('save').onclick = save;
$('cancel-edit').onclick = show;
$('edit').onclick = edit;
$('delete').onclick = remove;
$('copy-base').onclick = () => copy($('base').value, 'Base URL');
document.addEventListener('visibilitychange', refresh);

replaceRows(EXAMPLE);
(async function init() {
  try {
    const cfg = await fetch('/config', { cache: 'no-store' }).then(r => r.json());
    if (!cfg.enabled) return say('setup-state', 'Mock API is switched off right now.');
    if (!window.turnstile) return say('setup-state', 'Verification could not load. Reload to retry.');
    say('setup-state', 'Complete the check to create.');
    verification(cfg.siteKey);
  } catch { say('setup-state', 'Service unavailable.'); }
})();
