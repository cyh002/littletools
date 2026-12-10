import { connect } from 'cloudflare:sockets';
import { checkPort, describeRequest, parsePorts } from './core.js';

function reply(data, status = 200) {
  return Response.json(data, { status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const root = '/api/ip-ports/';
    if (url.pathname === root + 'version') return reply({ sha: env.BUILD_SHA });
    const ip = request.headers.get('CF-Connecting-IP');
    if (!ip || request.headers.has('CF-Worker')) return reply({ error: 'Direct connection required.' }, 403);
    if (request.method === 'GET' && url.pathname === root + 'connection') {
      const { city, country } = request.cf || {};
      return reply({ ip, location: [city, country].filter(Boolean).join(', '), request: describeRequest(request.cf, request.headers) });
    }
    if (url.pathname !== root + 'check') return reply({}, 404);
    if (request.method !== 'POST' || request.headers.get('Origin') !== url.origin) return reply({}, 403);
    const target = url.searchParams.get('target');
    const allowed = (env.HOMELAB_IPS || '').split(',').map(value => value.trim()).filter(Boolean);
    if (target !== ip && !allowed.includes(target)) return reply({ error: 'Use your current public IP or a configured homelab address.' }, 403);
    const ports = parsePorts(url.searchParams.get('ports'));
    if (!ports) return reply({ error: 'Enter up to six TCP ports between 1 and 65535.' }, 400);
    if (!(await env.CHECKS.limit({ key: ip })).success) return reply({ error: 'Too many checks. Try again in a minute.' }, 429);
    return reply({ target, rows: await Promise.all(ports.map(port => checkPort(connect, target, port, ctx))) });
  }
};
