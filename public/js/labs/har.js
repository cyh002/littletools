// HAR: drop a browser network export and see what failed, on which route, and why. Nothing leaves the tab.
import { $, el, status, copyWithFeedback, download } from '../ui.js?v=4';
import { jsonPre } from '../pretty-json.js?v=3';
import {
  parseHar, groupRoutes, lanes, isError, CLASSES, findSecrets, redactHar, mask, hint, bearerInfo, requestIds,
  scrubText, toCurl, toPython, toTicket, duration, bytes, sampleHar, thirdParties,
} from './har-core.js?v=3';

const LABEL = { '2xx': '2xx ok', '3xx': '3xx redirect', '4xx': '4xx client', '5xx': '5xx server', fail: 'no response' };
const SVG = 'http://www.w3.org/2000/svg';
const svgEl = (tag, attrs = {}) => { const n = document.createElementNS(SVG, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); return n; };

let har = null, data = null, secrets = [], fileName = 'capture.har';
const state = { classes: new Set(), search: '', host: '', apiOnly: true, errorsOnly: false, window: null, route: null, only: null, selected: null };

// ---------- Filtering ----------

function passes(e, skip = '') {
  if (state.apiOnly && e.static) return false;
  if (skip !== 'cls' && state.errorsOnly && !isError(e)) return false;
  if (skip !== 'cls' && state.classes.size && !state.classes.has(e.cls)) return false;
  if (state.host && e.host !== state.host) return false;
  if (state.search) {
    const s = state.search.toLowerCase();
    if (!(e.method + ' ' + e.url + ' ' + e.status).toLowerCase().includes(s)) return false;
  }
  if (skip !== 'window' && state.window && (e.start + Math.max(e.time, 1) < state.window[0] || e.start > state.window[1])) return false;
  if (skip !== 'route' && state.route && e.method + ' ' + e.host + e.template !== state.route) return false;
  if (state.only && !state.only.set.has(e.i)) return false;
  return true;
}
const visible = (skip) => data.entries.filter(e => passes(e, skip));

// ---------- Rendering ----------

function render() {
  if (!data) return;
  renderSummary();
  renderBar();
  renderWaterfall();
  renderRoutes();
  renderList();
  renderDetail();
  renderSecrets();
  renderThirdParties();
  renderChips();
}

function renderThirdParties() {
  const t = thirdParties(data.entries);
  $('hr-third-count').textContent = t.sites.length + (t.sites.length === 1 ? ' site' : ' sites');
  $('hr-third-summary').textContent = t.sites.length
    ? (t.first ? 'Page site: ' + t.first + '. ' : '') + t.trackers + ' known tracker' + (t.trackers === 1 ? '' : 's') + ', ' + t.cookies + ' cookie' + (t.cookies === 1 ? '' : 's') + ' set by other sites.'
    : 'No other sites were contacted' + (t.first ? ' besides ' + t.first : '') + '.';
  $('hr-third').replaceChildren(...t.sites.map(s => {
    const tr = el('tr', '', state.only?.label === s.site ? 'on' : '');
    tr.tabIndex = 0;
    tr.title = s.hosts.join(', ');
    const known = s.trackers.map(k => k.company + ' (' + k.category.toLowerCase() + ')').join(', ');
    tr.append(el('td', s.site), el('td', known || '–', known ? 'warn' : 'muted'), el('td', String(s.requests), 'num'), el('td', String(s.cookies), 'num'), el('td', bytes(s.bytes), 'num'));
    const pick = () => { state.only = state.only?.label === s.site ? null : { label: s.site, set: s.entries }; state.apiOnly = state.only ? false : state.apiOnly; $('hr-api').checked = state.apiOnly; render(); };
    tr.onclick = pick;
    tr.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); } };
    return tr;
  }));
}

