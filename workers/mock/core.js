// Pure rules for the public Mock API: validation, routing and limits.
import { size } from '../shared/limits.js';

export const TTL = 3600000;          // sessions live one hour
export const MAX_REQUESTS = 100;     // mock calls per session
export const MAX_BYTES = 16384;      // all response bodies together
export const MAX_ENDPOINTS = 10;
export const MAX_EDITS = 50;
export const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];
export const STATUSES = [200, 201, 202, 204, 400, 401, 403, 404, 409, 422, 429, 500, 502, 503];
const PATH = /^\/[A-Za-z0-9._~-]{0,40}(\/[A-Za-z0-9._~-]{1,40}){0,5}$/;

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
  if (size(JSON.stringify(out.map(e => e.body))) > MAX_BYTES) throw Error('Responses exceed 16 KiB in total');
  return out;
}

// HEAD falls back to GET. Returns the endpoint or null.
export function match(list, method, path) {
  const p = normalPath(path);
  if (!p) return null;
  const m = method === 'HEAD' ? 'GET' : method;
  return list.find(e => e.method === m && e.path === p) || null;
}

export const allowedAt = (list, path) => {
  const p = normalPath(path);
  return p ? [...new Set(list.filter(e => e.path === p).map(e => e.method))] : [];
};
