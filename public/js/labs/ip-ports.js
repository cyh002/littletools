import { copyWithFeedback } from '../ui.js?v=2';
import * as exposure from './exposure.js?v=1';

const api = '/api/ip-ports/';
const el = id => document.getElementById('ip-' + id);
let loaded = false;
let loading = false;

async function request(path, options) {
  const response = await fetch(api + path, { ...options, cache: 'no-store', signal: AbortSignal.timeout(12000) });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) throw new Error(data?.error || 'Port checker unavailable. Try again.');
  return data;
}

export async function show() {
  if (loaded || loading) return;
  loading = true;
  el('address').textContent = 'Checking…';
  el('retry').hidden = true;
  try {
    const connection = await request('connection');
    const { ip, location } = connection;
    el('address').textContent = ip;
    el('location').textContent = location ? 'Approximate location · ' + location : '';
    el('target').value = ip;
    el('run').disabled = false;
    el('copy').hidden = false;
    loaded = true;
    exposure.start(connection);
  } catch {
    el('address').textContent = 'Public IP unavailable';
    el('retry').hidden = false;
  } finally {
    loading = false;
  }
}

export function init() {
  exposure.init();
  el('copy').onclick = () => copyWithFeedback(el('copy'), el('address').textContent);
  el('retry').onclick = show;
  el('form').onsubmit = async event => {
    event.preventDefault();
    const target = el('target').value.trim();
    const ports = el('ports-list').value;
    el('run').disabled = true;
    el('results').hidden = true;
    el('rows').replaceChildren();
    el('status').textContent = 'Connecting from Cloudflare…';
    try {
      const data = await request('check?' + new URLSearchParams({ target, ports }), { method: 'POST' });
      for (const row of data.rows) {
        const tr = el('rows').insertRow();
        tr.insertCell().textContent = row.port;
        tr.insertCell().textContent = row.result;
      }
      el('status').textContent = 'Checked ' + data.target + ' from Cloudflare.';
      el('results').hidden = false;
    } catch (error) {
      el('status').textContent = error.name === 'TimeoutError' ? 'Request timed out. Try again.' : error.message;
    } finally {
      el('run').disabled = false;
    }
  };
}
