import {initHomelab} from './homelab.js?v=1';
import { copyWithFeedback } from '../ui.js?v=4';
import * as exposure from './exposure.js?v=3';
import {initNetwork,resetNetwork,setConnection} from './network-diagnostics.js?v=2';

const api = '/api/ip-ports/';
const el = id => document.getElementById('ip-' + id);
let loaded = false, loading = false, probing = false, detected = '';
async function request(path, options) {
  const response = await fetch(api + path, { ...options, cache: 'no-store', signal: AbortSignal.timeout(12000) });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) throw new Error(data?.error || 'Port checker unavailable. Try again.');
  return data;
}
function buttons(){
  el('refresh').disabled = loading || probing;
  document.getElementById('ex-refresh').disabled = loading || probing;
  el('run').disabled = loading || probing || !loaded;
}
export async function show(force=false) {
  if (document.getElementById('hl-diagnostics').hidden) return;
  if ((!force && loaded) || loading || probing) return;
  loading = true;loaded=false;buttons();
  el('address').textContent = 'Checking…';el('copy').hidden=true;
  el('location').textContent='';el('retry').hidden=true;
  el('checked').textContent='';el('results').hidden=true;el('rows').replaceChildren();el('status').textContent='';
  exposure.reset();resetNetwork();
  try {
    const connection = await request('connection');
    if(typeof connection.ip!=='string'||!connection.ip)throw Error('No public IP returned.');
    const { ip, location } = connection;
    el('address').textContent = ip;
    el('location').textContent = [location && 'Approximate location · '+location,ip.includes(':')?'IPv6':'IPv4'].filter(Boolean).join(' · ');
    if(!el('target').value.trim()||el('target').value===detected)el('target').value=ip;
    detected=ip;
    el('checked').textContent='Checked '+new Date().toLocaleTimeString();
    el('copy').hidden=false;loaded=true;
    await exposure.start(connection);setConnection(connection);
  } catch {
    loaded=false;el('address').textContent='Public IP unavailable';el('copy').hidden=true;el('retry').hidden=false;exposure.reset();resetNetwork();
  } finally {loading=false;buttons();}
}
export function init() {
  initHomelab();
  const homelab=document.getElementById('hl-view'),diagnostics=document.getElementById('hl-public');
  const view=publicView=>{document.getElementById('hl-main').hidden=publicView;document.getElementById('hl-diagnostics').hidden=!publicView;homelab.setAttribute('aria-pressed',String(!publicView));diagnostics.setAttribute('aria-pressed',String(publicView));homelab.classList.toggle('secondary',publicView);diagnostics.classList.toggle('secondary',!publicView);if(publicView)show();};
  homelab.onclick=()=>view(false);diagnostics.onclick=()=>view(true);
  exposure.init();initNetwork();
  el('copy').onclick=()=>copyWithFeedback(el('copy'),el('address').textContent);
  el('retry').onclick=()=>show(true);
  el('refresh').onclick=document.getElementById('ex-refresh').onclick=()=>show(true);
  el('form').onsubmit=async event=>{
    event.preventDefault();if(!loaded||loading||probing)return;
    const target=el('target').value.trim(),ports=el('ports-list').value;
    probing=true;buttons();el('results').hidden=true;el('rows').replaceChildren();
    el('status').textContent='Connecting from Cloudflare…';
    try{
      const data=await request('check?'+new URLSearchParams({target,ports}),{method:'POST'});
      for(const row of data.rows){const tr=el('rows').insertRow();tr.insertCell().textContent=row.port;tr.insertCell().textContent=row.result;}
      el('status').textContent='Checked '+data.target+' from Cloudflare.';el('results').hidden=false;
    }catch(error){el('status').textContent=error.name==='TimeoutError'?'Request timed out. Try again.':error.message;}
    finally{probing=false;buttons();}
  };
}
