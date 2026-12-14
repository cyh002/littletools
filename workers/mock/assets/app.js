import {renderConsole} from './console.js';
import {renderExplorer} from './explorer.js?v=1';
// Mock API page. The owner token lives only in this tab's memory.
import { METHODS, STATUSES, MAX_BYTES, MAX_ENDPOINTS, MAX_DESCRIPTION, MAX_SEQUENCE, endpoints, responseBytes, parseRoutes, formatRoutes } from './endpoints.js?v=5';

import { statusHelp } from './http-status.js?v=1';

const $ = id => document.getElementById(id);
$('http-help').append(statusHelp());
const BASIC_PROMPT = `Generate up to ${MAX_ENDPOINTS} LittleTools mock API routes for [describe the API]. Use synthetic JSON fixtures. Return exactly one fenced plain-text code block (opening fence: three backticks followed by text; closing fence: three backticks), containing ONLY routes in METHOD,/path,STATUS,JSON,DESCRIPTION format (description optional). Write one complete route on each physical line, with real newline separators. Each response must be compact, valid JSON, with double-quoted JSON keys and strings. Do not add Markdown hard breaks, trailing backslashes, literal newline escape separators, bullets, numbering, CSV quoting, a header row, comments, or prose. After the JSON value, optionally append a comma followed by a concise plain-text description (maximum 240 characters, one line; no CSV quoting). For 204 with a description, use METHOD,/path,204,,DESCRIPTION. Before responding, check each JSON body parses independently and every method/path pair is unique. Supported methods: ${METHODS.join(', ')}. Supported statuses: ${STATUSES.join(', ')}. Each path is literal, starts with / and has at most six segments using letters, digits, hyphens, dots, underscores or tildes. Keep total JSON bodies under 16 KiB. Use an empty body for 204.\n\nExample:\nGET,/customers,200,{"customers":[{"id":1,"name":"Sample Co"}]},List customers\nPOST,/orders,201,{"id":"ord_demo_001"},Create order`;
const ADVANCED_PROMPT = 'For advanced failure simulation instead return one fenced JSON array, not route lines. Each endpoint includes method, path, status, body (the first/normal response), optional description (single-line text up to 240 characters), format (json, text, html; raw bodies must be strings), delay (integer ms 0–30000), headers (object; up to 8 safe response headers including Content-Type, Retry-After, WWW-Authenticate and X-RateLimit-*). Sequential mode: mode:"sequential", sequence:[additional response objects with status/body/format/delay/headers], repeat:false (hold last; true loops); 1–5 additional steps. Intermittent mode: mode:"intermittent", probability:30 (integer 0–100), failure:{status,body,format,delay,headers}. Static is default. Maximum '+MAX_ENDPOINTS+' routes and 16 KiB combined bodies. Example: '+JSON.stringify([{method:'GET',path:'/machines',status:503,body:{error:'unavailable'},mode:'sequential',sequence:[{status:200,body:'{broken',format:'text',headers:{'Content-Type':'application/json'}},{status:200,body:{machines:[]},delay:12000}],repeat:false}]);
const AI_PROMPT = BASIC_PROMPT+'\n\n'+ADVANCED_PROMPT;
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

