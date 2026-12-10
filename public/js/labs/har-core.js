// HAR: parse a browser network export, group calls into routes, explain errors, find and redact secrets.
// Pure functions only (no DOM), so the tests can run them in Node.

/** Status bucket for color and filtering. 0 means the browser never got a response. */
export function statusClass(status) {
  if (!status) return 'fail';
  if (status < 300) return '2xx';
  if (status < 400) return '3xx';
  if (status < 500) return '4xx';
  return '5xx';
}
export const CLASSES = ['2xx', '3xx', '4xx', '5xx', 'fail'];
export const isError = (e) => e.cls === '4xx' || e.cls === '5xx' || e.cls === 'fail';

const STATIC_TYPES = new Set(['script', 'stylesheet', 'image', 'font', 'media', 'manifest', 'texttrack', 'ping', 'csp-violation-report']);
function isStatic(raw, mime, path) {
  const t = raw._resourceType;
  if (t) return STATIC_TYPES.has(t);
  if (/^(image|font|audio|video)\/|css|javascript/.test(mime)) return true;
  return /\.(js|mjs|css|png|jpe?g|gif|svg|webp|avif|ico|woff2?|ttf|otf|map)$/i.test(path);
}

/** Turn an id-like path segment into a placeholder so calls to the same route group together. */
export function templateSegment(s) {
  if (!s) return s;
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s)) return '{id}';
  if (/^\d+$/.test(s)) return '{n}';
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return '{date}';
  if (/^[^@/\s]+@[^@/\s]+\.[a-z]{2,}$/i.test(s)) return '{email}';
  if (/^[0-9a-f]{12,}$/i.test(s) && /\d/.test(s)) return '{hex}';
  if (/^[A-Za-z0-9_-]{20,}$/.test(s) && /\d/.test(s) && /[A-Za-z]/.test(s)) return '{token}';
  return s;
}
export function templatePath(path) {
  return path.split('/').map(seg => {
    let d = seg;
    try { d = decodeURIComponent(seg); } catch { /* keep raw */ }
    const t = templateSegment(d);
    return t === d ? seg : t;
  }).join('/') || '/';
}

const header = (list, name) => (list || []).find(h => h.name.toLowerCase() === name)?.value;
const ms = (v) => (Number.isFinite(v) && v > 0 ? v : 0);

/** Parse HAR text (or an already-parsed object) into flat entries sorted by start time. */
export function parseHar(input) {
  let har = input;
  if (typeof input === 'string') {
    try { har = JSON.parse(input.replace(/^\uFEFF/, '')); } catch (e) { throw Error('Not valid JSON: ' + e.message); }
  }
  const list = har?.log?.entries;
  if (!Array.isArray(list)) throw Error('Not a HAR file: no log.entries array.');
  const starts = list.map(r => Date.parse(r.startedDateTime)).filter(Number.isFinite);
  const t0 = starts.length ? Math.min(...starts) : 0;
  const entries = list.map((r, i) => {
    const req = r.request || {}, res = r.response || {};
    let u;
    try { u = new URL(req.url); } catch { u = { host: '', pathname: req.url || '', search: '', href: req.url || '' }; }
    const status = Number(res.status) || 0;
    const mime = (res.content?.mimeType || '').toLowerCase();
    const at = Date.parse(r.startedDateTime);
    const size = [res._transferSize, res.bodySize, res.content?.size].find(v => Number.isFinite(v) && v >= 0) ?? 0;
    return {
      i, raw: r,
      method: (req.method || 'GET').toUpperCase(),
      url: req.url || '', host: u.host, path: u.pathname, query: u.search,
      template: templatePath(u.pathname),
      status, statusText: res.statusText || '', cls: statusClass(status),
      error: r._error || res._error || '',
      start: Number.isFinite(at) ? at - t0 : 0, at: Number.isFinite(at) ? at : null,
      time: ms(r.time), wait: ms(r.timings?.wait),
      size, mime, type: r._resourceType || '',
      static: isStatic(r, mime, u.pathname),
      reqHeaders: req.headers || [], resHeaders: res.headers || [],
      reqBody: req.postData?.text ?? '',
      resBody: res.content?.encoding === 'base64' ? '' : (res.content?.text ?? ''),
      resBinary: res.content?.encoding === 'base64',
    };
  });
  entries.sort((a, b) => a.start - b.start || a.i - b.i);
  return { entries, t0, creator: har.log.creator?.name || '', span: Math.max(0, ...entries.map(e => e.start + e.time)) };
}

