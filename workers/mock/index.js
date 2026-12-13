// Public Mock API: anyone (after Turnstile) gets a random base URL serving up to 10 synthetic JSON
// endpoints for 24 hours. Owners edit with a per-session token kept only in their browser.
import { TTL, MAX_REQUESTS, MAX_EDITS, METHODS, endpoints, match, allowedAt } from './core.js';
import { HOUR, reserve, prune, readBounded, random, digest, ipKey, same, turnstile } from '../shared/limits.js';

const TOOLS = 'https://tools.chriscyanya.com';
const BASE = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' };
const page = embedded => ({
  ...BASE,
  'Content-Security-Policy': "default-src 'none'; script-src 'self' https://challenges.cloudflare.com; style-src 'self'; connect-src 'self' https://challenges.cloudflare.com; frame-src https://challenges.cloudflare.com; img-src 'self' data:; base-uri 'none'; form-action 'none'; object-src 'none'; frame-ancestors " + (embedded ? TOOLS : "'none'"),
  ...(embedded ? {} : { 'X-Frame-Options': 'DENY' }),
});
const API = { ...BASE, 'X-Frame-Options': 'DENY', 'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'; sandbox" };
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Expose-Headers': 'X-Mock-Remaining' };
function json(v, status = 200, extra = {}) {
  return new Response(status === 204 || v === undefined ? null : JSON.stringify(v), { status, headers: { ...API, 'Content-Type': 'application/json; charset=utf-8', ...extra } });
}
const err = (status, message, extra) => json({ error: message }, status, extra);
const enabled = env => env.PUBLIC_ENABLED === 'true' && !!env.TURNSTILE_SECRET && !!env.TURNSTILE_SITE_KEY;
const stub = (ns, id) => ns.get(ns.idFromName(id));
const ASSETS = ['/app.js', '/style.css', '/embed.js', '/endpoints.js', '/http-status.js', '/http-status.css', '/console.js', '/console.css'];

export default {
  async fetch(req, env) {
    const u = new URL(req.url), path = u.pathname;
    if (u.hostname !== env.PUBLIC_HOST) return err(404, 'Not found');
    if (req.method === 'GET' && (path === '/' || path === '/embed/' || ASSETS.includes(path))) {
      const asset = ASSETS.includes(path) ? req : new Request(new URL('/index.html', u));
      const res = await env.ASSETS.fetch(asset), h = new Headers(res.headers);
      for (const [k, v] of Object.entries(page(path === '/embed/'))) h.set(k, v);
      return new Response(res.body, { status: res.status, headers: h });
    }
    if (path === '/version') return json({ service: 'mock', sha: env.BUILD_SHA || 'unknown' });
    if (path === '/config' && req.method === 'GET') return json({ enabled: enabled(env), siteKey: enabled(env) ? env.TURNSTILE_SITE_KEY : null });
    const m = path.match(/^\/m\/([a-f0-9]{32})(\/.*)?$/);
    // Public synthetic routes must expose HTTP failures to browser clients, even when the ID is malformed.
    const publicMock = path === '/m' || path.startsWith('/m/');
    // Preflight grants only transport access; the real request still enforces all route and service checks.
    if (publicMock && req.method === 'OPTIONS') {
      return json(undefined, 204, { ...CORS, 'Access-Control-Allow-Methods': [...METHODS, 'HEAD', 'OPTIONS'].join(', '), 'Access-Control-Allow-Headers': 'Content-Type, Authorization, Accept', 'Access-Control-Max-Age': '600' });
    }
    if (!enabled(env)) return err(503, 'Mock API is switched off', publicMock ? CORS : {});
    if (publicMock && !m) return err(404, 'Invalid mock API URL', CORS);
    if (m) {
      if (req.method !== 'OPTIONS' && req.method !== 'HEAD' && !METHODS.includes(req.method)) return err(405, 'Method not supported', CORS);
      if (u.search.length > 2048) return err(414, 'Query too large', CORS);
      return stub(env.MOCKS, m[1]).fetch(new Request('https://internal/serve', { method: 'POST', headers: { 'X-Method': req.method, 'X-Path': m[2] || '/', 'X-Preflight': req.headers.get('Access-Control-Request-Method') || '' } }));
    }
    if (req.headers.get('Origin') !== u.origin) return err(403, 'Origin rejected');
    if (path === '/api/create' && req.method === 'POST') {
      let input, list;
      try { input = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(await readBounded(req, 24576))); list = endpoints(input.endpoints); }
      catch (e) { return err(400, e.message === 'too large' ? 'Request too large' : e.message || 'Invalid endpoints'); }
      const ip = req.headers.get('CF-Connecting-IP');
      const problem = await turnstile(env, input.challenge, ip, 'create_mock');
      if (problem) return err(problem === 'Verification unavailable' ? 503 : 403, problem);
      const id = random(16), token = random(), now = Date.now();
      const key = await ipKey(env.TURNSTILE_SECRET, 'mock', ip, now);
      const ok = await stub(env.REGISTRY, 'global').fetch('https://internal/reserve', { method: 'POST', body: JSON.stringify({ id, ip: key, now }) });
      if (!ok.ok) return err(429, 'Too many mock APIs right now; try again later');
      const made = await stub(env.MOCKS, id).fetch('https://internal/init', { method: 'POST', body: JSON.stringify({ endpoints: list, hash: await digest(token), expires: now + TTL, count: 0, edits: 0 }) });
      if (!made.ok) return err(503, 'Mock API unavailable');
      return json({ id, token, expires: now + TTL, endpoints: list, count: 0 }, 201);
    }
    const s = path.match(/^\/api\/session\/([a-f0-9]{32})$/);
    if (s && ['GET', 'PUT', 'DELETE'].includes(req.method)) return stub(env.MOCKS, s[1]).fetch(req);
    return err(404, 'Not found');
  },
};

