// LittleTools load check. One file for both sides:
//   browser   imported by Endpoint Lab (Load check panel), capped at 16 in parallel, 500 requests
//   terminal  curl -fsSO https://tools.chriscyanya.com/js/loadcheck.mjs && node loadcheck.mjs --help
// It ramps parallel requests (1, 2, 4 … max), times each one, then flags the usual problems:
// where latency bends, rate limits without Retry-After, proxy timeouts, stream stalls, 5xx,
// inconsistent error bodies and latency creep. Optional bad-input probes check 4xx vs 5xx.
// Only point it at endpoints you are allowed to test. Reports never contain URLs paths,
// header values, request bodies or response bodies.

export const VERSION = 1;
export const LIMITS = { browser: { parallel: 16, total: 500 }, cli: { parallel: 64, total: 5000 } };
export const STALL_MS = 5000;
const ERRS = [null, 'timeout', 'network', 'cancelled'];
const PROXY_TIMEOUTS = [
  [29, 'AWS API Gateway (29 s)'], [30, 'a 30 s load balancer or app server limit'],
  [60, 'the nginx / AWS ALB default (60 s)'], [100, "Cloudflare's proxy timeout (100 s)"],
  [120, 'a 120 s gateway limit'], [300, 'a 5-minute proxy limit'],
];

const round = (n) => Math.round(n);
const wait = (ms, signal) => new Promise(res => {
  if (signal?.aborted) return res();
  const t = setTimeout(done, ms);
  function done() { clearTimeout(t); signal?.removeEventListener('abort', done); res(); }
  signal?.addEventListener('abort', done, { once: true });
});
const now = () => performance.now();