export function percentile(values, p) {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1))];
}

/** Group entries by method + host + path template. Routes with errors come first. */
export function groupRoutes(entries) {
  const map = new Map();
  for (const e of entries) {
    const key = e.method + ' ' + e.host + e.template;
    if (!map.has(key)) map.set(key, { key, method: e.method, host: e.host, template: e.template, entries: [] });
    map.get(key).entries.push(e);
  }
  return [...map.values()].map(r => {
    const times = r.entries.map(e => e.time);
    const errors = r.entries.filter(isError).length;
    return { ...r, count: r.entries.length, errors, p50: percentile(times, 50), p95: percentile(times, 95) };
  }).sort((a, b) => (b.errors > 0) - (a.errors > 0) || b.errors - a.errors || b.count - a.count);
}

/** Greedy lane packing for the waterfall: each entry gets the first lane that is free when it starts. */
export function lanes(entries) {
  const ends = [];
  const out = new Map();
  for (const e of [...entries].sort((a, b) => a.start - b.start)) {
    let lane = ends.findIndex(end => end <= e.start);
    if (lane === -1) { lane = ends.length; ends.push(0); }
    ends[lane] = e.start + Math.max(e.time, 1);
    out.set(e, lane);
  }
  return { lane: out, count: ends.length };
}

// ---------- Secrets ----------