export class Registry {
  constructor(ctx) { this.ctx = ctx; }
  async fetch(req) {
    const { id, ip, now } = await req.json();
    const ok = await this.ctx.storage.transaction(async tx => {
      const next = reserve(await tx.get('limits'), ip, now, id, { ttl: TTL, perIp: 5 });
      if (!next) return false;
      await tx.put('limits', next);
      return true;
    });
    if (ok) await this.ctx.storage.setAlarm(Math.ceil((now + 1) / HOUR) * HOUR);
    return json({ ok }, ok ? 200 : 429);
  }
  async alarm() {
    const now = Date.now();
    const keep = await this.ctx.storage.transaction(async tx => {
      const next = prune(await tx.get('limits'), now);
      if (!next) { await tx.delete('limits'); return false; }
      await tx.put('limits', next);
      return true;
    });
    if (keep) await this.ctx.storage.setAlarm(Math.ceil((now + 1) / HOUR) * HOUR);
  }
}

export class Mock {
  constructor(ctx) { this.ctx = ctx; }
  async fetch(req) {
    const u = new URL(req.url), st = this.ctx.storage;
    if (u.hostname === 'internal' && u.pathname === '/init') {
      const cfg = await req.json();
      if (await st.get('config')) return err(409, 'Already exists');
      await st.put('config', cfg);
      await st.setAlarm(cfg.expires);
      return json({ ok: true });
    }
    const cfg = await st.get('config');
    if (u.hostname === 'internal' && u.pathname === '/serve') return this.serve(req, cfg);
    if (!cfg || cfg.expires <= Date.now()) return err(410, 'Mock API expired or unknown');
    const auth = req.headers.get('Authorization') || '';
    if (!auth.startsWith('Bearer ') || auth.length > 200 || !same(await digest(auth.slice(7)), cfg.hash)) return err(401, 'Not your mock API');
    const view = c => ({ endpoints: c.endpoints, count: c.count, edits: c.edits, expires: c.expires });
    if (req.method === 'GET') return json(view(cfg));
    if (req.method === 'DELETE') { await this.alarm(); return json(undefined, 204); }
    let list;
    try { list = endpoints(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(await readBounded(req, 24576))).endpoints); }
    catch (e) { return err(400, e.message === 'too large' ? 'Request too large' : e.message || 'Invalid endpoints'); }
    const next = await st.transaction(async tx => {
      const c = await tx.get('config');
      if (!c || c.expires <= Date.now() || c.edits >= MAX_EDITS) return null;
      c.endpoints = list; c.edits++;
      await tx.put('config', c);
      return c;
    });
    return next ? json(view(next)) : err(429, 'Edit limit reached');
  }
  async serve(req, cfg) {
    const method = req.headers.get('X-Method'), path = req.headers.get('X-Path');
    if (!cfg || cfg.expires <= Date.now()) return err(410, 'Mock API expired or unknown', CORS);
    if (method === 'OPTIONS') {
      const allow = allowedAt(cfg.endpoints, path);
      return json(undefined, 204, { ...CORS, 'Access-Control-Allow-Methods': (allow.length ? allow : METHODS).join(', ') + ', OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type, Authorization, Accept', 'Access-Control-Max-Age': '600' });
    }
    const next = await this.ctx.storage.transaction(async tx => {
      const c = await tx.get('config');
      if (!c || c.expires <= Date.now() || c.count >= MAX_REQUESTS) return null;
      c.count++;
      await tx.put('config', c);
      return c;
    });
    if (!next) return err(429, 'Request limit reached for this mock API', CORS);
    const left = { ...CORS, 'X-Mock-Remaining': String(MAX_REQUESTS - next.count) };
    const hit = match(next.endpoints, method, path);
    if (!hit) {
      const allow = allowedAt(next.endpoints, path);
      return allow.length ? err(405, 'Method not configured here', { ...left, Allow: allow.join(', ') }) : err(404, 'No mock endpoint at ' + path, left);
    }
    if (method === 'HEAD' || hit.status === 204) return new Response(null, { status: hit.status, headers: { ...API, 'Content-Type': 'application/json; charset=utf-8', ...left } });
    return json(hit.body, hit.status, left);
  }
  async alarm() {
    await this.ctx.storage.deleteAll();
    await this.ctx.storage.deleteAlarm();
  }
}