function stat(value, label, cls = '') {
  const d = el('div', '', 'hr-stat ' + cls);
  d.append(el('b', value), el('span', label));
  return d;
}
function renderSummary() {
  const all = data.entries.filter(e => !state.apiOnly || !e.static);
  const errs = all.filter(isError).length;
  const slow = [...all].sort((a, b) => b.time - a.time)[0];
  $('hr-summary').replaceChildren(
    stat(String(all.length), state.apiOnly ? 'API calls' : 'requests'),
    stat(String(errs), errs === 1 ? 'error' : 'errors', errs ? 'bad' : 'ok'),
    stat(duration(data.span), 'captured'),
    stat(bytes(all.reduce((s, e) => s + e.size, 0)), 'transferred'),
    stat(slow ? duration(slow.time) : '–', 'slowest'),
    stat(String(secrets.length), secrets.length === 1 ? 'secret' : 'secrets', secrets.length ? 'warn' : 'ok'),
  );
}

function renderBar() {
  const list = visible('cls');
  const counts = Object.fromEntries(CLASSES.map(c => [c, list.filter(e => e.cls === c).length]));
  const total = list.length || 1;
  const bar = $('hr-bar');
  bar.replaceChildren();
  const legend = $('hr-legend');
  legend.replaceChildren();
  for (const c of CLASSES) {
    const on = !state.classes.size || state.classes.has(c);
    if (counts[c]) {
      const seg = el('button', '', 'hr-seg hr-' + c + (on ? '' : ' off'));
      seg.type = 'button';
      seg.style.flexGrow = String(counts[c]);
      seg.title = LABEL[c] + ': ' + counts[c] + ' (' + Math.round(counts[c] / total * 100) + '%)';
      seg.setAttribute('aria-label', seg.title);
      if (counts[c] / total > .06) seg.textContent = String(counts[c]);
      seg.onclick = (ev) => toggleClass(c, ev.shiftKey || ev.metaKey || ev.ctrlKey);
      bar.append(seg);
    }
    const chip = el('button', '', 'hr-key' + (on ? '' : ' off'));
    chip.type = 'button';
    chip.append(el('i', '', 'hr-dot hr-' + c), document.createTextNode(LABEL[c] + ' ' + counts[c]));
    chip.disabled = !counts[c];
    chip.onclick = (ev) => toggleClass(c, ev.shiftKey || ev.metaKey || ev.ctrlKey);
    legend.append(chip);
  }
}
function toggleClass(c, add) {
  if (add) { state.classes.has(c) ? state.classes.delete(c) : state.classes.add(c); }
  else state.classes = state.classes.size === 1 && state.classes.has(c) ? new Set() : new Set([c]);
  state.errorsOnly = false; $('hr-errors').checked = false;
  render();
}

let scale = 1, pad = 8, d0 = 0;
function renderWaterfall() {
  const svg = $('hr-wf');
  const width = svg.clientWidth || 800;
  // With a window set, the axis zooms to it; otherwise it covers the whole capture.
  const list = state.window ? visible() : visible('window');
  d0 = state.window ? state.window[0] : 0;
  const span = state.window ? Math.max(1, state.window[1] - state.window[0]) : Math.max(1, data.span);
  scale = (width - pad * 2) / span;
  const { lane, count } = lanes(list);
  const row = count > 40 ? 3 : count > 20 ? 5 : 7;
  const height = Math.max(70, count * row + 26);
  svg.setAttribute('viewBox', '0 0 ' + width + ' ' + height);
  svg.setAttribute('height', String(height));
  svg.replaceChildren();
  // Time axis
  const step = niceStep(span / Math.max(2, Math.floor(width / 110)));
  for (let t = Math.ceil(d0 / step) * step; t <= d0 + span; t += step) {
    const x = pad + (t - d0) * scale;
    svg.append(svgEl('line', { x1: x, x2: x, y1: 0, y2: height - 16, class: 'hr-grid' }));
    const label = svgEl('text', { x, y: height - 4, class: 'hr-tick', 'text-anchor': x < 30 ? 'start' : x > width - 30 ? 'end' : 'middle' });
    label.textContent = duration(t);
    svg.append(label);
  }
  // Errors drawn last so they sit on top.
  const ordered = [...list].sort((a, b) => isError(a) - isError(b));
  for (const e of ordered) {
    const r = svgEl('rect', {
      x: pad + Math.max(e.start - d0, -pad / scale) * scale, y: 4 + lane.get(e) * row, width: Math.max(2, (Math.min(e.start + e.time, d0 + span) - Math.max(e.start, d0 - pad / scale)) * scale), height: Math.max(2, row - 1),
      class: 'hr-req hr-' + e.cls + (state.selected === e ? ' sel' : ''), 'data-i': e.i,
    });
    const tip = svgEl('title');
    tip.textContent = (e.status || 'no response') + ' ' + e.method + ' ' + e.path + ' · ' + duration(e.time);
    r.append(tip);
    svg.append(r);
  }
  $('hr-wf-note').textContent = state.window ? 'Window ' + duration(state.window[0]) + ' – ' + duration(state.window[1]) + '. Drag again to zoom further, double-click to zoom out.' : 'Drag across the timeline to zoom it and every list to that window. Click a bar to open it.';
}
function niceStep(raw) {
  const p = 10 ** Math.floor(Math.log10(Math.max(raw, 1)));
  return [1, 2, 5, 10].map(m => m * p).find(s => s >= raw) || raw;
}

