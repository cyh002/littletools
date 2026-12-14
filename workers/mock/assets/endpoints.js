export const MAX_BYTES = 16384;      // all response bodies together
export const MAX_ENDPOINTS = 30;
export const MAX_DESCRIPTION = 240;
export const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];
export const STATUSES = [200, 201, 202, 204, 400, 401, 403, 404, 409, 422, 429, 500, 502, 503];
const encoder = new TextEncoder();
const PATH = /^\/[A-Za-z0-9._~-]{0,40}(\/[A-Za-z0-9._~-]{1,40}){0,5}$/;
const ROUTE_LINE = /^[ \t]*([a-z]+)[ \t]*,[ \t]*(\/[^,\s{\[]*)[ \t]*(.*)$/i;
const MAX_TEXT = 131072;

export function normalPath(p) {
  if (typeof p !== 'string') return null;
  let s = p.trim();
  if (!s.startsWith('/')) s = '/' + s;
  if (s.length > 1 && s.endsWith('/')) s = s.slice(0, -1);
  return PATH.test(s) && !s.split('/').some(x => x === '.' || x === '..') ? s : null;
}

export const MAX_SEQUENCE = 5, MAX_DELAY = 30000, MAX_CONFIG = 24576;
const HEADER = /^(content-type|retry-after|www-authenticate|ratelimit(?:-[a-z0-9-]+)?|x-ratelimit(?:-[a-z0-9-]+)?|x-[a-z0-9-]+)$/i;
export function responseConfig(e) {
  const {status, body, format = 'json', delay = 0, headers = {}} = e || {};
  if (!STATUSES.includes(status)) throw Error('Unsupported status');
  if (!['json','text','html'].includes(format)) throw Error('Unsupported response format');
  if (!Number.isInteger(delay) || delay < 0 || delay > MAX_DELAY) throw Error('Delay must be 0–30,000 ms');
  if (!Object.hasOwn(e, 'body') || body === undefined) throw Error('Each response needs a body');
  if (status !== 204 && format !== 'json' && typeof body !== 'string') throw Error('Raw response must be text');
  if (!headers || typeof headers !== 'object' || Array.isArray(headers) || Object.keys(headers).length > 8) throw Error('Use up to 8 response headers');
  const clean = Object.create(null);
  for (const [name, value] of Object.entries(headers)) {
    const key = name.toLowerCase();
    if (key.length > 64 || !HEADER.test(key) || /^(x-(mock-|frame-|content-|forwarded-|real-ip|xss-|dns-|download-|permitted-|powered-|accel-|amz-|goog-|cf-))/i.test(key) || Object.hasOwn(clean,key)) throw Error('Reserved or unsupported header: ' + name);
    if (typeof value !== 'string' || value.length > 512 || /[^\x20-\x7e]/.test(value)) throw Error('Invalid header value: ' + name);
    if (key === 'content-type' && !/^(?:text\/(?:plain|html|xml|csv)|application\/(?:json|[a-z0-9.+-]+\+json|xml|[a-z0-9.+-]+\+xml|octet-stream))(?:\s*;\s*charset=(?:utf-8|us-ascii))?$/i.test(value)) throw Error('Unsupported or executable Content-Type');
    clean[key] = value;
  }
  return {status, body: status === 204 ? null : body, ...(format !== 'json' ? {format} : {}), ...(delay ? {delay} : {}), ...(Object.keys(clean).length ? {headers: {...clean}} : {})};
}
export const responseBytes = list => encoder.encode(JSON.stringify(list.flatMap(e => [e.body,...(e.sequence || []).map(r=>r.body),...(e.failure ? [e.failure.body] : [])]))).length;
// Throws on anything outside the agreed limits; returns a clean copy.
export function endpoints(list) {
  if (!Array.isArray(list) || !list.length || list.length > MAX_ENDPOINTS) throw Error('Add 1 to ' + MAX_ENDPOINTS + ' endpoints');
  const seen = new Set();
  const out = list.map(e => {
    const method = e?.method, path = normalPath(e?.path);
    if (!METHODS.includes(method)) throw Error('Unsupported method');
    if (!path) throw Error('Paths use letters, digits, - . _ ~ and up to 6 segments');
    const key = method + ' ' + path;
    if (seen.has(key)) throw Error('Duplicate endpoint ' + key);
    seen.add(key);
    const mode = e.mode ?? 'static';
    if (!['static','sequential','intermittent'].includes(mode)) throw Error('Unsupported response mode');
    const description = e.description ?? '';
    if (typeof description !== 'string' || description.length > MAX_DESCRIPTION || /[\x00-\x1f\x7f]/.test(description)) throw Error('Description must be single-line text up to '+MAX_DESCRIPTION+' characters');
    const base = {method,path,...responseConfig(e),...(description.trim() ? {description:description.trim()} : {})};
    if (mode === 'sequential') {
      if (!Array.isArray(e.sequence) || e.sequence.length < 1 || e.sequence.length > MAX_SEQUENCE) throw Error('Use 1–5 additional sequence responses');
      if (e.repeat !== undefined && typeof e.repeat !== 'boolean') throw Error('Repeat must be boolean');
      return {...base,mode,sequence:e.sequence.map(responseConfig),repeat:e.repeat === true};
    }
    if (mode === 'intermittent') {
      if (!Number.isInteger(e.probability) || e.probability < 0 || e.probability > 100) throw Error('Failure probability must be 0–100%');
      return {...base,mode,probability:e.probability,failure:responseConfig(e.failure)};
    }
    return base;
  });
  if (responseBytes(out) > MAX_BYTES) throw Error('Responses exceed 16 KiB in total');
  if (encoder.encode(JSON.stringify(out)).length > MAX_CONFIG - 1024) throw Error('Configuration exceeds request size limit');
  return out;
}

const defaultStatus = method => method === 'POST' ? 201 : 200;

// Find the first comma outside a JSON string or nested container.
function descriptionSeparator(text) {
  let depth = 0, quoted = false, escaped = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') quoted = false;
    } else if (ch === '"') quoted = true;
    else if (ch === '{' || ch === '[') depth++;
    else if (ch === '}' || ch === ']') depth--;
    else if (ch === ',' && depth === 0) return i;
  }
  return -1;
}

