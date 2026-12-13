export const MAX_TABS=12, MAX_CODE=100000, MAX_CELLS=60, MAX_NOTEBOOK_SOURCE=500000, MAX_FILES=20, LIMIT=5*1024*1024;
export const INITIAL='numbers = [10, 20, 30]\nprint("Sum:", sum(numbers))\nprint("Average:", sum(numbers) / len(numbers))';
const uid=()=>crypto.randomUUID();
const str=(v,n)=>typeof v==='string'?v.slice(0,n):'';
const source=v=>Array.isArray(v)?v.filter(x=>typeof x==='string').join(''):typeof v==='string'?v:'';
export const validName=n=>typeof n==='string'&&n.length>0&&n.length<=200&&!/[\/\\\x00-\x1f]/.test(n)&&!['.','..'].includes(n);
// Paths are POSIX, relative to /work; never normalize traversal or overwrite another file.
export const TEXT_EXT=/\.(?:env|json|ya?ml|csv|txt|md|ini|toml)$/i;
export const validPath=n=>typeof n==='string'&&n.length<=200&&n.split('/').every(part=>validName(part)&&part.trim()===part);
export const validDocName=(kind,n)=>validPath(n)&&(kind==='script'?/\.py$/i.test(n):kind==='notebook'?validName(n)&&/\.ipynb$/i.test(n):kind==='text'&&TEXT_EXT.test(n));
export const conflictingPath=(a,b)=>a===b||a.startsWith(b+'/')||b.startsWith(a+'/');
export function checkDocName(d,docs){
 if(!validDocName(d.kind,d.name))throw Error('Invalid file path or extension. Use a relative path (no .., absolute paths or empty segments).');
 if(docs.some(x=>x!==d&&conflictingPath(x.name,d.name)))throw Error('File path conflicts with another document.');
}
export function availableName(kind,name,docs){
 if(validDocName(kind,name)&&!docs.some(x=>conflictingPath(x.name,name)))return name;
 const base=name.split('/').at(-1).trim(),ext=kind==='script'?'.py':kind==='notebook'?'.ipynb':(base.match(TEXT_EXT)?.[0]||'.txt');
 const stem=base.toLowerCase().endsWith(ext.toLowerCase())?base.slice(0,-ext.length):base;
 for(let i=2;i<100;i++){const candidate=(stem||'file').slice(0,180)+'-'+i+ext;if(validDocName(kind,candidate)&&!docs.some(x=>conflictingPath(x.name,candidate)))return candidate;}
 throw Error('Cannot create a unique filename.');
}
export function projectSnapshot(d,docs){
 const project=docs.filter(x=>x.kind==='script'||x.kind==='text');
 for(const x of project)checkDocName(x,docs);
 const files=project.map(x=>({name:x.name,bytes:new TextEncoder().encode(x.code).buffer}));
 for(const f of d.files){
  if(files.some(x=>conflictingPath(x.name,f.name)))throw Error('Attachment conflicts with project path: '+f.name+'. Rename the project file or remove the attachment.');
 }
 return files;
}
export const newCell=(type='code',code='')=>({id:uid(),type,code,output:'',error:false,count:null,images:[]});
export function makeDoc(kind='script',name,code){
 return {id:uid(),kind,name:name|| (kind==='script'?'untitled.py':'untitled.ipynb'),code:kind!=='notebook'?(code??''):'',cells:kind==='notebook'?[newCell('code',code??'')]:[],packages:'',files:[],versions:[],output:'',status:'Ready',error:false};
}
export function snapshot(doc){return {code:doc.code,cells:doc.cells.map(({id,type,code})=>({id,type,code})),packages:doc.packages};}
export function checkpoint(doc,name='',force=false){
 const snap=snapshot(doc),last=doc.versions.at(-1);
 if(!force&&!name&&last&&JSON.stringify(last.snap)===JSON.stringify(snap))return;
 const cost=v=>v.snap.code.length+v.snap.cells.reduce((a,c)=>a+c.code.length,0)+300;
 if(name&&(doc.versions.filter(v=>v.name).length>=30||doc.versions.filter(v=>v.name).reduce((n,v)=>n+cost(v),0)+cost({snap})>2000000))throw Error('Named checkpoint storage limit reached. Delete a named checkpoint first.');
 doc.versions.push({id:uid(),at:Date.now(),name:str(name,80),snap});
 let autos=doc.versions.filter(v=>!v.name);
 while(autos.length>30||(autos.length>1&&doc.versions.reduce((n,v)=>n+cost(v),0)>2500000)){const remove=autos.shift();doc.versions=doc.versions.filter(v=>v.id!==remove.id);}
}
export function restore(doc,v){
 checkpoint(doc,'',true);
 doc.code=v.snap.code;doc.packages=v.snap.packages;
 doc.cells=v.snap.cells.map(c=>({...c,output:'',error:false,count:null,images:[]}));
 checkpoint(doc,'',true);
}
export function isPNG(bytes){if(bytes.length<24||![137,80,78,71,13,10,26,10].every((b,i)=>bytes[i]===b))return false;const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),w=view.getUint32(16),h=view.getUint32(20);return !!w&&!!h&&w*h<=16000000;}
function cleanImages(images){return (Array.isArray(images)?images:[]).slice(0,5).filter(i=>{try{return validName(i.name)&&typeof i.data==='string'&&i.data.length<=1398104&&isPNG(Uint8Array.from(atob(i.data),c=>c.charCodeAt(0)));}catch{return false;}});}
function capImages(doc){let n=0;for(const c of doc.cells)c.images=(c.images||[]).filter(i=>{if(n+i.data.length>7*1024*1024)return false;n+=i.data.length;return true;});}
const cellId=id=>typeof id==='string'&&/^[\w-]{1,64}$/.test(id)?id:uid();
export function importNotebook(raw,name){
 if(!raw||raw.nbformat!==4||!Array.isArray(raw.cells)||raw.cells.length>MAX_CELLS)throw Error('Expected a v4 .ipynb notebook with at most 60 cells.');
 const doc=makeDoc('notebook',name);doc.cells=raw.cells.map(c=>{
  if(!['code','markdown','raw'].includes(c.cell_type))throw Error('Unsupported cell type.');
  const code=source(c.source);if(code.length>MAX_CODE)throw Error('Cell exceeds 100,000 characters.');
  const cell=newCell(c.cell_type==='code'?'code':'markdown',code);
  if(cell.type==='code'){
   cell.output=(Array.isArray(c.outputs)?c.outputs:[]).map(o=>o.output_type==='error'?source(o.traceback).replace(/\x1b\[[0-9;]*m/g,''):source(o.text??o.data?.['text/plain'])).join('\n').slice(0,64000);
   cell.images=cleanImages((Array.isArray(c.outputs)?c.outputs:[]).filter(o=>o?.data?.['image/png']).map((o,i)=>({name:'plot-'+(i+1)+'.png',data:source(o.data['image/png'])})));
   cell.error=(c.outputs||[]).some(o=>o.output_type==='error');
   cell.count=Number.isSafeInteger(c.execution_count)?c.execution_count:null;
  }
  return cell;
 });if(!doc.cells.length)doc.cells.push(newCell());if(doc.cells.reduce((n,c)=>n+c.code.length,0)>MAX_NOTEBOOK_SOURCE)throw Error('Notebook exceeds 500,000 source characters.');capImages(doc);return doc;
}
export function exportNotebook(doc){
 return {nbformat:4,nbformat_minor:5,metadata:{kernelspec:{display_name:'Python 3',language:'python',name:'python3'},language_info:{name:'python'}},cells:doc.cells.map(c=>({
  cell_type:c.type,id:c.id.replaceAll('-','').slice(0,32),metadata:{},source:c.code,
  ...(c.type==='code'?{execution_count:c.count,outputs:[...(c.output?[c.error?{output_type:'error',ename:'PythonError',evalue:'',traceback:[c.output]}:{output_type:'stream',name:'stdout',text:c.output}]:[]),...(c.images||[]).map(i=>({output_type:'display_data',metadata:{},data:{'image/png':i.data}}))]}: {})
 }))};
}
// Jupytext-style percent source: literal marker-like comments have a reversible escape.
export const MAX_SOURCE_TEXT=MAX_NOTEBOOK_SOURCE*3+MAX_CELLS*32+64;
const marker=/^# %%(?:[ \t]+(.*))?$/;
const escaped=/^# %(\\+)%(?=$|[ \t])/;
const escapeLine=line=>/^# %(\\*)%(?=$|[ \t])/.test(line)?line.replace(/^# %/,'# %\\'):line;
const unescapeLine=line=>escaped.test(line)?line.replace(/^# %\\/,'# %'):line;
const normalizeText=text=>text.replace(/\r\n?/g,'\n');
export function exportPercent(cells){
 return cells.map(c=>{
  const code=normalizeText(c.code);
  const body=c.type==='markdown'?code.split('\n').map(line=>escapeLine('# '+line)).join('\n'):code.split('\n').map(escapeLine).join('\n');
  return '# %%'+(c.type==='markdown'?' [markdown]':'')+'\n'+body;
 }).join('\n');
}
export function parsePercent(text){
 if(typeof text!=='string'||text.length>MAX_SOURCE_TEXT)throw Error('Notebook source text exceeds the size limit.');
 let input=normalizeText(text);
 if(input.charCodeAt(0)===0xfeff)input=input.slice(1);
 const fence=/^\s*```(?:python|py|text)?[ \t]*\n([\s\S]*?)\n```[ \t]*\s*$/i.exec(input);
 if(fence)input=fence[1];
 const cells=[];let lines=[],type='code',started=false,total=0;
 function flush(){
  const code=lines.join('\n');
  if(code.length>MAX_CODE)throw Error('Cell '+(cells.length+1)+' exceeds 100,000 characters.');
  total+=code.length;if(total>MAX_NOTEBOOK_SOURCE)throw Error('Notebook exceeds 500,000 source characters.');
  if(cells.length>=MAX_CELLS)throw Error('Notebook exceeds 60 cells.');
  cells.push({type,code});lines=[];
 }
 for(const [i,line] of input.split('\n').entries()){
  const m=marker.exec(line);
  if(m){
   if(started||lines.some(l=>l.trim()))flush();else lines=[];
   const tail=(m[1]||'').trim();
   const bracket=/^\[([^\]]+)\]/.exec(tail);
   if(bracket&&!['markdown','code'].includes(bracket[1]))throw Error('Line '+(i+1)+': unsupported cell type '+bracket[1]+'. Use code or markdown.');
   type=bracket?.[1]==='markdown'?'markdown':'code';started=true;continue;
  }
  const literal=unescapeLine(line);
  if(type==='markdown'){
   if(!literal.trim())lines.push(literal);
   else if(literal.startsWith('#'))lines.push(literal.replace(/^# ?/,''));
   else throw Error('Line '+(i+1)+': Markdown cell lines must start with #.');
  }else lines.push(literal);
 }
 flush();return cells;
}
// Keep IDs and historical outputs for identical cells, even after reordering.
export function applyPercent(doc,text){
 const next=parsePercent(text);
 const same=next.length===doc.cells.length&&next.every((c,i)=>c.type===doc.cells[i].type&&c.code===doc.cells[i].code);
 if(same)return false;
 const pools=new Map();
 for(const c of doc.cells){const key=c.type+'\u0000'+c.code;if(!pools.has(key))pools.set(key,[]);pools.get(key).push(c);}
 checkpoint(doc,'',true);
 doc.cells=next.map(c=>pools.get(c.type+'\u0000'+c.code)?.shift()||newCell(c.type,c.code));
 return true;
}
export const PERCENT_PROMPT='Generate a Python notebook as a single fenced python block, using # %% on its own line for each code cell and # %% [markdown] for each Markdown cell. Prefix EVERY Markdown line with # and a space (including blank lines as # ). Do not output .ipynb JSON, cell IDs, outputs, metadata, raw cells, or prose outside the block. Include no more than 60 cells, 100,000 characters per cell, and 500,000 total source characters. Avoid literal cell-marker comments within code. Use runnable Python with independent code cells and concise Markdown explanations.';
function cleanSnap(s){
 if(!s||!Array.isArray(s.cells)||s.cells.length>MAX_CELLS||s.cells.reduce((a,c)=>a+str(c?.code,MAX_CODE).length,0)>MAX_NOTEBOOK_SOURCE)throw Error('Invalid version snapshot.');
 return {code:str(s.code,MAX_CODE),packages:str(s.packages,300),cells:s.cells.map(c=>({id:cellId(c.id),type:c.type==='markdown'?'markdown':'code',code:str(c.code,MAX_CODE)}))};
}
export function validateWorkspace(raw){
 if(!raw||!Array.isArray(raw.docs)||!raw.docs.length||raw.docs.length>MAX_TABS)throw Error('Expected 1–12 documents.');
 const docs=raw.docs.map(d=>{
  if(!['script','notebook','text'].includes(d.kind)||!(raw.projectVersion===1?validDocName(d.kind,d.name):validName(d.name)))throw Error('Invalid document.');
  const n=makeDoc(d.kind,d.name,str(d.code,MAX_CODE));n.id=typeof d.id==='string'&&/^[\w-]{1,80}$/.test(d.id)?d.id:n.id;
  n.packages=str(d.packages,300);n.output=str(d.output,64000);n.status='Ready · restored';n.error=!!d.error;
  if(d.kind==='notebook'){
   if(!Array.isArray(d.cells)||d.cells.length>MAX_CELLS)throw Error('Invalid notebook cells.');
   if(typeof d.sourceDraft==='string'&&d.sourceDraft.length<=MAX_SOURCE_TEXT)n.sourceDraft=d.sourceDraft;
   n.cells=d.cells.map(c=>({...newCell(c.type==='markdown'?'markdown':'code',str(c.code,MAX_CODE)),id:cellId(c.id),sourceHidden:c.sourceHidden===true,outputHidden:c.outputHidden===true,images:cleanImages(c.images),output:str(c.output,64000),error:!!c.error,count:Number.isSafeInteger(c.count)?c.count:null}));
   if(!n.cells.length)n.cells.push(newCell());if(n.cells.reduce((a,c)=>a+c.code.length,0)>MAX_NOTEBOOK_SOURCE)throw Error('Notebook source limit exceeded.');if(new Set(n.cells.map(c=>c.id)).size!==n.cells.length)throw Error('Duplicate cell IDs.');capImages(n);
  }
  n.versions=(Array.isArray(d.versions)?d.versions.slice(-60):[]).map(v=>({id:uid(),at:Number.isFinite(v.at)?v.at:Date.now(),name:str(v.name,80),snap:cleanSnap(v.snap)}));
  n.files=(Array.isArray(d.files)?d.files:[]).filter(f=>f instanceof File&&validName(f.name));
  if(n.files.length>MAX_FILES||n.files.reduce((a,f)=>a+f.size,0)>LIMIT)throw Error('File limit exceeded.');
  return n;
 });
 if(new Set(docs.map(d=>d.id)).size!==docs.length)throw Error('Duplicate document IDs.');
 if(raw.projectVersion!==1){
  const prior=[];for(const d of docs){const before=d.name;d.name=availableName(d.kind,d.name,prior);if(d.name!==before)d.status='Restored · renamed legacy file '+before+' to '+d.name;prior.push(d);}
 }else for(const d of docs)checkDocName(d,docs);
 return {projectVersion:1,docs,active:docs.some(d=>d.id===raw.active)?raw.active:docs[0].id};
}
let database;
function db(){
 return database??=new Promise((resolve,reject)=>{
  const req=indexedDB.open('littletools-python-workspace',1);
  req.onupgradeneeded=()=>req.result.createObjectStore('workspace');
  req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);req.onblocked=()=>reject(Error('Storage blocked'));
 });
}
export async function loadWorkspace(){
 const conn=await db();return new Promise((resolve,reject)=>{const r=conn.transaction('workspace').objectStore('workspace').get('current');r.onsuccess=()=>resolve(r.result?validateWorkspace(r.result):null);r.onerror=()=>reject(r.error);});
}
export async function saveWorkspace(value){
 const conn=await db();return new Promise((resolve,reject)=>{const tx=conn.transaction('workspace','readwrite');tx.objectStore('workspace').put(value,'current');tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);});
}
export function bytesToBase64(bytes){let s='';for(let i=0;i<bytes.length;i+=8192)s+=String.fromCharCode(...bytes.subarray(i,i+8192));return btoa(s);}
export async function exportWorkspace(ws){
 return {version:2,active:ws.active,docs:await Promise.all(ws.docs.map(async d=>({...d,files:await Promise.all(d.files.map(async f=>({name:f.name,type:f.type,base64:bytesToBase64(new Uint8Array(await f.arrayBuffer()))})))})))};
}
export function importWorkspace(raw){
 if(![1,2].includes(raw?.version)||!Array.isArray(raw.docs)||raw.docs.length>MAX_TABS)throw Error('Invalid workspace backup.');
 return validateWorkspace({...raw,projectVersion:raw.version===2?1:0,docs:raw.docs.map(d=>{
  if(!Array.isArray(d.files)||d.files.length>MAX_FILES)throw Error('Invalid file list.');
  let size=0;const files=d.files.map(f=>{
   if(!validName(f.name)||typeof f.base64!=='string'||f.base64.length>LIMIT*1.34+4)throw Error('Invalid backup file.');
   const bytes=Uint8Array.from(atob(f.base64),c=>c.charCodeAt(0));size+=bytes.length;if(size>LIMIT)throw Error('File limit exceeded.');
   return new File([bytes],f.name,{type:str(f.type,100)});
  });return {...d,files};
 })});
}