function renderRoutes() {
  const routes = groupRoutes(visible('route'));
  const body = $('hr-routes');
  body.replaceChildren();
  const max = Math.max(1, ...routes.map(r => r.p95));
  for (const r of routes.slice(0, 200)) {
    const tr = el('tr', '', state.route === r.key ? 'sel' : '');
    tr.tabIndex = 0;
    const route = el('td');
    const rd = el('div', '', 'hr-route');
    route.append(rd);
    rd.append(el('span', r.method, 'pill method'), el('span', r.template), el('span', r.host, 'muted hr-host'));
    const strip = el('td');
    const sd = el('div', '', 'hr-strip');
    strip.append(sd);
    for (const e of r.entries.slice(0, 40)) sd.append(el('i', '', 'hr-dot hr-' + e.cls));
    if (r.entries.length > 40) sd.append(el('span', '+' + (r.entries.length - 40), 'muted'));
    const lat = el('td', '', 'hr-lat');
    const meter = el('span', '', 'hr-meter');
    const fill = el('span');
    fill.style.width = Math.max(2, r.p95 / max * 100) + '%';
    meter.append(fill);
    lat.append(el('span', duration(r.p50) + ' / ' + duration(r.p95)), meter);
    tr.append(route, el('td', String(r.count), 'num'), el('td', r.errors ? String(r.errors) : '', 'num' + (r.errors ? ' bad' : '')), lat, strip);
    const pick = () => { state.route = state.route === r.key ? null : r.key; render(); };
    tr.onclick = pick;
    tr.onkeydown = (ev) => { if (ev.key === 'Enter') pick(); };
    body.append(tr);
  }
  $('hr-routes-count').textContent = routes.length + (routes.length === 1 ? ' route' : ' routes');
}

function renderList() {
  const list = visible();
  const ul = $('hr-list');
  ul.replaceChildren();
  for (const e of list.slice(0, 500)) {
    const li = el('li', '', 'hr-row' + (state.selected === e ? ' sel' : '') + (isError(e) ? ' err' : ''));
    li.tabIndex = 0;
    li.dataset.i = e.i;
    li.append(
      el('span', e.status ? String(e.status) : '✕', 'hr-code hr-' + e.cls),
      el('span', e.method, 'hr-m'),
      el('span', e.path + (e.query.length > 1 ? e.query : ''), 'hr-path'),
      el('span', duration(e.time), 'hr-t'),
    );
    li.title = e.url;
    li.onclick = () => select(e);
    li.onkeydown = (ev) => { if (ev.key === 'Enter') select(e); };
    ul.append(li);
  }
  $('hr-list-count').textContent = list.length > 500 ? '500 of ' + list.length + ': narrow with the filters' : list.length + (list.length === 1 ? ' request' : ' requests');
}

function select(e, scroll = false) {
  state.selected = e;
  render();
  if (scroll) document.querySelector('#hr-list .sel')?.scrollIntoView({ block: 'nearest' });
}

