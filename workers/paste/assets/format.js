// Transfer payload format, shared by the browser page and the tests.
// Plaintext = [4-byte header length][header JSON][text bytes][file bytes], then AES-256-GCM.
// The key is PBKDF2-SHA256(six-digit code, random salt), so stored bytes are unreadable without the code.
export const MAX_TEXT = 65536, MAX_FILE = 25 * 1024 * 1024, ITERATIONS = 200000;
export const MAX_CIPHER = 4 + 1024 + MAX_TEXT + MAX_FILE + 16;
const enc = new TextEncoder();

export function randomCode() {
  const n = new Uint32Array(1), limit = Math.floor(4294967296 / 1000000) * 1000000;
  do crypto.getRandomValues(n); while (n[0] >= limit);
  return String(n[0] % 1000000).padStart(6, '0');
}
export function safeName(name) {
  const cleaned = String(name || '').replace(/[\x00-\x1f\x7f/\\:*?"<>|‪-‮⁦-⁩]/g, '_').trim().slice(0, 180);
  return !cleaned || cleaned === '.' || cleaned === '..' ? 'received-file' : cleaned;
}
const b64 = b => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));

async function key(code, salt) {
  const base = await crypto.subtle.importKey('raw', enc.encode('littletools-transfer-v2:' + code), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ITERATIONS }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

// text: string, file: Blob|null (with .name). Returns {body: Uint8Array, salt, iv} (salt/iv base64url).
export async function seal(code, text, file) {
  const t = enc.encode(text || '');
  if (t.length > MAX_TEXT) throw Error('Text is over 64 KiB');
  if (file && file.size > MAX_FILE) throw Error('File is over 25 MiB');
  if (!t.length && !file) throw Error('Add text or a file');
  const header = enc.encode(JSON.stringify({ v: 2, textBytes: t.length, name: file ? safeName(file.name) : '', fileBytes: file ? file.size : 0 }));
  const plain = new Uint8Array(4 + header.length + t.length + (file ? file.size : 0));
  new DataView(plain.buffer).setUint32(0, header.length);
  plain.set(header, 4);
  plain.set(t, 4 + header.length);
  if (file) plain.set(new Uint8Array(await file.arrayBuffer()), 4 + header.length + t.length);
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const body = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await key(code, salt), plain));
  plain.fill(0);
  return { body, salt: b64(salt), iv: b64(iv) };
}

// Returns {text, name, file: Blob|null}. Throws if the code or data is wrong.
export async function open(code, body, salt, iv) {
  let plain;
  try { plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv) }, await key(code, unb64(salt)), body)); }
  catch { throw Error('Could not decrypt this transfer'); }
  const n = new DataView(plain.buffer).getUint32(0);
  if (n > 1024 || 4 + n > plain.length) throw Error('Damaged transfer');
  const h = JSON.parse(new TextDecoder().decode(plain.subarray(4, 4 + n)));
  const start = 4 + n;
  if (h.v !== 2 || !Number.isSafeInteger(h.textBytes) || !Number.isSafeInteger(h.fileBytes) || start + h.textBytes + h.fileBytes !== plain.length) throw Error('Damaged transfer');
  const text = new TextDecoder('utf-8', { fatal: true }).decode(plain.subarray(start, start + h.textBytes));
  const file = h.fileBytes ? new Blob([plain.subarray(start + h.textBytes)], { type: 'application/octet-stream' }) : null;
  return { text, name: file ? safeName(h.name) : '', file };
}
