import {treeCommands} from './git-core.js?v=10';
import { copyWithFallback as copyWithFeedback } from './clipboard.js?v=2';
import { $, el,  status, download } from '../ui.js?v=4';
import { parseRepo, parseLines, renderTree, githubLines, markdownTree, annotatedRows, checkNote, serializeRows, annotatedTree, subtreeEnd, parentIndex, moveBefore, readProject } from './repotree-core.js?v=2';

const example = 'src/\n  index.js\n  lib/\n    util.js\nREADME.md\npackage.json';
async function github(url, signal) {
  const response=await fetch(url,{credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',cache:'no-store',signal,headers:{Accept:'application/vnd.github+json'}});
  if (!response.ok) throw Error(response.status===403||response.status===429?'GitHub rate limit or access denied. Try again later.':response.status===404?'Public repository or branch not found.':'GitHub returned HTTP '+response.status+'.');
  const reader=response.body.getReader(), decoder=new TextDecoder();
  let size=0, body='';
  try {
    while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>2000000)throw Error('GitHub response exceeds the import limit.');body+=decoder.decode(value,{stream:true});}
    return JSON.parse(body+decoder.decode());
  } finally { await reader.cancel().catch(()=>{}); }
}
const storageKey='littletools.tree.project.v1';
export function init() {
  const root=$('rt-root'), editor=$('rt-editor'), output=$('rt-output'), run=$('rt-import'), repo=$('rt-repo'), branch=$('rt-branch');
  const copy=$('rt-copy'), md=$('rt-markdown'), tree=$('rt-nodes'), name=$('rt-name'), note=$('rt-note'), include=$('rt-include'), remember=$('rt-remember');
  const controls=['rt-name','rt-rename','rt-note','rt-add-file','rt-add-folder','rt-delete','rt-indent','rt-outdent','rt-up','rt-down','rt-copy','rt-markdown','rt-shell','rt-json','rt-save'].map($);
  let controller, rows=[], rootNote='', selected=-1, rendered='', valid=true, drag=-1;
  const data=()=>({version:1,root:root.value,rootNote,rows});
  function persist(){
    if(!remember.checked||!valid)return;
    try{localStorage.setItem(storageKey,JSON.stringify(data()));status('rt-storage-status','Saved in this browser.');}
    catch{status('rt-storage-status','Local storage unavailable or full. Save JSON instead.',true);}
  }
  function pathFor(index){
    if(index<0)return root.value||'project/';
    const parts=[rows[index].name];
    for(let p=parentIndex(rows,index);p>=0;p=parentIndex(rows,p))parts.unshift(rows[p].name.replace(/\/$/,'')+'/');
    return parts.join('');
  }
  function preview(){
    rendered=annotatedTree(root.value,rows,rootNote,include.checked);
    output.textContent=rendered;
  }
  function select(index,focus=false){
    selected=index;
    for(const b of tree.querySelectorAll('button[data-node]'))b.setAttribute('aria-pressed',String(Number(b.dataset.node)===index));
    const entry=index<0?{name:root.value,note:rootNote}:rows[index];
    if(!entry)return;
    if(name.value!==entry.name)name.value=entry.name;
    if(note.value!==entry.note)note.value=entry.note;
    $('rt-path').textContent=pathFor(index);
    $('rt-delete').disabled=index<0||!valid;
    $('rt-indent').disabled=index<0||!valid;
    $('rt-outdent').disabled=index<0||!valid||rows[index].depth===0;
    $('rt-up').disabled=index<0||!valid;
    $('rt-down').disabled=index<0||!valid;
    if(focus)tree.querySelector('button[data-node="'+index+'"]')?.focus();
  }
  function draw(){
    valid=true;for(const c of controls)c.disabled=false;
    selected=Math.max(-1,Math.min(selected,rows.length-1));
    const lines=renderTree(root.value,rows).split('\n');
    const fragment=document.createDocumentFragment();
    for(let i=-1;i<rows.length;i++){
      const entry=i<0?{name:root.value,note:rootNote}:rows[i];
      const button=el('button',undefined,'secondary rt-node');
      button.type='button';button.dataset.node=String(i);
      button.draggable=i>=0;
      const text=el('span',lines[i+1],'rt-node-line');
      button.append(text);
      if(entry.note){const badge=el('span','✎','rt-note-mark');badge.title='Has description';badge.setAttribute('aria-label','Has description');button.append(badge);}
      button.onclick=()=>select(i);
      button.addEventListener('dragstart',e=>{drag=i;e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',String(i));});
      button.addEventListener('dragend',()=>{drag=-1;for(const b of tree.querySelectorAll('.rt-drop'))b.classList.remove('rt-drop');});
      button.addEventListener('dragover',e=>{if(drag>=0&&i>=0&&drag!==i&&parentIndex(rows,drag)===parentIndex(rows,i)){e.preventDefault();e.dataTransfer.dropEffect='move';button.classList.add('rt-drop');}});
      button.addEventListener('dragleave',()=>button.classList.remove('rt-drop'));
      button.addEventListener('drop',e=>{e.preventDefault();button.classList.remove('rt-drop');const moved=moveBefore(rows,drag,i);drag=-1;if(moved)commit(moved.rows,moved.index,true);});
      fragment.append(button);
    }
    tree.replaceChildren(fragment);select(selected);
    preview();
    status('rt-status',rows.length+' entries · '+(rows.filter(r=>r.note).length+Number(Boolean(rootNote)))+' annotated');
    persist();
  }
  function cancel(){
    if(controller){controller.abort();controller=undefined;run.disabled=false;status('rt-import-status','Import cancelled.');}
  }
  function commit(next,index=selected,focus=false){
    try{const encoded=serializeRows(next);const checked=annotatedRows(encoded);cancel();rows=checked;editor.value=encoded;selected=index;draw();if(focus)select(selected,true);return true;}
    catch(e){status('rt-status',e.message,true);return false;}
  }
  function replaceProject(project){
    const checked=readProject(project);
    cancel();root.value=checked.root;rootNote=checked.rootNote;rows=checked.rows;selected=-1;editor.value=serializeRows(rows);draw();
  }
  const discard=()=>!(rootNote||rows.some(r=>r.note))||window.confirm('Replace this tree and its descriptions? Save JSON first if you want to keep them.');
  function rawChanged(){
    cancel();
    try{rows=annotatedRows(editor.value);draw();}
    catch(e){valid=false;for(const c of controls)c.disabled=true;tree.replaceChildren();output.textContent='Fix the raw editor to preview the tree.';status('rt-status',e.message,true);}
  }
  editor.addEventListener('input',rawChanged);
  root.addEventListener('input',()=>{cancel();if(valid)draw();});
  for(const field of [repo,branch])field.addEventListener('input',cancel);
  function rename(){
    const value=name.value.trim();
    if(!value||/[\u0000-\u001f\u007f]/.test(value)){status('rt-status','Enter a nonempty name without control characters.',true);return;}
    if(selected<0){root.value=value.slice(0,160);draw();return;}
    const next=rows.map((r,i)=>i===selected?{...r,name:value}:r);
    commit(next);
  }
  $('rt-rename').onclick=rename;
  name.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();rename();}});
  note.addEventListener('input',()=>{
    const value=note.value;
    try{checkNote(value);if(selected<0){rootNote=value;cancel();draw();}else commit(rows.map((r,i)=>i===selected?{...r,note:value}:r));}
    catch(e){status('rt-status',e.message,true);}
  });
  include.addEventListener('change',()=>{if(valid)preview();});
  function add(folder){
    if(!valid)return;
    const i=selected;
    const child=i>=0&&(rows[i].name.endsWith('/')||subtreeEnd(rows,i)>i+1);
    const depth=i<0?0:rows[i].depth+(child?1:0);
    const at=i<0?rows.length:subtreeEnd(rows,i);
    const base=folder?'folder':'file', suffix=folder?'/':'.txt';
    const next=rows.slice();
    let n=1,label=base+suffix;
    while(rows.some(r=>r.name===label))label=base+'-'+(++n)+suffix;
    next.splice(at,0,{depth,name:label,note:''});
    if(commit(next,at)){name.focus();name.select();}
  }
  $('rt-add-file').onclick=()=>add(false);
  $('rt-add-folder').onclick=()=>add(true);
  $('rt-delete').onclick=()=>{
    if(selected<0||!valid)return;
    const end=subtreeEnd(rows,selected), count=end-selected;
    if(!window.confirm('Delete '+count+' selected entr'+(count===1?'y':'ies')+' and their descriptions?'))return;
    const next=rows.slice();next.splice(selected,count);commit(next,Math.min(selected,next.length-1),true);
  };
  function edit(action,index=selected,raw=false){
    if(index<0||!valid)return;
    const d=rows[index].depth,end=subtreeEnd(rows,index),next=rows.slice();
    let target=index;
    if(action==='indent'){
      let prev=index-1;while(prev>=0&&rows[prev].depth>d)prev--;
      if(prev<0||rows[prev].depth!==d)return;
      for(let i=index;i<end;i++)next[i]={...rows[i],depth:rows[i].depth+1};
    }else if(action==='outdent'){
      const parent=parentIndex(rows,index);
      if(parent<0)return;
      const parentEnd=subtreeEnd(rows,parent),block=next.splice(index,end-index).map(r=>({...r,depth:r.depth-1}));
      target=parentEnd-block.length;next.splice(target,0,...block);
    }else if(action==='up'){
      let prev=index-1;while(prev>=0&&rows[prev].depth>d)prev--;
      if(prev<0||rows[prev].depth!==d)return;
      const moved=moveBefore(rows,index,prev);if(!moved)return;
      if(commit(moved.rows,moved.index,!raw)&&raw)focusRaw(moved.index);return;
    }else if(action==='down'){
      if(end>=rows.length||rows[end].depth!==d)return;
      const moved=moveBefore(rows,end,index);if(!moved)return;
      target=index+subtreeEnd(rows,end)-end;
      if(commit(moved.rows,target,!raw)&&raw)focusRaw(target);return;
    }else return;
    if(commit(next,target,!raw)&&raw)focusRaw(target);
  }
  function focusRaw(index){const lines=editor.value.split('\n');const pos=lines.slice(0,index).reduce((n,s)=>n+s.length+1,0)+lines[index].length;editor.focus();editor.setSelectionRange(pos,pos);}
  for(const action of ['indent','outdent','up','down'])$('rt-'+action).onclick=()=>edit(action);
  editor.addEventListener('keydown',e=>{
    const index=editor.value.slice(0,editor.selectionStart).split('\n').filter(s=>s.trim()).length-1;
    if(e.key==='Escape'){e.preventDefault();$('rt-raw').querySelector('summary').focus();return;}
    if(e.key==='Tab'&&!e.ctrlKey&&!e.altKey&&!e.metaKey){e.preventDefault();edit(e.shiftKey?'outdent':'indent',index,true);}
    else if(e.altKey&&(e.key==='ArrowUp'||e.key==='ArrowDown')){e.preventDefault();edit(e.key==='ArrowUp'?'up':'down',index,true);}
    else if(e.key==='Enter'&&!e.ctrlKey&&!e.metaKey&&!e.altKey){
      const start=editor.selectionStart,end=editor.selectionEnd,line=editor.value.slice(0,start).split('\n').at(-1),indent=line.match(/^[ \t]*/)[0];
      if(line.includes('\t# '))return;
      e.preventDefault();if(editor.value.length-(end-start)+indent.length+1>720000)return;
      editor.setRangeText('\n'+indent,start,end,'end');rawChanged();
    }
  });
  copy.onclick=()=>copyWithFeedback(copy,rendered,{fallback:$('rt-manual')});
  $('rt-shell').onclick=()=>{try{copyWithFeedback($('rt-shell'),treeCommands(root.value,rows),{fallback:$('rt-manual')});}catch(e){status('rt-status',e.message,true);}};
  md.onclick=()=>copyWithFeedback(md,markdownTree(rendered),{fallback:$('rt-manual')});
  $('rt-json').onclick=()=>copyWithFeedback($('rt-json'),JSON.stringify(data(),null,2),{fallback:$('rt-manual')});
  $('rt-save').onclick=()=>download('tree-project.json',JSON.stringify(data(),null,2),'application/json');
  $('rt-load').addEventListener('change',async e=>{
    const file=e.target.files?.[0];e.target.value='';if(!file)return;
    try{if(file.size>3000000)throw Error('Project JSON exceeds 3 MB.');const project=readProject(JSON.parse(await file.text()));if(discard())replaceProject(project);}
    catch(err){status('rt-status',err.message,true);}
  });
  remember.addEventListener('change',()=>{try{if(remember.checked){if(valid)persist();}else{localStorage.removeItem(storageKey);status('rt-storage-status','Local copy removed.');}}catch{status('rt-storage-status','Local storage unavailable.',true);}});
  $('rt-example').onclick=()=>{if(discard())replaceProject({version:1,root:'project/',rootNote:'Example project',rows:parseLines(example).map((r,i)=>({...r,note:i===0?'Application source code':i===1?'Application entry point':''}))});};
  $('rt-clear').onclick=()=>{if(!discard())return;replaceProject({version:1,root:'project/',rootNote:'',rows:[]});repo.value='';branch.value='';status('rt-import-status','');};
  run.onclick=async()=>{
    cancel();
    let repoName;
    try{repoName=parseRepo(repo.value);}catch(e){status('rt-import-status',e.message,true);return;}
    const active=new AbortController();controller=active;run.disabled=true;
    const timeout=setTimeout(()=>active.abort(),12000);
    status('rt-import-status','Fetching public repository…');
    try{
      const base='https://api.github.com/repos/'+repoName.split('/').map(encodeURIComponent).join('/');
      let ref=branch.value.trim();
      if(!ref){const meta=await github(base,active.signal);ref=meta.default_branch;}
      if(typeof ref!=='string'||!ref||ref.length>200||/[\u0000-\u001f\u007f]/.test(ref))throw Error('Invalid branch name.');
      const result=githubLines(await github(base+'/git/trees/'+encodeURIComponent(ref)+'?recursive=1',active.signal));
      if(controller!==active||active.signal.aborted)return;
      if(!discard()){status('rt-import-status','Import cancelled; existing project retained.');return;}
      controller=undefined;run.disabled=false;
      replaceProject({version:1,root:repoName.split('/')[1]+'/',rootNote:'',rows:parseLines(result)});
      status('rt-import-status','Imported '+repoName+' · '+ref+'. Select any component to annotate.');
    }catch(e){if(controller===active)status('rt-import-status',active.signal.aborted?'GitHub import timed out.':e.message,true);}
    finally{clearTimeout(timeout);if(controller===active){controller=undefined;run.disabled=false;}}
  };
  window.addEventListener('hashchange',()=>{if(!['#tree','#repotree'].includes(location.hash.split('?')[0]))cancel();});
  try{
    const saved=localStorage.getItem(storageKey);
    if(saved){const project=readProject(JSON.parse(saved));remember.checked=true;replaceProject(project);return;}
  }catch{status('rt-storage-status','Could not restore local project. Load a saved JSON instead.',true);}
  replaceProject({version:1,root:'project/',rootNote:'Example project',rows:parseLines(example).map((r,i)=>({...r,note:i===0?'Application source code':i===1?'Application entry point':''}))});
}
