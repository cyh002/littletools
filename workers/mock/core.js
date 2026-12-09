// Pure rules for the public Mock API: validation, routing and limits.
import { normalPath } from './assets/endpoints.js';
export { MAX_BYTES, MAX_ENDPOINTS, METHODS, STATUSES, normalPath, endpoints } from './assets/endpoints.js';

export const TTL = 3600000;          // sessions live one hour
export const MAX_REQUESTS = 100;     // mock calls per session
export const MAX_EDITS = 50;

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
