// Shared, versioned, read-only browser context. Only explicit active-tool fields are allowed.
import {ALL_SECRETS} from './credential-patterns.js?v=1';
export const CONTEXT_VERSION=1;
const LIMIT=6000,TOTAL=24000;
const credentialPatterns=new RegExp(ALL_SECRETS,'i');
const marker=/(?:api[\s_-]*key|access[\s_-]*key|(?:access|refresh|session|auth)[\s_-]*token|client[\s_-]*secret|private[\s_-]*key|authorization|password|passwd|credential|bearer\s+\S|x-api-key|cookie|secret|(?:^|[\s"'_.-])token\s*['"]?\s*[:=]|\.env\b|os\.getenv|os\.environ|process\.env)/i;
const token=/(?:-----BEGIN [^-]*PRIVATE KEY-----|(?:^|[^\w])(?:sk-|gh[pousr]_|github_pat_|xox[baprs]-|AIza)[\w-]+|\beyJ[\w-]+\.[\w-]+\.[\w-]+)/i;
const urls=/(?:[a-z][a-z0-9+.-]*:\/\/|www\.)[^\s"'<>]+/gi;
const domains=/(?:\b[a-z0-9-]+\.)+(?:com|net|org|io|ai|dev|app|cloud|local|internal|test|example|edu|gov|sg|co|id|uk|me|xyz)(?::\d+)?(?:\/[^\s"'<>]*)?/gi;
const addresses=/\b(?:\d{1,3}\.){3}\d{1,3}(?::\d+)?(?:\/[^\s"'<>]*)?|\blocalhost(?::\d+)?(?:\/[^\s"'<>]*)?/gi;
const opaque=/\b[A-Za-z0-9_+/=-]{32,}\b/g;
const placeholder='[omitted: potential credential or sensitive content]';
function redactAddresses(raw){return raw.replace(urls,'[URL omitted]').replace(domains,'[address omitted]').replace(addresses,'[address omitted]').replace(/\/(?:m|w|s|listen)\/[A-Za-z0-9_-]{12,}(?:\/[^\s"'<>]*)?/g,'[endpoint path omitted]').replace(opaque,'[opaque value omitted]');}
export function sanitizeContextText(value){
 if(!['string','number','boolean'].includes(typeof value))return '';
 const raw=String(value);
 if(raw.length>250000)return '[omitted: field too large]';
 // Fail closed on recognized sensitive markers, including multiline assignments.
 if(marker.test(raw)||credentialPatterns.test(raw)||token.test(raw))return placeholder;
 const safe=redactAddresses(raw);
 return safe.length>LIMIT?safe.slice(0,LIMIT)+'\n[truncated]':safe;
}
export function sanitizeQuestion(value){
 const raw=String(value);
 // Questions may discuss authentication without containing credentials.
 if(credentialPatterns.test(raw)||token.test(raw)||/(?:api[\s_-]*key|token|password|secret|authorization|cookie)\s*['"]?\s*[:=]/i.test(raw))return placeholder;
 return redactAddresses(raw).slice(0,12000);
}
const profiles={
 generate:['gen-mode'],regex:[],sql:['query','sql-schema','sql-status','sql-results','sq-ddl'],
 json:['json-in','json-path','json-status','json-out','json-path-out'],
 xml:['xml-in','xml-path','xml-status','xml-out','xml-path-out'],
 decode:[],python:[],mock:[],webhook:[],endpoint:[],paste:[],mcp:[],
 calc:['calc-in','calc-results'],units:['unit-category','unit-amount','unit-from','unit-to','unit-result'],
 vram:['vr-gpu','vr-gpus','vr-ctx','vr-conc','vr-quant','vr-params','vr-out'],
 cost:['co-ai-json','co-out-box'],dimensions:['dim-container','dim-item','dim-unit'],
 devices:[],convert:['cv-img-format','cv-pdf-size'],prompts:[],har:[],
 diff:['qd-a','qd-b','qd-status'],cron:['qc-expression','qc-status'],
 hash:['qh-alg'],data:['dx-format','dx-status','dx-table'],algorithms:['al-status','al-results'],
 files:['fi-mode'],'ip-ports':[],instagram:[],security:[],tree:[],
 characters:['ch-text','ch-font','ch-output'],color:['cl-hex','cl-harmony','cl-output'],
 word:['wc-source','wc-report'],raid:['ra-platform','ra-read','ra-write','ra-network','ra-message']
};
const frames={
 python:['kind','source','output'],
 mock:['routeCount','routeMethods','routeStatuses','active'],
 webhook:['requestCount','selectedMethod','selectedBytes','active'],
 mcp:['toolCount','traceCount','httpStatuses','mode','active'],
 paste:['mode','busy']
};
const metadataOnly=new Set(['regex','decode','endpoint','mock','webhook','mcp','paste','har','security','ip-ports','tree','prompts','instagram','hash','files']);
const methods=new Set(['GET','POST','PUT','PATCH','DELETE','HEAD','OPTIONS']);
export function restrictFields(entries,allowed){
 const out={};let budget=TOTAL;
 for(const key of allowed){
  if(!entries||!Object.hasOwn(entries,key))continue;
  const safe=sanitizeContextText(entries[key]);
  if(safe.trim()&&budget>0){out[key]=safe.slice(0,budget);budget-=out[key].length;}
 }
 return out;
}
function readVisibleField(lab,id){
 const node=document.getElementById(id);
 if(!node||!lab.contains(node)||node.matches('input[type=password],input[type=file],input[type=hidden]')||node.closest('[hidden], [data-no-context]'))return '';
 return 'value' in node?node.value:node.innerText??node.textContent;
}
export function endpointSummary(lab){
 return [...lab.querySelectorAll('#ep-results .ep-result-head')].slice(0,24).map(n=>{
  const label=n.querySelector('strong')?.textContent??'',outcome=n.querySelector('.pill')?.textContent??'';
  const name=/^(models|chat|responses|stream|tools|json|embeddings|initialize|tools\/list|tools\/call|rest)$/i.test(label)?label:'diagnostic';
  const status=[...n.children].map(x=>x.textContent.trim()).find(x=>/^[1-5]\d\d$/.test(x))??'';
  const ms=n.querySelector('.ep-time')?.textContent??'';
  return [name,/^(PASS|FAIL|INCOMPLETE|INCONCLUSIVE|CANCELLED)$/.test(outcome)?outcome:'',status,/^\d+ ms$/.test(ms)?ms:''].filter(Boolean).join(' ');
 }).join('\n');
}
function frameSnapshot(frame,allowed){
 return new Promise(resolve=>{
  if(!frame?.contentWindow||!frame.src)return resolve({});
  const source=frame.contentWindow,origin=new URL(frame.dataset.src).origin,id=crypto.randomUUID();
  const finish=value=>{clearTimeout(timer);window.removeEventListener('message',receive);resolve(value);};
  const receive=e=>{if(e.source===source&&e.origin===origin&&e.data?.type==='littletools:context-response'&&e.data.id===id)finish(restrictFields(e.data.fields,allowed));};
  const timer=setTimeout(()=>finish({}),700);
  window.addEventListener('message',receive);
  source.postMessage({type:'littletools:context-request',id},origin);
 });
}
export async function getPageContext(){
 const lab=document.querySelector('main .lab:not([hidden])');
 if(!lab||!Object.hasOwn(profiles,lab.id))return {version:CONTEXT_VERSION,tool:'workbench',fields:{}};
 const tool=lab.id,raw={};
 for(const id of profiles[tool])raw[id]=readVisibleField(lab,id);
 let fields=restrictFields(raw,profiles[tool]);
 if(tool==='endpoint'){
  const method=readVisibleField(lab,'ep-method');
  fields=restrictFields({diagnostics:endpointSummary(lab),method:methods.has(method)?method:''},['diagnostics','method']);
 }
 if(Object.hasOwn(frames,tool))fields=await frameSnapshot(lab.querySelector('iframe.tool-frame'),frames[tool]);
 if(lab.hidden||document.querySelector('main .lab:not([hidden])')!==lab)return {version:CONTEXT_VERSION,tool:'workbench',fields:{}};
 return {version:CONTEXT_VERSION,tool,fields,...(metadataOnly.has(tool)?{note:'Sensitive tool: only approved non-secret metadata is shared.'}:{})};
}
