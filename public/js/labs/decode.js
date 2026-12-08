// 04 Decode: paste a JWT, Base64, URL, percent-encoded text or a Unix timestamp; it works out which.
// Also encodes the other way. Everything runs in this tab.
import { $, el, status, copyWithFeedback, relative, table } from '../ui.js';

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

function copyable(text, className = 'preview') {
  const wrap = el('div', undefined, 'copyable');
  const pre = el('pre', text, className);
  const b = el('button', 'Copy', 'secondary small');
  b.type = 'button';
  b.addEventListener('click', () => copyWithFeedback(b, text));
  wrap.append(pre, b);
  return wrap;
}

function kv(rows) {
  const wrap = el('div', undefined, 'table-wrap');
  wrap.append(table(['', ''], rows));
  wrap.querySelector('thead').remove();
  return wrap;
}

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
      } else {
        parts.push(el('p', `${bytes.length} bytes of binary data:`, 'muted'), copyable(hex(bytes)));
      }
      // Plain words like "hello" are valid Base64 too, so only trust it when it decodes to readable text or is long.
      if (printable || s.length >= 16) found.push(['Base64', [card(`Base64 → ${printable ? 'text' : 'bytes'} (${bytes.length} bytes)`, ...parts)]]);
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

export function init() {
  $('decode-in').value = SAMPLE;
  $('decode-in').addEventListener('input', render);
  document.querySelectorAll('[data-encode]').forEach((b) => b.addEventListener('click', () => encode(b.dataset.encode)));
  $('decode-clear').onclick = () => { $('decode-in').value = ''; render(); $('decode-in').focus(); };
  render();
}
