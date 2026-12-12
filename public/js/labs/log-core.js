export const LIMIT=2*1024*1024;
export const LEVELS=['TRACE','DEBUG','INFO','WARN','ERROR','FATAL','UNKNOWN'];
function level(v){const s=String(v).toUpperCase();return ({WARNING:'WARN',ERR:'ERROR',CRITICAL:'FATAL',CRIT:'FATAL',NOTICE:'INFO'})[s]|| (LEVELS.includes(s)?s:'UNKNOWN');}
function time(v){if(typeof v==='number'){const n=Math.abs(v)<1e11?v*1000:v;return Number.isFinite(n)&&Math.abs(n)<=8.64e15?n:null;}if(typeof v!=='string'||!/^\d{4}-\d\d-\d\d[T ]\d\d:\d\d/.test(v))return null;const n=Date.parse(v);return Number.isFinite(n)?n:null;}
const str=v=>typeof v==='string'?v:v==null?'':JSON.stringify(v);
export function parseLogs(text,format='auto'){
 if(new TextEncoder().encode(text).length>LIMIT)throw Error('Input exceeds 2 MiB.');
 const events=[];
 for(const raw of text.match(/[^\r\n]*(?:\r\n|\n|\r|$)/g)||[]){if(!raw)continue;
 const line=raw.replace(/(?:\r\n|\n|\r)$/,'');let message=line,source='',timestamp=null,severity='UNKNOWN',request='',j=null;
 if(format!=='text'){try{const obj=JSON.parse(line);if(obj&&typeof obj==='object'&&!Array.isArray(obj))j=obj;}catch{}}
 if(j){timestamp=time(j.timestamp??j.time??j['@timestamp']);severity=level(j.level??j.severity??j.severityText);if(severity==='UNKNOWN'&&j.PRIORITY!=null)severity=['FATAL','FATAL','FATAL','ERROR','WARN','INFO','INFO','DEBUG'][j.PRIORITY]||'UNKNOWN';source=str(j.service??j['service.name']??j.container??j.logger??j.SYSLOG_IDENTIFIER);message=str(j.message??j.msg??j.body??j.MESSAGE??line);request=str(j.request_id??j.requestId??j.trace_id??j.traceId);}
 else if(format!=='jsonl'){const docker=message.match(/^([\w.-]+)\s+\|\s?(.*)$/);if(docker){source=docker[1];message=docker[2];}
 const iso=message.match(/^(\d{4}-\d\d-\d\d[T ]\d\d:\d\d:\d\d(?:[.,]\d+)?(?:Z|[+-]\d\d:?\d\d)?)/);if(iso){timestamp=time(iso[1].replace(',','.'));message=message.slice(iso[0].length).trim();}
 const access=message.match(/\[(\d\d)\/([A-Za-z]{3})\/(\d{4}):(\d\d:\d\d:\d\d) ([+-]\d{4})\]\s+"[^"]*"\s+(\d{3})\b/);if(access){const m=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'].indexOf(access[2]);if(m>=0)timestamp=time(access[3]+'-'+String(m+1).padStart(2,'0')+'-'+access[1]+'T'+access[4]+access[5]);severity=+access[6]>=500?'ERROR':+access[6]>=400?'WARN':'INFO';}
 const lev=message.match(/^(?:\[\s*)?(TRACE|DEBUG|INFO|NOTICE|WARN(?:ING)?|ERR(?:OR)?|CRIT(?:ICAL)?|FATAL)\b[\]\s:|-]*/i);if(lev){severity=level(lev[1]);message=message.slice(lev[0].length);}
 request=message.match(/\b(?:request[_-]?id|trace[_-]?id)[=:]\s*([\w.-]+)/i)?.[1]||'';
 }
 const prev=events.at(-1);if(!j&&timestamp===null&&severity==='UNKNOWN'&&prev&&(!line.trim()||/^\s+(?:at\b|File\b|\^|\.{3})|^(?:Caused by:|Traceback \(most recent call last\):)/.test(line))){prev.raw+=raw;prev.message+='\n'+line;continue;}
 events.push({id:events.length,time:timestamp,severity,source,message,request,raw});if(events.length>20000)throw Error('Input exceeds 20,000 events.');
 }return events;
}
export function filterLogs(events,{query='',severity='',source='',range=null}={}){const q=query.toLowerCase();return events.filter(e=>(!severity||e.severity===severity)&&(!source||e.source===source)&&(!range||(e.time!==null&&e.time>=range[0]&&e.time<=range[1]))&&(!q||e.raw.toLowerCase().includes(q)||e.source.toLowerCase().includes(q)||e.request.toLowerCase().includes(q)));}
export function groupLogs(events){const groups=new Map();for(const e of events){const k=JSON.stringify([e.severity,e.source,e.message]);if(!groups.has(k))groups.set(k,[]);groups.get(k).push(e);}return [...groups.values()];}
export function histogram(events,n=40){const timed=events.filter(e=>e.time!==null);if(!timed.length)return null;let min=Infinity,max=-Infinity;for(const e of timed){min=Math.min(min,e.time);max=Math.max(max,e.time);}const span=Math.max(1,max-min+1),bins=Array.from({length:n},()=>Object.fromEntries(LEVELS.map(l=>[l,0])));for(const e of timed)bins[Math.min(n-1,Math.floor((e.time-min)/span*n))][e.severity]++;return {min,max,span,bins};}
export const exportLogs=events=>events.map(e=>e.raw).join('');
