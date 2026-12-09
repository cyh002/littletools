// Small helpers shared by the public Workers: quotas, bounded reads, tokens and Turnstile.
const enc = new TextEncoder();
export const HOUR = 3600000, DAY = 86400000;

// Fixed-window creation quota: perIp per IP per hour, daily per UTC day, active concurrently.
export function reserve(previous, ip, now, id, { ttl = HOUR, perIp = 3, daily = 300, active = 100 } = {}) {
  const hour = Math.floor(now / HOUR), day = Math.floor(now / DAY);
  const s = {
    hour, day,
    ips: previous?.hour === hour ? { ...previous.ips } : {},
    daily: previous?.day === day ? previous.daily : 0,
    active: (previous?.active || []).filter(x => x.expires > now),
  };
  if (s.active.length >= active || s.daily >= daily || (s.ips[ip] || 0) >= perIp) return null;
  s.ips[ip] = (s.ips[ip] || 0) + 1;
  s.daily++;
  s.active.push({ id, expires: now + ttl });
  return s;
}

// Drops expired entries; returns null when nothing is left to keep.
export function prune(old, now) {
  if (!old) return null;
  const active = old.active.filter(x => x.expires > now);
  const day = Math.floor(now / DAY), hour = Math.floor(now / HOUR);
  const daily = old.day === day ? old.daily : 0, ips = old.hour === hour ? old.ips : {};
  if (!active.length && !daily && !Object.keys(ips).length) return null;
  return { hour, day, daily, ips, active };
}

export async function readBounded(req, max) {
  const length = req.headers.get('content-length');
  if (length !== null && (!/^\d+$/.test(length) || Number(length) > max)) throw Error('too large');
  if (!req.body) return new Uint8Array();
  const reader = req.body.getReader(), chunks = [];
  let n = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      n += value.byteLength;
      if (n > max) { reader.cancel().catch(() => {}); throw Error('too large'); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const out = new Uint8Array(n);
  let offset = 0;
  for (const c of chunks) { out.set(c, offset); offset += c.byteLength; }
  return out;
}

export const size = s => enc.encode(s).length;
export const hex = b => Array.from(new Uint8Array(b), x => x.toString(16).padStart(2, '0')).join('');
export const random = (bytes = 32) => hex(crypto.getRandomValues(new Uint8Array(bytes)));
export const digest = async s => hex(await crypto.subtle.digest('SHA-256', enc.encode(s)));
export async function ipKey(secret, label, ip, now) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, enc.encode(label + ':' + Math.floor(now / HOUR) + ':' + ip)));
}
export function same(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

// Server-side Turnstile check bound to the expected hostname and action.
export async function turnstile(env, token, ip, action, fetcher = fetch) {
  if (typeof token !== 'string' || !token || token.length > 2048) return 'Complete verification first';
  if (!ip) return 'Client address unavailable';
  let v;
  try {
    const r = await fetcher('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      body: new URLSearchParams({ secret: env.TURNSTILE_SECRET, response: token, remoteip: ip }),
      signal: AbortSignal.timeout(8000),
    });
    v = await r.json();
  } catch { return 'Verification unavailable'; }
  if (v.success !== true || v.hostname !== env.PUBLIC_HOST || v.action !== action) return 'Verification failed';
  return null;
}