const field = (name, control) => el('label', {className:'failure-field'}, el('span',{textContent:name}), control);
function responseEditor(e, primary = false) {
  const status = el('select', {'aria-label':'Status'}, ...opts(STATUSES,e.status));
  const format = el('select', {'aria-label':'Response format'}, ...opts(['json','text','html'],e.format || 'json'));
  const body = el('textarea',{rows:4,spellcheck:false,'aria-label':'Response body',value:e.status===204?'':!e.format||e.format==='json'?JSON.stringify(e.body,null,2):e.body});
  const delay = el('input',{type:'number',min:0,max:30000,step:1,value:String(e.delay||0),'aria-label':'Delay (ms)'});
  const headers = el('textarea',{rows:2,spellcheck:false,placeholder:'{"Retry-After":"5"}','aria-label':'Response headers',value:e.headers?JSON.stringify(e.headers,null,2):''});
  const extra = el('div',{className:'failure-options'},field('Format',format),field('Delay (ms)',delay),field('Custom headers (JSON object)',headers));
  const syncBody = () => {body.hidden = Number(status.value)===204; body.setAttribute('aria-label',format.value==='json'?'JSON response':'Raw response');};
  status.addEventListener('input',syncBody); format.addEventListener('input',syncBody); syncBody();
  const readResponse = () => {
    const code = Number(status.value);
    let value = null;
    if (code!==204) {
      if (format.value==='json') {try {value=JSON.parse(body.value);} catch(e) {throw Error('Invalid JSON: '+e.message);}}
      else value=body.value;
    }
    return {status:code,body:value,format:format.value,delay:Number(delay.value),headers:headers.value.trim()?JSON.parse(headers.value):{}};
  };
  return {status,body,extra,read:readResponse};
}
function endpointRow(e = {method:'GET',path:'/items',status:200,body:{items:[]}}) {
  const row = el('div',{className:'endpoint'});
  const method = el('select',{'aria-label':'Method'},...opts(METHODS,e.method));
  const path = el('input',{value:e.path,spellcheck:false,autocomplete:'off','aria-label':'Path',placeholder:'/customers'});
  const description = el('input',{value:e.description||'',maxLength:MAX_DESCRIPTION,autocomplete:'off','aria-label':'Route description',placeholder:'Description (optional)'});
  const main = responseEditor(e,true);
  const remove = el('button',{type:'button',className:'secondary icon',textContent:'×',title:'Remove endpoint','aria-label':'Remove endpoint'});
  const note=el('p',{className:'field-state'});
  const summary=el('summary',{textContent:'Failure Simulation'});
  const mode=el('select',{'aria-label':'Response behaviour'},...opts(['static','sequential','intermittent'],e.mode||'static'));
  const repeat=el('input',{type:'checkbox',checked:!!e.repeat});
  const probability=el('input',{type:'number',min:0,max:100,step:1,value:String(e.probability??30),'aria-label':'Failure probability (%)'});
  const seq=el('div',{className:'failure-steps'}), sequence=[];
  const add=el('button',{type:'button',className:'secondary small',textContent:'+ Response'});
  const renumber=()=>{sequence.forEach((x,i)=>{x.label.textContent='Response '+(i+2);x.del.disabled=sequence.length<=1;});add.disabled=sequence.length>=MAX_SEQUENCE;};
  function step(value={status:200,body:{ok:true}}){
    const editor=responseEditor(value),label=el('strong'),del=el('button',{type:'button',className:'small secondary',textContent:'Remove'});
    const card=el('div',{className:'failure-step'},el('div',{className:'head'},label,del),field('Status',editor.status),editor.body,editor.extra);
    const item={editor,label,card,del};sequence.push(item);seq.append(card);renumber();
    del.onclick=()=>{if(sequence.length<=1)return;sequence.splice(sequence.indexOf(item),1);card.remove();renumber();sync();};
  }
  for(const v of e.sequence||[{status:200,body:{ok:true}}])step(v);
  add.onclick=()=>{if(sequence.length<MAX_SEQUENCE){step();sync();}};
  const sequential=el('div',{},el('p',{className:'muted',textContent:'The main response is step 1. Additional steps run in order.'}),seq,add,el('label',{className:'failure-repeat'},repeat,' Repeat from beginning (otherwise hold final response)'));
  const failure=responseEditor(e.failure||{status:503,body:{error:'Unavailable'}});
  const intermittent=el('div',{},field('Failure probability (%)',probability),el('strong',{textContent:'Failure response'}),field('Status',failure.status),failure.body,failure.extra);
  const details=el('details',{className:'failure-config'},summary,field('Behaviour',mode),main.extra,sequential,intermittent);
  const showMode=()=>{sequential.hidden=mode.value!=='sequential';intermittent.hidden=mode.value!=='intermittent';};
  mode.addEventListener('input',showMode);showMode();
  row.readEndpoint=()=>({method:method.value,path:path.value.trim(),description:description.value,...main.read(),mode:mode.value,...(mode.value==='sequential'?{sequence:sequence.map(x=>x.editor.read()),repeat:repeat.checked}:mode.value==='intermittent'?{probability:Number(probability.value),failure:failure.read()}: {})});
  row.updateSummary=()=>{let text='Failure Simulation';try {const v=row.readEndpoint();const flags=indicators(v);if(flags.length)text+=' · '+flags.join(' · ');}catch{}summary.textContent=text;};
  row.addEventListener('input',sync);remove.onclick=()=>{row.remove();sync();};
  row.append(el('div',{className:'line'},method,path,main.status,remove),description,main.body,details,note);
  row.updateSummary();return row;
}
function indicators(e) {
  const steps=[e,...(e.sequence||[]),...(e.failure?[e.failure]:[])];
  const delay=Math.max(...steps.map(x=>x.delay||0));
  return [...(e.mode==='sequential'?['Sequence: '+(e.sequence.length+1)+' responses']:[]),...(e.mode==='intermittent'?['Failure probability: '+e.probability+'%']:[]),...(delay?['Delay: '+delay/1000+'s']:[]),...(steps.some(x=>x.format&&x.format!=='json')?['Raw response']:[])];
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
  const list=[];
  let error;
  for(const row of $('rows').children){
    const note=row.querySelector('.field-state');note.textContent='';row.updateSummary();
    try {list.push(row.readEndpoint());} catch(e) {note.textContent=e.message;error=e.message;}
  }
  if(error)return {error};
  try {const clean=endpoints(list);return {list:clean,bytes:responseBytes(clean)};}catch(e){return {error:e.message};}
}
function sync() {
  const r = read();
  say('bytes', r.list ? r.bytes.toLocaleString() + ' / 16,384 bytes' : r.error || '');
  $('add').disabled = busy || $('rows').children.length >= MAX_ENDPOINTS;
  $('create').disabled = busy || !challenge || !!r.error;
  $('save').disabled = busy || !!r.error;
  $('routes-apply').disabled = busy;
  $('routes-load').disabled = busy;
  if ($('draft-explorer').open) updateDraftExplorer(r);
  return r;
}