function kv(rows, secretNames) {
  const t = el('table', '', 'hr-kv');
  for (const [k, v] of rows) {
    const tr = el('tr');
    const secret = secretNames?.has(k.toLowerCase());
    tr.append(el('td', k), el('td', secret ? mask(v) : v, secret ? 'hr-secret' : ''));
    if (secret) tr.title = 'Masked. The redacted download replaces it.';
    t.append(tr);
  }
  return t;
}
function block(title, ...children) {
  const d = el('details', '', 'hr-block');
  d.open = true;
  d.append(el('summary', title), ...children);
  return d;
}

function renderDetail() {
  const root = $('hr-detail');
  const e = state.selected;
  root.replaceChildren();
  $('hr-copy').hidden = !e;
  if (!e) { root.append(el('p', 'Pick a request: errors are marked in the list and on the timeline. Keys: j / k next and previous, e next error.', 'muted')); return; }
  const head = el('div', '', 'hr-dhead');
  head.append(el('span', e.status ? e.status + (e.statusText ? ' ' + e.statusText : '') : 'no response', 'hr-code big hr-' + e.cls), el('span', e.method, 'pill method'), el('code', e.url, 'hr-url'));
  root.append(head);
  const h = hint(e);
  if (h) root.append(el('p', h, 'notice hr-hint' + (isError(e) ? ' bad' : '')));
  const facts = el('div', '', 'hr-facts');
  const fact = (k, v) => { const s = el('span'); s.append(el('b', v), document.createTextNode(' ' + k)); facts.append(s); };
  fact('total', duration(e.time));
  fact('waiting', duration(e.wait));
  fact('', bytes(e.size));
  if (e.type) fact('', e.type);
  if (e.at !== null) fact('', new Date(e.at).toISOString().replace('T', ' ').replace('Z', ' UTC'));
  root.append(facts);
  // Time breakdown
  const tm = e.raw.timings || {};
  const parts = ['blocked', 'dns', 'connect', 'send', 'wait', 'receive'].map(k => [k, Math.max(0, tm[k] || 0)]).filter(([, v]) => v > 0);
  const sum = parts.reduce((s, [, v]) => s + v, 0);
  if (sum > 0) {
    const tb = el('div', '', 'hr-timing');
    for (const [k, v] of parts) { const s = el('span', '', 'hr-t-' + k); s.style.flexGrow = String(v); s.title = k + ' ' + duration(v); tb.append(s); }
    root.append(tb);
  }
  const ids = requestIds(e);
  if (ids.length) root.append(block('IDs to search logs for', kv(ids)));
  const jwt = bearerInfo(e);
  if (jwt) {
    const c = jwt.claims;
    const rows = Object.entries(c).filter(([, v]) => typeof v !== 'object').slice(0, 14).map(([k, v]) => [k, ['exp', 'iat', 'nbf', 'auth_time'].includes(k) && Number.isFinite(v) ? new Date(v * 1000).toISOString() + (k === 'exp' ? (jwt.expired ? '  (expired before this request)' : '  (valid then)') : '') : String(v)]);
    root.append(block('Bearer token claims', kv(rows)));
  }
  const reqSecret = new Set(secrets.filter(s => s.entry === e.i && /Request header/.test(s.where)).map(s => s.name.toLowerCase()));
  const resSecret = new Set(secrets.filter(s => s.entry === e.i && /Response header/.test(s.where)).map(s => s.name.toLowerCase()));
  if (e.reqBody) root.append(block('Request body', jsonPre(scrubText(e.reqBody).text.slice(0, 200000))));
  root.append(block('Response body', e.resBinary ? el('p', 'Binary body (' + e.mime + '), not shown.', 'muted') : e.resBody ? jsonPre(scrubText(e.resBody).text.slice(0, 200000)) : el('p', isError(e) ? 'Empty, or not saved in this HAR. Chrome only keeps bodies when exported "with content".' : 'Empty.', 'muted')));
  const reqH = block('Request headers', kv(e.reqHeaders.map(x => [x.name, x.value]), reqSecret));
  const resH = block('Response headers', kv(e.resHeaders.map(x => [x.name, x.value]), resSecret));
  reqH.open = resH.open = isError(e);
  root.append(reqH, resH);
}

