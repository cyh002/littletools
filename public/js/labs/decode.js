// Decode: paste a JWT, Base64, URL, percent-encoded text or a Unix timestamp; it works out which.
// Also encodes the other way. Everything runs in this tab.
import { $, el, status, copyWithFeedback, relative, table, saveBlob } from '../ui.js?v=4';
import { jsonPre } from '../pretty-json.js?v=3';
import { sniff, parseDataUrl, humanBytes } from './convert-core.js?v=2';

const MAX_FILE_BYTES = 5 * 1024 * 1024;
const SHOW_CHARS = 4000; // longer Base64 is copied in full but only partly shown

const SAMPLE = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyXzQyIiwibmFtZSI6IlNhbXBsZSBVc2VyIiwic2NvcGUiOiJyZWFkOm9yZGVycyIsImlzcyI6Imh0dHBzOi8vYXV0aC5leGFtcGxlLmNvbSIsImlhdCI6MTc5NjA4MzIwMCwiZXhwIjoxNzk2MDg2ODAwfQ.c2lnbmF0dXJlLW5vdC12ZXJpZmllZA';

// ---------- codecs (exported for tests) ----------

export function b64ToBytes(s) {
  let t = s.trim().replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
  if (!/^[A-Za-z0-9+/]*=*$/.test(t)) throw Error('Not Base64');
  t = t.replace(/=+$/, '');
  if (t.length % 4 === 1) throw Error('Base64 length is off by one character');
  t += '='.repeat((4 - (t.length % 4)) % 4);
  return Uint8Array.from(atob(t), (c) => c.charCodeAt(0));
}

export function bytesToB64(bytes, urlSafe = false) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  const b = btoa(s);
  return urlSafe ? b.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') : b;
}

const utf8 = (bytes) => new TextDecoder('utf-8', { fatal: true }).decode(bytes);
const hex = (bytes) => [...bytes.slice(0, 256)].map((b) => b.toString(16).padStart(2, '0')).join(' ') + (bytes.length > 256 ? ' …' : '');

export function decodeJwt(token) {
  const parts = token.trim().split('.');
  if (parts.length !== 3) throw Error('A JWT has three parts separated by dots');
  const [header, payload] = parts.slice(0, 2).map((p) => JSON.parse(utf8(b64ToBytes(p))));
  return { header, payload, signatureBytes: b64ToBytes(parts[2] || '').length };
}

/** Seconds or milliseconds since 1970 -> Date, if the number is a plausible timestamp (1973 to 2286). */
export function asTimestamp(s) {
  const t = s.trim();
  if (!/^\d{9,13}(\.\d+)?$/.test(t)) return null;
  const n = Number(t);
  const ms = t.split('.')[0].length >= 12 ? n : n * 1000;
  return ms > 1e11 && ms < 1e13 ? new Date(ms) : null;
}

// ---------- rendering ----------

const ZONES = [['UTC', 'UTC'], ['Singapore', 'Asia/Singapore'], ['Your browser', undefined]];
function timeRows(date) {
  const fmt = (tz) => date.toLocaleString('en-SG', { timeZone: tz, dateStyle: 'medium', timeStyle: 'long' });
  return [...ZONES.map(([label, tz]) => [label, fmt(tz)]), ['ISO 8601', date.toISOString()], ['Seconds', String(Math.floor(date.getTime() / 1000))], ['Milliseconds', String(date.getTime())], ['Relative', relative(date)]];
}

function card(title, ...children) {
  const box = el('div', undefined, 'result');
  box.append(el('strong', title), ...children);
  return box;
}

function copyable(text, className = 'preview', copyText = text) {
  const wrap = el('div', undefined, 'copyable');
  const pre = jsonPre(text, className);
  const b = el('button', 'Copy', 'secondary small');
  b.type = 'button';
  b.addEventListener('click', () => copyWithFeedback(b, copyText));
  wrap.append(pre, b);
  return wrap;
}

function kv(rows) {
  const wrap = el('div', undefined, 'table-wrap');
  wrap.append(table(['', ''], rows));
  wrap.querySelector('thead').remove();
  return wrap;
}

function previewImage(bytes, mime) {
  const c = el('canvas', undefined, 'b64-img');
  const blob = new Blob([bytes], { type: mime });
  const paint = (img, w, h) => {
    const s = Math.min(1, 480 / w);
    c.width = Math.max(1, Math.round(w * s));
    c.height = Math.max(1, Math.round(h * s));
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  };
  if (mime === 'image/svg+xml') {
    // data: images are allowed by the CSP; blob: images are not.
    const img = new Image();
    blob.text().then((t) => { img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(t); return img.decode(); })
      .then(() => paint(img, img.naturalWidth || 300, img.naturalHeight || 150)).catch(() => c.remove());
  } else {
    createImageBitmap(blob).then((b) => paint(b, b.width, b.height)).catch(() => c.remove());
  }
  return c;
}

