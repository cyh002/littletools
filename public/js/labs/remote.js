// 05 Mock API and 06 Webhooks: front ends for the two separate Cloudflare Workers.
// Tokens live only in the password inputs for this page session; they are never stored.
// The Worker base URL (not secret) is remembered in localStorage so you don't retype it.
import { $, el, status, button, copy, copyWithFeedback, relative } from '../ui.js';

const KINDS = ['mock', 'webhook'];
const remember = (kind, value) => { try { localStorage.setItem('littletools.origin.' + kind, value); } catch { /* storage blocked */ } };
const remembered = (kind) => { try { return localStorage.getItem('littletools.origin.' + kind) || ''; } catch { return ''; } };

function origin(kind) {
  const raw = $(kind + '-origin').value.trim();
  if (!raw) throw Error('Enter your Worker base URL first.');
  const u = new URL(raw);
  const local = u.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(u.hostname);
  if (u.username || u.password || u.pathname !== '/' || u.search || u.hash || !(u.protocol === 'https:' || local)) {
    throw Error('Enter an HTTPS Worker origin with no path (http://localhost is fine for wrangler dev).');
  }
  return u.origin;
}

async function api(kind, path, method = 'GET', data) {
  const token = $(kind + '-token').value;
  if (!token) throw Error('Enter the admin token.');
  const r = await fetch(origin(kind) + path, {
    method,
    headers: { Authorization: 'Bearer ' + token, ...(data === undefined ? {} : { 'Content-Type': 'application/json' }) },
    body: data === undefined ? undefined : JSON.stringify(data),
    cache: 'no-store',
    redirect: 'error',
    credentials: 'omit',
    signal: AbortSignal.timeout(10000),
  });
  const v = await r.json().catch(() => ({}));
  if (!r.ok) throw Error(v.error || 'HTTP ' + r.status);
  return v;
}

async function act(id, fn) {
  try {
    status(id, 'Working…');
    await fn();
    status(id, 'Done.');
  } catch (e) {
    status(id, e.name === 'TimeoutError' ? 'The Worker did not answer within 10 s.' : e.message, true);
  }
}

// ---------- Mock API ----------

const curlFor = (method, url, body) =>
  method === 'GET' || method === 'DELETE' ? `curl -i -X ${method} '${url}'` : `curl -i -X ${method} '${url}' -H 'Content-Type: application/json' -d '${body ?? '{}'}'`;

async function mockList() {
  const { items } = await api('mock', '/admin/mocks');
  const root = $('mock-results');
  root.replaceChildren();
  for (const item of items) {
    const url = origin('mock') + '/mock/' + item.slug;
    const box = el('div', undefined, 'result');
    const head = el('div', undefined, 'result-head');
    head.append(el('span', item.method, 'pill method'), el('strong', item.slug), el('span', String(item.status), 'pill ' + (item.status < 400 ? 'ok' : 'bad')));
    box.append(head, el('p', url, 'muted mono'));
    const actions = el('div', undefined, 'actions');
    actions.append(
      button('Test', () => act('mock-status', async () => {
        const t0 = performance.now();
        const r = await fetch(url, { method: item.method, redirect: 'error', signal: AbortSignal.timeout(10000) });
        const text = await r.text();
        let pretty = text;
        try { pretty = JSON.stringify(JSON.parse(text), null, 2); } catch { /* not JSON */ }
        $('mock-preview').textContent = `HTTP ${r.status} · ${Math.round(performance.now() - t0)} ms\n\n${pretty}`;
      })),
      button('Copy URL', (e) => copyWithFeedback(e.currentTarget, url)),
      button('Copy curl', (e) => copyWithFeedback(e.currentTarget, curlFor(item.method, url))),
      button('Edit', () => act('mock-status', async () => {
        const r = await fetch(url, { method: item.method, redirect: 'error', signal: AbortSignal.timeout(10000) });
        $('mock-slug').value = item.slug;
        $('mock-method').value = item.method;
        $('mock-code').value = String(item.status);
        $('mock-json').value = JSON.stringify(await r.json(), null, 2);
        $('mock-slug').focus();
      })),
      button('Delete', () => act('mock-status', async () => {
        if (!confirmDelete(`${item.method} ${item.slug}`)) return;
        await api('mock', `/admin/mocks/${item.slug}/${item.method}`, 'DELETE');
        await mockList();
      })),
    );
    box.append(actions);
    root.append(box);
  }
  if (!items.length) root.append(el('p', 'No endpoints yet. Publish one on the left.', 'muted'));
  $('mock-count').textContent = `${items.length} / 30`;
}