function renderSecrets() {
  const box = $('hr-secrets');
  box.replaceChildren();
  if (!secrets.length) { box.append(el('p', 'No secrets found. Still glance at the bodies before sharing.', 'muted')); return; }
  const groups = new Map();
  for (const s of secrets) {
    const k = (s.name ? s.name : s.kind) + ' · ' + s.where.toLowerCase();
    if (!groups.has(k)) groups.set(k, { label: k, entries: new Set(), n: 0 });
    const g = groups.get(k); g.n++; g.entries.add(s.entry);
  }
  for (const g of [...groups.values()].sort((a, b) => b.n - a.n)) {
    const b = el('button', '', 'hr-sec' + (state.only?.label === g.label ? ' on' : ''));
    b.type = 'button';
    b.append(el('b', '×' + g.n), document.createTextNode(' ' + g.label));
    b.title = 'Show the requests that carry it';
    b.onclick = () => { state.only = state.only?.label === g.label ? null : { label: g.label, set: g.entries }; state.apiOnly = state.only ? false : state.apiOnly; $('hr-api').checked = state.apiOnly; render(); };
    box.append(b);
  }
}

function renderChips() {
  const chips = [];
  if (state.route) chips.push(['route ' + state.route.replace(/ \S+?\//, ' /'), () => { state.route = null; }]);
  if (state.window) chips.push(['time window', () => { state.window = null; }]);
  if (state.only) chips.push([state.only.label, () => { state.only = null; }]);
  if (state.classes.size) chips.push([[...state.classes].join(', '), () => { state.classes = new Set(); }]);
  const box = $('hr-chips');
  box.replaceChildren(...chips.map(([label, clear]) => {
    const b = el('button', label + ' ✕', 'hr-chip');
    b.type = 'button';
    b.onclick = () => { clear(); render(); };
    return b;
  }));
}

// ---------- Loading ----------

export function load(text, name) {
  try {
    const parsed = typeof text === 'string' ? JSON.parse(text.replace(/^﻿/, '')) : text;
    data = parseHar(parsed);
    har = parsed;
    secrets = findSecrets(har);
    fileName = name || 'capture.har';
    Object.assign(state, { classes: new Set(), search: '', host: '', errorsOnly: false, window: null, route: null, only: null, selected: null });
    state.apiOnly = data.entries.some(e => !e.static);
    $('hr-api').checked = state.apiOnly;
    $('hr-errors').checked = false;
    $('hr-search').value = '';
    const hosts = [...new Set(data.entries.map(e => e.host).filter(Boolean))].sort();
    $('hr-host').replaceChildren(new Option('All hosts (' + hosts.length + ')', ''), ...hosts.map(h => new Option(h, h)));
    $('hr-view').hidden = false;
    const first = data.entries.find(e => passes(e) && isError(e));
    state.selected = first || null;
    status('hr-status', fileName + ' · ' + data.entries.length + ' entries' + (data.creator ? ' from ' + data.creator : '') + '.');
    render();
  } catch (err) {
    status('hr-status', err.message.startsWith('Not ') ? err.message : 'Not valid JSON: ' + err.message, true);
  }
}
async function openFile(file) {
  if (!file) return;
  status('hr-status', 'Reading ' + file.name + '…');
  load(await file.text(), file.name);
}

function step(dir, errorsOnly = false) {
  const list = visible();
  if (!list.length) return;
  const at = list.indexOf(state.selected);
  for (let k = 1; k <= list.length; k++) {
    const e = list[(at + dir * k + list.length * 2) % list.length];
    if (!errorsOnly || isError(e)) { select(e, true); return; }
  }
}

// ---------- Brushing ----------

function setupBrush() {
  const svg = $('hr-wf');
  let x0 = null, box = null, downOn = null;
  const toT = (x) => Math.max(0, d0 + (x - pad) / scale);
  const localX = (ev) => { const r = svg.getBoundingClientRect(); return (ev.clientX - r.left) * (svg.viewBox.baseVal.width / r.width); };
  svg.addEventListener('pointerdown', (ev) => {
    if (!data) return;
    x0 = localX(ev);
    downOn = ev.target.closest?.('.hr-req');
    svg.setPointerCapture(ev.pointerId);
    box = svgEl('rect', { x: x0, y: 0, width: 0, height: svg.viewBox.baseVal.height - 16, class: 'hr-brush' });
    svg.append(box);
  });
  svg.addEventListener('pointermove', (ev) => {
    if (x0 === null) return;
    const x = localX(ev);
    box.setAttribute('x', String(Math.min(x, x0)));
    box.setAttribute('width', String(Math.abs(x - x0)));
  });
  svg.addEventListener('pointerup', (ev) => {
    if (x0 === null) return;
    const x1 = localX(ev);
    const a = x0; x0 = null;
    box?.remove();
    if (Math.abs(x1 - a) > 5) { state.window = [toT(Math.min(a, x1)), toT(Math.max(a, x1))]; render(); return; }
    const hit = downOn;
    if (hit) select(data.entries.find(e => e.i === Number(hit.dataset.i)), true);
  });
  svg.addEventListener('dblclick', () => { state.window = null; render(); });
  new ResizeObserver(() => { if (data && !$('har').hidden) renderWaterfall(); }).observe(svg);
}

export function init() {
  const panel = $('hr-drop-panel');
  panel.addEventListener('dragover', (e) => { e.preventDefault(); panel.classList.add('dropping'); });
  panel.addEventListener('dragleave', (e) => { if (!panel.contains(e.relatedTarget)) panel.classList.remove('dropping'); });
  panel.addEventListener('drop', (e) => { e.preventDefault(); panel.classList.remove('dropping'); openFile(e.dataTransfer.files[0]); });
  $('hr-file').addEventListener('change', (e) => { openFile(e.target.files[0]); e.target.value = ''; });
  $('hr-sample').onclick = () => load(sampleHar(), 'sample.har');
  $('hr-clear').onclick = () => { har = data = null; secrets = []; $('hr-view').hidden = true; status('hr-status', 'Cleared. Nothing was stored.'); };
  $('hr-search').addEventListener('input', (e) => { state.search = e.target.value.trim(); render(); });
  $('hr-host').onchange = (e) => { state.host = e.target.value; render(); };
  $('hr-api').onchange = (e) => { state.apiOnly = e.target.checked; render(); };
  $('hr-errors').onchange = (e) => { state.errorsOnly = e.target.checked; state.classes = new Set(); render(); };
  $('hr-reset').onclick = () => { Object.assign(state, { classes: new Set(), search: '', host: '', errorsOnly: false, window: null, route: null, only: null }); $('hr-search').value = ''; $('hr-host').value = ''; $('hr-errors').checked = false; render(); };
  $('hr-curl').onclick = () => state.selected && copyWithFeedback($('hr-curl'), toCurl(state.selected));
  $('hr-py').onclick = () => state.selected && copyWithFeedback($('hr-py'), toPython(state.selected));
  $('hr-ticket').onclick = () => state.selected && copyWithFeedback($('hr-ticket'), toTicket(state.selected));
  $('hr-redact').onclick = () => {
    if (!har) return;
    const { har: clean, count } = redactHar(har, { dropBodies: $('hr-drop-bodies').checked });
    download(fileName.replace(/\.har$/i, '') + '.redacted.har', JSON.stringify(clean, null, 2), 'application/json');
    status('hr-status', count + ' value(s) replaced with REDACTED' + ($('hr-drop-bodies').checked ? ', response bodies removed' : '') + '. Skim it before attaching: free-text secrets can still slip through.');
  };
  document.addEventListener('keydown', (e) => {
    if (!data || $('har').hidden || e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName)) return;
    if (e.key === 'j') step(1); else if (e.key === 'k') step(-1); else if (e.key === 'e') step(1, true);
  });
  setupBrush();
}
