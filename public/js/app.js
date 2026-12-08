// Entry point: wires up every lab and switches between them with the URL hash (#regex, #sql, …).
import * as regex from './labs/regex.js';
import * as sql from './labs/sql.js';
import * as json from './labs/json.js?v=5';
import * as decode from './labs/decode.js';
import * as remote from './labs/remote.js';
import * as endpoint from './labs/endpoint.js';

const LABS = ['regex', 'sql', 'json', 'decode', 'mock', 'webhook', 'endpoint', 'paste'];

const pasteOrigin = 'https://paste.chriscyanya.com';
let pasteStarted = false, pasteTimer;
window.addEventListener('message', e => {
  const frame = document.getElementById('paste-frame');
  if (!frame || e.origin !== pasteOrigin || e.source !== frame.contentWindow || e.data?.type !== 'littletools:transfer-height' || !Number.isFinite(e.data.height)) return;
  frame.height = String(Math.max(340, Math.min(1800, Math.ceil(e.data.height))));
  clearTimeout(pasteTimer);
  document.getElementById('paste-loading').hidden = true;
});
function loadPaste() {
  if (pasteStarted) return;
  const frame = document.getElementById('paste-frame');
  if (!frame) return;
  pasteStarted = true;
  frame.src = frame.dataset.src;
  pasteTimer = setTimeout(() => {
    const status = document.getElementById('paste-loading');
    if (!status.hidden) status.textContent = 'Transfer unavailable. Check the Paste Worker deployment or reload.';
  }, 12000);
}
function show() {
  // The hash can carry lab state after a "?", e.g. #regex?p=…
  let id = location.hash.slice(1).split('?')[0];
  if (!LABS.includes(id)) id = 'regex';
  for (const lab of document.querySelectorAll('.lab')) lab.hidden = lab.id !== id;
  for (const t of document.querySelectorAll('[data-tab]')) {
    if (t.dataset.tab === id) {
      t.setAttribute('aria-current', 'page');
      t.scrollIntoView({ block: 'nearest', inline: 'nearest' }); // keeps the key visible in the phone's scrolling row
    }
    else t.removeAttribute('aria-current');
  }
  if (id === 'paste') loadPaste();
  if (id === 'sql') sql.load(); // the SQLite WASM only downloads when someone opens SQL
}

// Number keys 1-8 jump between labs, unless you're typing in a field.
document.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName)) return;
  const n = Number(e.key);
  if (n >= 1 && n <= LABS.length) location.hash = LABS[n - 1];
});

for (const lab of [regex, sql, json, decode, remote, endpoint]) lab.init();
window.addEventListener('hashchange', show);
show();