const SECRET_HEADER = /^(authorization|proxy-authorization|cookie|set-cookie|x-api-key|api-key|apikey|ocp-apim-subscription-key)$|token|secret|passw|api[-_]?key|session|credential|signature/i;
const SECRET_PARAM = /token|secret|passw|api[-_]?key|^key$|^code$|^sig$|signature|credential|session|^auth$/i;
const PATTERNS = [
  ['JWT', /eyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g],
  ['Airia API key', /\bak-[A-Za-z0-9_-]{16,}/g],
  ['sk- API key', /\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{16,}/g],
  ['AWS key', /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g],
  ['GitHub token', /\bgh[pousr]_[A-Za-z0-9]{30,}\b/g],
  ['Slack token', /\bxox[abprs]-[A-Za-z0-9-]{10,}/g],
  ['Bearer token', /\bBearer\s+[A-Za-z0-9._~+/=-]{16,}/g],
];
const JSON_SECRET = /("(?:password|passwd|secret|client_secret|access_token|refresh_token|id_token|api_?key|apiKey|token|sessionToken)"\s*:\s*")((?:\\.|[^"\\])+)(")/gi;
export const REDACTED = 'REDACTED';

/** Replace known secret shapes inside free text. Returns the new text and what was found. */
export function scrubText(text) {
  const hits = [];
  if (!text) return { text: text ?? '', hits };
  let out = String(text);
  out = out.replace(JSON_SECRET, (m, a, v, z) => {
    if (v === REDACTED) return m;
    hits.push({ kind: 'JSON field', value: v });
    return a + REDACTED + z;
  });
  for (const [kind, re] of PATTERNS) {
    out = out.replace(re, (v) => { hits.push({ kind, value: v }); return kind === 'Bearer token' ? 'Bearer ' + REDACTED : REDACTED; });
  }
  return { text: out, hits };
}

/** Redact secret-looking query parameters and secret shapes in a URL. */
export function scrubUrl(url) {
  const hits = [];
  let out = url;
  try {
    const u = new URL(url);
    let changed = false;
    for (const [k, v] of [...u.searchParams]) {
      if (SECRET_PARAM.test(k) && v && v !== REDACTED) { hits.push({ kind: 'Query param', name: k, value: v }); u.searchParams.set(k, REDACTED); changed = true; }
    }
    if (changed) out = u.href;
  } catch { /* not absolute */ }
  const s = scrubText(out);
  return { text: s.text, hits: hits.concat(s.hits) };
}

function scrubHeader(h) {
  if (/^access-control-/i.test(h.name)) return { value: h.value, hits: [] };
  if (h.name.startsWith(':')) {
    if (h.name === ':path') { const s = scrubUrl('https://x' + h.value); return { value: s.text.slice(9), hits: s.hits }; }
    return { value: h.value, hits: [] };
  }
  if (SECRET_HEADER.test(h.name) && h.value && !/(^|\s)REDACTED$/.test(h.value)) {
    const scheme = /authorization$/i.test(h.name) && h.value.match(/^(Bearer|Basic|Token|ApiKey|Digest)\s+/i);
    return { value: (scheme ? scheme[0] : '') + REDACTED, hits: [{ kind: 'Header', name: h.name, value: h.value }] };
  }
  const s = /^https?:\/\//.test(h.value) ? scrubUrl(h.value) : scrubText(h.value);
  return { value: s.text, hits: s.hits };
}

/** Walk one raw HAR entry. With apply true it is redacted in place. Returns every hit with where it was. */
function walkEntry(r, apply, dropBodies) {
  const hits = [];
  const add = (where, list) => { for (const h of list) hits.push({ where, ...h }); };
  const req = r.request || {}, res = r.response || {};
  if (req.url) { const s = scrubUrl(req.url); add('URL', s.hits); if (apply) req.url = s.text; }
  for (const [where, list] of [['Request header', req.headers], ['Response header', res.headers]]) {
    for (const h of list || []) { const s = scrubHeader(h); add(where, s.hits); if (apply) h.value = s.value; }
  }
  for (const [where, list] of [['Request cookie', req.cookies], ['Response cookie', res.cookies]]) {
    for (const c of list || []) {
      if (c.value && c.value !== REDACTED) { add(where, [{ kind: 'Cookie', name: c.name, value: c.value }]); if (apply) c.value = REDACTED; }
    }
  }
  for (const q of req.queryString || []) {
    if (SECRET_PARAM.test(q.name) && q.value && q.value !== REDACTED) { add('Query', [{ kind: 'Query param', name: q.name, value: q.value }]); if (apply) q.value = REDACTED; }
    else { const s = scrubText(q.value); add('Query', s.hits); if (apply) q.value = s.text; }
  }
  if (req.postData) {
    const s = scrubText(req.postData.text); add('Request body', s.hits); if (apply) req.postData.text = s.text;
    for (const p of req.postData.params || []) {
      if (SECRET_PARAM.test(p.name) && p.value && p.value !== REDACTED) { add('Request body', [{ kind: 'Form field', name: p.name, value: p.value }]); if (apply) p.value = REDACTED; }
    }
  }
  if (apply && dropBodies && res.content && 'text' in res.content) {
    delete res.content.text; delete res.content.encoding; res.content.comment = 'Body removed by littletools';
  } else if (res.content?.text) {
    if (res.content.encoding !== 'base64'){ const s = scrubText(res.content.text); add('Response body', s.hits); if (apply) res.content.text = s.text; }
  }
  if (res.redirectURL) { const s = scrubUrl(res.redirectURL); add('Redirect', s.hits); if (apply) res.redirectURL = s.text; }
  return hits;
}

/** Every secret in a HAR, with the entry index it came from. Nothing is changed. */
export function findSecrets(har) {
  return (har?.log?.entries || []).flatMap((r, i) => walkEntry(r, false).map(h => ({ entry: i, ...h })));
}

/** A redacted deep copy of the HAR. The original is untouched. */
export function redactHar(har, { dropBodies = false } = {}) {
  const copy = structuredClone(har);
  let count = 0;
  for (const r of copy.log?.entries || []) count += walkEntry(r, true, dropBodies).length;
  copy.log.comment = 'Redacted by littletools: ' + count + ' secret value(s) replaced with ' + REDACTED + (dropBodies ? '; response bodies removed' : '') + '.';
  return { har: copy, count };
}

/** Show a secret's shape without its value. */
export const mask = (v) => { const s = String(v); const sch = s.match(/^(Bearer|Basic|Token|ApiKey|Digest) (.+)$/i); if (sch) return sch[1] + ' ' + mask(sch[2]); return s.length <= 8 ? '•'.repeat(s.length) : s.slice(0, 4) + '…' + s.slice(-2) + ' (' + s.length + ')'; };

// ---------- Explaining a request ----------

export function jwtPayload(token) {
  try {
    const p = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const bytes = Uint8Array.from(atob(p + '='.repeat((4 - p.length % 4) % 4)), c => c.charCodeAt(0));
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch { return null; }
}

/** The bearer JWT on a request, decoded, with whether it had expired when the request was sent. */
export function bearerInfo(e) {
  const auth = header(e.reqHeaders, 'authorization') || '';
  const m = auth.match(/^Bearer\s+(eyJ[^\s]+)$/i);
  if (!m) return null;
  const claims = jwtPayload(m[1]);
  if (!claims) return null;
  const expired = Number.isFinite(claims.exp) && e.at !== null && claims.exp * 1000 < e.at;
  return { claims, expired, expiredFor: expired ? e.at - claims.exp * 1000 : 0 };
}

const ID_HEADER = /request-?id|correlation|trace-?id|^cf-ray$|amzn-requestid|^x-ms-request-id$|^traceparent$/i;
/** Response headers that identify the request in server logs. */
export const requestIds = (e) => e.resHeaders.filter(h => ID_HEADER.test(h.name)).map(h => [h.name, h.value]);

const NET_ERRORS = [
  [/BLOCKED_BY_CLIENT/, 'Blocked by a browser extension (ad or privacy blocker).'],
  [/BLOCKED_BY_RESPONSE|CORS/i, 'Blocked by CORS: the server did not allow this origin.'],
  [/ABORTED|CANCELED/i, 'Canceled by the page before it finished (often a navigation or a superseded request).'],
  [/NAME_NOT_RESOLVED/, 'DNS failed: the host name does not resolve.'],
  [/CONNECTION_(REFUSED|RESET|CLOSED)|EMPTY_RESPONSE/, 'The connection was refused or dropped.'],
  [/TIMED_OUT/, 'Timed out before the server answered.'],
  [/CERT|SSL/, 'TLS or certificate error.'],
];

/** One plain-language line on what probably went wrong. Empty for healthy requests. */
export function hint(e) {
  const body = (e.resBody || '').trim();
  if (e.cls === 'fail') return (NET_ERRORS.find(([re]) => re.test(e.error))?.[1]) || (e.error ? 'No response: ' + e.error + '.' : 'No response: canceled, blocked or CORS.');
  const jwt = bearerInfo(e);
  if (e.status === 401 && jwt?.expired) return 'Token had expired ' + duration(jwt.expiredFor) + ' before this request.';
  if (e.status === 401 && !body) return 'Empty 401: usually a wrong route, not a bad key.';
  if (e.status === 401) return 'Authentication rejected: check the token or key.';
  if (e.status === 403 && /\b1010\b/.test(body)) return 'Cloudflare 1010: the User-Agent was blocked.';
  if (e.status === 403) return 'Forbidden: permissions, policy or WAF.';
  if (e.status === 404) return 'Not found: wrong path or the resource is gone.';
  if (e.status === 405) return 'Method not allowed on this route.';
  if (e.status === 413) return 'Request body too large.';
  if (e.status === 415) return 'Unsupported content type: check Content-Type.';
  if (e.status === 429) { const r = header(e.resHeaders, 'retry-after'); return 'Rate limited' + (r ? ', retry after ' + r + ' s' : '') + '.'; }
  if (e.status === 502 || e.status === 504) return 'Gateway ' + (e.status === 504 ? 'timeout' : 'error') + ': the upstream service failed or was too slow.';
  if (e.status === 503) return 'Service unavailable: down, deploying or overloaded.';
  if (e.status >= 500) return 'Server error: send the request ID to whoever owns the service.';
  if (e.status >= 400) return 'Request rejected: the response body says why.';
  if (e.wait > 10000) return 'Slow: ' + duration(e.wait) + ' waiting for the server.';
  return '';
}

export function duration(msv) {
  if (msv < 1000) return Math.round(msv) + ' ms';
  if (msv < 60000) return (msv / 1000).toFixed(msv < 10000 ? 1 : 0) + ' s';
  if (msv < 3600000) return Math.round(msv / 60000) + ' min';
  return (msv / 3600000).toFixed(1) + ' h';
}
export function bytes(n) {
  if (n < 1024) return n + ' B';
  if (n < 1048576) return (n / 1024).toFixed(n < 10240 ? 1 : 0) + ' KB';
  return (n / 1048576).toFixed(1) + ' MB';
}

// ---------- Copy as ----------

const SKIP_HEADERS = /^(:|content-length$|host$|connection$|accept-encoding$|sec-|priority$)/i;
function cleanHeaders(e) {
  return e.reqHeaders.filter(h => !SKIP_HEADERS.test(h.name)).map(h => [h.name, scrubHeader(h).value]);
}
const q = (s) => "'" + String(s).replace(/'/g, "'\\''") + "'";

/** curl for one request, secrets replaced. */
export function toCurl(e) {
  const parts = ['curl -i -X ' + e.method + ' ' + q(scrubUrl(e.url).text)];
  for (const [k, v] of cleanHeaders(e)) parts.push('-H ' + q(k + ': ' + v));
  if (e.reqBody) parts.push('--data-raw ' + q(scrubText(e.reqBody).text));
  return parts.join(' \\\n  ');
}

/** Python requests for one request, secrets replaced. */
export function toPython(e) {
  const py = (v) => JSON.stringify(v);
  const lines = ['import requests', '', 'url = ' + py(scrubUrl(e.url).text), 'headers = {'];
  for (const [k, v] of cleanHeaders(e)) if (!/^cookie$/i.test(k)) lines.push('    ' + py(k) + ': ' + py(v) + ',');
  lines.push('}');
  let arg = '';
  if (e.reqBody) {
    const body = scrubText(e.reqBody).text;
    try { lines.push('payload = ' + JSON.stringify(JSON.parse(body), null, 4).replace(/\btrue\b/g, 'True').replace(/\bfalse\b/g, 'False').replace(/\bnull\b/g, 'None')); arg = ', json=payload'; }
    catch { lines.push('payload = ' + py(body)); arg = ', data=payload'; }
  }
  lines.push('', 'r = requests.request(' + py(e.method) + ', url, headers=headers' + arg + ', timeout=60)', 'print(r.status_code)', 'print(r.text[:2000])');
  return lines.join('\n');
}

/** A Markdown block for a bug ticket: what was sent, what came back, the IDs to search logs for. Secrets replaced. */
export function toTicket(e) {
  const when = e.at !== null ? new Date(e.at).toISOString() : 'unknown time';
  const out = ['**' + e.method + '** `' + scrubUrl(e.url).text + '`', '', '- Status: **' + (e.status || 'no response') + (e.statusText ? ' ' + e.statusText : '') + '**' + (e.error ? ' (' + e.error + ')' : ''), '- Time: ' + when + ', took ' + duration(e.time)];
  const h = hint(e);
  if (h) out.push('- Likely cause: ' + h);
  for (const [k, v] of requestIds(e)) out.push('- ' + k + ': `' + v + '`');
  if (e.reqBody) out.push('', 'Request body:', '```json', clip(scrubText(e.reqBody).text), '```');
  out.push('', 'Response body:', '```', e.resBody ? clip(scrubText(e.resBody).text) : '(empty)', '```');
  return out.join('\n');
}
function clip(s, n = 3000) {
  let t = s;
  try { t = JSON.stringify(JSON.parse(s), null, 2); } catch { /* not JSON */ }
  return t.length > n ? t.slice(0, n) + '\n… (' + (t.length - n) + ' more characters)' : t;
}

// ---------- A synthetic sample to try it with ----------

export function sampleHar() {
  const base = Date.parse('2026-12-09T10:00:00.000Z');
  const tok = (exp) => 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.' + btoa(JSON.stringify({ sub: 'demo-user', exp })).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_') + '.c2lnbmF0dXJlLXNhbXBsZS1vbmx5';
  const good = 'Bearer ' + tok(Math.floor(base / 1000) + 3600), stale = 'Bearer ' + tok(Math.floor(base / 1000) - 600);
  const id = (n) => '3f2a9c1e-77b4-4c2d-9a1f-' + String(n).padStart(12, '0');
  const rows = [
    [0, 'GET', '/', 200, 120, 'text/html', '<!doctype html>', 'document'],
    [90, 'GET', '/app.js', 200, 80, 'application/javascript', '', 'script'],
    [95, 'GET', '/style.css', 200, 40, 'text/css', '', 'stylesheet'],
    [300, 'GET', '/api/v1/projects?page=1', 200, 210, 'application/json', '{"items":[{"id":"' + id(1) + '","name":"Demo"}]}', 'fetch', good],
    [520, 'GET', '/api/v1/pipelines/' + id(1), 200, 180, 'application/json', '{"id":"' + id(1) + '","name":"Support bot"}', 'fetch', good],
    [540, 'GET', '/api/v1/pipelines/' + id(2), 200, 160, 'application/json', '{"id":"' + id(2) + '","name":"Triage"}', 'fetch', good],
    [560, 'GET', '/api/v1/pipelines/' + id(3), 404, 90, 'application/json', '{"error":"Pipeline not found"}', 'fetch', good],
    [800, 'POST', '/api/v1/execute/' + id(1), 200, 2400, 'application/json', '{"result":"ok","access_token":"sample-secret-in-body-123"}', 'fetch', good, '{"input":"hello","password":"hunter2-sample"}'],
    [900, 'GET', '/api/v1/models', 401, 60, '', '', 'fetch', 'Bearer ak-SAMPLEonlyNotARealKey000000'],
    [1300, 'POST', '/api/v1/execute/' + id(2), 503, 30000, 'application/json', '{"error":"upstream unavailable"}', 'fetch', good, '{"input":"long job"}'],
    [1500, 'GET', '/api/v1/usage', 401, 70, 'application/json', '{"error":"token expired"}', 'fetch', stale],
    [1600, 'GET', '/api/v1/feed?cursor=abc123&token=sample-query-token', 200, 420, 'application/json', '{"items":[]}', 'xhr', good],
    [1700, 'POST', '/api/v1/events', 429, 50, 'application/json', '{"error":"slow down"}', 'fetch', good, '{"e":"click"}'],
    [1750, 'GET', '/api/v1/events/stream', 0, 0, '', '', 'fetch', good, '', 'net::ERR_BLOCKED_BY_CLIENT'],
    [2000, 'GET', '/api/v1/projects?page=2', 200, 190, 'application/json', '{"items":[]}', 'fetch', good],
    [2100, 'GET', '/api/v1/old-route', 301, 20, '', '', 'fetch', good],
  ];
  return {
    log: {
      version: '1.2', creator: { name: 'littletools sample', version: '1' },
      entries: rows.map(([t, method, path, status, time, mime, body, type, auth, post, err]) => {
        const reqHeaders = [{ name: 'Accept', value: 'application/json' }, { name: 'User-Agent', value: 'Mozilla/5.0 (sample)' }];
        if (auth) reqHeaders.push({ name: 'Authorization', value: auth });
        if (post) reqHeaders.push({ name: 'Content-Type', value: 'application/json' });
        const resHeaders = status ? [{ name: 'Content-Type', value: mime || 'text/plain' }, { name: 'X-Request-Id', value: 'req-' + (1000 + t) }] : [];
        if (status === 429) resHeaders.push({ name: 'Retry-After', value: '30' });
        if (status === 200 && path === '/') resHeaders.push({ name: 'Set-Cookie', value: 'session=sample-session-cookie; HttpOnly' });
        const url = 'https://app.example.test' + path;
        return {
          startedDateTime: new Date(base + t).toISOString(), time, _resourceType: type, ...(err ? { _error: err } : {}),
          request: { method, url, httpVersion: 'HTTP/2', headers: reqHeaders, queryString: [...new URL(url).searchParams].map(([name, value]) => ({ name, value })), cookies: [], headersSize: -1, bodySize: post ? post.length : 0, ...(post ? { postData: { mimeType: 'application/json', text: post } } : {}) },
          response: { status, statusText: '', httpVersion: 'HTTP/2', headers: resHeaders, cookies: [], content: { size: body.length, mimeType: mime, text: body }, redirectURL: status === 301 ? 'https://app.example.test/api/v2/route' : '', headersSize: -1, bodySize: body.length },
          cache: {}, timings: { blocked: 1, dns: -1, connect: -1, send: 1, wait: Math.max(0, time - 5), receive: 3, ssl: -1 },
        };
      }),
    },
  };
}

// ---------- Third parties and trackers ----------

// Well-known tracking and third-party services, matched by host suffix (and path prefix where a shared host is used).
// [host suffix, company, category, path prefix]
export const TRACKERS = [
  ['google-analytics.com', 'Google', 'Analytics'], ['analytics.google.com', 'Google', 'Analytics'], ['googletagmanager.com', 'Google', 'Tag manager'],
  ['doubleclick.net', 'Google', 'Advertising'], ['googlesyndication.com', 'Google', 'Advertising'], ['googleadservices.com', 'Google', 'Advertising'], ['adservice.google.com', 'Google', 'Advertising'],
  ['connect.facebook.net', 'Meta', 'Advertising'], ['facebook.com', 'Meta', 'Advertising', '/tr'],
  ['analytics.tiktok.com', 'TikTok', 'Advertising'], ['px.ads.linkedin.com', 'LinkedIn', 'Advertising'], ['snap.licdn.com', 'LinkedIn', 'Advertising'],
  ['ads-twitter.com', 'X (Twitter)', 'Advertising'], ['analytics.twitter.com', 'X (Twitter)', 'Advertising'], ['static.ads-twitter.com', 'X (Twitter)', 'Advertising'],
  ['bat.bing.com', 'Microsoft', 'Advertising'], ['clarity.ms', 'Microsoft Clarity', 'Session recording'],
  ['ct.pinterest.com', 'Pinterest', 'Advertising'], ['sc-static.net', 'Snap', 'Advertising'], ['tr.snapchat.com', 'Snap', 'Advertising'],
  ['alb.reddit.com', 'Reddit', 'Advertising'], ['redditstatic.com', 'Reddit', 'Advertising', '/ads'], ['q.quora.com', 'Quora', 'Advertising'],
  ['amazon-adsystem.com', 'Amazon', 'Advertising'], ['criteo.com', 'Criteo', 'Advertising'], ['criteo.net', 'Criteo', 'Advertising'],
  ['taboola.com', 'Taboola', 'Advertising'], ['outbrain.com', 'Outbrain', 'Advertising'], ['adnxs.com', 'Xandr (Microsoft)', 'Advertising'],
  ['rubiconproject.com', 'Magnite', 'Advertising'], ['pubmatic.com', 'PubMatic', 'Advertising'], ['openx.net', 'OpenX', 'Advertising'],
  ['adsrvr.org', 'The Trade Desk', 'Advertising'], ['adroll.com', 'AdRoll', 'Advertising'], ['casalemedia.com', 'Index Exchange', 'Advertising'],
  ['moatads.com', 'Oracle Moat', 'Ad verification'], ['doubleverify.com', 'DoubleVerify', 'Ad verification'], ['adsafeprotected.com', 'Integral Ad Science', 'Ad verification'],
  ['demdex.net', 'Adobe', 'Advertising'], ['omtrdc.net', 'Adobe', 'Analytics'], ['everesttech.net', 'Adobe', 'Advertising'],
  ['bluekai.com', 'Oracle', 'Data broker'], ['krxd.net', 'Salesforce', 'Data broker'], ['scorecardresearch.com', 'Comscore', 'Analytics'], ['quantserve.com', 'Quantcast', 'Advertising'],
  ['hotjar.com', 'Hotjar', 'Session recording'], ['hotjar.io', 'Hotjar', 'Session recording'], ['fullstory.com', 'FullStory', 'Session recording'],
  ['mouseflow.com', 'Mouseflow', 'Session recording'], ['crazyegg.com', 'Crazy Egg', 'Session recording'], ['smartlook.com', 'Smartlook', 'Session recording'], ['logrocket.io', 'LogRocket', 'Session recording'],
  ['segment.io', 'Segment', 'Analytics'], ['segment.com', 'Segment', 'Analytics'], ['mixpanel.com', 'Mixpanel', 'Analytics'], ['amplitude.com', 'Amplitude', 'Analytics'],
  ['heapanalytics.com', 'Heap', 'Analytics'], ['heap.io', 'Heap', 'Analytics'], ['posthog.com', 'PostHog', 'Analytics'], ['chartbeat.com', 'Chartbeat', 'Analytics'], ['chartbeat.net', 'Chartbeat', 'Analytics'],
  ['plausible.io', 'Plausible', 'Analytics'], ['cloudflareinsights.com', 'Cloudflare Web Analytics', 'Analytics'], ['mc.yandex.ru', 'Yandex', 'Analytics'], ['hm.baidu.com', 'Baidu', 'Analytics'],
  ['optimizely.com', 'Optimizely', 'A/B testing'], ['hs-analytics.net', 'HubSpot', 'Marketing'], ['hs-scripts.com', 'HubSpot', 'Marketing'], ['hsforms.com', 'HubSpot', 'Marketing'],
  ['pardot.com', 'Salesforce', 'Marketing'], ['marketo.net', 'Adobe Marketo', 'Marketing'], ['mktoresp.com', 'Adobe Marketo', 'Marketing'], ['tiqcdn.com', 'Tealium', 'Tag manager'],
  ['branch.io', 'Branch', 'Attribution'], ['appsflyer.com', 'AppsFlyer', 'Attribution'], ['adjust.com', 'Adjust', 'Attribution'],
  ['nr-data.net', 'New Relic', 'Monitoring'], ['browser-intake-datadoghq.com', 'Datadog', 'Monitoring'], ['sentry.io', 'Sentry', 'Monitoring'],
  ['cookielaw.org', 'OneTrust', 'Consent'], ['onetrust.com', 'OneTrust', 'Consent'], ['cookiebot.com', 'Cookiebot', 'Consent'], ['consensu.org', 'IAB consent', 'Consent'],
  ['intercom.io', 'Intercom', 'Support widget'], ['intercomcdn.com', 'Intercom', 'Support widget'], ['zdassets.com', 'Zendesk', 'Support widget'], ['drift.com', 'Drift', 'Support widget'],
];

// Public suffixes with two labels, enough to group common sites by registrable domain without a full suffix list.
const TWO_LABEL = /\.(co|com|net|org|gov|edu|ac|or|ne|go)\.[a-z]{2}$|\.(com\.au|com\.sg|com\.my|com\.br|co\.uk|co\.jp|co\.kr|co\.nz|co\.in|com\.cn|com\.hk|com\.tw)$/i;

/** Registrable site of a host, e.g. www.shop.example.co.uk → example.co.uk. IPs and localhost stay as they are. */
export function siteOf(host = '') {
  const h = host.toLowerCase().replace(/:\d+$/, '').replace(/^\[|\]$/g, '');
  if (!h.includes('.') || /^[\d.]+$/.test(h) || h.includes(':')) return h;
  const parts = h.split('.');
  return parts.slice(TWO_LABEL.test(h) ? -3 : -2).join('.');
}

/** Known tracker for a URL, or null. */
export function trackerFor(host = '', path = '/') {
  const h = host.toLowerCase().replace(/:\d+$/, '');
  for (const [suffix, company, category, prefix] of TRACKERS) {
    if ((h === suffix || h.endsWith('.' + suffix)) && (!prefix || path.startsWith(prefix))) return { company, category };
  }
  return null;
}

/** The site the capture is about: the first document request, else the most requested site. */
export function firstPartySite(entries) {
  const doc = entries.find(e => e.type === 'document' && e.host);
  if (doc) return siteOf(doc.host);
  const counts = new Map();
  for (const e of entries) if (e.host) counts.set(siteOf(e.host), (counts.get(siteOf(e.host)) || 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] || '';
}

/** Every third-party site contacted, with request count, bytes, cookies it set and any known tracker match. */
export function thirdParties(entries) {
  const first = firstPartySite(entries);
  const sites = new Map();
  for (const e of entries) {
    if (!e.host) continue;
    const site = siteOf(e.host);
    if (site === first) continue;
    if (!sites.has(site)) sites.set(site, { site, hosts: new Set(), requests: 0, bytes: 0, cookies: 0, trackers: new Map(), entries: new Set() });
    const s = sites.get(site);
    s.hosts.add(e.host); s.requests++; s.bytes += e.size; s.entries.add(e);
    s.cookies += Math.max(e.resHeaders.filter(h => h.name.toLowerCase() === 'set-cookie').length, e.raw?.response?.cookies?.length || 0);
    const t = trackerFor(e.host, e.path);
    if (t) s.trackers.set(t.company + ' · ' + t.category, t);
  }
  const list = [...sites.values()].map(s => ({ ...s, hosts: [...s.hosts].sort(), trackers: [...s.trackers.values()] }));
  list.sort((a, b) => (b.trackers.length > 0) - (a.trackers.length > 0) || b.requests - a.requests);
  return { first, sites: list, trackers: list.filter(s => s.trackers.length).length, cookies: list.reduce((n, s) => n + s.cookies, 0) };
}