/** Accept https anywhere and http only on localhost. No credentials or fragments in the URL. */
export function checkUrl(value) {
  const u = new URL(String(value).trim());
  if (u.username || u.password || u.hash) throw Error('Do not put credentials or fragments in the URL.');
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && local)) throw Error('Use HTTPS, or HTTP on localhost.');
  return u;
}
export const isLocal = (url) => ['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname);

/** 1, 2, 4 … up to and including max. */
export function ladder(max) {
  const out = [];
  for (let c = 1; c < max; c *= 2) out.push(c);
  out.push(max);
  return out;
}

/** POST {base}/chat/completions with a tiny synthetic prompt. */
export function chatPlan(base, model, prompt, stream = false) {
  if (!String(model || '').trim()) throw Error('Enter a model ID.');
  const u = checkUrl(base);
  u.pathname = u.pathname.replace(/\/+$/, '').replace(/\/(?:chat\/completions|models|embeddings|responses)$/, '') + '/chat/completions';
  const body = { model: model.trim(), messages: [{ role: 'user', content: prompt || 'Reply with the word hello.' }] };
  if (stream) body.stream = true;
  return { url: u.href, method: 'POST', body: JSON.stringify(body) };
}

/** A short description of an error body's shape, e.g. {error{code,message,type}} or html. */
export function shapeOf(text) {
  const t = String(text || '').trim();
  if (!t) return 'empty';
  try {
    const v = JSON.parse(t);
    if (!v || typeof v !== 'object' || Array.isArray(v)) return 'json ' + (Array.isArray(v) ? 'array' : typeof v);
    const keys = Object.keys(v).sort().map(k => v[k] && typeof v[k] === 'object' && !Array.isArray(v[k]) ? k + '{' + Object.keys(v[k]).sort().join(',') + '}' : k);
    return '{' + keys.join(',') + '}';
  } catch {
    return /^<(!doctype|html|head|body)/i.test(t) ? 'html' : 'text';
  }
}

export const isOk = (s) => !s.err && s.status >= 200 && s.status < 400;
export function bucket(s) {
  if (s.err || !s.status) return 'none';
  if (s.status === 429) return '429';
  if (s.status >= 500) return '5xx';
  if (s.status >= 400) return '4xx';
  return 'ok';
}

/** Send one request and time it: headers (ttfb), whole body (ms), longest pause in an SSE stream (gap). */
export async function sendOnce({ url, method = 'GET', headers = {}, body, timeoutMs = 60000, signal, fetcher = fetch, clock = now }) {
  const ctl = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; ctl.abort(); }, timeoutMs);
  const stop = () => ctl.abort();
  if (signal?.aborted) stop();
  signal?.addEventListener('abort', stop, { once: true });
  const t0 = clock();
  const s = { ms: 0, ttfb: 0, status: 0, err: null, retry: null, gap: 0, shape: null };
  try {
    const h = new Headers(headers);
    if (body !== undefined && !h.has('content-type')) h.set('content-type', 'application/json');
    const res = await fetcher(url, { method, headers: h, body, signal: ctl.signal, redirect: 'error', credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer' });
    s.ttfb = clock() - t0;
    s.status = res.status;
    if (res.status === 429) s.retry = res.headers.get('retry-after') !== null;
    const sse = (res.headers.get('content-type') || '').includes('event-stream');
    let text = '', bytes = 0, last = clock();
    const dec = new TextDecoder();
    if (res.body) {
      const reader = res.body.getReader();
      try {
        for (;;) {
          const { done, value } = await reader.read();
          const t = clock();
          if (sse) s.gap = Math.max(s.gap, t - last);
          last = t;
          if (done) break;
          bytes += value.byteLength;
          if (res.status >= 400 && text.length < 65536) text += dec.decode(value, { stream: true });
          if (bytes > 1 << 20) break;
        }
      } finally { reader.cancel().catch(() => {}); }
    }
    if (res.status >= 400) s.shape = shapeOf(text);
  } catch {
    s.err = timedOut ? 'timeout' : signal?.aborted ? 'cancelled' : 'network';
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', stop);
  }
  s.ms = round(clock() - t0);
  s.ttfb = round(s.ttfb);
  s.gap = round(s.gap);
  return s;
}

/**
 * Closed-loop ramp: for each step, `c` workers send back-to-back requests for stepSeconds.
 * Each worker pauses 1 s after a 429 and 250 ms after any other failure.
 * Stops early on cancel, on the request cap, or when half of a step's requests fail.
 */
export async function runRamp({ send, steps, stepSeconds, total, signal, onSample = () => {}, onStep = () => {}, clock = now }) {
  const samples = [], windows = [];
  const t0 = clock();
  let sent = 0, stopped = null;
  for (const c of steps) {
    if (signal?.aborted) break;
    if (sent >= total) { stopped = 'request cap reached'; break; }
    const start = clock(), end = start + stepSeconds * 1000, before = samples.length;
    onStep({ c, start: round(start - t0) });
    const worker = async () => {
      while (clock() < end && sent < total && !signal?.aborted) {
        sent++;
        const t = round(clock() - t0);
        const s = await send();
        if (s.err === 'cancelled') return;
        s.c = c; s.t = t;
        samples.push(s);
        onSample(s, samples);
        // Back off after a failure so a fast 429 or 5xx is not hammered in a tight loop.
        if (!isOk(s)) await wait(s.status === 429 ? 1000 : 250, signal);
      }
    };
    await Promise.all(Array.from({ length: c }, worker));
    windows.push({ c, start: round(start - t0), end: round(clock() - t0) });
    const step = samples.slice(before);
    if (step.length >= 4 && step.filter(s => !isOk(s)).length / step.length >= 0.5) { stopped = `half the requests failed at ${c} in parallel`; break; }
  }
  if (signal?.aborted) stopped = 'cancelled';
  return { samples, windows, stopped };
}

const sorted = (a) => [...a].sort((x, y) => x - y);
/** Nearest-rank percentile of an ascending array; null when empty. */
export function percentile(asc, p) {
  if (!asc.length) return null;
  return asc[Math.min(asc.length - 1, Math.max(0, Math.ceil(p / 100 * asc.length) - 1))];
}
const median = (a) => percentile(sorted(a), 50);

/** One row per step: counts, throughput, latency percentiles of the successful requests. */
export function summarize(samples, windows) {
  return windows.map(w => {
    const step = samples.filter(s => s.c === w.c);
    const ok = step.filter(isOk);
    const ms = sorted(ok.map(s => s.ms)), tt = sorted(ok.map(s => s.ttfb));
    const codes = { ok: 0, '4xx': 0, '429': 0, '5xx': 0, none: 0 };
    for (const s of step) codes[bucket(s)]++;
    const secs = Math.max(0.001, (w.end - w.start) / 1000);
    return { c: w.c, n: step.length, ok: ok.length, rps: step.length / secs, okRps: ok.length / secs, p50: percentile(ms, 50), p95: percentile(ms, 95), p99: percentile(ms, 99), ttfb50: percentile(tt, 50), ttfb95: percentile(tt, 95), codes };
  });
}

/** The step where p95 first doubles over the first step (and by at least 100 ms). */
export function knee(steps) {
  const base = steps.find(s => s.p95 !== null);
  if (!base) return null;
  const hit = steps.find(s => s.c > base.c && s.p95 !== null && s.p95 > 2 * base.p95 && s.p95 - base.p95 >= 100);
  return hit ? { at: hit.c, from: base.p95, fromC: base.c, to: hit.p95 } : null;
}

export const fmtMs = (ms) => ms === null || ms === undefined ? '—' : ms >= 10000 ? (ms / 1000).toFixed(0) + ' s' : ms >= 1000 ? (ms / 1000).toFixed(1) + ' s' : round(ms) + ' ms';
const plural = (n, word) => n + ' ' + word + (n === 1 ? '' : 's');

/** Findings, worst first. level: bad | warn | info | ok. */
export function flags({ env, samples, steps, probes = [], timeoutMs }) {
  const out = [];
  const add = (level, title, detail) => out.push({ level, title, detail });
  const top = steps.length ? steps[steps.length - 1].c : 0;

  const none = samples.filter(s => s.err === 'network');
  if (none.length) add('bad', plural(none.length, 'request') + ' got no readable response',
    env === 'browser' ? 'Usually CORS: the endpoint does not allow this site. It can also be DNS, TLS or a dropped connection. The terminal command has no CORS limits.' : 'DNS, TLS, a refused or reset connection. Check the host and that it accepts this many connections.');

  const s5 = samples.filter(s => s.status >= 500);
  if (s5.length) {
    const codes = [...new Set(s5.map(s => s.status))].sort().join(', ');
    add('bad', plural(s5.length, 'server error') + ' (' + codes + ')', 'First seen at ' + Math.min(...s5.map(s => s.c)) + ' in parallel.');
  }

  const s4 = samples.filter(s => s.status >= 400 && s.status < 500 && s.status !== 429);
  if (s4.length) {
    const codes = [...new Set(s4.map(s => s.status))].sort().join(', ');
    const all = s4.length === samples.length;
    add(all ? 'bad' : 'warn', plural(s4.length, 'request') + ' rejected (' + codes + ')', all ? 'Every request was rejected, so this measured errors, not the endpoint. Check the URL, method, body and credentials with a single request first.' : 'First seen at ' + Math.min(...s4.map(s => s.c)) + ' in parallel. A 4xx that appears only under load often means a quota or a WAF rule.');
  }

  const fails = samples.filter(s => s.err !== 'timeout' && (s.status >= 500 || s.status === 408));
  let best = null;
  for (const [sec, label] of PROXY_TIMEOUTS) {
    const hits = fails.filter(s => Math.abs(s.ms / 1000 - sec) <= 1.5).length;
    if (hits >= 2 && (!best || hits > best.hits)) best = { sec, label, hits };
  }
  if (best) add('bad', 'Failures cluster at ~' + best.sec + ' s', plural(best.hits, 'failure') + ' took about ' + best.sec + ' s: that matches ' + best.label + '. A proxy is cutting requests off, not the API.');

  const to = samples.filter(s => s.err === 'timeout');
  if (to.length) add('warn', plural(to.length, 'request') + ' hit the ' + fmtMs(timeoutMs) + ' client timeout', 'Raise the timeout to see whether the server answers later or a proxy cuts it off first.');

  const r429 = samples.filter(s => s.status === 429);
  if (r429.length) {
    const from = Math.min(...r429.map(s => s.c));
    const bare = r429.filter(s => s.retry === false).length;
    if (bare) add('warn', 'Rate limited from ' + from + ' in parallel, with no Retry-After', plural(bare, '429') + ' gave clients no hint when to retry.' + (env === 'browser' ? ' The header may exist but be hidden by CORS (Access-Control-Expose-Headers); the terminal command sees every header.' : ''));
    else add('info', 'Rate limited from ' + from + ' in parallel', 'Every 429 carried Retry-After.');
  }

  const k = knee(steps);
  if (k) add('warn', 'Latency bends at ' + k.at + ' in parallel', 'p95 goes from ' + fmtMs(k.from) + ' at ' + k.fromC + ' to ' + fmtMs(k.to) + ' at ' + k.at + '.');

  for (let i = 1; i < steps.length; i++) {
    const a = steps[i - 1], b = steps[i];
    if (a.ok >= 4 && b.c >= 2 * a.c && b.okRps < 1.25 * a.okRps) {
      add('info', 'Throughput stops growing at ' + a.c + ' in parallel', 'About ' + a.okRps.toFixed(1) + ' successful req/s. Past that, requests queue instead of running side by side.');
      break;
    }
  }

  const stalls = samples.filter(s => s.gap > STALL_MS);
  if (stalls.length) add('warn', 'Streams paused up to ' + fmtMs(Math.max(...stalls.map(s => s.gap))) + ' mid-response', plural(stalls.length, 'stream') + ' went quiet for over ' + STALL_MS / 1000 + ' s. A buffering proxy, or the model stalled.');

  const shapes = new Map();
  for (const s of [...samples, ...probes]) if (s.shape && s.status >= 400) shapes.set(s.shape, (shapes.get(s.shape) || 0) + 1);
  if (shapes.size > 1) add('warn', 'Errors come back in ' + shapes.size + ' different shapes',
    [...shapes].map(([k, n]) => k + ' ×' + n).join(' · ') + (shapes.has('html') ? '. An HTML page means a proxy answered, not the API.' : '. Clients will struggle to parse them all.'));

  for (const st of steps) {
    const okS = samples.filter(s => s.c === st.c && isOk(s)).sort((a, b) => a.t - b.t);
    if (okS.length < 12) continue;
    const q = Math.floor(okS.length / 4);
    const first = median(okS.slice(0, q).map(s => s.ms)), last = median(okS.slice(-q).map(s => s.ms));
    if (last > 1.5 * first && last - first >= 200) {
      add('warn', 'Latency creeps up at ' + st.c + ' in parallel', 'Median goes from ' + fmtMs(first) + ' to ' + fmtMs(last) + ' within one step: queue build-up, a leak, or throttling that slows instead of rejecting.');
      break;
    }
  }

  for (const p of probes) {
    if (p.verdict === 'bad') add('bad', p.name + ' → ' + (p.status || 'no response'), p.why);
    else if (p.verdict === 'warn') add('warn', p.name + ' → ' + p.status, p.why);
  }

  if (env === 'browser' && top > 6) add('info', 'Above 6 in parallel the browser may queue requests itself', 'Over HTTP/1.1 a browser opens at most 6 connections per host, so higher steps can look like server queuing. Run the terminal command to load past 6 for real.');

  if (samples.some(isOk) && !out.some(f => f.level === 'bad' || f.level === 'warn')) add('ok', 'Nothing obvious broke up to ' + top + ' in parallel', 'Push further from the terminal (up to ' + LIMITS.cli.parallel + ') if you need a real ceiling.');
  const order = { bad: 0, warn: 1, info: 2, ok: 3 };
  return out.sort((a, b) => order[a.level] - order[b.level]);
}

const AUTH = /auth|key|token|secret|signature/i;
function withText(json, text) {
  const v = structuredClone(json);
  const m = Array.isArray(v.messages) ? v.messages[v.messages.length - 1] : null;
  if (m && typeof m === 'object') m.content = text;
  else if (typeof v.input === 'string') v.input = text;
  else v.text = text;
  return v;
}

/** Malformed and edge-case variants of one request. Each should get a 4xx, never a 5xx. */
export function probePlans(plan) {
  const headers = plan.headers || {};
  const out = [];
  const noCT = Object.fromEntries(Object.entries(headers).filter(([k]) => k.toLowerCase() !== 'content-type'));
  const auth = Object.keys(headers).filter(k => AUTH.test(k));
  if (auth.length) out.push({ id: 'noauth', name: 'No credentials', expect: '401 / 403', plan: { ...plan, headers: Object.fromEntries(Object.entries(headers).filter(([k]) => !auth.includes(k))) } });
  const u = new URL(plan.url);
  u.pathname = u.pathname.replace(/\/+$/, '') + '/__littletools_missing';
  out.push({ id: 'path', name: 'Unknown path', expect: '404', plan: { ...plan, url: u.href } });
  if (plan.body !== undefined) {
    out.push({ id: 'empty', name: 'Empty body', expect: '400 / 422', plan: { ...plan, body: '' } });
    out.push({ id: 'badjson', name: 'Invalid JSON', expect: '400', plan: { ...plan, body: '{"model":' } });
    out.push({ id: 'ctype', name: 'Wrong Content-Type', expect: '400 / 415', plan: { ...plan, headers: { ...noCT, 'content-type': 'text/plain' } } });
    let json = null;
    try { json = JSON.parse(plan.body); } catch {}
    if (json && typeof json === 'object' && !Array.isArray(json)) {
      out.push({ id: 'maxtok', name: 'Huge max_tokens', expect: '400', plan: { ...plan, body: JSON.stringify({ ...json, max_tokens: 100000000 }) } });
      out.push({ id: 'unicode', name: 'Odd Unicode', expect: '2xx / 400', plan: { ...plan, body: JSON.stringify(withText(json, 'héllo 😀 ‮evil‬ zero​width nul\u0000 ﷽')) } });
      out.push({ id: 'big', name: '2 MiB body', expect: '413 / 400', plan: { ...plan, body: JSON.stringify({ ...json, _littletools_pad: 'x'.repeat(2 * 1024 * 1024) }) } });
    }
  }
  return out;
}

/** bad: a 5xx, or something accepted that must not be. warn: odd but survivable. */
export function judge(id, s) {
  if (s.err) return { verdict: 'none', why: 'No readable response (' + s.err + ').' };
  if (s.status >= 500) return { verdict: 'bad', why: 'Bad input should be a 4xx. A 5xx means the input check is missing and the server crashed on it.' };
  const okay = s.status >= 200 && s.status < 300;
  if (id === 'noauth' && okay) return { verdict: 'bad', why: 'The request succeeded with the credential headers removed.' };
  if ((id === 'badjson' || id === 'empty') && okay) return { verdict: 'warn', why: 'Malformed input was accepted.' };
  if (id === 'big' && okay) return { verdict: 'warn', why: 'A 2 MiB body was accepted. Check what size limit applies, if any.' };
  return { verdict: 'ok', why: '' };
}

export async function runProbes({ plan, send, signal, onProbe = () => {} }) {
  const out = [];
  for (const p of probePlans(plan)) {
    if (signal?.aborted) break;
    const s = await send(p.plan);
    const r = { id: p.id, name: p.name, expect: p.expect, status: s.status, ms: s.ms, err: s.err, shape: s.shape, ...judge(p.id, s) };
    out.push(r);
    onProbe(r, out);
  }
  return out;
}

/** Compact, shareable report. Host only: no path, query, headers or bodies. */
export function makeReport({ env, url, mode, config, ramp, probes = [], startedAt }) {
  const shapes = [...new Set(ramp.samples.map(s => s.shape).filter(Boolean))];
  return {
    tool: 'littletools-loadcheck', v: VERSION, env, startedAt, target: new URL(url).host, mode, config, stopped: ramp.stopped,
    windows: ramp.windows, shapes,
    samples: ramp.samples.map(s => [s.c, s.t, s.ms, s.ttfb, s.status, s.gap, ERRS.indexOf(s.err), s.retry === null ? -1 : +s.retry, s.shape ? shapes.indexOf(s.shape) : -1]),
    probes: probes.map(({ id, name, expect, status, ms, err, shape, verdict, why }) => ({ id, name, expect, status, ms, err, shape, verdict, why })),
  };
}

/** Validate a report (from either side) and expand it. Throws on anything unexpected. */
export function readReport(r) {
  if (!r || r.tool !== 'littletools-loadcheck' || r.v !== VERSION) throw Error('Not a LittleTools load check report (v' + VERSION + ').');
  const num = (x) => typeof x === 'number' && Number.isFinite(x);
  if (!Array.isArray(r.samples) || r.samples.length > 50000 || !Array.isArray(r.windows) || r.windows.length > 64) throw Error('Report has too many or missing samples.');
  const shapes = Array.isArray(r.shapes) ? r.shapes.map(String) : [];
  const windows = r.windows.map(w => { if (!num(w.c) || !num(w.start) || !num(w.end)) throw Error('Bad step in report.'); return { c: w.c, start: w.start, end: w.end }; });
  const samples = r.samples.map(a => {
    if (!Array.isArray(a) || a.length !== 9 || !a.every(num)) throw Error('Bad sample in report.');
    return { c: a[0], t: a[1], ms: a[2], ttfb: a[3], status: a[4], gap: a[5], err: ERRS[a[6]] ?? null, retry: a[7] < 0 ? null : !!a[7], shape: a[8] >= 0 ? shapes[a[8]] ?? null : null };
  });
  const probes = (Array.isArray(r.probes) ? r.probes : []).slice(0, 32).map(p => ({ id: String(p.id), name: String(p.name), expect: String(p.expect), status: num(p.status) ? p.status : 0, ms: num(p.ms) ? p.ms : 0, err: p.err ? String(p.err) : null, shape: p.shape ? String(p.shape) : null, verdict: String(p.verdict), why: String(p.why || '') }));
  const config = r.config && typeof r.config === 'object' ? r.config : {};
  return { env: r.env === 'cli' ? 'cli' : 'browser', startedAt: String(r.startedAt || ''), target: String(r.target || ''), mode: String(r.mode || ''), config: { timeoutMs: num(config.timeoutMs) ? config.timeoutMs : 0, stepSeconds: config.stepSeconds, max: config.max, total: config.total }, stopped: r.stopped ? String(r.stopped) : null, windows, samples, probes };
}

/** Everything a viewer or the terminal prints. */
export function analyze(r) {
  const steps = summarize(r.samples, r.windows);
  return { steps, knee: knee(steps), flags: flags({ env: r.env, samples: r.samples, steps, probes: r.probes, timeoutMs: r.config.timeoutMs }) };
}

// ---------------------------------------------------------------- terminal

const HELP = `LittleTools load check: ramp parallel requests and flag what breaks.

  node loadcheck.mjs --url URL [options]

What to send
  --mode rest|chat|stream   rest (default): exact URL. chat / stream: OpenAI-compatible base URL
  --method GET              rest only
  --data JSON | @file       request body (rest)
  --model ID                chat / stream
  --prompt TEXT             chat / stream (default: Reply with the word hello.)

Credentials (read from environment variables, so they stay out of shell history)
  --bearer-env VAR          Authorization: Bearer $VAR
  --key-env NAME=VAR        e.g. --key-env x-api-key=MY_KEY
  -H 'Name: value'          any other header (repeatable)

Ramp
  --max 16                  top of the ramp: 1, 2, 4 … max (up to ${LIMITS.cli.parallel})
  --step-seconds 10         time at each step
  --total 500               request cap for the whole run (up to ${LIMITS.cli.total})
  --timeout 120             seconds per request
  --probes                  then send bad-input probes (expect 4xx, flag 5xx)

Output
  --out FILE                report JSON (default loadcheck-<host>-<time>.json)
                            open it in https://tools.chriscyanya.com/#endpoint → Load check → Import
  --yes                     skip the confirmation for non-local hosts

Only test endpoints you own or are authorized to test. Inference endpoints bill per request.`;

function parseArgs(argv) {
  const o = { mode: 'rest', method: 'GET', max: 16, stepSeconds: 10, total: 500, timeout: 120, headers: [], keyEnv: [], probes: false, yes: false };
  const need = (i) => { if (i + 1 >= argv.length) throw Error('Missing value for ' + argv[i]); return argv[i + 1]; };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-h' || a === '--help') o.help = true;
    else if (a === '--probes') o.probes = true;
    else if (a === '--yes' || a === '-y') o.yes = true;
    else if (a === '-H' || a === '--header') o.headers.push(need(i)), i++;
    else if (a === '--key-env') o.keyEnv.push(need(i)), i++;
    else if (a.startsWith('--')) {
      const key = a.slice(2).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
      if (!['url', 'mode', 'method', 'data', 'model', 'prompt', 'bearerEnv', 'max', 'stepSeconds', 'total', 'timeout', 'out'].includes(key)) throw Error('Unknown option ' + a + ' (see --help)');
      o[key] = need(i); i++;
    } else throw Error('Unexpected argument ' + a);
  }
  for (const k of ['max', 'stepSeconds', 'total', 'timeout']) {
    o[k] = Number(o[k]);
    if (!Number.isFinite(o[k]) || o[k] <= 0) throw Error('--' + k.replace(/[A-Z]/g, c => '-' + c.toLowerCase()) + ' must be a positive number');
  }
  if (o.max > LIMITS.cli.parallel || !Number.isInteger(o.max)) throw Error('--max must be a whole number up to ' + LIMITS.cli.parallel);
  if (o.total > LIMITS.cli.total) throw Error('--total is capped at ' + LIMITS.cli.total);
  if (o.stepSeconds > 300) throw Error('--step-seconds is capped at 300');
  return o;
}

