import {$,el,status,saveBlob,download} from '../ui.js?v=2';
import {splitPlan,joinPlan,renamePlan,duplicateGroups,dataParts,mergeData,safeName,MAX_BYTES,FALLBACK_LIMIT,DATA_LIMIT} from './files-core.js?v=2';
import {extraFiles} from './files-extra.js?v=2';
import {zipPlan,writeZip,ZIP_LIMIT} from './files-zip.js?v=2';
import {pdfSecurity} from './pdf-security.js?v=2';
import {QPDF_MODES} from './pdf-security-core.js?v=1';
const M=1048576,K=1024;
const single=['split','data-split','pdf-pages','zip-extract','encrypt','decrypt','pdf-rotate','pdf-delete',...QPDF_MODES];
const extended=['pdf-merge','pdf-pages','zip-create','zip-extract','inspect','encrypt','decrypt','pdf-rotate','pdf-delete',...QPDF_MODES];
const human=n=>n>=1024*M?(n/(1024*M)).toFixed(2)+' GiB':n>=M?(n/M).toFixed(2)+' MiB':n>=K?(n/K).toFixed(2)+' KiB':n+' B';
import {initDisk,diskAvailable,downloadLimit,checkSpace,prepareDisk,hasTemporary,clearTemporary} from './files-disk.js?v=1';
let diskReady=false;
const directorySupported=()=>typeof window.showDirectoryPicker==='function';
let files=[],job=null,generation=0,outputs=[],dummy=null;
function temporaryStatus(){ $('fi-temp').hidden=!hasTemporary(); }
function diskLabel(){ $('fi-capability').textContent=diskReady?(diskAvailable()?'Large local downloads: up to 2 GiB input, subject to available disk space. Temporary archive stays on this device until cleared.':'Large downloads unavailable here. Input/download limit 128 MiB (including archive overhead).'):'Checking local download support…'; }
const value=id=>$(id).value;
const message=(s,error=false)=>status('fi-status',s,error);
const mode=()=>value('fi-mode');
function button(text,fn){const b=el('button',text,'secondary small');b.type='button';b.onclick=fn;return b;}
function setBusy(on){$('fi-run').disabled=on||!diskReady;$('fi-cancel').hidden=!on;$('fi-mode').disabled=on;$('fi-file').disabled=on;$('fi-clear').disabled=on;for(const x of $('fi-settings').querySelectorAll('input,select,button'))x.disabled=on;for(const x of $('fi-actions').querySelectorAll('button'))x.disabled=on;for(const x of $('fi-results').querySelectorAll('button'))x.disabled=on;}
function clearResults(){outputs=[];dummy=null;$('fi-results').replaceChildren();$('fi-actions').replaceChildren();$('fi-progress').hidden=true;}
function setFiles(list){const next=[...list],limit=mode()==='join'?1000:single.includes(mode())?1:mode()==='pdf-merge'?50:extended.includes(mode())?200:500;generation++;clearResults();if(next.length>limit){files=[];$('fi-file').value='';renderSelection();message('Select at most '+limit+' file(s) for this task.',true);preview();return;}files=next;renderSelection();message('');preview();}
function renderSelection(){
  $('fi-selected').replaceChildren();
  if(!files.length){$('fi-selected').append(el('p','No files selected.','muted'));return;}
  $('fi-selected').append(el('p',files.length+' file(s) · '+human(files.reduce((s,f)=>s+f.size,0)),'muted'));
  if(['data-merge','pdf-merge'].includes(mode())){
    const list=el('ol',undefined,'fi-order');
    files.forEach((f,i)=>{const row=el('li');row.append(el('span',f.name),button('↑',()=>move(i,-1)),button('↓',()=>move(i,1)));row.children[1].disabled=i===0;row.children[2].disabled=i===files.length-1;list.append(row);});$('fi-selected').append(list);
  }else for(const f of files.slice(0,5))$('fi-selected').append(el('div',f.name+' · '+human(f.size),'fi-file-name'));
}
function move(i,step){if(job)return;const j=i+step;if(j<0||j>=files.length)return;[files[i],files[j]]=[files[j],files[i]];generation++;clearResults();renderSelection();preview();}
function fieldVisibility(){
  const m=mode();for(const f of $('fi-settings').querySelectorAll('[data-fi-mode]')){f.hidden=!f.dataset.fiMode.split(' ').includes(m);}
  $('fi-file-box').hidden=m==='dummy';$('fi-file').multiple=!single.includes(m);
  $('fi-file').accept=m.startsWith('data-')?'.csv,.jsonl,.ndjson,.txt':m.startsWith('pdf-')?'.pdf,application/pdf':m==='zip-extract'?'.zip,application/zip':m==='decrypt'?'.ltenc':'';
  $('fi-size-label').textContent=value('fi-method')==='count'?'Number of parts':'Part size';
  $('fi-unit').hidden=value('fi-method')==='count';
  $('fi-run').textContent=({split:'Prepare parts',join:'Join parts',rename:'Preview names',duplicates:'Find duplicates','data-split':'Split records','data-merge':'Merge records',dummy:'Prepare file','pdf-merge':'Merge PDFs','pdf-pages':'Extract / reorder pages','pdf-rotate':'Rotate PDF pages','pdf-delete':'Delete PDF pages','pdf-protect':'Protect PDF','pdf-unlock':'Unlock PDF','pdf-password':'Change PDF password','pdf-compress':'Optimize PDF','zip-create':'Create ZIP','zip-extract':'Extract ZIP',inspect:'Inspect files',encrypt:'Encrypt file',decrypt:'Decrypt file'})[m];
}
function renameOptions(){return {prefix:value('fi-prefix'),suffix:value('fi-suffix'),find:value('fi-find'),replace:value('fi-replace'),number:$('fi-number').checked,start:$('fi-start').valueAsNumber};}
function assertDownloadCapacity(bytes){if(bytes>downloadLimit())throw Error('This browser can download at most '+human(downloadLimit())+'. Choose a smaller input.');}
function getPlan(){if(files.length!==1)throw Error('Choose one file.');const method=value('fi-method'),n=$('fi-size').valueAsNumber;const parts=splitPlan(files[0].name,files[0].size,method,method==='count'?n:n*Number(value('fi-unit')));assertDownloadCapacity(files[0].size);const plan=zipPlan(parts.map(p=>({name:p.name,blob:{size:p.bytes}})),{originalName:files[0].name,originalBytes:files[0].size});if(!diskAvailable()&&plan.estimated>FALLBACK_LIMIT)throw Error('The complete ZIP exceeds this browser’s 128 MiB download limit. Choose a smaller input.');return parts;}
function summary(text){$('fi-summary').textContent=text;}
function preview(){
  if(job)return;fieldVisibility();summary('');
  try{
    if(mode()==='split'&&files.length){const p=getPlan();summary(p.length+' part(s) · '+human(p[0].bytes)+' first · '+human(p.at(-1).bytes)+' final');}
    if(mode()==='join'&&files.length){const p=joinPlan(files);assertDownloadCapacity(p.bytes);summary(p.name+' · '+human(p.bytes)+' · '+p.files.length+' ordered parts');}
    if(mode()==='rename'&&files.length){const p=renamePlan(files,renameOptions());assertDownloadCapacity(files.reduce((n,f)=>n+f.size,0));summary(p.length+' output names · original files unchanged');}
    if(mode()==='dummy'){const n=dummySize();summary(human(n)+' · '+(diskAvailable()?'disk-backed download available':'browser download up to 128 MiB'));}
  }catch(e){summary(e.message);$('fi-run').disabled=true;return;}
  $('fi-run').disabled=!diskReady;
}
function dummySize(){const n=$('fi-dummy-size').valueAsNumber*Number(value('fi-dummy-unit'));if(!Number.isSafeInteger(n)||n<1||n>MAX_BYTES)throw Error('Choose 1 byte to 2 GiB.');assertDownloadCapacity(n);return n;}
function progress(done,total){$('fi-progress').hidden=false;$('fi-progress').max=Math.max(total,1);$('fi-progress').value=done;}
async function writeBlob(blob,handle,signal){const writer=await handle.createWritable();try{for(let pos=0;pos<blob.size;pos+=4*M){signal.throwIfAborted();await writer.write(blob.slice(pos,pos+4*M));}signal.throwIfAborted();await writer.close();}catch(e){await writer.abort().catch(()=>{});throw e;}}
async function saveOutput(item){
  if(job)return;
  // A sliced or joined File/Blob already refers to existing bytes. Large output uses the
  // same real disk-backed download path as ZIP and dummy files, not a browser-specific picker.
  if(item.blob.size<=FALLBACK_LIMIT){saveBlob(item.name,item.blob);return;}
  const controller=new AbortController();job=controller;setBusy(true);
  try{const file=await prepareDisk(item.blob.size,async writer=>{
    for(let pos=0;pos<item.blob.size;pos+=4*M){controller.signal.throwIfAborted();const part=item.blob.slice(pos,pos+4*M);await writer.write(part);progress(pos+part.size,item.blob.size);}
  },{signal:controller.signal});saveBlob(item.name,file);temporaryStatus();message('Download started. Clear temporary storage only after the browser finishes.');}
  catch(e){message(e.name==='AbortError'?'Cancelled.':e.message,true);}finally{job=null;setBusy(false);preview();}
}
function renderOutputs(items,description){
  outputs=items;const root=$('fi-results');root.replaceChildren();$('fi-actions').replaceChildren();root.append(el('p',description,'muted'));
  const list=el('div',undefined,'fi-output-list');
  for(const item of items){const r=el('div',undefined,'fi-output'),text=el('div');text.append(el('strong',item.name),el('div',(item.source?item.source+' → ':'')+human(item.blob.size)+(item.rows!==undefined?' · '+item.rows+' records':''),'muted'));r.append(text,button('Download',()=>saveOutput(item)));list.append(r);}root.append(list);
  if(items.length>1||['split','rename','data-split'].includes(mode()))$('fi-actions').append(button('Download all as ZIP',saveZip));
  if(items.length>1&&directorySupported())$('fi-actions').append(button('Save all to folder…',saveAll));
  if(items.length>1&&!directorySupported())root.append(el('p','Download a ZIP or individual files. Folder saving is unavailable in this browser.','muted'));
}
async function saveZip(){
  if(job||!outputs.length)return;
  const m=mode(),source=files[0];
  const manifest={version:1,operation:m,originalFiles:files.map(f=>({name:f.name,bytes:f.size})),...(m==='split'&&source?{originalName:source.name,originalBytes:source.size}:{}),note:'ZIP stores entries without compression. Archive CRC-32 detects accidental corruption, not tampering. Extract the ZIP, then select only numbered parts to join.'};
  let plan;try{plan=zipPlan(outputs,manifest);}catch(e){message(e.message,true);return;}
  const name=m==='split'&&source?source.name+'.parts.zip':m==='rename'?'renamed-files.zip':m==='data-split'?'data-parts.zip':'littletools-files.zip';
  const large=plan.estimated>ZIP_LIMIT;
  if(large&&!diskAvailable()){message('This browser cannot prepare the complete ZIP. Choose a smaller input.',true);return;}
  const controller=new AbortController();job=controller;setBusy(true);
  try{
    message('Building ZIP locally…');progress(0,plan.total);
    const {default:zip}=await import('/vendor/zip-native.mjs');controller.signal.throwIfAborted();
    let blob;
    if(large){
      blob=await prepareDisk(plan.estimated,sink=>writeZip(plan,zip,sink,{signal:controller.signal,progress}),{signal:controller.signal});
    }else{
      blob=await writeZip(plan,zip,new zip.BlobWriter('application/zip'),{signal:controller.signal,progress});
      if(blob.size>ZIP_LIMIT)throw Error('ZIP exceeds the browser download limit.');
    }
    controller.signal.throwIfAborted();saveBlob(name,blob);temporaryStatus();
    message('Download started: '+name+' · '+human(blob.size)+(large?'. Clear temporary storage only after it finishes.':'.'));
  }catch(e){message(e.name==='AbortError'?'ZIP cancelled.':e.message,true);}
  finally{job=null;setBusy(false);preview();}
}
async function saveAll(){
  if(job||!outputs.length)return;let dir;try{dir=await window.showDirectoryPicker({mode:'readwrite'});}catch(e){if(e.name!=='AbortError')message(e.message,true);return;}
  const controller=new AbortController();job=controller;setBusy(true);
  try{
    // Refuse existing names before creating any files, so an ordinary save never overwrites.
    const existing=new Set();for await(const entry of dir.values())existing.add(entry.name.normalize('NFC').toLowerCase());const conflict=outputs.find(x=>existing.has(x.name.normalize('NFC').toLowerCase()));if(conflict)throw Error('Folder already contains '+conflict.name+'. Choose an empty folder.');
    let done=0;for(const item of outputs){controller.signal.throwIfAborted();const handle=await dir.getFileHandle(item.name,{create:true});await writeBlob(item.blob,handle,controller.signal);progress(++done,outputs.length);}
    message('Saved '+done+' files.');
  }catch(e){message(e.name==='AbortError'?'Cancelled. Completed files may remain in the folder.':e.message,true);}finally{job=null;setBusy(false);}
}
async function decodeFiles(){
  if(!files.length||files.length>500||files.reduce((n,f)=>n+f.size,0)>DATA_LIMIT)throw Error('Choose up to 500 files, 32 MiB combined.');
  const texts=[];for(const f of files){job.signal.throwIfAborted();texts.push(new TextDecoder('utf-8',{fatal:true}).decode(await f.arrayBuffer()));}return texts;
}
async function saveDummy(){
  if(job||!dummy)return;const {name,bytes,random}=dummy;
  const controller=new AbortController();job=controller;setBusy(true);
  try{
    async function generate(write){
      for(let offset=0;offset<bytes;offset+=M){
        controller.signal.throwIfAborted();const block=new Uint8Array(Math.min(M,bytes-offset));if(random)for(let j=0;j<block.length;j+=65536)crypto.getRandomValues(block.subarray(j,j+65536));
        await write(block);progress(offset+block.length,bytes);
      }
    }
    let blob;
    if(bytes>FALLBACK_LIMIT)blob=await prepareDisk(bytes,writer=>generate(block=>writer.write(block)),{signal:controller.signal});
    else{const chunks=[];await generate(async block=>{chunks.push(block);await new Promise(r=>setTimeout(r,0));});blob=new Blob(chunks);}
    controller.signal.throwIfAborted();saveBlob(name,blob);temporaryStatus();message('Download started: '+human(bytes)+'.');
  }catch(e){message(e.name==='AbortError'?'Cancelled.':e.message,true);}finally{job=null;setBusy(false);preview();}
}
async function run(){
  if(job||!diskReady)return;clearResults();const controller=new AbortController();job=controller;setBusy(true);message('Working…');
  try{
    const m=mode();if(m==='split'){const plan=getPlan(),f=files[0];await checkSpace(f.size+8*M);renderOutputs(plan.map(p=>({name:p.name,blob:f.slice(p.start,p.end)})),plan.length+' numbered parts. Keep every part to rejoin.');}
    else if(m==='join'){const p=joinPlan(files);assertDownloadCapacity(p.bytes);await checkSpace(p.bytes);renderOutputs([{name:p.name,blob:new Blob(p.files)}],'All numbered parts present. Size/order verified; not a cryptographic integrity check.');}
    else if(m==='rename'){if(!files.length)throw Error('Select files.');assertDownloadCapacity(files.reduce((n,f)=>n+f.size,0));const plan=renamePlan(files,renameOptions());const archive=zipPlan(plan.map(p=>({name:p.name,blob:p.file})),{operation:'rename'});if(!diskAvailable()&&archive.estimated>FALLBACK_LIMIT)throw Error('Renamed ZIP exceeds this browser’s download limit.');await checkSpace(archive.estimated);renderOutputs(plan.map(p=>({name:p.name,blob:p.file,source:p.file.name})),'Renamed copies only — original files are untouched.');}
    else if(m==='duplicates'){if(!files.length)throw Error('Select files.');const groups=await duplicateGroups(files,{signal:controller.signal,progress});const root=$('fi-results');root.append(el('p',groups.length+' duplicate group(s). No files deleted.','muted'));for(const g of groups){const box=el('div',undefined,'al-group');box.append(el('strong',g.length+' matching files · '+human(g[0].size)+' each'));for(const f of g)box.append(el('div',f.name,'fi-file-name'));root.append(box);}if(groups.length)$('fi-actions').append(button('Download report',()=>download('duplicates.json',JSON.stringify(groups.map(g=>g.map(f=>({name:f.name,size:f.size}))),null,2),'application/json')));}
    else if(m==='data-split'||m==='data-merge'){
      const format=value('fi-data-format'),ext=format==='csv'?'.csv':'.jsonl',texts=await decodeFiles();controller.signal.throwIfAborted();
      if(m==='data-split'){if(files.length!==1)throw Error('Choose one file.');const parts=dataParts(texts[0],format,$('fi-rows').valueAsNumber),base=files[0].name.replace(/\.[^.]+$/,'');renderOutputs(parts.map((p,i)=>({name:safeName(base+'-'+String(i+1).padStart(4,'0')+ext),blob:new Blob([p.text]),rows:p.rows})),parts.length+' independently usable files.');}
      else{const p=mergeData(texts,format);renderOutputs([{name:'merged'+ext,blob:new Blob([p.text]),rows:p.rows}],'Merged in displayed order.');}
    }else if(extended.includes(m)){
      const settings={pages:value('fi-pdf-pages'),separate:$('fi-pdf-separate').checked,password:value('fi-password'),editPages:value('fi-pdf-edit-pages'),rotation:Number(value('fi-pdf-rotation')),oldPassword:value('fi-pdf-old-password'),newPassword:value('fi-pdf-new-password'),confirmPassword:value('fi-pdf-confirm')};clearPasswords();
      const result=await (QPDF_MODES.includes(m)?pdfSecurity:extraFiles)(m,files,settings,{signal:controller.signal,progress});controller.signal.throwIfAborted();
      if(result.items)renderOutputs(result.items,result.description);
      else{const root=$('fi-results');root.append(el('p',result.description,'muted'));for(const r of result.rows){const d=el('details',undefined,'ex-group');d.open=result.rows.length===1;d.append(el('summary',r.name));const grid=el('div',undefined,'ex-rows');for(const [k,v] of [['Signature',r.signature],['Browser MIME',r.browserMime],['Size',human(r.size)],['Last modified',r.lastModified??'Unknown'],['First 64 bytes',r.firstBytes]]){grid.append(el('div',k,'ex-label'),el('div',String(v),'ex-value fi-file-name'));}d.append(grid);root.append(d);}$('fi-actions').append(button('Download report',()=>download('file-inspection.json',JSON.stringify(result.rows,null,2),'application/json')));}
    }else if(m==='dummy'){
      dummy={name:safeName(value('fi-dummy-name')),bytes:dummySize(),random:value('fi-dummy-pattern')==='random'};await checkSpace(dummy.bytes);$('fi-results').append(el('p',dummy.name+' · '+human(dummy.bytes),'muted'));$('fi-actions').append(button('Save dummy file…',saveDummy));
    }
    message('Ready.');
  }catch(e){message(e.name==='AbortError'?'Cancelled.':e.message,true);}finally{job=null;setBusy(false);preview();}
}
function clearPasswords(){for(const id of ['fi-password','fi-pdf-old-password','fi-pdf-new-password','fi-pdf-confirm'])$(id).value='';}
export function init(){
  $('fi-mode').onchange=()=>{clearPasswords();setFiles([]);$('fi-file').value='';fieldVisibility();preview();};
  $('fi-file').onchange=()=>setFiles($('fi-file').files);
  const drop=$('fi-drop');drop.ondragover=e=>{e.preventDefault();};drop.ondrop=e=>{e.preventDefault();if(!job)setFiles(e.dataTransfer.files);};
  $('fi-settings').oninput=()=>{if(job)return;generation++;clearResults();preview();};
  $('fi-run').onclick=run;$('fi-cancel').onclick=()=>job?.abort();$('fi-clear').onclick=()=>{clearPasswords();$('fi-file').value='';setFiles([]);};
  $('fi-temp-clear').onclick=async()=>{if(job||!hasTemporary())return;if(!confirm('Has your browser finished downloading? Clearing early can interrupt the download.'))return;try{await clearTemporary();temporaryStatus();message('Temporary download cleared.');}catch(e){message(e.message,true);}};
  fieldVisibility();diskLabel();preview();
}
export function show(){if(diskReady)return;initDisk().then(()=>{diskReady=true;diskLabel();preview();});}
