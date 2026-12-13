// Transfer page: encrypt in the browser, upload, show a code; or enter a code, download, decrypt.
import { MAX_TEXT, MAX_FILE, randomCode, seal, open } from './format.js';
const $ = id => document.getElementById(id);
const enc = new TextEncoder();
let mode = 'send', siteKey = '', widget = null, challenge = '', busy = false, file = null, timer = null, url = null, done = false;
const say = t => { $('state').textContent = t; };
const size = n => n < 1024 ? n + ' B' : n < 1048576 ? (n / 1024).toFixed(1) + ' KiB' : (n / 1048576).toFixed(1) + ' MiB';

function sync() {
  const t = enc.encode($('text').value).length;
  const parts = [];
  if (t) parts.push(size(t) + ' text' + (t > MAX_TEXT ? ' (over 64 KiB)' : ''));
  if (file) parts.push(size(file.size) + ' file' + (file.size > MAX_FILE ? ' (over 25 MiB)' : ''));
  $('size').textContent = parts.join(' · ');
  $('file-label').textContent = file ? file.name : 'Add a file (optional, up to 25 MiB) · click or drop here';
  $('clear-file').hidden = !file;
  const ok = mode === 'send' ? (t || file) && t <= MAX_TEXT && (!file || file.size <= MAX_FILE) : /^\d{6}$/.test($('code-in').value.replace(/\s/g, ''));
  $('go').textContent = mode === 'send' ? 'Get code' : 'Receive';
  $('go').disabled = busy || done || !challenge || !ok;
  for (const id of ['send-tab', 'receive-tab', 'text', 'file', 'code-in']) $(id).disabled = busy;
}
function check() {
  challenge = '';
  if (!siteKey || !window.turnstile) return sync();
  const action = mode === 'send' ? 'create_paste' : 'receive_paste';
  if (widget !== null) window.turnstile.remove(widget);
  widget = window.turnstile.render('#challenge', {
    sitekey: siteKey, action,
    callback: t => { challenge = t; say('Ready.'); sync(); },
    'expired-callback': () => { challenge = ''; sync(); },
    'error-callback': () => { challenge = ''; say('The check failed. Reload the page to try again.'); sync(); },
  });
  sync();
}
function reset(to) {
  clearInterval(timer); timer = null; done = false;
  if (url) { URL.revokeObjectURL(url); url = null; }
  mode = to; file = null;
  $('text').value = ''; $('file').value = ''; $('code-in').value = ''; $('received').textContent = '';
  $('send-tab').setAttribute('aria-pressed', String(to === 'send'));
  $('receive-tab').setAttribute('aria-pressed', String(to === 'receive'));
  $('send').hidden = to !== 'send'; $('receive').hidden = to !== 'receive';
  $('sent').hidden = $('got').hidden = true;
  $('go').hidden = false; $('challenge').hidden = false; $('progress').hidden = true;
  if (siteKey) say('Complete the check, then ' + (to === 'send' ? 'get a code.' : 'receive.'));
  check();
}

// XHR, not fetch, so uploads can report progress on slow phones.
function upload(body, headers) {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open('POST', '/api/paste/send');
    for (const [k, v] of Object.entries(headers)) x.setRequestHeader(k, v);
    x.upload.onprogress = e => { if (e.lengthComputable) { $('progress').value = e.loaded / e.total; say('Uploading… ' + Math.round(100 * e.loaded / e.total) + '%'); } };
    x.onload = () => { let v = {}; try { v = JSON.parse(x.responseText); } catch {} x.status === 201 ? resolve(v) : reject(Error(v.error || 'Upload failed (' + x.status + ')')); };
    x.onerror = () => reject(Error('Upload failed. Check your connection and try again.'));
    x.timeout = 300000; x.ontimeout = () => reject(Error('Upload timed out.'));
    x.send(body);
  });
}
async function send() {
  const code = randomCode();
  busy = true; sync(); $('progress').hidden = false; $('progress').value = 0; say('Encrypting…');
  try {
    const sealed = await seal(code, $('text').value, file);
    const v = await upload(sealed.body, { 'Content-Type': 'application/octet-stream', 'X-Code': code, 'X-Salt': sealed.salt, 'X-Iv': sealed.iv, 'X-Challenge': challenge });
    done = true;
    $('send').hidden = true; $('go').hidden = true; $('challenge').hidden = true; $('progress').hidden = true;
    $('code').textContent = code.slice(0, 3) + ' ' + code.slice(3);
    $('sent').hidden = false; say('');
    const tick = () => {
      const left = Math.max(0, Math.ceil((v.expires - Date.now()) / 1000));
      $('left').textContent = left ? 'Expires in ' + Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0') + ' · works once' : 'Expired.';
      if (!left) clearInterval(timer);
    };
    tick(); timer = setInterval(tick, 1000);
  } catch (e) { say(e.message); $('progress').hidden = true; check(); }
  finally { busy = false; sync(); }
}
async function receive() {
  const code = $('code-in').value.replace(/\s/g, '');
  busy = true; sync(); say('Fetching…'); $('progress').hidden = false; $('progress').value = 0;
  try {
    const r = await fetch('/api/paste/receive', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code, challenge }), credentials: 'omit', cache: 'no-store' });
    if (!r.ok) { const v = await r.json().catch(() => ({})); throw Error(v.error || 'Receive failed (' + r.status + ')'); }
    const total = Number(r.headers.get('Content-Length')) || 0, reader = r.body.getReader(), parts = [];
    for (let got = 0; ;) {
      const { done: end, value } = await reader.read();
      if (end) break;
      parts.push(value); got += value.byteLength;
      if (total) { $('progress').value = got / total; say('Downloading… ' + Math.round(100 * got / total) + '%'); }
    }
    say('Decrypting…');
    const out = await open(code, new Uint8Array(await new Blob(parts).arrayBuffer()), r.headers.get('X-Salt'), r.headers.get('X-Iv'));
    done = true;
    $('receive').hidden = true; $('go').hidden = true; $('challenge').hidden = true; $('progress').hidden = true;
    $('received').textContent = out.text; $('got-text').hidden = !out.text;
    $('got-file').hidden = !out.file;
    if (out.file) { url = URL.createObjectURL(out.file); $('download').dataset.name = out.name; $('file-info').textContent = out.name + ' · ' + size(out.file.size); }
    $('got').hidden = false;
    say('Received. This code no longer works.');
  } catch (e) { say(e.message); $('progress').hidden = true; check(); }
  finally { busy = false; sync(); }
}