const pad = (s, n) => String(s).padStart(n);
function printReport(r, a, log) {
  log('');
  log(' parallel    reqs   req/s     p50     p95     p99   ttfb50    ok  4xx  429  5xx none');
  for (const s of a.steps) log(pad(s.c, 9) + pad(s.n, 8) + pad(s.rps.toFixed(1), 8) + pad(fmtMs(s.p50), 8) + pad(fmtMs(s.p95), 8) + pad(fmtMs(s.p99), 8) + pad(fmtMs(s.ttfb50), 9) + pad(s.codes.ok, 6) + pad(s.codes['4xx'], 5) + pad(s.codes['429'], 5) + pad(s.codes['5xx'], 5) + pad(s.codes.none, 5));
  if (r.stopped) log('\nStopped early: ' + r.stopped + '.');
  if (r.probes.length) {
    log('\nProbe                  expect      got');
    for (const p of r.probes) log(' ' + p.name.padEnd(22) + p.expect.padEnd(12) + (p.err ? p.err : p.status) + (p.verdict === 'bad' ? '  ✗' : p.verdict === 'warn' ? '  !' : ''));
  }
  log('');
  const mark = { bad: '✗', warn: '!', info: '·', ok: '✓' };
  for (const f of a.flags) log(mark[f.level] + ' ' + f.title + '\n    ' + f.detail);
}

