// Local production replica for browser tests: Pages + paste + hooks + mock + MCP on their real hostnames,
// over HTTPS on 127.0.0.1:443 (point the browser's resolver at it). Turnstile siteverify is answered
// locally: a token "pass.<action>.<hostname>" verifies for exactly that action and hostname.
import { Miniflare } from 'miniflare';
import { readFile } from 'node:fs/promises';
import { execSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.csv': 'text/csv', '.txt': 'text/plain' };

function certificate() {
  const dir = path.join(root, '.wrangler', 'e2e');
  mkdirSync(dir, { recursive: true });
  const key = path.join(dir, 'key.pem'), cert = path.join(dir, 'cert.pem');
  if (!existsSync(cert)) execSync(`openssl req -x509 -newkey rsa:2048 -nodes -days 7 -subj /CN=chriscyanya.com -addext subjectAltName=DNS:*.chriscyanya.com -keyout ${key} -out ${cert}`, { stdio: 'ignore' });
  return { httpsKeyPath: key, httpsCertPath: cert };
}

// Serves a directory like Workers static assets ("/" and "/dir/" map to index.html).
const files = dir => async req => {
  let p = decodeURIComponent(new URL(req.url).pathname);
  if (p.endsWith('/')) p += 'index.html';
  const file = path.join(dir, p);
  if (!file.startsWith(dir)) return new Response('Not found', { status: 404 });
  try { return new Response(await readFile(file), { headers: { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' } }); }
  catch { return new Response('Not found', { status: 404 }); }
};

// Applies the "/*" block of public/_headers, as Pages does.
async function pagesHeaders() {
  const text = await readFile(path.join(root, 'public/_headers'), 'utf8');
  return Object.fromEntries(text.split('\n').filter(l => /^\s+\S+:/.test(l)).map(l => { const i = l.indexOf(':'); return [l.slice(0, i).trim(), l.slice(i + 1).trim()]; }));
}

export const siteverify = [];
async function outbound(req) {
  const u = new URL(req.url);
  if (u.hostname === 'challenges.cloudflare.com' && u.pathname.endsWith('/siteverify')) {
    const token = new URLSearchParams(await req.text()).get('response') || '';
    const [pass, action, ...host] = token.split('.'), hostname = host.join('.');
    siteverify.push({ action, hostname });
    return Response.json(pass === 'pass' ? { success: true, action, hostname } : { success: false });
  }
  return new Response('Blocked in replica: ' + u.hostname, { status: 502 });
}

export async function start({ sha = 'e2e-test', port = 443 } = {}) {
  const headers = await pagesHeaders();
  const pagesAssets = files(path.join(root, 'public'));
  const common = { modules: true, modulesRules: [{ type: 'ESModule', include: ['**/*.js'] }], modulesRoot: path.join(root, 'workers'), compatibilityDate: '2026-02-24', outboundService: outbound };
  const secret = { TURNSTILE_SECRET: 'replica-secret-'.padEnd(40, 'x'), TURNSTILE_SITE_KEY: 'replica-site-key', PUBLIC_ENABLED: 'true', BUILD_SHA: sha };
  const mf = new Miniflare({
    host: '127.0.0.1', port, https: true, ...certificate(),
    workers: [
      {
        name: 'pages', modules: true, routes: ['tools.chriscyanya.com/*'], compatibilityDate: '2026-02-24',
        script: 'export default { fetch: (req, env) => env.ASSETS.fetch(req) }',
        serviceBindings: { ASSETS: async req => { const r = await pagesAssets(req); const h = new Headers(r.headers); for (const [k, v] of Object.entries(headers)) h.set(k, v); return new Response(r.body, { status: r.status, headers: h }); } },
      },
      { ...common, name: 'paste', scriptPath: path.join(root, 'workers/paste/index.js'), routes: ['paste.chriscyanya.com/*'], bindings: { PUBLIC_HOST: 'paste.chriscyanya.com', ...secret }, durableObjects: { PASTES: 'PasteStore' }, serviceBindings: { ASSETS: files(path.join(root, 'workers/paste/assets')) } },
      { ...common, name: 'hooks', scriptPath: path.join(root, 'workers/live-webhook/index.js'), routes: ['hooks.chriscyanya.com/*'], bindings: { PUBLIC_HOST: 'hooks.chriscyanya.com', ...secret }, durableObjects: { REGISTRY: 'Registry', HOOKS: 'Hook' }, serviceBindings: { ASSETS: files(path.join(root, 'workers/live-webhook/assets')) } },
      { ...common, name: 'mock', scriptPath: path.join(root, 'workers/mock/index.js'), routes: ['mock.chriscyanya.com/*'], bindings: { PUBLIC_HOST: 'mock.chriscyanya.com', ...secret }, durableObjects: { REGISTRY: 'Registry', MOCKS: 'Mock' }, serviceBindings: { ASSETS: files(path.join(root, 'workers/mock/assets')) } },
      { ...common, name: 'mcp', scriptPath: path.join(root, 'workers/mcp/index.js'), routes: ['mcp.chriscyanya.com/*'], bindings: { PUBLIC_HOST: 'mcp.chriscyanya.com', ...secret }, durableObjects: { REGISTRY: 'Registry', SESSIONS: 'Session', WORKBENCH_MOCK_REGISTRY: { className: 'Registry', scriptName: 'mock' }, WORKBENCH_MOCKS: { className: 'Mock', scriptName: 'mock' }, WORKBENCH_HOOK_REGISTRY: { className: 'Registry', scriptName: 'hooks' }, WORKBENCH_HOOKS: { className: 'Hook', scriptName: 'hooks' } }, serviceBindings: { ASSETS: files(path.join(root, 'workers/mcp/assets')) } },
    ],
  });
  await mf.ready;
  return mf;
}

if (import.meta.url === 'file://' + process.argv[1]) {
  await start();
  console.log('Replica on https://127.0.0.1:443 (map *.chriscyanya.com there).');
}