$('send-tab').onclick = () => { if (!busy && mode !== 'send') reset('send'); };
$('receive-tab').onclick = () => { if (!busy && mode !== 'receive') reset('receive'); };
$('text').oninput = sync;
$('file').onchange = () => { file = $('file').files[0] || null; sync(); };
$('clear-file').onclick = () => { file = null; $('file').value = ''; sync(); };
for (const ev of ['dragenter', 'dragover']) $('drop').addEventListener(ev, e => { e.preventDefault(); $('drop').classList.add('over'); });
for (const ev of ['dragleave', 'drop']) $('drop').addEventListener(ev, () => $('drop').classList.remove('over'));
$('drop').addEventListener('drop', e => { e.preventDefault(); if (e.dataTransfer.files[0]) { file = e.dataTransfer.files[0]; sync(); } });
$('code-in').oninput = () => { const d = $('code-in').value.replace(/\D/g, '').slice(0, 6); $('code-in').value = d.length > 3 ? d.slice(0, 3) + ' ' + d.slice(3) : d; sync(); };
$('code-in').onkeydown = e => { if (e.key === 'Enter' && !$('go').disabled) $('go').click(); };
$('go').onclick = () => { if (!$('go').disabled) (mode === 'send' ? send : receive)(); };
$('copy-code').onclick = async () => { try { await navigator.clipboard.writeText($('code').textContent.replace(/\s/g, '')); say('Code copied.'); } catch { say('Copy the code manually.'); } };
$('copy-text').onclick = async () => { try { await navigator.clipboard.writeText($('received').textContent); say('Text copied.'); } catch { say('Select and copy the text manually.'); } };
$('download').onclick = () => { if (!url) return; const a = document.createElement('a'); a.href = url; a.download = $('download').dataset.name || 'received-file'; a.click(); };
$('again-send').onclick = () => reset('send');
$('again-receive').onclick = () => reset('receive');
window.addEventListener('pagehide', () => { $('text').value = ''; $('received').textContent = ''; });

(async function init() {
  sync();
  try {
    const c = await fetch('/config', { cache: 'no-store' }).then(r => r.json());
    if (!c.enabled) return say('Transfer is switched off right now.');
    if (!window.turnstile) return say('The check could not load. Reload to try again.');
    siteKey = c.siteKey;
    reset(new URLSearchParams(location.search).get('mode') === 'receive' ? 'receive' : 'send');
  } catch { say('Service unavailable.'); }
})();

// Explicit read-only page context for the trusted parent. No session credentials or raw request data.
window.addEventListener('message',e=>{
 if(window===parent||e.source!==parent||e.origin!=='https://tools.chriscyanya.com'||e.data?.type!=='littletools:context-request'||typeof e.data.id!=='string'||!/^[a-f0-9-]{36}$/i.test(e.data.id))return;
 const fields=(()=>{return {mode:mode==='send'?'send':'receive',busy:!!busy};})();
 parent.postMessage({type:'littletools:context-response',id:e.data.id,fields},e.origin);
});