export async function cli(argv, { env = process.env, log = console.log, err = console.error, fetcher = fetch } = {}) {
  const o = parseArgs(argv);
  if (o.help || !o.url) { log(HELP); return o.help ? 0 : 2; }
  const headers = { 'user-agent': 'littletools-loadcheck/' + VERSION };
  for (const h of o.headers) {
    const i = h.indexOf(':');
    if (i < 1) throw Error('Header must look like "Name: value": ' + h);
    headers[h.slice(0, i).trim().toLowerCase()] = h.slice(i + 1).trim();
  }
  if (o.bearerEnv) {
    if (!env[o.bearerEnv]) throw Error('Environment variable ' + o.bearerEnv + ' is empty.');
    headers.authorization = 'Bearer ' + env[o.bearerEnv];
  }
  for (const kv of o.keyEnv) {
    const [name, v] = kv.split('=');
    if (!name || !v || !env[v]) throw Error('--key-env wants NAME=VAR with VAR set: ' + kv);
    headers[name.toLowerCase()] = env[v];
  }
  let plan;
  if (o.mode === 'chat' || o.mode === 'stream') plan = chatPlan(o.url, o.model, o.prompt, o.mode === 'stream');
  else if (o.mode === 'rest') {
    let body = o.data;
    if (body?.startsWith('@')) body = await (await import('node:fs/promises')).readFile(body.slice(1), 'utf8');
    if (body !== undefined) JSON.parse(body);
    const method = o.method.toUpperCase();
    if (['GET', 'HEAD'].includes(method) && body !== undefined) throw Error('--data is not sent with ' + method + '.');
    plan = { url: checkUrl(o.url).href, method, body };
  } else throw Error('--mode must be rest, chat or stream');
  plan.headers = headers;

  const steps = ladder(o.max);
  const host = new URL(plan.url).host;
  err(`Load check → ${host}: ${plan.method} ${o.mode}, steps ${steps.join(', ')} in parallel, ${o.stepSeconds} s each, at most ${o.total} requests${o.probes ? ' + probes' : ''}.`);
  if (!isLocal(plan.url) && !o.yes) {
    if (!process.stdin.isTTY) throw Error('Not a terminal: add --yes to confirm you are authorized to load-test ' + host + '.');
    const rl = (await import('node:readline/promises')).createInterface({ input: process.stdin, output: process.stderr });
    const ans = await rl.question(`Send up to ${o.total} requests to ${host}? Only test endpoints you're authorized to test. [y/N] `);
    rl.close();
    if (!/^y(es)?$/i.test(ans.trim())) { err('Cancelled.'); return 1; }
  }

  const ctl = new AbortController();
  const onInt = () => { err('\nStopping…'); ctl.abort(); };
  process.once('SIGINT', onInt);
  const send = (p = plan) => sendOnce({ ...p, timeoutMs: o.timeout * 1000, signal: ctl.signal, fetcher });
  const startedAt = new Date().toISOString();
  let lastC = 0;
  const tty = process.stderr.isTTY;
  const ramp = await runRamp({
    send, steps, stepSeconds: o.stepSeconds, total: o.total, signal: ctl.signal,
    onSample: (s, all) => {
      if (s.c !== lastC) { if (lastC && tty) process.stderr.write('\n'); lastC = s.c; }
      if (tty) process.stderr.write(`\r  ${pad(s.c, 3)} in parallel  ${pad(all.filter(x => x.c === s.c).length, 5)} sent  last ${fmtMs(s.ms)} ${s.err || s.status}      `);
    },
  });
  if (tty) process.stderr.write('\n');
  const probes = o.probes && !ctl.signal.aborted ? await runProbes({ plan, send, signal: ctl.signal }) : [];
  process.removeListener('SIGINT', onInt);

  const report = makeReport({ env: 'cli', url: plan.url, mode: o.mode + ' ' + plan.method, config: { max: o.max, stepSeconds: o.stepSeconds, total: o.total, timeoutMs: o.timeout * 1000 }, ramp, probes, startedAt });
  const r = readReport(report);
  printReport(r, analyze(r), log);
  const out = o.out || `loadcheck-${host.replace(/[^a-z0-9.-]/gi, '_')}-${startedAt.replace(/[:.]/g, '-').slice(0, 19)}.json`;
  await (await import('node:fs/promises')).writeFile(out, JSON.stringify(report));
  log('\nReport: ' + out + '  (charts: https://tools.chriscyanya.com/#endpoint → Load check → Import report)');
  return 0;
}

if (typeof window === 'undefined' && globalThis.process?.argv?.[1]) {
  const { fileURLToPath } = await import('node:url');
  const { realpathSync } = await import('node:fs');
  let main = false;
  try { main = fileURLToPath(import.meta.url) === realpathSync(process.argv[1]); } catch {}
  if (main) {
    try { process.exitCode = await cli(process.argv.slice(2)); }
    catch (e) { console.error('Error: ' + e.message); process.exitCode = 2; }
  }
}