// A second click within 3 s confirms, so we never need a blocking browser dialog.
let pendingDelete = null;
function confirmDelete(what) {
  if (pendingDelete === what) { pendingDelete = null; return true; }
  pendingDelete = what;
  setTimeout(() => { if (pendingDelete === what) pendingDelete = null; }, 3000);
  throw Error(`Click Delete again to remove ${what}.`);
}

function validateMockJson() {
  try {
    JSON.parse($('mock-json').value);
    $('mock-json').removeAttribute('aria-invalid');
    status('mock-json-status', 'Valid JSON · ' + new TextEncoder().encode($('mock-json').value).length + ' bytes (16 KiB max)');
  } catch (e) {
    $('mock-json').setAttribute('aria-invalid', 'true');
    status('mock-json-status', e.message, true);
  }
}

// ---------- Webhooks ----------

let selected = null, pollTimer = null;

function selectHook(id) {
  selected = id;
  $('hook-selected').textContent = id ? 'Endpoint ' + id.slice(0, 8) + '…' : 'Choose an endpoint. Requests expire after 24 hours.';
  for (const b of ['hook-refresh', 'hook-clear', 'hook-live']) $(b).disabled = !id;
  if (!id) { $('hook-live').checked = false; setPolling(false); }
  $('hook-requests').replaceChildren();
}

async function hookList() {
  const { items } = await api('webhook', '/admin/hooks');
  const root = $('hook-endpoints');
  root.replaceChildren();
  if (selected && !items.some((i) => i.id === selected)) selectHook(null);
  for (const item of items) {
    const url = origin('webhook') + '/hook/' + item.id;
    const box = el('div', undefined, 'result' + (item.id === selected ? ' selected' : ''));
    const head = el('div', undefined, 'result-head');
    head.append(el('strong', item.id.slice(0, 8) + '…'), el('span', item.capture ? 'JSON capture' : 'metadata only', 'pill'), el('span', relative(new Date(item.created * 1000)), 'muted'));
    box.append(head, el('p', url, 'muted mono'));
    const a = el('div', undefined, 'actions');
    a.append(
      button('Inspect', () => act('hook-status', async () => { selectHook(item.id); await hookList(); await hookRequests(); })),
      button('Copy URL', (e) => copyWithFeedback(e.currentTarget, url)),
      button('Copy curl', (e) => copyWithFeedback(e.currentTarget, curlFor('POST', url, '{"event":"demo.completed","ok":true}'))),
      button('Send sample', () => act('hook-status', async () => {
        const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ event: 'demo.completed', ok: true, at: new Date().toISOString() }), signal: AbortSignal.timeout(10000) });
        if (!r.ok) throw Error('HTTP ' + r.status);
        if (selected === item.id) await hookRequests();
      })),
      button('Delete', () => act('hook-status', async () => {
        if (!confirmDelete('endpoint ' + item.id.slice(0, 8))) return;
        await api('webhook', '/admin/hooks/' + item.id, 'DELETE');
        await hookList();
      })),
    );
    box.append(a);
    root.append(box);
  }
  if (!items.length) root.append(el('p', 'No endpoints yet.', 'muted'));
}

