import {renderConsole,splitOutput} from './console.js';
import {createEditor,renderMarkdown} from './vendor/editor.js';
import {MAX_TABS,MAX_CODE,MAX_CELLS,MAX_NOTEBOOK_SOURCE,MAX_FILES,LIMIT,INITIAL,validName,checkDocName,availableName,projectSnapshot,TEXT_EXT,newCell,makeDoc,checkpoint,restore,importNotebook,exportNotebook,loadWorkspace,saveWorkspace,exportWorkspace,importWorkspace,bytesToBase64,isPNG,MAX_SOURCE_TEXT,exportPercent,parsePercent,applyPercent,PERCENT_PROMPT} from './workspace.js';
const $=id=>document.getElementById(id);
const examples={data:'import pandas as pd\n\ndf = pd.DataFrame({"name": ["Alice", "Bob", "Charlie"], "score": [82, 67, 94]})\nprint(df.sort_values("score", ascending=False).to_string(index=False))',file:'import csv\n\nwith open("result.csv", "w", newline="") as f:\n    writer = csv.writer(f)\n    writer.writerows([["name", "score"], ["Alice", 82], ["Bob", 67]])\nprint("Created result.csv")',package:'import humanize\n\nprint(humanize.intcomma(1234567))'};
const first=makeDoc('script','script.py',INITIAL);
let ws={projectVersion:1,docs:[first],active:first.id},ready=false,saveTimer,formatter;
const runtimes=new Map(),views=new Map(),sourceModes=new Set();
let sourceView=null,sourceTimer;
function ask(message,name=false){
 const dialog=$('decision'),input=$('decision-input');if(dialog.open)return Promise.resolve(null);
 $('decision-text').textContent=message;input.hidden=!name;input.value='';
 return new Promise(resolve=>{
  let result=null;
  $('decision-ok').textContent=name?'Save':'Confirm';
  $('decision-ok').onclick=()=>{result=name?input.value.trim()||'Checkpoint':true;dialog.close();};
  $('decision-cancel').onclick=()=>dialog.close();
  input.onkeydown=e=>{if(e.key==='Enter'){$('decision-ok').click();e.preventDefault();}};
  dialog.addEventListener('close',()=>resolve(result),{once:true});
  dialog.showModal();if(name)input.focus();else $('decision-cancel').focus();
 });
}
const current=()=>ws.docs.find(d=>d.id===ws.active);
const runtime=d=>{if(!runtimes.has(d.id))runtimes.set(d.id,{worker:null,busy:false,all:false,count:0,outputs:new Map(),urls:[],last:0,errorAt:0});return runtimes.get(d.id);};
const running=()=>[...runtimes.values()].filter(r=>r.busy||r.all).length;
const button=(label,fn,primary=false)=>{const b=document.createElement('button');b.className=primary?'':'secondary';b.textContent=label;b.onclick=fn;return b;};

// Python retains the terminal as the default; the shared structured renderer is opt-in.
const outputViews=new WeakMap();
let preferredOutput='console';
try{if(localStorage.getItem('lt-python-output-view')==='formatted')preferredOutput='formatted';}catch{}
function mountOutput(target,controls){
 const state={mode:preferredOutput,text:undefined,streaming:false,formatted:null};
 const tabs=['console','formatted'].map(mode=>{
  const b=button(mode==='console'?'Console':'Formatted',()=>{
   state.mode=preferredOutput=mode;
   try{localStorage.setItem('lt-python-output-view',mode);}catch{}
   paint();
  });b.type='button';b.dataset.outputView=mode;return b;
 });
 controls.setAttribute('role','group');controls.setAttribute('aria-label','Output view');controls.replaceChildren(...tabs);
 function paint(){
  for(const b of tabs)b.setAttribute('aria-pressed',String(b.dataset.outputView===state.mode));
  if(state.mode==='console'||state.streaming){
   if(target.textContent!==state.text||target.childElementCount)target.textContent=state.text??'';
   return;
  }
  if(!state.formatted){
   const formatted=document.createElement('div');formatted.className='python-formatted';
   renderConsole(formatted,state.text??'');
   const actions=formatted.querySelector('.console-view-actions');
   // The external Console/Formatted controls replace the renderer's internal raw switch.
   actions?.firstElementChild?.remove();
   formatted.querySelector('.console-raw')?.remove();
   const blocks=splitOutput(state.text??'').filter(b=>b.kind);
   [...formatted.querySelectorAll('.console-structured')].forEach((card,i)=>{
    const heading=document.createElement('div');heading.className='console-card-heading';
    const label=card.querySelector('.console-format-label');label.textContent='Output '+(i+1)+' · '+blocks[i].kind.toUpperCase();
    const copy=button('Copy',async()=>{
     try{await navigator.clipboard.writeText(blocks[i].raw);copy.textContent='Copied';}
     catch{copy.textContent='Copy unavailable';}
    });copy.type='button';copy.setAttribute('aria-label','Copy output '+(i+1));
    heading.append(label,copy);card.prepend(heading);
   });
   state.formatted=formatted;
  }
  if(target.firstChild!==state.formatted)target.replaceChildren(state.formatted);
 }
 const update=(text,streaming=false)=>{
  if(state.text!==text||state.streaming!==streaming){state.text=text;state.streaming=streaming;state.formatted=null;}
  paint();
 };
 outputViews.set(target,update);return update;
}
function pythonOutput(target,text,streaming=false){
 const update=outputViews.get(target)||mountOutput(target,document.getElementById('script-output-views'));
 update(text,streaming);
}