let draftExplorerKey;
function updateDraftExplorer(r = read()) {
  const url=session?base():location.origin+'/m/YOUR_MOCK_ID';
  const key=JSON.stringify([url,r.list||r.error]);
  if(key===draftExplorerKey)return;
  draftExplorerKey=key;
  if(r.error) $('draft-explorer-content').textContent='Fix the endpoint configuration to preview: '+r.error;
  else renderExplorer($('draft-explorer-content'),r.list,url);
}
$('draft-explorer').addEventListener('toggle',()=>{if($('draft-explorer').open)updateDraftExplorer();});
$('session-explorer').addEventListener('toggle',()=>{if($('session-explorer').open&&session)renderExplorer($('session-explorer-content'),session.endpoints,base());});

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
  renderConsole($('preview'), 'Calling ' + e.method + ' ' + e.path + '…');
  try {
    const r = await fetch(base() + e.path, { method: e.method, credentials: 'omit', cache: 'no-store', headers: e.method === 'GET' || e.method === 'DELETE' ? {} : { 'Content-Type': 'application/json' }, body: e.method === 'GET' || e.method === 'DELETE' ? undefined : '{}', signal: AbortSignal.timeout(35000) });
    const text = await r.text();
    $('response-help').replaceChildren(statusHelp(r.status));
    renderConsole($('preview'), 'HTTP ' + r.status + ' · ' + e.method + ' ' + e.path + '\n\n' + (text || '(empty body)'));
    const left = r.headers.get('X-Mock-Remaining');
    if (left !== null && session) { session.count = Math.max(session.count,100 - Number(left)); meta(); }
  } catch (e) { renderConsole($('preview'), e.name + ': ' + e.message); }
  await refresh();
}
function list() {
  const root = $('list');
  root.replaceChildren();
  for (const e of session.endpoints) {
    root.append(el('div', { className: 'item' },
      el('span', { className: 'method m-' + e.method.toLowerCase(), textContent: e.method }),
      el('code', { textContent: e.path }),
      statusHelp(e.status, String(e.status)),
      ...indicators(e).map(text=>el('span',{className:'muted',textContent:text})),
      ...(e.mode==='sequential'?[el('span',{className:'muted','data-position':e.method+' '+e.path}),Object.assign(el('button',{type:'button',className:'small secondary',textContent:'Reset sequence'}),{onclick:()=>resetSequence(e)})]:[]),
      el('span', { className: 'grow' }),
      Object.assign(el('button', { type: 'button', className: 'small', textContent: 'Try' }), { onclick: () => tryIt(e) }),
      Object.assign(el('button', { type: 'button', className: 'small secondary', textContent: 'URL' }), { onclick: () => copy(base() + e.path, 'URL') }),
      Object.assign(el('button', { type: 'button', className: 'small secondary', textContent: 'cURL' }), { onclick: () => copy(curl(e), 'cURL') }),
      ...(e.description?[el('span',{className:'route-description',textContent:e.description})]:[]),
    ));
  }
}
async function resetSequence(e){
  try {Object.assign(session,await call('/api/session/'+session.id,'PATCH',{key:e.method+' '+e.path}));meta();history();say('state','Sequence reset.');}
  catch(error){say('state',error.message);}
}
function history(){
  for(const node of $('list').querySelectorAll('[data-position]')){
    const endpoint=session.endpoints.find(e=>e.method+' '+e.path===node.dataset.position);
    if(endpoint)node.textContent='Next: '+((session.positions?.[node.dataset.position]||0)+1)+'/'+(endpoint.sequence.length+1);
  }
  $('history').replaceChildren(...(session.history||[]).slice().reverse().map(h=>el('div',{className:'history-row',textContent:'#'+h.number+' · '+h.endpoint+' · '+h.choice+' · HTTP '+h.status+(h.delay?' · '+h.delay/1000+'s delay':'')})));
}
function meta() {
  if (!session) return;
  const left = Math.max(0, Math.ceil((session.expires - Date.now()) / 1000));
  if (!left) return end('Mock API expired.');
  say('meta', session.count + ' / 100 requests · ' + Math.floor(left / 60) + 'm ' + String(left % 60).padStart(2, '0') + 's left');
}
async function refresh(force = false) {
  if (!session || (!force && document.hidden)) return;
  const active=session;
  try { const v=await call('/api/session/' + active.id, 'GET'); if(session!==active||v.count<active.count||v.edits<(active.edits||0))return; Object.assign(active,v); meta(); history(); }
  catch (e) { if (/expired|unknown/.test(e.message)) end('Mock API expired.'); }
}
function show() {
  $('editor').hidden = true; $('session').hidden = false;
  $('base').value = base();
  list(); meta(); history(); say('state', '');
  if ($('session-explorer').open) renderExplorer($('session-explorer-content'),session.endpoints,base());
  clearInterval(timer); clearInterval(poll);
  timer = setInterval(meta, 1000);
  poll = setInterval(refresh, 30000);
}
function end(message) {
  clearInterval(timer); clearInterval(poll);
  session = null; deleteArmed = false;
  $('session-explorer').open=false; $('session-explorer-content').replaceChildren();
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
$('refresh-history').onclick = () => refresh(true);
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

// Explicit read-only page context for the trusted parent. No session credentials or raw request data.
window.addEventListener('message',e=>{
 if(window===parent||e.source!==parent||e.origin!=='https://tools.chriscyanya.com'||e.data?.type!=='littletools:context-request'||typeof e.data.id!=='string'||!/^[a-f0-9-]{36}$/i.test(e.data.id))return;
 const fields=(()=>{const rows=[...$('rows').children];const methods=[],statuses=[];
 for(const row of rows){const method=row.querySelector('.line select[aria-label="Method"]')?.value,status=Number(row.querySelector('.line select[aria-label="Status"]')?.value);if(METHODS.includes(method))methods.push(method);if(STATUSES.includes(status))statuses.push(status);}
 return {routeCount:rows.length,routeMethods:methods.join(', '),routeStatuses:statuses.join(', '),active:!!session};})();
 parent.postMessage({type:'littletools:context-response',id:e.data.id,fields},e.origin);
});