async function hookRequests() {
  if (!selected) return;
  const id = selected;
  const { items } = await api('webhook', `/admin/hooks/${id}/requests`);
  if (selected !== id) return;
  const root = $('hook-requests');
  root.replaceChildren();
  for (const item of items) {
    const b = el('div', undefined, 'result');
    const head = el('div', undefined, 'result-head');
    const when = new Date(item.created * 1000);
    head.append(el('span', item.method, 'pill method'), el('span', `${item.mime} · ${item.bytes} B`, 'muted'), el('span', relative(when), 'muted'));
    head.lastChild.title = when.toLocaleString();
    b.append(head);
    if (item.body !== null) b.append(el('pre', JSON.stringify(JSON.parse(item.body), null, 2), 'preview'));
    root.append(b);
  }
  if (!items.length) root.append(el('p', 'Nothing received yet. Send a sample, or point your integration at the URL.', 'muted'));
  $('hook-selected').textContent = `Endpoint ${id.slice(0, 8)}… · ${items.length} request${items.length === 1 ? '' : 's'} · checked ${new Date().toLocaleTimeString()}`;
}

// Live mode: poll every 5 s while this tab is visible, stop after 10 minutes so it never runs forever.
function setPolling(on) {
  clearInterval(pollTimer);
  pollTimer = null;
  if (!on) return;
  const stopAt = Date.now() + 10 * 60 * 1000;
  pollTimer = setInterval(() => {
    if (Date.now() > stopAt) { $('hook-live').checked = false; setPolling(false); status('hook-status', 'Live view paused after 10 minutes.'); return; }
    if (document.visibilityState === 'visible' && !$('webhook').hidden) hookRequests().catch((e) => status('hook-status', e.message, true));
  }, 5000);
}

// ---------- shared ----------

function buildConnection(kind) {
  const box = document.querySelector(`[data-connection="${kind}"]`);
  const fields = [
    ['origin', 'Worker base URL', 'url', `https://littletools-${kind}.<you>.workers.dev`],
    ['token', 'Admin token (kept only in this tab)', 'password', 'Paste the token for this Worker'],
  ];
  for (const [suffix, label, type, placeholder] of fields) {
    const id = `${kind}-${suffix}`;
    const l = el('label', label);
    const i = el('input');
    l.htmlFor = id;
    Object.assign(i, { id, type, placeholder, autocomplete: 'off', spellcheck: false });
    box.append(l, i);
  }
  $(kind + '-origin').value = remembered(kind);
  $(kind + '-origin').addEventListener('change', () => {
    remember(kind, $(kind + '-origin').value.trim());
    $(kind + '-token').value = ''; // a token never follows you to a different Worker
    if (kind === 'mock') { $('mock-results').replaceChildren(); $('mock-preview').textContent = ''; }
    else { $('hook-endpoints').replaceChildren(); selectHook(null); }
  });
  // Enter in the token box connects straight away.
  $(kind + '-token').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') (kind === 'mock' ? $('mock-list') : $('hook-list')).click();
  });
}

export function init() {
  KINDS.forEach(buildConnection);

  $('mock-list').onclick = () => act('mock-status', mockList);
  $('mock-json').addEventListener('input', validateMockJson);
  $('mock-format').onclick = () => { try { $('mock-json').value = JSON.stringify(JSON.parse($('mock-json').value), null, 2); } catch { /* status shows why */ } validateMockJson(); };
  $('mock-save').onclick = () => act('mock-status', async () => {
    let body;
    try { body = JSON.parse($('mock-json').value); } catch (e) { throw Error('Response is not valid JSON: ' + e.message); }
    await api('mock', '/admin/mocks', 'POST', { slug: $('mock-slug').value.trim(), method: $('mock-method').value, status: Number($('mock-code').value), body });
    await mockList();
  });
  validateMockJson();

  $('hook-list').onclick = () => act('hook-status', hookList);
  $('hook-create').onclick = () => act('hook-status', async () => {
    const { id } = await api('webhook', '/admin/hooks', 'POST', { capture: $('hook-capture').checked });
    selectHook(id);
    await hookList();
    await hookRequests();
    await copy(origin('webhook') + '/hook/' + id).catch(() => {});
  });
  $('hook-refresh').onclick = () => act('hook-status', hookRequests);
  $('hook-live').onchange = () => setPolling($('hook-live').checked);
  $('hook-clear').onclick = () => act('hook-status', async () => {
    if (!selected) return;
    if (!confirmDelete('all requests')) return;
    await api('webhook', `/admin/hooks/${selected}/requests`, 'DELETE');
    await hookRequests();
  });
}