function download(name,content,type='application/json'){
 name=name.split('/').at(-1);
 const url=URL.createObjectURL(new Blob([content],{type})),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function saveSoon(){
 if(!ready)return;clearTimeout(saveTimer);$('save-status').textContent='Saving locally…';
 saveTimer=setTimeout(persist,200);
}
async function persist(){clearTimeout(saveTimer);if(!ready)return;try{await saveWorkspace(ws);$('save-status').textContent='Saved locally';}catch(e){$('save-status').textContent='Storage unavailable · back up manually';}}
function status(d,msg,error=false){d.status=msg;d.error=error;if(current()===d)refresh();else tabs();saveSoon();}
function revoke(r){r.urls.forEach(URL.revokeObjectURL);r.urls=[];}
function stopKernel(d,message='Kernel restarted'){
 const r=runtime(d);r.cancel?.();r.worker?.terminate();r.worker=null;r.busy=false;r.all=false;r.count=0;clearTimeout(r.timer);status(d,message);
}
function destroyDocView(d){
 const v=views.get(d.id);if(!v)return;v.editor?.destroy();v.cells?.forEach(c=>c.editor?.destroy());v.host.remove();views.delete(d.id);
}
async function closeDoc(d){
 if(!await ask('Close '+d.name+'? Back up or export it first if you want to keep it.'))return;
 sourceModes.delete(d.id);if(sourceView?.doc===d)destroySource();stopKernel(d,'Closed');revoke(runtime(d));runtimes.delete(d.id);destroyDocView(d);ws.docs=ws.docs.filter(x=>x!==d);
 if(!ws.docs.length)ws.docs.push(makeDoc('script','script.py',INITIAL));
 if(ws.active===d.id)ws.active=ws.docs[0].id;render();saveSoon();
}
function addDoc(d){
 if(ws.docs.length>=MAX_TABS){status(current(),'Twelve-file limit reached.',true);return false;}
 try{checkDocName(d,ws.docs);}catch(e){status(current(),e.message,true);return false;}
 ws.docs.push(d);ws.active=d.id;render();saveSoon();return true;
}
function renameTab(d,wrap,tab){
 if(wrap.querySelector('.tab-name-input'))return;
 const input=document.createElement('input');input.type='text';input.className='tab-name-input';input.maxLength=200;
 input.setAttribute('aria-label','Rename '+d.name);input.value=d.name;input.size=Math.max(12,Math.min(24,d.name.length+2));
 const extension=d.kind==='notebook'?'.ipynb':d.kind==='script'?'.py':'';
 let finished=false;
 function finish(commit,focus=false){
  if(finished)return;
  let name=input.value.trim();
  if(extension&&name&&!name.toLowerCase().endsWith(extension))name+=extension;
  if(commit){
   try{checkDocName({...d,name},ws.docs.filter(x=>x!==d));}
   catch(e){if(focus){input.setCustomValidity(e.message);input.reportValidity();return;}status(d,e.message,true);commit=false;}
  }
  finished=true;input.remove();tab.hidden=false;
  if(commit&&name!==d.name){d.name=name;saveSoon();}
  tabs();if(focus)tab.focus();
 }
 input.oninput=()=>{input.setCustomValidity('');input.size=Math.max(12,Math.min(24,input.value.length+2));};
 input.onkeydown=e=>{
  if(e.key==='Enter'||e.key==='Escape'){e.preventDefault();e.stopPropagation();finish(e.key==='Enter',true);}
 };
 input.onblur=()=>finish(true);
 tab.hidden=true;wrap.insertBefore(input,tab);input.focus();input.setSelectionRange(0,extension&&d.name.toLowerCase().endsWith(extension)?d.name.length-extension.length:d.name.length);
}
function tabs(){
 const box=$('tabs');
 // Keep tab nodes stable so double-click and inline editing survive tab activation and runtime updates.
 for(const wrap of [...box.children])if(!ws.docs.includes(wrap.doc))wrap.remove();
 for(const d of ws.docs){
  const r=runtime(d);
  let wrap=[...box.children].find(el=>el.doc===d);
  if(!wrap){
   wrap=document.createElement('div');wrap.doc=d;
   const tab=button('',()=>{if(ws.active!==d.id){ws.active=d.id;render();saveSoon();}});
   tab.setAttribute('role','tab');
   tab.ondblclick=e=>{e.preventDefault();renameTab(d,wrap,tab);};
   tab.onkeydown=e=>{if(e.key==='F2'){e.preventDefault();renameTab(d,wrap,tab);}};
   const close=button('×',()=>closeDoc(d));close.className='close-tab';
   wrap.append(tab,close);box.append(wrap);
  }
  wrap.className='doc-tab'+(d===current()?' active':'');
  const tab=wrap.querySelector('[role=tab]'),close=wrap.querySelector('.close-tab');
  tab.textContent=(r.busy||r.all?'● ':'')+d.name;tab.setAttribute('aria-selected',String(d===current()));
  tab.title=d.name+' · Double-click or F2 to rename';close.setAttribute('aria-label','Close '+d.name);
 }
 $('new-script').disabled=$('new-notebook').disabled=$('new-file').disabled=ws.docs.length>=MAX_TABS;$('tab-count').textContent=ws.docs.length+' / '+MAX_TABS+' files';
}
async function formatEditor(d,editor){
 if(runtime(d).busy||runtime(d).all)return;const before=editor.value;
 try{formatter??=import('./vendor/ruff/ruff_fmt_web.js').then(async m=>{await m.default();return m;}).catch(e=>{formatter=null;throw e;});const result=(await formatter).format(before);if(editor.value!==before)return;editor.value=result;status(d,'Formatted');editor.focus();}
 catch(e){status(d,'Unable to format: '+String(e).slice(0,150),true);}
}
function scriptView(d){
 const host=document.createElement('div');host.className='script-editor-host';
 const editor=createEditor(host,d.code,{run:selected=>runScript(d,selected),format:()=>formatEditor(d,editor),cursor:(l,c)=>{if(current()===d)$('cursor').textContent='Ln '+l+', Col '+c;},change:code=>{d.code=code;saveSoon();}});
 return {host,editor};
}
function textView(d){
 const host=document.createElement('div');host.className='text-editor-host';
 const input=document.createElement('textarea');input.setAttribute('aria-label','File contents');input.maxLength=MAX_CODE;input.spellcheck=false;input.value=d.code;
 input.oninput=()=>{d.code=input.value;saveSoon();};host.append(input);return {host};
}
function markdownPreview(target,source){renderMarkdown(target,source);}
function insertNotebookCell(d,type,index){
 if(d.cells.length>=MAX_CELLS||runtime(d).busy||runtime(d).all)return;
 const cell=newCell(type);checkpoint(d);
 d.cells.splice(index,0,cell);
 destroyDocView(d);if(current()===d)render();saveSoon();
 const item=views.get(d.id)?.cells.get(cell.id);
 if(item?.editor)item.editor.focus();else item?.sourceRegion.querySelector('textarea')?.focus();
}
function insertionRow(d,before){
 const row=document.createElement('div');row.className='cell-insert-row';row.setAttribute('role','group');
 const index=()=>before?d.cells.indexOf(before):d.cells.length;
 for(const [type,label] of [['code','+ Code'],['markdown','+ Markdown']]){
  const b=button(label,()=>insertNotebookCell(d,type,index()));b.classList.add('cell-insert-button');if(!before)b.id='add-'+type;
  row.append(b);
 }
 return row;
}
function syncInsertionRows(d,v){
 for(const row of v.host.querySelectorAll('.cell-insert-row'))row.remove();
 for(const c of d.cells)v.host.insertBefore(insertionRow(d,c),v.cells.get(c.id).node);
 v.host.append(insertionRow(d,null));
 v.host.querySelectorAll('.cell-insert-row').forEach((row,i)=>{
  row.setAttribute('aria-label','Insert cell at position '+(i+1));
  row.querySelectorAll('button').forEach(b=>b.disabled=d.cells.length>=MAX_CELLS||runtime(d).busy||runtime(d).all);
 });
}
function notebookView(d){
 const host=document.createElement('div');host.className='notebook-cells';
 const cells=new Map();
 for(const c of d.cells){
  const node=document.createElement('article');node.className='notebook-cell';node.dataset.cellId=c.id;const head=document.createElement('div');head.className='cell-head';
  const label=document.createElement('span');label.className='cell-title';
  const grip=button('⠿',()=>{});grip.classList.add('cell-grip');grip.setAttribute('aria-label','Move cell');grip.title='Drag to reorder, or use Up / Down, Home / End keys';grip.draggable=true;
  head.append(grip);
  const sourceRegion=document.createElement('div');sourceRegion.className='cell-source-region';sourceRegion.id='source-'+c.id;
  const resultRegion=document.createElement('div');resultRegion.className='cell-result-region';resultRegion.id='result-'+c.id;
  const sourceToggle=button('',()=>{c.sourceHidden=!c.sourceHidden;c.outputHidden=false;refreshCellVisibility(d,c);saveSoon();});
  sourceToggle.classList.add('cell-visibility-toggle');sourceToggle.setAttribute('aria-controls',sourceRegion.id+(c.type==='code'?' '+resultRegion.id:''));
  head.append(sourceToggle,label);
  head.title='Double-click the header to hide or show the cell';
  head.addEventListener('dblclick',e=>{
   if(e.target.closest('button,input,textarea,select,a'))return;
   e.preventDefault();
   sourceToggle.click();
   window.getSelection()?.removeAllRanges();
  });
  const editorHost=document.createElement('div');editorHost.className='cell-editor';
  const output=document.createElement('div');output.className='console-output cell-output';output.tabIndex=0;
  const outputControls=document.createElement('div');outputControls.className='python-output-views cell-output-views';outputControls.hidden=true;
  const files=document.createElement('div');files.className='cell-files';
  let editor=null;
  if(c.type==='code'){
   editor=createEditor(editorHost,c.code,{run:()=>runCell(d,c),format:()=>formatEditor(d,editor),allowChange:size=>size+d.cells.reduce((n,x)=>n+(x===c?0:x.code.length),0)<=MAX_NOTEBOOK_SOURCE,change:code=>{c.code=code;saveSoon();}});
   head.append(button('Run',()=>runCell(d,c),true),button('Format',()=>formatEditor(d,editor)));
   mountOutput(output,outputControls);sourceRegion.append(editorHost);resultRegion.append(outputControls,output,files);node.append(head,sourceRegion,resultRegion);
  }else{
   const input=document.createElement('textarea');input.value=c.code;input.setAttribute('aria-label','Markdown source');input.maxLength=Math.min(MAX_CODE,MAX_NOTEBOOK_SOURCE-d.cells.reduce((n,x)=>n+(x===c?0:x.code.length),0));
   const preview=document.createElement('div');preview.className='cell-markdown';markdownPreview(preview,c.code);
   input.hidden=!!c.code;preview.hidden=!input.hidden;input.oninput=()=>{c.code=input.value;markdownPreview(preview,c.code);saveSoon();};
   const toggle=button(input.hidden?'Edit':'Preview',()=>{input.hidden=!input.hidden;preview.hidden=!input.hidden;toggle.textContent=input.hidden?'Edit':'Preview';if(!input.hidden)input.focus();});
   head.append(toggle);sourceRegion.append(input,preview);node.append(head,sourceRegion);
   toggle.classList.add('cell-markdown-edit');
  }
  const editStructure=(fn)=>{if(runtime(d).busy||runtime(d).all)return;fn();destroyDocView(d);if(current()===d)render();saveSoon();};
  head.append(button('×',()=>editStructure(()=>{d.cells=d.cells.filter(x=>x!==c);if(!d.cells.length)d.cells.push(newCell());})));
  grip.addEventListener('keydown',e=>{
   if(e.key!=='ArrowUp'&&e.key!=='ArrowDown'&&e.key!=='Home'&&e.key!=='End')return;
   e.preventDefault();
   const i=d.cells.indexOf(c),to=e.key==='Home'?0:e.key==='End'?d.cells.length-1:i+(e.key==='ArrowUp'?-1:1);
   moveCell(d,c,to);grip.focus();
  });
  host.append(node);cells.set(c.id,{node,label,editor,output,outputControls,files,sourceRegion,resultRegion,sourceToggle,grip});

 }
 const v={host,cells};syncInsertionRows(d,v);
 setupCellDrag(d,host,cells);
 return v;
}
function refreshLayoutControls(d){
 if(current()!==d||d.kind!=='notebook')return;
 $('expand-all').disabled=d.cells.every(c=>!c.sourceHidden);
 $('collapse-all').disabled=d.cells.every(c=>c.sourceHidden);
}
function refreshCellVisibility(d,c,controls=true){
 const item=views.get(d.id)?.cells.get(c.id);if(!item)return;
 const hidden=!!c.sourceHidden;
 item.sourceRegion.hidden=hidden;
 item.sourceToggle.textContent=hidden?'▸ Show cell':'▾ Hide cell';
 item.sourceToggle.setAttribute('aria-expanded',String(!hidden));
 const edit=item.node.querySelector('.cell-markdown-edit');if(edit)edit.hidden=hidden;
 if(c.type==='code'){
  const hasOutput=!!(c.output||c.images?.length||runtime(d).outputs.get(c.id)?.length);
  item.resultRegion.hidden=hidden||!hasOutput;
 }
 if(controls)refreshLayoutControls(d);
}
function setNotebookVisibility(d,hidden){
 if(d.kind!=='notebook')return;
 for(const c of d.cells){c.sourceHidden=hidden;c.outputHidden=false;refreshCellVisibility(d,c,false);}
 refreshLayoutControls(d);saveSoon();
}
$('expand-all').onclick=()=>setNotebookVisibility(current(),false);
$('collapse-all').onclick=()=>setNotebookVisibility(current(),true);
function moveCell(d,c,to){
 if(runtime(d).busy||runtime(d).all)return false;
 const from=d.cells.indexOf(c),target=Math.max(0,Math.min(d.cells.length-1,to));
 if(from<0||from===target)return false;
 const v=views.get(d.id);if(!v)return false;
 d.cells.splice(from,1);d.cells.splice(target,0,c);
 // Move the existing editor node, not its contents: preserve history, selections and outputs.
 const next=d.cells[target+1];v.host.insertBefore(v.cells.get(c.id).node,next?v.cells.get(next.id).node:null);
 syncInsertionRows(d,v);
 saveSoon();refresh();
 $('cell-move-status').textContent='Moved cell to position '+(target+1)+' of '+d.cells.length+'.';
 return true;
}
function setupCellDrag(d,host,cells){
 let dragged=null,marker=null,position=0;
 function clearMarker(){marker?.classList.remove('drop-before','drop-after');marker=null;}
 function finish(){clearMarker();if(dragged)cells.get(dragged.id)?.node.classList.remove('cell-dragging');dragged=null;}
 function locate(y){
  clearMarker();
  const others=d.cells.filter(c=>c!==dragged);
  const index=others.findIndex(c=>{const r=cells.get(c.id).node.getBoundingClientRect();return y<r.top+r.height/2;});
  position=index<0?others.length:index;
  const target=others[position]??others.at(-1);
  if(target){marker=cells.get(target.id).node;marker.classList.add(index<0?'drop-after':'drop-before');}
 }
 host.addEventListener('dragstart',e=>{
  const grip=e.target.closest('.cell-grip');
  if(!grip)return;
  if(runtime(d).busy||runtime(d).all){e.preventDefault();return;}
  dragged=d.cells.find(c=>c.id===grip.closest('.notebook-cell').dataset.cellId);if(!dragged)return;
  e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',dragged.id);
  e.dataTransfer.setDragImage(grip,grip.offsetWidth/2,grip.offsetHeight/2);
  cells.get(dragged.id).node.classList.add('cell-dragging');
 });
 host.addEventListener('dragover',e=>{if(!dragged)return;e.preventDefault();e.dataTransfer.dropEffect='move';locate(e.clientY);});
 host.addEventListener('drop',e=>{if(!dragged)return;e.preventDefault();locate(e.clientY);const c=dragged,to=position;finish();moveCell(d,c,to);});
 host.addEventListener('dragend',finish);
 // Touch devices use pointer capture on the grip, without intercepting editor selection or page scrolling.
 let touch=null;
 function touchEnd(e,commit){
  if(!touch||e.pointerId!==touch.id)return;
  const c=dragged,to=position;touch=null;finish();if(commit&&c)moveCell(d,c,to);
 }
 host.addEventListener('pointerdown',e=>{
  const grip=e.target.closest('.cell-grip');if(e.pointerType==='mouse'||!grip||runtime(d).busy||runtime(d).all)return;
  const c=d.cells.find(c=>c.id===grip.closest('.notebook-cell').dataset.cellId);if(!c)return;
  e.preventDefault();grip.setPointerCapture(e.pointerId);touch={id:e.pointerId,c,start:e.clientY};
 });
 host.addEventListener('pointermove',e=>{
  if(!touch||e.pointerId!==touch.id)return;
  if(!dragged&&Math.abs(e.clientY-touch.start)<6)return;
  if(!dragged){dragged=touch.c;cells.get(dragged.id).node.classList.add('cell-dragging');}
  locate(e.clientY);
  const scroll=$('workspace-scroll'),bounds=scroll.getBoundingClientRect();
  if(e.clientY<bounds.top+48)scroll.scrollBy(0,-28);else if(e.clientY>bounds.bottom-48)scroll.scrollBy(0,28);
 });
 host.addEventListener('pointerup',e=>touchEnd(e,true));
 host.addEventListener('pointercancel',e=>touchEnd(e,false));
}
function view(d){if(!views.has(d.id))views.set(d.id,d.kind==='script'?scriptView(d):d.kind==='text'?textView(d):notebookView(d));return views.get(d.id);}
function sourceMessage(message,error=false){
 $('source-status').textContent=message;$('source-status').dataset.error=String(error);
}
function sourceControls(d){
 const dirty=typeof d.sourceDraft==='string',busy=runtime(d).busy||runtime(d).all;
 $('source-draft-indicator').hidden=!dirty;
 $('source-apply').disabled=busy||!dirty;$('source-discard').disabled=!dirty;
 $('source-open').disabled=busy;
}
function inspectSource(d){
 if(sourceView?.doc!==d)return;
 try{
  const cells=parsePercent(sourceView.editor.value);
  sourceMessage(cells.length+' cells · '+(typeof d.sourceDraft==='string'?'Draft — not applied':'In sync'));
 }catch(e){sourceMessage(e.message,true);}
 sourceControls(d);
}
function destroySource(){
 clearTimeout(sourceTimer);
 if(sourceView){sourceView.editor.destroy();sourceView=null;}
}
function showNotebookMode(d){
 const isSource=d.kind==='notebook'&&sourceModes.has(d.id);
 $('notebook-cells-panel').hidden=isSource;$('notebook-source-panel').hidden=!isSource;
 $('notebook-view-toolbar').hidden=d.kind!=='notebook';$('notebook-run-toolbar').hidden=d.kind!=='notebook'||isSource;
 $('view-notebook').setAttribute('aria-pressed',String(!isSource));
 $('view-source').setAttribute('aria-pressed',String(isSource));
 if(!isSource){destroySource();if(d.kind==='notebook')sourceControls(d);return;}
 if(sourceView?.doc!==d){
  destroySource();const baseline=exportPercent(d.cells);
  const editor=createEditor($('source-editor'),d.sourceDraft??baseline,{
   maxLength:MAX_SOURCE_TEXT,label:'Notebook source',sourceMode:true,
   run:()=>applySource(d),
   rejected:()=>sourceMessage('Source text exceeds the size limit.',true),
   change:text=>{
    if(text===baseline)delete d.sourceDraft;else d.sourceDraft=text;
    saveSoon();sourceControls(d);clearTimeout(sourceTimer);sourceTimer=setTimeout(()=>inspectSource(d),200);
   }
  });
  sourceView={doc:d,editor};
 }
 sourceControls(d);inspectSource(d);
}
function switchNotebookMode(d,source){
 if(d.kind!=='notebook')return;
 if(source)sourceModes.add(d.id);else sourceModes.delete(d.id);
 showNotebookMode(d);$('workspace-scroll').scrollTop=0;refresh();
}
function applySource(d){
 if(current()!==d||sourceView?.doc!==d||runtime(d).busy||runtime(d).all)return;
 try{
  const changed=applyPercent(d,sourceView.editor.value);
  delete d.sourceDraft;
  if(changed){
   stopKernel(d,'Source applied · kernel restarted; rerun cells');
   const keep=new Set(d.cells.map(c=>c.id));for(const id of runtime(d).outputs.keys())if(!keep.has(id))runtime(d).outputs.delete(id);
   destroyDocView(d);
  }
  sourceModes.delete(d.id);render();saveSoon();
 }catch(e){sourceMessage(e.message,true);}
}
function discardSource(d){
 if(sourceView?.doc!==d)return;
 delete d.sourceDraft;sourceView.editor.value=exportPercent(d.cells);inspectSource(d);saveSoon();
}
async function copySource(text,label,d){
 try{await navigator.clipboard.writeText(text);if(sourceView?.doc===d)sourceMessage(label+' copied.');}
 catch{if(sourceView?.doc===d)sourceMessage('Clipboard unavailable; select and copy manually.',true);}
}
$('view-notebook').onclick=()=>switchNotebookMode(current(),false);
$('view-source').onclick=()=>switchNotebookMode(current(),true);
$('source-apply').onclick=()=>applySource(current());
$('source-discard').onclick=()=>discardSource(current());
$('source-copy').onclick=()=>{if(sourceView)copySource(sourceView.editor.value,'Source',sourceView.doc);};
$('source-prompt').onclick=()=>copySource(PERCENT_PROMPT,'AI prompt',current());
$('source-save').onclick=()=>{if(sourceView)download(sourceView.doc.name.replace(/\.ipynb$/i,'')+'.py',sourceView.editor.value,'text/x-python');};
$('source-open').onchange=async()=>{
 const d=current(),f=$('source-open').files[0];$('source-open').value='';if(!f)return;
 try{
  if(f.size>MAX_SOURCE_TEXT*4)throw Error('Source file exceeds the size limit.');
  const text=await f.text();if(text.length>MAX_SOURCE_TEXT)throw Error('Source file exceeds the size limit.');
  if(sourceView?.doc!==d||runtime(d).busy||runtime(d).all)return;
  if(typeof d.sourceDraft==='string'&&!await ask('Replace your unapplied source draft?'))return;
  if(sourceView?.doc!==d||runtime(d).busy||runtime(d).all)return;
  sourceView.editor.value=text;inspectSource(d);
 }catch(e){if(sourceView?.doc===d)sourceMessage(e.message,true);}
};
let renderedDoc=null;
function render(){
 const d=current();if(renderedDoc!==d.id){$('workspace-scroll').scrollTop=0;renderedDoc=d.id;}$('packages').value=d.packages;$('history-panel').hidden=true;
 $('script-toolbar').hidden=$('script-panel').hidden=$('script-output').hidden=d.kind!=='script';$('notebook-panel').hidden=d.kind!=='notebook';$('text-toolbar').hidden=$('text-panel').hidden=d.kind!=='text';$('runtime-settings').hidden=d.kind==='text';
 const v=view(d);
 if(d.kind==='script'){$('code').replaceChildren(v.host);$('cursor').textContent='Python 3 · 4 spaces';}
 else if(d.kind==='notebook')$('cells').replaceChildren(v.host);else $('text-editor').replaceChildren(v.host);
 showNotebookMode(d);tabs();refresh();
}
function refresh(){
 const d=current(),r=runtime(d),busy=r.busy||r.all;revoke(r);
 $('text-status').textContent=d.status;$('text-status').dataset.error=String(d.error);$('status').textContent=d.status;$('status').dataset.error=String(d.error);
 $('run').disabled=busy;$('stop').disabled=!busy;$('reset').disabled=busy;$('format').disabled=busy;$('open-code').disabled=busy;
 $('files').disabled=busy;$('clear-files').disabled=busy||!d.files.length;$('file-list').textContent=d.files.length?d.files.map(f=>f.name).join(', '):'No files';
 $('packages').disabled=busy;$('checkpoint').disabled=busy;
 for(const b of document.querySelectorAll('[data-example]'))b.disabled=busy||sourceModes.has(d.id);
 $('run-all').disabled=busy;$('stop-notebook').disabled=!busy;$('restart-kernel').disabled=busy;

 if(d.kind==='notebook')sourceControls(d);
 $('kernel-status').textContent=d.status+(!busy?(r.worker?' · kernel retained':' · kernel not started'):'');
 if(d.kind==='script'){
  pythonOutput($('output'),d.output||'(No output)',r.busy);$('copy').disabled=!d.output;$('jump-error').hidden=!r.errorAt;
  const target=$('downloads');target.replaceChildren();showFiles(r.outputs.get('script')||[],target,r);$('exports').hidden=!target.childElementCount;
 }else if(d.kind==='notebook'){
  const v=view(d);v.host.querySelectorAll('.cell-insert-button').forEach(b=>b.disabled=busy||d.cells.length>=MAX_CELLS);for(const c of d.cells){const item=v.cells.get(c.id);if(!item)continue;
   item.label.textContent=c.type==='markdown'?'Markdown':'['+(c.count??' ')+'] Code';
   item.node.querySelectorAll('.cell-head button:not(.cell-visibility-toggle)').forEach(b=>b.disabled=busy);item.grip.draggable=!busy;
   if(c.type==='code'){pythonOutput(item.output,c.output,r.busy&&r.activeOutput===c.id);item.output.hidden=item.outputControls.hidden=!c.output;item.output.classList.toggle('error',c.error);item.files.replaceChildren();const generated=r.outputs.get(c.id)||[];showFiles(generated,item.files,r);for(const image of c.images||[]){if(!generated.some(f=>f.name===image.name)){const bytes=Uint8Array.from(atob(image.data),x=>x.charCodeAt(0));previewFile({name:image.name,bytes},item.files,r.urls);}}}
   refreshCellVisibility(d,c,false);
  }
  refreshLayoutControls(d);
 }
 tabs();
}
function refreshOutput(d,c){
 if(current()!==d)return;
 if(c){const item=view(d).cells.get(c.id);if(item){pythonOutput(item.output,c.output,true);item.output.hidden=item.outputControls.hidden=!c.output;refreshCellVisibility(d,c);}}
 else {pythonOutput($('output'),d.output||'(No output)',true);$('copy').disabled=!d.output;}
}
function packagesFor(d){const p=d.packages.split(',').map(s=>s.trim()).filter(Boolean);if(p.length>10||p.some(s=>!/^[a-zA-Z0-9][a-zA-Z0-9_.-]*(?:==[a-zA-Z0-9][a-zA-Z0-9_.+-]*)?$/.test(s)))throw Error('Use up to 10 package names or name==version.');return p;}
function outputFiles(list){
 let size=0;return (Array.isArray(list)?list:[]).slice(0,MAX_FILES).filter(f=>{if(!f||!validName(f.name)||!(f.bytes instanceof Uint8Array)||size+f.bytes.byteLength>LIMIT)return false;size+=f.bytes.byteLength;return true;});
}
function showFiles(list,target,r){
 for(const f of list){target.append(button('Download '+f.name,()=>download(f.name,f.bytes,'application/octet-stream')));previewFile(f,target,r.urls);}
}
function ensureKernel(d){
 const r=runtime(d);if(r.worker)return;
 // Keep at most two idle/live notebook kernels; evict the least recently used idle kernel.
 if(d.kind==='notebook'){
  const kernels=ws.docs.filter(x=>x!==d&&x.kind==='notebook'&&runtime(x).worker);
  if(kernels.length>=2){const idle=kernels.filter(x=>!runtime(x).busy&&!runtime(x).all).sort((a,b)=>runtime(a).last-runtime(b).last);if(!idle.length)throw Error('Two notebook kernels are busy.');stopKernel(idle[0],'Kernel released to save memory · rerun cells');}
 }
 r.worker=new Worker('/runner.js');r.fresh=true;r.count=0;
}
async function execute(d,code,c=null,offset=0){
 const r=runtime(d);if(r.busy||(!r.all&&running()>=2)){status(d,'Two executions maximum; stop or finish another run.',true);return false;}
 if(!code.trim()||code.length>MAX_CODE){status(d,'Enter 1–100,000 characters of Python.',true);return false;}
 const scriptPath=d.kind==='script'?d.name:null;let packages,project=[];try{packages=packagesFor(d);if(d.kind==='script')project=projectSnapshot(d,ws.docs);checkpoint(d);}catch(e){status(d,String(e),true);return false;}
 r.busy=true;r.activeOutput=c?.id||'script';r.errorAt=0;r.last=Date.now();r.outputs.delete(c?.id||'script');revoke(r);
 if(c){c.output='';c.error=false;c.images=[];}else{d.output='';view(d).editor.error(0);}
 status(d,'Loading Python and packages…');
 return new Promise(async resolve=>{
  let complete=false,executing=false,started=0;
  const done=(msg,error=false,kill=false)=>{
   if(complete)return;complete=true;clearTimeout(r.timer);r.cancel=null;r.busy=false;
   if(kill||d.kind==='script'){r.worker?.terminate();r.worker=null;if(kill)r.count=0;}
   r.last=Date.now();status(d,msg,error);resolve(!error);
  };
  r.cancel=()=>done('Stopped · kernel cleared',true,true);
  try{
   ensureKernel(d);const w=r.worker;
   const input=r.fresh?[...project,...await Promise.all(d.files.map(async f=>({name:f.name,bytes:await f.arrayBuffer()})))]:[];
   if(complete||r.worker!==w)return;r.fresh=false;
   r.timer=setTimeout(()=>done('Runtime or package load timed out',true,true),120000);
   w.onerror=()=>done('Python runtime failed to load',true,true);
   w.onmessage=({data:m})=>{
    if(complete||!m||typeof m!=='object')return;
    if(m.type==='executing'&&!executing){executing=true;started=performance.now();if(c)c.count=++r.count;clearTimeout(r.timer);status(d,'Running…');r.timer=setTimeout(()=>done('Execution timed out · kernel cleared',true,true),30000);}
    else if(m.type==='output'){if(c)c.output=String(m.output||'').slice(0,64000);else d.output=String(m.output||'').slice(0,64000);refreshOutput(d,c);}
    else if(m.type==='done'){
     const error=typeof m.error==='string'?m.error.slice(0,12000):'',text=(String(m.output||'').slice(0,64000)+(m.truncated?'\n[Output truncated]':'')+(error?'\n'+error:'')).slice(0,64000);
     if(c){c.output=text;c.error=!!error;}else d.output=text;
     const ed=c?views.get(d.id)?.cells.get(c.id)?.editor:views.get(d.id)?.editor;
     if(error&&ed&&(ed.value===code||(!c&&offset))){const lines=[...error.matchAll(/File "<(?:exec|string)>", line (\d+)/g)];if(lines.length){const line=Number(lines.at(-1)[1])+offset;ed.error(line);if(!c)r.errorAt=line;}}
     r.outputs.set(c?.id||'script',outputFiles(m.exports));
     // Bound retained downloadable output across cells, separately from saved notebook text.
     let retained=[...r.outputs.values()].flat().reduce((n,f)=>n+f.bytes.byteLength,0);
     for(const [key,list] of r.outputs){if(retained<=10*1024*1024)break;retained-=list.reduce((n,f)=>n+f.bytes.byteLength,0);r.outputs.delete(key);}
     if(c){
      c.images=outputFiles(m.exports).filter(f=>/\.png$/i.test(f.name)&&f.bytes.length<=1024*1024&&isPNG(f.bytes)).slice(0,5).map(f=>({name:f.name,data:bytesToBase64(f.bytes)}));
      let total=d.cells.reduce((n,x)=>n+(x.images||[]).reduce((a,i)=>a+i.data.length,0),0);
      for(const x of d.cells){if(total<=7*1024*1024)break;if(x===c)continue;total-=(x.images||[]).reduce((a,i)=>a+i.data.length,0);x.images=[];}
     }
     done((error?'Python error':'Finished')+(executing?' · '+((performance.now()-started)/1000).toFixed(2)+'s':'')+(m.skipped?' · some files exceeded export limits':''),!!error,!!m.fatal);
    }
   };
   w.postMessage({code,packages,files:input,persistent:d.kind==='notebook',scriptPath},input.map(f=>f.bytes));
  }catch(e){done(String(e).slice(0,200),true,true);}
 });
}
function runScript(d,selected=false){const s=view(d).editor.selection(),use=selected===true&&s.text.trim();return execute(d,use?s.text:d.code,null,use?s.line-1:0);}
function runCell(d,c){if(c.type!=='code')return;view(d).cells.get(c.id)?.editor.error(0);return execute(d,c.code,c);}
async function runAll(d){
 const r=runtime(d);if(r.busy||r.all||running()>=2)return;r.all=true;refresh();
 for(const c of d.cells){if(!r.all)break;if(c.type==='code'&&c.code.trim()&&!(await runCell(d,c)))break;}
 r.all=false;refresh();saveSoon();
}
function changeFiles(d,files){if(runtime(d).worker&&d.kind==='notebook')stopKernel(d,'Files changed · kernel restarted');d.files=files;refresh();saveSoon();}
$('new-script').onclick=()=>addDoc(makeDoc('script',availableName('script','script-'+(ws.docs.length+1)+'.py',ws.docs)));
$('new-notebook').onclick=()=>addDoc(makeDoc('notebook',availableName('notebook','notebook-'+(ws.docs.length+1)+'.ipynb',ws.docs)));
$('new-file').onclick=()=>addDoc(makeDoc('text',availableName('text','config.txt',ws.docs)));
$('save-text').onclick=()=>{const d=current();download(d.name,d.code,'text/plain');};
$('packages').oninput=()=>{current().packages=$('packages').value;saveSoon();};
$('files').onchange=()=>{const d=current(),selected=[...$('files').files];$('files').value='';const next=[...d.files.filter(f=>!selected.some(s=>s.name===f.name)),...selected];if(next.length>MAX_FILES||next.reduce((n,f)=>n+f.size,0)>LIMIT||next.some(f=>!validName(f.name))){status(d,'Use up to 20 files, 5 MiB total.',true);return;}changeFiles(d,next);};
$('clear-files').onclick=()=>changeFiles(current(),[]);
$('run').onclick=()=>runScript(current());$('stop').onclick=()=>stopKernel(current(),'Stopped');
$('format').onclick=()=>formatEditor(current(),view(current()).editor);
$('reset').onclick=()=>{const d=current();checkpoint(d);view(d).editor.value=INITIAL;d.packages='';d.files=[];d.output='';runtime(d).outputs.clear();runtime(d).errorAt=0;view(d).editor.error(0);status(d,'Reset · ready');$('packages').value='';};
$('open-code').onchange=async()=>{const d=current(),f=$('open-code').files[0];$('open-code').value='';if(!f)return;if(f.size>MAX_CODE*4)return status(d,'Python file too large',true);const code=await f.text();if(code.length>MAX_CODE)return status(d,'Python file too large',true);if(!ws.docs.includes(d)||runtime(d).busy)return;checkpoint(d);view(d).editor.value=code;status(d,'Opened '+f.name);};
$('save-code').onclick=()=>{const d=current();download(/\.py$/i.test(d.name)?d.name:d.name+'.py',d.code,'text/plain');};
$('copy').onclick=async()=>{const d=current();try{await navigator.clipboard.writeText(d.output);status(d,'Copied output');}catch{status(d,'Clipboard unavailable; select and copy output.',true);}};
$('clear-output').onclick=()=>{current().output='';refresh();saveSoon();};
$('jump-error').onclick=()=>view(current()).editor.goto(runtime(current()).errorAt);
for(const b of document.querySelectorAll('[data-example]'))b.onclick=()=>{const d=current();if(d.kind==='text'||runtime(d).busy||runtime(d).all||sourceModes.has(d.id))return;if(d.kind==='script'){checkpoint(d);view(d).editor.value=examples[b.dataset.example];}else {if(d.cells.length>=MAX_CELLS||d.cells.reduce((n,c)=>n+c.code.length,0)+examples[b.dataset.example].length>MAX_NOTEBOOK_SOURCE)return;d.cells.push(newCell('code',examples[b.dataset.example]));destroyDocView(d);render();}d.packages=b.dataset.example==='package'?'humanize==4.12.3':'';$('packages').value=d.packages;saveSoon();};
$('run-all').onclick=()=>runAll(current());$('stop-notebook').onclick=()=>stopKernel(current(),'Stopped · kernel cleared');$('restart-kernel').onclick=()=>stopKernel(current());
$('save-notebook').onclick=()=>{const d=current();download(/\.ipynb$/i.test(d.name)?d.name:d.name+'.ipynb',JSON.stringify(exportNotebook(d),null,1));};

$('checkpoint').onclick=async()=>{const d=current(),name=await ask('Name this checkpoint',true);if(name===null)return;try{checkpoint(d,name.trim()||'Checkpoint');saveSoon();if(!$('history-panel').hidden)history();}catch(e){status(d,String(e),true);}};
function showDiff(before,after){
 const target=$('diff');target.replaceChildren();const a=before.split('\n'),b=after.split('\n');let start=0,end=0;
 while(start<Math.min(a.length,b.length)&&a[start]===b[start])start++;
 while(end<Math.min(a.length-start,b.length-start)&&a[a.length-1-end]===b[b.length-1-end])end++;
 const line=(text,cls='')=>{const el=document.createElement('div');el.textContent=text;el.className=cls;target.append(el);};
 if(before===after){line('No source changes.');return;}
 if(start>3)line('… '+(start-3)+' unchanged lines');
 a.slice(Math.max(0,start-3),start).forEach(x=>line('  '+x));
 a.slice(start,a.length-end).slice(0,500).forEach(x=>line('- '+x,'diff-remove'));
 b.slice(start,b.length-end).slice(0,500).forEach(x=>line('+ '+x,'diff-add'));
 a.slice(a.length-end,a.length-end+3).forEach(x=>line('  '+x));
 if(a.length-start-end>500||b.length-start-end>500)line('… comparison truncated');
 if(end>3)line('… '+(end-3)+' unchanged lines');
}
function history(){
 const d=current(),target=$('versions');$('history-panel').hidden=false;$('workspace-scroll').scrollTop=0;$('diff').hidden=true;target.replaceChildren();
 if(!d.versions.length){target.textContent='Run a script or save a checkpoint to start history.';return;}
 for(const v of [...d.versions].reverse()){
  const row=document.createElement('div');row.className='version-row';const label=document.createElement('span');label.className='version-label';label.textContent=(v.name||'Automatic')+' · '+new Date(v.at).toLocaleString();
  row.append(label,button('Compare',()=>{const before=d.kind!=='notebook'?v.snap.code:v.snap.cells.map(c=>c.code).join('\n\n'),after=d.kind!=='notebook'?d.code:d.cells.map(c=>c.code).join('\n\n');showDiff(before,after);$('diff').hidden=false;}),button('Open copy',()=>{const copy=makeDoc(d.kind,availableName(d.kind,'copy-'+d.name,ws.docs));copy.code=v.snap.code;copy.packages=v.snap.packages;copy.cells=v.snap.cells.map(c=>({...newCell(c.type,c.code)}));addDoc(copy);}),button('Restore',async()=>{if(runtime(d).busy||runtime(d).all)return;if(!await ask('Restore this version? Current source will be checkpointed.'))return;stopKernel(d);runtime(d).outputs.clear();d.output='';restore(d,v);if(sourceView?.doc===d)destroySource();destroyDocView(d);render();saveSoon();}),button('Delete',async()=>{if(!await ask('Delete this checkpoint?'))return;d.versions=d.versions.filter(x=>x!==v);history();saveSoon();}));target.append(row);
 }
}
$('history').onclick=history;$('close-history').onclick=()=>$('history-panel').hidden=true;
$('backup').onclick=async()=>{try{const json=JSON.stringify(await exportWorkspace(ws));if(new Blob([json]).size>100*1024*1024)throw Error('Backup exceeds the 100 MiB import limit. Export individual documents or remove large attachments/history.');download('littletools-python-workspace.json',json);}catch(e){status(current(),String(e),true);}};
$('import-doc').onchange=async()=>{const f=$('import-doc').files[0];$('import-doc').value='';if(!f)return;try{
 const lower=f.name.toLowerCase();
 if(f.size>(lower.endsWith('.json')?100:20)*1024*1024)throw Error('Import too large.');
 const text=await f.text();
 let raw=null;if(lower.endsWith('.json')){try{raw=JSON.parse(text);}catch{}}
 if(lower==='littletools-python-workspace.json'||(raw&&Array.isArray(raw.docs)&&[1,2].includes(raw.version))){
  const next=importWorkspace(raw);if(!await ask('Replace current workspace with this backup?'))return;if(running())throw Error('Stop current executions first.');for(const d of ws.docs){stopKernel(d);revoke(runtime(d));destroyDocView(d);}runtimes.clear();sourceModes.clear();destroySource();ws=next;render();saveSoon();
 }else if(lower.endsWith('.ipynb'))addDoc(importNotebook(JSON.parse(text),f.name));
 else if(lower.endsWith('.py')||TEXT_EXT.test(f.name)){
  if(text.length>MAX_CODE)throw Error('File exceeds 100,000 characters.');
  addDoc(makeDoc(lower.endsWith('.py')?'script':'text',f.name,text));
 }else throw Error('Unsupported file type.');
 }catch(e){status(current(),String(e).slice(0,200),true);}};
const resize=()=>{if(parent!==window)parent.postMessage({type:'littletools:height',height:Math.max(320,innerHeight)},'https://tools.chriscyanya.com');};
new ResizeObserver(resize).observe(document.querySelector('main'));
const overlayPreviousFocus=new Map();
window.addEventListener('keydown',e=>{
 const overlay={s:'scratchpad',a:'ai-help'}[e.key.toLowerCase()];
 if(parent===window||!overlay||e.isComposing||e.getModifierState('AltGraph')||!e.altKey||!e.shiftKey||e.ctrlKey||e.metaKey)return;
 e.preventDefault();e.stopPropagation();
 if(!e.repeat){
  overlayPreviousFocus.set(overlay,document.activeElement);
  parent.postMessage({type:'littletools:'+overlay+'-toggle'},'https://tools.chriscyanya.com');
 }
},true);
window.addEventListener('message',e=>{
 if(e.source!==parent||e.origin!=='https://tools.chriscyanya.com')return;
 const overlay={'littletools:scratchpad-restore-focus':'scratchpad','littletools:ai-help-restore-focus':'ai-help'}[e.data?.type];
 if(!overlay)return;
 const target=overlayPreviousFocus.get(overlay);overlayPreviousFocus.delete(overlay);
 if(target?.isConnected&&!target.closest('[hidden]'))target.focus({preventScroll:true});
});
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden')persist();});
try{ws=(await loadWorkspace())||ws;$('save-status').textContent='Saved locally';}catch(e){$('save-status').textContent='Storage unavailable · back up manually';}
ready=true;render();resize();
function previewFile(f,target,urls){
  if(/\.png$/i.test(f.name)&&f.bytes.length>=24&&[137,80,78,71,13,10,26,10].every((b,i)=>f.bytes[i]===b)){
    const dimensions=new DataView(f.bytes.buffer,f.bytes.byteOffset,f.bytes.byteLength);
    const w=dimensions.getUint32(16),h=dimensions.getUint32(20);
    if(!w||!h||w*h>16000000)return;
    const url=URL.createObjectURL(new Blob([f.bytes],{type:'image/png'}));urls.push(url);
    const img=document.createElement('img');img.className='preview';img.alt=f.name;img.src=url;target.append(img);
  }else if(/\.csv$/i.test(f.name)){
    const raw=new TextDecoder().decode(f.bytes.slice(0,32768)),rows=[];let row=[],cell='',quoted=false;
    for(let i=0;i<raw.length&&rows.length<10;i++){
      const c=raw[i];
      if(c==='"'){if(quoted&&raw[i+1]==='"'){cell+='"';i++;}else quoted=!quoted;}
      else if(!quoted&&c===','){row.push(cell);cell='';}
      else if(!quoted&&(c==='\n'||c==='\r')){if(c==='\r'&&raw[i+1]==='\n')i++;row.push(cell);rows.push(row);row=[];cell='';}
      else cell+=c;
    }
    if(rows.length<10&&(cell||row.length)&&!quoted&&f.bytes.length<=32768)rows.push([...row,cell]);
    if(!rows.length)return;
    const wrap=document.createElement('div');wrap.className='csv-preview';
    const title=document.createElement('p');title.className='muted';title.textContent=f.name+' · preview (up to 10 rows, 12 columns)';wrap.append(title);
    const table=document.createElement('table');
    for(const values of rows){const tr=table.insertRow();for(const value of values.slice(0,12))tr.insertCell().textContent=value.slice(0,500);}
    wrap.append(table);target.append(wrap);
  }
}

// Explicit read-only page context for the trusted parent. No session credentials or raw request data.
window.addEventListener('message',e=>{
 if(window===parent||e.source!==parent||e.origin!=='https://tools.chriscyanya.com'||e.data?.type!=='littletools:context-request'||typeof e.data.id!=='string'||!/^[a-f0-9-]{36}$/i.test(e.data.id))return;
 const fields=(()=>{const d=current();if(!ready||!d)return {};
 const fields={kind:d.kind};
 const bounded=(value,limit)=>{const text=String(value||'');return text.length<=limit?text:'[omitted: field too large]';};
 // Text/config tabs, attachments, inactive documents, checkpoints and generated files are excluded.
 if(d.kind==='script'){fields.source=bounded(d.code,100000);fields.output=bounded(d.output,64000);}
 else if(d.kind==='notebook'){
  if(sourceModes.has(d.id)){fields.source=bounded(sourceView?.editor.value,100000);}
  else{const visible=d.cells.filter(c=>!c.sourceHidden);fields.source=bounded(visible.map(c=>c.code).join('\n\n'),100000);fields.output=bounded(visible.filter(c=>c.type==='code').map(c=>c.output||'').join('\n\n'),64000);}
 }
 return fields;})();
 parent.postMessage({type:'littletools:context-response',id:e.data.id,fields},e.origin);
});