/** Bytes decoded from Base64: what they look like, an image preview, and a Save button. */
function bytesCard(bytes, mimeHint) {
  const kind = sniff(bytes) || (mimeHint && mimeHint !== 'application/octet-stream' ? { ext: (mimeHint.split('/')[1] || 'bin').replace('jpeg', 'jpg').replace(/\+.*/, ''), mime: mimeHint } : null);
  const parts = [el('p', `${humanBytes(bytes.length)}${kind ? ' · ' + kind.mime : ' of binary data'}`, 'muted')];
  if (kind?.mime.startsWith('image/')) parts.push(previewImage(bytes, kind.mime));
  else parts.push(copyable(hex(bytes)));
  const save = el('button', `Save as .${kind?.ext || 'bin'}`, 'secondary small');
  save.type = 'button';
  save.onclick = () => saveBlob('decoded.' + (kind?.ext || 'bin'), new Blob([bytes], { type: kind?.mime || 'application/octet-stream' }));
  const row = el('div', undefined, 'actions');
  row.append(save);
  parts.push(row);
  return card(`Base64 → ${kind ? kind.ext.toUpperCase() : 'file'}`, ...parts);
}

/** Long text is cut short on screen; Copy still copies all of it. */
const copyableLong = (text) => copyable(text.length > SHOW_CHARS ? text.slice(0, SHOW_CHARS) + ` … (${(text.length - SHOW_CHARS).toLocaleString()} more characters)` : text, 'preview', text);

const CLAIMS = { iss: 'issuer', sub: 'subject', aud: 'audience', exp: 'expires', nbf: 'not before', iat: 'issued at', jti: 'token id', azp: 'authorized party' };

function renderJwt({ header, payload, signatureBytes }) {
  const out = [];
  const claimRows = Object.entries(payload).map(([k, v]) => {
    let shown = typeof v === 'object' ? JSON.stringify(v) : String(v);
    if (['exp', 'nbf', 'iat', 'auth_time'].includes(k) && typeof v === 'number') {
      const d = new Date(v * 1000);
      shown = `${v} → ${d.toLocaleString('en-SG', { timeZone: 'Asia/Singapore', dateStyle: 'medium', timeStyle: 'short' })} SGT (${relative(d)})`;
    }
    return [CLAIMS[k] ? `${k} · ${CLAIMS[k]}` : k, shown];
  });
  let verdict = 'No expiry (exp) claim.';
  let tone = '';
  if (typeof payload.exp === 'number') {
    const expired = payload.exp * 1000 < Date.now();
    verdict = expired ? `Expired ${relative(new Date(payload.exp * 1000))}.` : `Valid for another ${relative(new Date(payload.exp * 1000)).replace('in ', '')}.`;
    tone = expired ? 'bad' : 'ok';
  }
  const v = el('p', verdict + ` Algorithm ${header.alg ?? '?'}. Signature (${signatureBytes} bytes) is not verified here.`, 'verdict ' + tone);
  out.push(card('JWT', v));
  out.push(card('Claims', kv(claimRows)));
  out.push(card('Header', copyable(JSON.stringify(header, null, 2))));
  out.push(card('Payload', copyable(JSON.stringify(payload, null, 2))));
  return out;
}

function renderUrl(u) {
  const rows = [['protocol', u.protocol], ['host', u.host], ['path', decodeURIComponent(u.pathname)]];
  if (u.hash) rows.push(['fragment', decodeURIComponent(u.hash.slice(1))]);
  const out = [card('URL', kv(rows))];
  const params = [...u.searchParams];
  if (params.length) out.push(card(`Query parameters (${params.length})`, kv(params)));
  return out;
}

