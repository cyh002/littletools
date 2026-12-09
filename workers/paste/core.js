// Pure rules for Transfer: codes, quotas and attempt limits. Storage lives in index.js.
export const TTL = 300000, HOUR = 3600000, DAY = 86400000, WINDOW = 300000;
export const CHUNK = 1048576;                 // Durable Object values stay well under 2 MB
export const MAX_BODY = 4 + 1024 + 65536 + 25 * 1024 * 1024 + 16;
export const LIMITS = { perIp: 10, daily: 300, active: 100, activeBytes: 1024 * 1024 * 1024 };

export const validCode = c => typeof c === 'string' && /^\d{6}$/.test(c);
export const validB64 = (s, bytes) => typeof s === 'string' && s.length === Math.ceil(bytes * 4 / 3) && /^[A-Za-z0-9_-]+$/.test(s);

// Reserves a code for a new transfer, or explains why not. Returns {state} or {error}.
export function reserve(old, { ip, code, id, bytes, now }) {
  const hour = Math.floor(now / HOUR), day = Math.floor(now / DAY);
  const s = {
    hour, day,
    ips: old?.hour === hour ? { ...old.ips } : {},
    daily: old?.day === day ? old.daily : 0,
    active: (old?.active || []).filter(x => x.expires > now),
  };
  if (s.active.some(x => x.code === code)) return { error: 'code-taken' };
  if (s.active.length >= LIMITS.active || s.active.reduce((n, x) => n + x.bytes, 0) + bytes > LIMITS.activeBytes) return { error: 'Too many transfers in progress. Try again in five minutes.' };
  if (s.daily >= LIMITS.daily) return { error: 'Daily transfer limit reached. Try again tomorrow (UTC).' };
  if ((s.ips[ip] || 0) >= LIMITS.perIp) return { error: 'Limit: 10 transfers per hour from your network. Try again later.' };
  s.ips[ip] = (s.ips[ip] || 0) + 1;
  s.daily++;
  s.active.push({ code, id, bytes, expires: now + TTL, taken: false });
  return { state: s };
}

// Code-entry guessing limit: 5 per IP and 100 in total per five-minute window.
export function attempt(old, ip, now) {
  const window = Math.floor(now / WINDOW);
  const next = old?.window === window ? { window, total: old.total, ips: { ...old.ips } } : { window, total: 0, ips: {} };
  if (next.total >= 100 || (next.ips[ip] || 0) >= 5) return null;
  next.total++;
  next.ips[ip] = (next.ips[ip] || 0) + 1;
  return next;
}

// Single use: returns the paste id once, then marks the code taken (it stays reserved until expiry).
export function take(state, code, now) {
  const item = state?.active?.find(x => x.code === code && x.expires > now && !x.taken);
  if (!item) return null;
  item.taken = true;
  return item.id;
}

export function prune(old, now) {
  if (!old) return null;
  const hour = Math.floor(now / HOUR), day = Math.floor(now / DAY);
  const s = { hour, day, ips: old.hour === hour ? old.ips : {}, daily: old.day === day ? old.daily : 0, active: old.active.filter(x => x.expires > now) };
  return s.active.length || s.daily || Object.keys(s.ips).length ? s : null;
}

const enc = new TextEncoder();
const hex = b => Array.from(new Uint8Array(b), x => x.toString(16).padStart(2, '0')).join('');
export const randomId = () => hex(crypto.getRandomValues(new Uint8Array(16)));
export async function ipKey(secret, ip, now) {
  const k = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', k, enc.encode('paste:' + Math.floor(now / HOUR) + ':' + ip)));
}
