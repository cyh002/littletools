// Transfer: send text and/or a small file, get a six-digit code, receive it once within five minutes.
// The browser encrypts with a key derived from the code; this Worker only stores and returns ciphertext.
import { TTL, CHUNK, MAX_BODY, validCode, validB64, reserve, attempt, take, prune, randomId, ipKey, HOUR } from './core.js';

const TOOLS = 'https://tools.chriscyanya.com';
const BASE = { 'Cache-Control': 'no-store, max-age=0', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex, nofollow, noarchive', 'Permissions-Policy': 'camera=(), microphone=(), geolocation=()' };
const page = embedded => ({
  ...BASE,
  'Content-Security-Policy': "default-src 'none'; script-src 'self' https://challenges.cloudflare.com; style-src 'self'; connect-src 'self' https://challenges.cloudflare.com; frame-src https://challenges.cloudflare.com; img-src 'self' blob:; base-uri 'none'; form-action 'none'; object-src 'none'; frame-ancestors " + (embedded ? TOOLS : "'none'"),
  ...(embedded ? {} : { 'X-Frame-Options': 'DENY' }),
});
const API = { ...BASE, 'X-Frame-Options': 'DENY', 'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'; sandbox" };
const json = (v, status = 200) => new Response(JSON.stringify(v), { status, headers: { ...API, 'Content-Type': 'application/json; charset=utf-8' } });
const fail = (status, error) => json({ error }, status);
const ready = env => env.PUBLIC_ENABLED === 'true' && !!env.TURNSTILE_SECRET && !!env.TURNSTILE_SITE_KEY;
const stub = (env, id) => env.PASTES.get(env.PASTES.idFromName(id));
const ASSETS = ['/app.js', '/format.js', '/style.css', '/embed.js'];
const PAGES = ['/', '/embed/', '/direct', '/embed/direct']; // the last two keep old links and cached frames working

async function verify(env, token, ip, action) {
  if (typeof token !== 'string' || !token || token.length > 2048) return fail(400, 'Complete the check first');
  if (!ip) return fail(403, 'Client address unavailable');
  let v;
  try {
    v = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body: new URLSearchParams({ secret: env.TURNSTILE_SECRET, response: token, remoteip: ip }), signal: AbortSignal.timeout(8000) }).then(r => r.json());
  } catch { return fail(503, 'Verification unavailable; try again'); }
  return v.success === true && v.hostname === env.PUBLIC_HOST && v.action === action ? null : fail(403, 'Verification failed; reload and try again');
}

export default {
  async fetch(req, env) {
    const u = new URL(req.url), path = u.pathname;
    if (u.hostname !== env.PUBLIC_HOST) return fail(404, 'Not found');
    if (req.method === 'GET' && (PAGES.includes(path) || ASSETS.includes(path))) {
      const r = await env.ASSETS.fetch(ASSETS.includes(path) ? req : new Request(new URL('/index.html', u)));
      const h = new Headers(r.headers);
      for (const [k, v] of Object.entries(page(path.startsWith('/embed/')))) h.set(k, v);
      if (path.startsWith('/embed/')) h.delete('X-Frame-Options');
      return new Response(r.body, { status: r.status, headers: h });
    }
    if (path === '/version') return json({ service: 'paste', sha: env.BUILD_SHA || 'unknown' });
    if (path === '/config' && req.method === 'GET') return json({ enabled: ready(env), siteKey: ready(env) ? env.TURNSTILE_SITE_KEY : null });
    if (!ready(env)) return fail(503, 'Transfer is switched off');
    if (req.method !== 'POST' || req.headers.get('Origin') !== u.origin) return fail(path.startsWith('/api/') ? 403 : 404, path.startsWith('/api/') ? 'Origin rejected' : 'Not found');
    const ip = req.headers.get('CF-Connecting-IP');

    if (path === '/api/paste/send') {
      const code = req.headers.get('X-Code'), salt = req.headers.get('X-Salt'), iv = req.headers.get('X-Iv');
      const length = Number(req.headers.get('Content-Length'));
      if (!validCode(code) || !validB64(salt, 16) || !validB64(iv, 12)) return fail(400, 'Invalid transfer');
      if (!Number.isSafeInteger(length) || length < 17 || length > MAX_BODY) return fail(413, 'Up to 25 MiB file and 64 KiB text');
      if (req.headers.get('Content-Type') !== 'application/octet-stream') return fail(415, 'Expected encrypted bytes');
      const bad = await verify(env, req.headers.get('X-Challenge'), ip, 'create_paste');
      if (bad) return bad;
      const now = Date.now(), id = randomId();
      const r = await stub(env, 'registry').fetch('https://internal/reserve', { method: 'POST', body: JSON.stringify({ ip: await ipKey(env.TURNSTILE_SECRET, ip, now), code, id, bytes: length, now }) });
      if (!r.ok) return r;
      const stored = await stub(env, id).fetch('https://internal/store', { method: 'POST', body: req.body, headers: { 'X-Salt': salt, 'X-Iv': iv, 'X-Expires': String(now + TTL), 'X-Length': String(length) } });
      if (!stored.ok) {
        await stub(env, 'registry').fetch('https://internal/release', { method: 'POST', body: JSON.stringify({ code }) });
        return stored;
      }
      return json({ code, expires: now + TTL }, 201);
    }

    if (path === '/api/paste/receive') {
      let input;
      try { input = await req.json(); if (!validCode(input.code)) throw Error(); } catch { return fail(400, 'Enter the six-digit code'); }
      const bad = await verify(env, input.challenge, ip, 'receive_paste');
      if (bad) return bad;
      const r = await stub(env, 'registry').fetch('https://internal/take', { method: 'POST', body: JSON.stringify({ ip: await ipKey(env.TURNSTILE_SECRET, ip, Date.now()), code: input.code }) });
      if (!r.ok) return r;
      const { id } = await r.json();
      return stub(env, id).fetch('https://internal/take-data', { method: 'POST' });
    }
    return fail(404, 'Not found');
  },
};

