import { parseTable } from '../csv.js?v=3';
import { diff } from './prompts.js?v=2';

export const MAX_TEXT = 1000000;
export function compareText(a,b,mode='lines',ignoreWs=false){
  if(a.length+b.length>200000)throw Error('Compare up to 200,000 characters total.');
  if(mode==='json'){
    const sort=(v,depth=0)=>{
      if(depth>80)throw Error('JSON exceeds 80 levels.');
      if(Array.isArray(v))return v.map(x=>sort(x,depth+1));
      if(v!==null&&typeof v==='object')return Object.fromEntries(Object.keys(v).sort().map(k=>[k,sort(v[k],depth+1)]));
      return v;
    };
    const normalize=(s,label)=>{try{return JSON.stringify(sort(JSON.parse(s)),null,2);}catch(e){throw Error(label+': '+e.message);}};
    a=normalize(a,'Before');b=normalize(b,'After');
    if(a.length+b.length>400000)throw Error('Formatted JSON exceeds 400,000 characters.');
  }
  return {a,b,ops:diff(a,b,{mode:mode==='words'?'words':'lines',ignoreWs:mode!=='json'&&ignoreWs,maxD:500})};
}

const MONTHS=['JAN','FEB','MAR','APR','MAY','JUN','JUL','AUG','SEP','OCT','NOV','DEC'];
const DAYS=['SUN','MON','TUE','WED','THU','FRI','SAT'];
function field(source,min,max,names=[],offset=0,sunday=false){
  const number=s=>{
    const n=names.indexOf(s.toUpperCase());
    if(n>=0)return n+offset;
    if(!/^\d+$/.test(s))throw Error('Invalid value '+s);
    const v=Number(s);
    if(v<min||v>max)throw Error('Value must be '+min+'–'+max);
    return v;
  };
  const out=new Set();
  for(const part of source.split(',')){
    const m=part.match(/^(\*|[A-Za-z0-9]+(?:-[A-Za-z0-9]+)?)(?:\/(\d+))?$/);
    if(!m)throw Error('Invalid cron field: '+source);
    const step=m[2]===undefined?1:Number(m[2]);
    if(!Number.isSafeInteger(step)||step<1||step>max-min+1)throw Error('Invalid step in '+source);
    let lo=min,hi=max;
    if(m[1]!=='*'){
      const range=m[1].split('-');lo=number(range[0]);hi=range.length===2?number(range[1]):m[2]!==undefined?max:lo;
      if(hi<lo)throw Error('Ranges must ascend.');
    }
    for(let n=lo;n<=hi;n+=step)out.add(sunday&&n===7?0:n);
  }
  return {values:[...out].sort((a,b)=>a-b),wild:source.startsWith('*')};
}
export function parseCron(expression){
  if(expression.length>256)throw Error('Expression too long.');
  const fields=expression.trim().split(/\s+/);
  if(fields.length!==5)throw Error('Use 5 fields: minute hour day month weekday.');
  return [field(fields[0],0,59),field(fields[1],0,23),field(fields[2],1,31),field(fields[3],1,12,MONTHS,1),field(fields[4],0,7,DAYS,0,true)];
}
export function nextCron(expression,after=new Date(),count=10){
  const [min,hour,dom,month,dow]=parseCron(expression);
  if(!Number.isFinite(after.getTime()))throw Error('Invalid start date.');
  const result=[],start=after.getTime(),date=new Date(start);
  date.setUTCHours(0,0,0,0);
  // UTC only; bounded to eight years. Cron day-of-month/day-of-week use OR when both restricted.
  for(let day=0;day<8*366&&result.length<count;day++,date.setUTCDate(date.getUTCDate()+1)){
    if(!month.values.includes(date.getUTCMonth()+1))continue;
    const d=dom.values.includes(date.getUTCDate()),w=dow.values.includes(date.getUTCDay());
    if(!(dom.wild||dow.wild?d&&w:d||w))continue;
    for(const h of hour.values)for(const m of min.values){
      const ts=date.getTime()+h*3600000+m*60000;
      if(ts>start&&result.length<count)result.push(new Date(ts));
    }
  }
  return result;
}
export async function digestHex(algorithm,bytes){
  if(!['SHA-1','SHA-256','SHA-384','SHA-512'].includes(algorithm))throw Error('Unsupported hash.');
  const hash=await crypto.subtle.digest(algorithm,bytes);
  return Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,'0')).join('');
}
export function checksumMatches(actual,expected){
  const e=expected.trim().toLowerCase();
  if(!e)return null;
  if(!/^[0-9a-f]+$/.test(e)||e.length!==actual.length)throw Error('Expected '+actual.length+' hexadecimal characters.');
  return e===actual.toLowerCase();
}
function webUrl(value){
  const u=new URL(value.trim());
  if(!['http:','https:'].includes(u.protocol)||u.username||u.password)throw Error('Use an HTTP(S) URL without embedded credentials.');
  return u;
}
export function splitUrl(value){
  const u=webUrl(value),params=[...u.searchParams],fragment=u.hash;
  u.search='';u.hash='';
  return {base:u.href,params,fragment:fragment.slice(1)};
}
export function buildUrl(base,params,fragment=''){
  const u=webUrl(base);
  if(u.search||u.hash)throw Error('Put query parameters and fragment in their own fields.');
  for(const [k,v] of params)if(k!==''||v!=='')u.searchParams.append(k,v);
  u.hash=fragment;
  return u.href;
}