function readBody(route) {
  const { method, path, status, body, line } = route;
  const text = body.trim();
  try {
    return { method, path, status, body: status === 204 && !text ? null : JSON.parse(text) };
  } catch {
    const separator = descriptionSeparator(text);
    if (separator >= 0) {
      const payload = text.slice(0, separator).trim();
      const description = text.slice(separator + 1).trim();
      try {
        return { method, path, status, body: status === 204 && !payload ? null : JSON.parse(payload), description };
      } catch { /* report invalid JSON below */ }
    }
    // AI Markdown hard breaks can leave one stray backslash after a complete JSON value.
    // Only recover if removing that exact suffix makes the entire body valid JSON.
    if (text.endsWith('\\')) {
      try { return { method, path, status, body: JSON.parse(text.slice(0, -1).trimEnd()) }; } catch { /* keep the original validation error */ }
    }
    throw Error(`Line ${line}: ${method} ${path} needs a valid JSON response.`);
  }
}

export function parseRoutes(source) {
  if (source.length > MAX_TEXT) throw Error('Route text can be up to 131,072 characters.');
  const input = source.trim();
  const fence = /^```[a-z]*[ \t]*\r?\n([\s\S]*?)\r?\n```$/i.exec(input);
  const text = (fence ? fence[1] : input).trim();
  if (!text) throw Error('Paste one or more routes first.');
  if (text.startsWith('[')) {
    const list = JSON.parse(text);
    return endpoints(list.map(e => e && { ...e, status: e.status ?? defaultStatus(e.method) }));
  }

  const routes = [];
  let current;
  for (const [index, line] of text.split(/\r?\n/).entries()) {
    const header = ROUTE_LINE.exec(line);
    if (header) {
      if (current) routes.push(readBody(current));
      const method = header[1].toUpperCase();
      const tail = header[3];
      const withStatus = /^,\s*(\d{3})\s*,(.*)$/.exec(tail);
      current = {
        method, path: header[2], line: index + 1,
        status: withStatus ? Number(withStatus[1]) : defaultStatus(method),
        body: withStatus ? withStatus[2] : tail.replace(/^,/, ''),
      };
    } else if (current) {
      current.body += '\n' + line;
    } else if (line.trim()) {
      throw Error(`Line ${index + 1}: start with METHOD,/path,JSON.`);
    }
  }
  if (current) routes.push(readBody(current));
  return endpoints(routes);
}

export function formatRoutes(list) {
  const clean = endpoints(list);
  if (clean.some(e => e.mode || e.format || e.delay || e.headers)) return JSON.stringify(clean, null, 2);
  return clean.map(({ method, path, status, body, description }) =>
    `${method},${path},${status},${status === 204 ? '' : JSON.stringify(body)}${description ? ',' + description : ''}`,
  ).join('\n');
}
