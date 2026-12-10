const MiB=1048576;
export const MAX_RECORDS=250000, MAX_PARTS=1000, FALLBACK_LIMIT=128*MiB, DATA_LIMIT=32*MiB, MAX_BYTES=16*1024*MiB;
export function safeName(name){
  const n=String(name).trim();if(!n||n.length>240||n==='.'||n==='..'||/[\x00-\x1f<>:"/\\|?*]/.test(n)||/[. ]$/.test(n)||/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(n))throw Error('Use a portable filename without paths or reserved characters.');return n;
}
export function splitPlan(name,size,method,value){
  safeName(name);if(name.length>220)throw Error('Filename too long for numbered parts.');if(!Number.isSafeInteger(size)||size<0||size>MAX_BYTES)throw Error('Select a file up to 16 GiB.');
  if(!Number.isSafeInteger(value)||value<1)throw Error('Enter a positive whole number.');
  if(method==='count'&&(value>MAX_PARTS||value>Math.max(1,size)))throw Error('Choose 1–1,000 parts, no more than file bytes.');
  if(method!=='count'&&method!=='size')throw Error('Unknown split method.');
  const count=method==='count'?value:Math.max(1,Math.ceil(size/value));
  if(count>MAX_PARTS)throw Error('Maximum 1,000 parts. Increase part size.');
  let offset=0;return Array.from({length:count},(_,i)=>{const bytes=method==='count'?Math.floor(size/count)+(i<size%count?1:0):Math.min(value,size-offset);const part={name:name+'.part'+String(i+1).padStart(4,'0')+'-of-'+String(count).padStart(4,'0'),start:offset,end:offset+bytes,bytes};offset+=bytes;return part;});
}
export function joinPlan(files){
  if(!files.length||files.length>MAX_PARTS)throw Error('Select 1–1,000 numbered parts.');
  const parsed=files.map(f=>{const m=/^(.+)\.part(\d{4})-of-(\d{4})$/.exec(f.name);if(!m)throw Error('Unrecognized part name: '+f.name);return {file:f,name:m[1],index:+m[2],total:+m[3]};});
  const {name,total}=parsed[0];safeName(name);
  if(total<1||total>MAX_PARTS||parsed.length!==total||parsed.some(x=>x.name!==name||x.total!==total))throw Error('Missing parts or mixed file sets.');
  parsed.sort((a,b)=>a.index-b.index);if(parsed.some((x,i)=>x.index!==i+1))throw Error('Duplicate or missing part number.');
  const bytes=parsed.reduce((n,x)=>n+x.file.size,0);if(bytes>MAX_BYTES)throw Error('Maximum joined size is 16 GiB.');return {name,bytes,files:parsed.map(x=>x.file)};
}
export function renamePlan(files,{prefix='',suffix='',find='',replace='',number=false,start=1}={}){
  if(files.length>500)throw Error('Maximum 500 files.');if(!Number.isSafeInteger(start)||start<0||start>999999)throw Error('Invalid numbering start.');
  const width=String(start+Math.max(0,files.length-1)).length,seen=new Set();
  return files.map((f,i)=>{const dot=f.name.lastIndexOf('.'),base=dot>0?f.name.slice(0,dot):f.name,ext=dot>0?f.name.slice(dot):'';
    const name=safeName(prefix+(find?base.split(find).join(replace):base)+suffix+(number?'-'+String(start+i).padStart(width,'0'):'')+ext);
    const key=name.normalize('NFC').toLowerCase();if(seen.has(key))throw Error('Duplicate output name: '+name);seen.add(key);return {file:f,name};});
}
// SHA-256 over fixed-size chunk digests. Not the conventional whole-file SHA-256.
export async function fingerprint(file,{signal,subtle=globalThis.crypto.subtle,progress=()=>{}}={}){
  const block=4*MiB,hashes=[];for(let start=0;start<file.size;start+=block){signal?.throwIfAborted();const b=await file.slice(start,start+block).arrayBuffer();hashes.push(new Uint8Array(await subtle.digest('SHA-256',b)));progress(Math.min(start+block,file.size));}
  signal?.throwIfAborted();const combined=new Uint8Array(hashes.length*32);hashes.forEach((x,i)=>combined.set(x,i*32));return [...new Uint8Array(await subtle.digest('SHA-256',combined))].map(x=>x.toString(16).padStart(2,'0')).join('');
}
export async function duplicateGroups(files,options={}){
  if(files.length>500||files.reduce((n,f)=>n+f.size,0)>MAX_BYTES)throw Error('Maximum 500 files / 16 GiB combined.');
  const sizes=new Map(),groups=new Map();for(const f of files){if(!sizes.has(f.size))sizes.set(f.size,[]);sizes.get(f.size).push(f);}
  const candidates=[...sizes.values()].filter(g=>g.length>1).flat(),total=candidates.reduce((n,f)=>n+f.size,0);let done=0;
  for(const f of candidates){options.signal?.throwIfAborted();const hash=await fingerprint(f,{...options,progress:n=>options.progress?.(done+n,total)});done+=f.size;const key=f.size+':'+hash;if(!groups.has(key))groups.set(key,[]);groups.get(key).push(f);}
  return [...groups.values()].filter(g=>g.length>1);
}
// Strict CSV record scanner: preserves quoted newlines, CRLF and escaped quotes.
export function csvRecords(text){
  const records=[];let start=0,state='start',fields=1;
  for(let i=0;i<text.length;i++){const c=text[i];
    if(state==='quoted'){if(c==='"'){if(text[i+1]==='"')i++;else state='closed';}continue;}
    if(c==='\r'||c==='\n'){const end=i;if(c==='\r'&&text[i+1]==='\n')i++;if(records.length>=MAX_RECORDS+1)throw Error('Maximum 250,000 data records.');records.push({raw:text.slice(start,end),fields});start=i+1;state='start';fields=1;continue;}
    if(c===','){fields++;state='start';continue;}
    if(state==='closed')throw Error('Unexpected character after closing CSV quote.');
    if(c==='"'){if(state!=='start')throw Error('Unexpected CSV quote.');state='quoted';}else state='unquoted';
  }
  if(state==='quoted')throw Error('Unclosed CSV quote.');
  if(start<text.length){if(records.length>=MAX_RECORDS+1)throw Error('Maximum 250,000 data records.');records.push({raw:text.slice(start),fields});}return records;
}
export function dataRecords(text,format){
  if(format==='csv'){const records=csvRecords(text);if(!records.length||!records[0].raw)throw Error('CSV header required.');const h=records.shift();if(records.some(r=>r.fields!==h.fields))throw Error('CSV row has a different number of fields than the header.');return {header:h.raw,rows:records.map(r=>r.raw)};}
  if(format!=='jsonl')throw Error('Unknown record format.');
  const rows=[];for(const m of text.matchAll(/[^\r\n]+/g)){const r=m[0];if(!r.trim())continue;if(rows.length>=MAX_RECORDS)throw Error('Maximum 250,000 data records.');try{JSON.parse(r);}catch{throw Error('Invalid JSONL record.');}rows.push(r);}return {header:null,rows};
}
export function dataParts(text,format,rowsPerPart){
  if(!Number.isSafeInteger(rowsPerPart)||rowsPerPart<1)throw Error('Rows per part must be a positive integer.');
  const {header,rows}=dataRecords(text,format),n=Math.max(1,Math.ceil(rows.length/rowsPerPart));if(n>MAX_PARTS)throw Error('Maximum 1,000 output parts.');if(header!==null&&new TextEncoder().encode(header).length*(n-1)>DATA_LIMIT)throw Error('Repeated headers would add over 32 MiB; increase records per part.');
  return Array.from({length:n},(_,i)=>{const r=rows.slice(i*rowsPerPart,(i+1)*rowsPerPart);return {rows:r.length,text:[...(header===null?[]:[header]),...r].join('\n')+((r.length||header!==null)?'\n':'')};});
}
export function mergeData(texts,format){
  if(!texts.length)throw Error('Select input files.');let count=0;const parsed=texts.map(s=>{const p=dataRecords(s,format);count+=p.rows.length;if(count>MAX_RECORDS)throw Error('Maximum 250,000 data records.');return p;}),header=parsed[0].header;
  if(parsed.some(p=>p.header!==header))throw Error('CSV headers must match exactly, including order.');
  const rows=parsed.flatMap(p=>p.rows);return {rows:rows.length,text:[...(header===null?[]:[header]),...rows].join('\n')+((rows.length||header!==null)?'\n':'')};
}