// One class, two roles: the "registry" instance tracks codes and quotas; every other instance holds one transfer.
export class PasteStore {
  constructor(ctx) { this.ctx = ctx; }
  async fetch(req) {
    const st = this.ctx.storage, path = new URL(req.url).pathname;
    if (path === '/reserve') {
      const input = await req.json();
      const result = await st.transaction(async () => {
        const out = reserve(await st.get('codes'), input);
        if (out.state) { await st.put('codes', out.state); await this.arm(out.state, input.now); }
        return out;
      });
      if (result.error === 'code-taken') return fail(409, 'That code is in use. Press send again.');
      return result.error ? fail(429, result.error) : json({ ok: true });
    }
    if (path === '/release') {
      const { code } = await req.json();
      await st.transaction(async () => {
        const s = await st.get('codes');
        if (s) { s.active = s.active.filter(x => x.code !== code); await st.put('codes', s); }
      });
      return json({ ok: true });
    }
    if (path === '/take') {
      const { ip, code } = await req.json();
      const result = await st.transaction(async () => {
        const now = Date.now(), tries = attempt(await st.get('tries'), ip, now);
        if (!tries) return { status: 429 };
        await st.put('tries', tries);
        const s = await st.get('codes'), id = take(s, code, now);
        if (!id) return { status: 410 };
        await st.put('codes', s);
        return { status: 200, id };
      });
      return result.id ? json({ id: result.id }) : fail(result.status, result.status === 429 ? 'Too many code attempts. Wait five minutes.' : 'Code not found, expired or already used.');
    }
    if (path === '/store') {
      if (await st.get('meta')) return fail(409, 'Already stored');
      const expected = Number(req.headers.get('X-Length'));
      const reader = req.body.getReader();
      let buffer = new Uint8Array(CHUNK), fill = 0, total = 0, chunks = 0;
      const flush = async () => { if (fill) { await st.put('c:' + String(chunks++).padStart(5, '0'), buffer.slice(0, fill)); fill = 0; } };
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          total += value.byteLength;
          if (total > expected) throw Error('too large');
          for (let off = 0; off < value.byteLength;) {
            const n = Math.min(CHUNK - fill, value.byteLength - off);
            buffer.set(value.subarray(off, off + n), fill);
            fill += n; off += n;
            if (fill === CHUNK) await flush();
          }
        }
        await flush();
        if (total !== expected) throw Error('incomplete');
      } catch {
        await st.deleteAll();
        return fail(400, 'Upload interrupted or wrong size; try again');
      }
      const expires = Number(req.headers.get('X-Expires'));
      await st.put('meta', { salt: req.headers.get('X-Salt'), iv: req.headers.get('X-Iv'), bytes: total, chunks, expires });
      await st.setAlarm(expires);
      return json({ ok: true }, 201);
    }
    if (path === '/take-data') {
      const meta = await st.get('meta');
      if (!meta || meta.expires <= Date.now()) { await st.deleteAll(); return fail(410, 'Code not found, expired or already used.'); }
      const keys = Array.from({ length: meta.chunks }, (_, i) => 'c:' + String(i).padStart(5, '0'));
      const parts = [];
      for (let i = 0; i < keys.length; i += 64) { const got = await st.get(keys.slice(i, i + 64)); for (const k of keys.slice(i, i + 64)) parts.push(got.get(k)); }
      await st.deleteAll(); // delivered once, then gone
      await st.deleteAlarm();
      return new Response(new Blob(parts), { headers: { ...API, 'Content-Type': 'application/octet-stream', 'X-Salt': meta.salt, 'X-Iv': meta.iv, 'Access-Control-Expose-Headers': 'X-Salt, X-Iv' } });
    }
    return fail(404, 'Not found');
  }
  async arm(state, now) {
    const next = [Math.ceil((now + 1) / HOUR) * HOUR, ...state.active.map(x => x.expires)];
    await this.ctx.storage.setAlarm(Math.min(...next));
  }
  async alarm() {
    const st = this.ctx.storage, now = Date.now();
    const meta = await st.get('meta');
    if (meta) { if (meta.expires <= now) await st.deleteAll(); else await st.setAlarm(meta.expires); return; }
    const codes = await st.get('codes');
    if (!codes) { await st.deleteAll(); return; } // expired transfer, or data from the previous design
    for (const k of ['limits', 'attempts', 'paste']) await st.delete(k); // leftovers from the previous design
    for (const prefix of ['quick:', 'direct:']) { const old = await st.list({ prefix }); if (old.size) await st.delete([...old.keys()]); }
    const next = prune(codes, now), tries = await st.get('tries');
    if (tries && tries.window !== Math.floor(now / 300000)) await st.delete('tries');
    if (next) { await st.put('codes', next); await this.arm(next, now); } else await st.delete('codes');
  }
}