/** Work out what the input is and describe every reading that makes sense, most likely first. */
function detect(input) {
  const s = input.trim();
  const found = [];
  if (!s) return found;

  const dataUrl = parseDataUrl(s);
  if (dataUrl) {
    try { found.push(['data: URL', [bytesCard(b64ToBytes(dataUrl.b64), dataUrl.mime)]]); } catch { /* bad Base64 inside */ }
    return found;
  }
  if (/^[\w-]+\.[\w-]+\.[\w-]*$/.test(s)) {
    try { found.push(['JWT', renderJwt(decodeJwt(s))]); } catch { /* not a JWT */ }
  }
  const date = asTimestamp(s);
  if (date) found.push(['Timestamp', [card('Unix timestamp', kv(timeRows(date)))]]);
  if (!date && !Number.isNaN(Date.parse(s)) && /\d{4}-\d{2}-\d{2}|\d{1,2} \w{3,} \d{4}/.test(s)) {
    found.push(['Date', [card('Date', kv(timeRows(new Date(s))))]]);
  }
  if (/^https?:\/\//i.test(s)) {
    try { found.push(['URL', renderUrl(new URL(s))]); } catch { /* not a URL */ }
  }
  if (/%[0-9a-f]{2}/i.test(s) || /\+/.test(s) && /=/.test(s) && !/^[A-Za-z0-9+/]+=*$/.test(s)) {
    try {
      const d = decodeURIComponent(s.replace(/\+/g, ' '));
      if (d !== s) found.push(['URL-encoded', [card('Percent-decoded', copyable(d))]]);
    } catch { /* malformed escape */ }
  }
  if (!found.some(([k]) => k === 'JWT') && s.length >= 4 && /^[A-Za-z0-9+/_-]+={0,2}$/.test(s.replace(/\s+/g, '')) && !/^\d+$/.test(s)) {
    try {
      const bytes = b64ToBytes(s);
      let text = null;
      try { text = utf8(bytes); } catch { /* binary */ }
      const printable = text !== null && !/[\x00-\x08\x0e-\x1f]/.test(text);
      const parts = [];
      if (printable) {
        let pretty = text;
        try { pretty = JSON.stringify(JSON.parse(text), null, 2); } catch { /* not JSON */ }
        parts.push(copyable(pretty));
      }
      // Plain words like "hello" are valid Base64 too, so only trust it when it decodes to readable text or is long.
      if (printable && sniff(bytes)?.ext !== 'svg') found.push(['Base64', [card(`Base64 → text (${bytes.length} bytes)`, ...parts)]]);
      else if (printable || s.length >= 16) found.push(['Base64', [bytesCard(bytes)]]);
    } catch { /* not Base64 */ }
  }
  return found;
}

function render() {
  const input = $('decode-in').value;
  const root = $('decode-out');
  root.replaceChildren();
  const found = detect(input);
  $('decode-kind').textContent = found.length ? found.map(([k]) => k).join(' · ') : '';
  if (!input.trim()) return status('decode-status', 'Paste something to decode.');
  if (!found.length) return status('decode-status', "Couldn't recognise that. Try one of the encode buttons below instead.", true);
  status('decode-status', found.length === 1 ? `Looks like ${found[0][0]}.` : `Could be ${found.map(([k]) => k).join(' or ')}.`);
  for (const [, cards] of found) root.append(...cards);
}

function encode(kind) {
  const text = $('decode-in').value;
  const bytes = new TextEncoder().encode(text);
  const out = {
    b64: () => bytesToB64(bytes),
    b64url: () => bytesToB64(bytes, true),
    url: () => encodeURIComponent(text),
    hex: () => [...bytes].map((b) => b.toString(16).padStart(2, '0')).join(''),
    now: () => String(Math.floor(Date.now() / 1000)),
  }[kind]();
  const root = $('decode-out');
  root.replaceChildren(card({ b64: 'Base64', b64url: 'Base64URL', url: 'URL-encoded', hex: 'Hex', now: 'Now, as a Unix timestamp' }[kind], copyable(out)));
  status('decode-status', kind === 'now' ? 'Current time in seconds since 1970.' : `Encoded ${bytes.length} bytes.`);
  $('decode-kind').textContent = '';
}

async function encodeFile(file) {
  if (!file) return;
  if (file.size > MAX_FILE_BYTES) return status('decode-status', `That file is ${humanBytes(file.size)}; the limit here is ${humanBytes(MAX_FILE_BYTES)}.`, true);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const b64 = bytesToB64(bytes);
  const mime = file.type || sniff(bytes)?.mime || 'application/octet-stream';
  const parts = [el('p', `${file.name} · ${humanBytes(bytes.length)} → ${humanBytes(b64.length)} of Base64`, 'muted')];
  if (mime.startsWith('image/')) parts.push(previewImage(bytes, mime));
  $('decode-out').replaceChildren(card('Base64', ...parts, copyableLong(b64)), card('data: URL', copyableLong(`data:${mime};base64,${b64}`)));
  $('decode-kind').textContent = '';
  status('decode-status', 'File encoded. To turn Base64 back into a file, paste it in the box.');
}

export function init() {
  $('decode-file').addEventListener('change', (e) => { encodeFile(e.target.files[0]); e.target.value = ''; });
  $('decode-in').value = SAMPLE;
  $('decode-in').addEventListener('input', render);
  document.querySelectorAll('[data-encode]').forEach((b) => b.addEventListener('click', () => encode(b.dataset.encode)));
  $('decode-clear').onclick = () => { $('decode-in').value = ''; render(); $('decode-in').focus(); };
  render();
}
