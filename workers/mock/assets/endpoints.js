export const MAX_BYTES = 16384;      // all response bodies together
export const MAX_ENDPOINTS = 10;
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

// Throws on anything outside the agreed limits; returns a clean copy.
export function endpoints(list) {
  if (!Array.isArray(list) || !list.length || list.length > MAX_ENDPOINTS) throw Error('Add 1 to ' + MAX_ENDPOINTS + ' endpoints');
  const seen = new Set();
  const out = list.map(e => {
    const method = e?.method, status = e?.status, path = normalPath(e?.path);
    if (!METHODS.includes(method)) throw Error('Unsupported method');
    if (!STATUSES.includes(status)) throw Error('Unsupported status');
    if (!path) throw Error('Paths use letters, digits, - . _ ~ and up to 6 segments');
    if (!Object.hasOwn(e, 'body') || e.body === undefined) throw Error('Each endpoint needs a JSON body');
    const key = method + ' ' + path;
    if (seen.has(key)) throw Error('Duplicate endpoint ' + key);
    seen.add(key);
    return { method, path, status, body: status === 204 ? null : e.body };
  });
  if (encoder.encode(JSON.stringify(out.map(e => e.body))).length > MAX_BYTES) throw Error('Responses exceed 16 KiB in total');
  return out;
}

const defaultStatus = method => method === 'POST' ? 201 : 200;

function readBody(route) {
  const { method, path, status, body, line } = route;
  const text = body.trim();
  try {
    return { method, path, status, body: status === 204 && !text ? null : JSON.parse(text) };
  } catch {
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
  return endpoints(list).map(({ method, path, status, body }) =>
    `${method},${path},${status},${status === 204 ? '' : JSON.stringify(body)}`,
  ).join('\n');
}
