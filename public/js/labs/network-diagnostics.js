import {el,copyWithFeedback} from '../ui.js?v=2';
import {sameAddress} from './exposure-core.js?v=2';
import {PORT_PRESETS,latencyStats,dnsQuestion,dnsResult} from './network-core.js?v=1';
const $=id=>document.getElementById('ip-'+id);
let current=null,run=null,measurement=null,baseline=null,dns=null;
const ms=n=>n===null?'—':Math.round(n)+' ms';
const note=s=>{$('latency-status').textContent=s;};
function renderLatency(){
  const out=$('latency-result');out.replaceChildren();
  $('latency-copy').disabled=!measurement;
  if(!measurement){if(baseline)out.append(el('p','Baseline median: '+ms(baseline.stats.median)+' · '+baseline.ip,'muted'));return;}
  const {stats,samples,ip,colo}=measurement;
  const grid=el('div',undefined,'al-grid al-stats');
  for(const [k,v] of [['Median',ms(stats.median)],['Jitter',ms(stats.jitter)],['Min / max',ms(stats.min)+' / '+ms(stats.max)],['Responses',stats.success+'/'+samples.length]]){const b=el('div',undefined,'al-tile');b.append(el('span',k,'muted'),el('strong',v));grid.append(b);}out.append(grid);
  const bars=el('div',undefined,'ip-latency-bars'),max=Math.max(1,...samples.filter(Number.isFinite));
  samples.forEach((v,i)=>{const row=el('div',undefined,'al-bar'),label=el('div',undefined,'al-range-label'),p=el('progress');label.append(el('span','Request '+(i+1)),el('strong',v===null?'Failed':ms(v)));p.max=max;p.value=v??0;p.setAttribute('aria-label','Request '+(i+1)+' '+(v===null?'failed':ms(v)));row.append(label,p);bars.append(row);});out.append(bars);
  out.append(el('p',[ip,colo&&'Cloudflare '+colo].filter(Boolean).join(' · '),'muted'));
  if(baseline){
    const delta=stats.median===null||baseline.stats.median===null?null:stats.median-baseline.stats.median;
    out.append(el('p','Baseline '+ms(baseline.stats.median)+' → current '+ms(stats.median)+(delta===null?'':' · '+(delta>=0?'+':'−')+ms(Math.abs(delta)))+(baseline.colo!==colo?' · Different/unknown edge; comparison includes routing changes.':''),'ip-compare'));
  }
}
export function resetNetwork(){if(run){run.abort();run=null;}current=null;measurement=null;$('dns-own').disabled=true;$('latency-run').disabled=true;note('Refresh your public IP first.');renderLatency();}
export function setConnection(connection){current=connection;$('dns-own').disabled=dnsBusy;$('latency-run').disabled=false;note('Five HTTPS requests to this site.');renderLatency();}
async function measure(){
  if(!current||run)return;
  const controller=new AbortController();run=controller;const expected=current;
  measurement=null;renderLatency();$('latency-run').disabled=true;
  const samples=[];let colo=null,changed=false,mixedEdges=false;
  try{
    for(let i=0;i<5;i++){
      if(controller.signal.aborted)return;
      note('Measuring '+(i+1)+' / 5…');const start=performance.now();
      try{
        const response=await fetch('/api/ip-ports/connection',{cache:'no-store',credentials:'omit',signal:AbortSignal.any([controller.signal,AbortSignal.timeout(4000)])});
        if(!response.ok)throw Error('HTTP '+response.status);
        const data=await response.json();if(controller.signal.aborted)return;
        if(!data.ip||!sameAddress(data.ip,expected.ip)){changed=true;break;}
        const edge=data.request?.edge?.colo??null;
        if(samples.some(Number.isFinite)&&edge!==colo)mixedEdges=true;
        colo=edge;samples.push(performance.now()-start);
      }catch{if(controller.signal.aborted)return;samples.push(null);}
    }
    if(changed){note('Public IP changed during sampling. Refresh, then measure again.');return;}
    measurement={ip:expected.ip,colo:mixedEdges?'Mixed':colo,samples,stats:latencyStats(samples),checkedAt:new Date().toISOString()};
    renderLatency();note(measurement.stats.success?'HTTPS timing · not ICMP ping or packet-loss measurement.':'No successful requests. Try again.');
  }finally{if(run===controller){run=null;$('latency-run').disabled=!current;}}
}
function syncBaseline(){
  baseline=measurement?.stats.success&&current&&sameAddress(measurement.ip,current.ip)?structuredClone(measurement):null;renderLatency();
  note(baseline?'Latency saved with VPN baseline.':'VPN IP baseline saved; measure latency first to compare timings.');
}
function renderDNS(result){
  const out=$('dns-results');out.replaceChildren();
  const table=el('table'),head=el('thead'),tr=el('tr');for(const s of ['Name','Type','TTL (s)','Value'])tr.append(el('th',s));head.append(tr);table.append(head);
  const body=el('tbody');for(const r of result.records){const row=el('tr');for(const v of [r.name,r.type,r.ttl??'—',r.value])row.append(el('td',String(v)));body.append(row);}table.append(body);
  if(result.records.length){const wrap=el('div',undefined,'table-wrap');wrap.append(table);out.append(wrap);}
  $('dns-copy').disabled=false;
}
function clearDNS(){dns=null;$('dns-results').replaceChildren();$('dns-copy').disabled=true;$('dns-status').textContent='';}
let dnsBusy=false;
async function lookup(event){
  event.preventDefault();if(dnsBusy)return;clearDNS();
  const type=$('dns-type').value;let name;try{name=dnsQuestion($('dns-name').value,type);}catch(e){$('dns-status').textContent=e.message;return;}
  dnsBusy=true;for(const id of ['dns-run','dns-type','dns-name','dns-own'])$(id).disabled=true;$('dns-status').textContent='Resolving via Cloudflare 1.1.1.1…';
  try{
    const url=new URL('https://cloudflare-dns.com/dns-query');url.search=new URLSearchParams({name,type});
    const response=await fetch(url,{headers:{Accept:'application/dns-json'},credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(8000)});
    if(!response.ok)throw Error('Resolver HTTP '+response.status);
    const result=dnsResult(await response.json());dns={query:name,type,resolver:'Cloudflare 1.1.1.1',...result};renderDNS(result);
    $('dns-status').textContent=result.status+' · '+result.records.length+' answer records'+(result.authenticated?' · DNSSEC authenticated':'')+(result.truncated?' · Truncated':'')+(!result.records.length&&result.code===0?' · No answers for this type':'');
  }catch(e){$('dns-status').textContent=e.name==='TimeoutError'?'DNS lookup timed out.':'DNS lookup unavailable. '+e.message;}
  finally{dnsBusy=false;for(const id of ['dns-run','dns-type','dns-name'])$(id).disabled=false;$('dns-own').disabled=!current;}
}
export function initNetwork(){
  $('latency-run').onclick=measure;
  $('latency-copy').onclick=()=>copyWithFeedback($('latency-copy'),JSON.stringify({current:measurement,baseline},null,2));
  document.getElementById('ex-baseline').addEventListener('click',syncBaseline);
  document.getElementById('ex-baseline-clear').addEventListener('click',()=>{baseline=null;renderLatency();});
  for(const button of document.querySelectorAll('[data-ip-preset]'))button.onclick=()=>{$('ports-list').value=PORT_PRESETS[button.dataset.ipPreset];$('ports-list').focus();};
  $('dns-form').onsubmit=lookup;$('dns-copy').onclick=()=>{if(dns)copyWithFeedback($('dns-copy'),JSON.stringify(dns,null,2));};
  $('dns-name').oninput=clearDNS;$('dns-type').onchange=()=>{$('dns-name').placeholder=$('dns-type').value==='PTR'?'IPv4 or IPv6 address':'example.com';clearDNS();};
  $('dns-own').onclick=()=>{if(!current)return;$('dns-type').value='PTR';$('dns-name').value=current.ip;$('dns-type').onchange();$('dns-name').focus();};
  $('dns-own').disabled=!current;renderLatency();
}