const cell=v=>v===null?'null':typeof v==='object'?JSON.stringify(v):String(v??'');
export function dataRows(source,format='auto'){
  if(source.length>MAX_TEXT)throw Error('Input limit: 1 million characters.');
  const t=source.trim().replace(/^\uFEFF/,'');
  if(!t)throw Error('Paste or open a data file.');
  let columns,rows;
  if(format==='json'||(format==='auto'&&t.startsWith('['))){
    const a=JSON.parse(t);
    if(!Array.isArray(a)||!a.length||a.some(v=>v===null||typeof v!=='object'||Array.isArray(v)))throw Error('Use a non-empty JSON array of objects.');
    if(a.length>10000)throw Error('Limit: 10,000 rows.');
    const keys=new Set();
    for(const r of a){for(const k of Object.keys(r)){keys.add(k);if(keys.size>100)throw Error('Limit: 100 columns.');}}
    columns=[...keys];if(!columns.length)throw Error('No columns.');
    if(a.length*columns.length>200000)throw Error('Limit: 200,000 cells.');
    // Check serializability now, including nested values, rather than failing during rendering/export.
    try{for(const r of a)JSON.stringify(r);}catch{throw Error('JSON nesting is too deep.');}
    rows=a.map(r=>columns.map(k=>Object.hasOwn(r,k)?r[k]:null));
  }else{
    const parsed=parseTable(source,format==='auto'?'auto':format);
    if(!parsed.length)throw Error('No rows.');
    [columns,...rows]=parsed;
    if(columns.some(k=>!k.trim())||new Set(columns).size!==columns.length)throw Error('Headers must be unique and non-empty.');
    if(rows.some(r=>r.length!==columns.length))throw Error('Rows must match the header width.');
  }
  if(columns.length>100||rows.length>10000||rows.length*columns.length>200000)throw Error('Limit: 10,000 rows, 100 columns, 200,000 cells.');
  return {columns,rows};
}
export function selectRows(data,query='',column=-1,sort=-1,descending=false){
  const q=query.toLowerCase();
  const filtered=data.rows.filter(r=>!q||(column<0?r.some(v=>cell(v).toLowerCase().includes(q)):cell(r[column]).toLowerCase().includes(q)));
  if(sort>=0){
    const n=v=>typeof v==='number'?v:typeof v==='string'&&v.trim()!==''&&Number.isFinite(Number(v))?Number(v):null;
    const numeric=filtered.every(r=>n(r[sort])!==null);
    filtered.sort((a,b)=>{const v=numeric?n(a[sort])-n(b[sort]):cell(a[sort]).localeCompare(cell(b[sort]));return descending?-v:v;});
  }
  return filtered;
}
export function dataObjects(columns,rows){return rows.map(r=>Object.fromEntries(columns.map((k,i)=>[k,r[i]])));}
export const cellText=cell;
