import {$,el,status} from '../ui.js?v=4';
import {copyWithFallback} from './clipboard.js?v=2';
import {parseRepo} from './repotree-core.js?v=2';
import {palette,sample,layout,ancestors} from './git-core.js?v=10';
import {plan,options,initialHead,headId,containingBranches} from './git-plan.js?v=7';
import {timeline,at,navigate,record,recordable,exportStep,exportSequence,todoExport,MAX_STEPS} from './git-timeline.js?v=2';

const NS='http://www.w3.org/2000/svg';
const svg=(name,attrs)=>{const e=document.createElementNS(NS,name);for(const [k,v] of Object.entries(attrs))e.setAttribute(k,v);return e;};
async function get(path){
  const r=await fetch('https://api.github.com/repos/'+path,{credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',signal:AbortSignal.timeout(15000),headers:{Accept:'application/vnd.github+json'}});
  if(!r.ok)throw Error(r.status===403||r.status===429?'GitHub rate limit reached. Try again later.':'GitHub HTTP '+r.status+' (public repositories only).');
  return r.json();
}
const empty=()=>({ids:[],to:null,branchName:null,targetBranch:null,branchOnly:false});

export function init(){
  let state=initialHead(sample()),log=timeline(state),selection=empty(),selected=null,preview=null,multi=false,repo='',branchList=[],chosenNames=new Set(),epoch=0;
  const short=id=>{if(!id)return '';const m=id.match(/^preview-(\d+)(x*)$/);if(!m)return id.slice(0,7);const n=Number(m[1]);return (state.dummy&&n<=26?String.fromCharCode(96+n):'P'+n)+m[2];};
  const canvas=$('gg-canvas'),pick=$('gg-branches'),cmd=$('gg-commands'),action=$('gg-actions'),op=$('gg-op'),panel=$('gg-panel'),expand=$('gg-expand');
  const branchAt=name=>state.branches.find(b=>b.name===name);
  const original=id=>state.commits.some(c=>c.id===id);
  const sameSelection=(a,b)=>a.length===b.length&&a.every(x=>b.includes(x));
  function setExpanded(v){panel.classList.toggle('gg-expanded',v);expand.textContent=v?'Close expanded view':'Expand';expand.setAttribute('aria-pressed',String(v));}
  expand.onclick=()=>setExpanded(!panel.classList.contains('gg-expanded'));
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&panel.classList.contains('gg-expanded')){setExpanded(false);expand.focus();}});
  const setMode=mode=>{setExpanded(false);for(const m of ['graph','tree']){$('gg-'+m+'-mode').hidden=m!==mode;$('gg-mode-'+m).setAttribute('aria-pressed',String(m===mode));}};
  $('gg-mode-graph').onclick=()=>setMode('graph');$('gg-mode-tree').onclick=()=>setMode('tree');
  function hashMode(){const h=location.hash.split('?')[0];if(h==='#git')setMode('graph');else if(h==='#tree'||h==='#repotree')setMode('tree');}
  window.addEventListener('hashchange',hashMode);hashMode();
  function clear(){selection=empty();selected=null;preview=null;multi=false;op.replaceChildren();$('gg-value').value='';}
  function reset(s){log=timeline(s);state=structuredClone(at(log));clear();draw();}
  function selectOptions(preferred=''){
    const list=options(state,selection);op.replaceChildren();
    const none=el('option','Choose action…');none.value='';op.append(none);
    for(const [value,label] of list){const item=el('option',label);item.value=value;op.append(item);}
    op.value=list.some(x=>x[0]===preferred)?preferred:'';
    $('gg-value').value='';$('gg-context-branch').replaceChildren();
    refreshInputs(true);
    runPreview();
  }
  function refreshInputs(resetValue=false){
    const kind=op.value,id=selection.ids[0];
    const named=['create','tag','untag','rename','commit','amend','reword'].includes(kind);
    $('gg-value-wrap').hidden=!named;
    $('gg-value-label').textContent=['create','rename'].includes(kind)?'Branch name':['tag','untag'].includes(kind)?'Tag name':'Commit message';
    if(resetValue&&named){const c=state.commits.find(x=>x.id===id);$('gg-value').value=kind==='create'?'git-plan-'+short(id):kind==='rename'?selection.branchName:kind==='commit'?'New commit':kind==='amend'||kind==='reword'?c?.message||'':kind==='tag'?'checkpoint-'+short(id):'';}
    $('gg-reset-wrap').hidden=kind!=='reset';
    $('gg-parent-wrap').hidden=kind!=='revert-merge';
    if(kind==='revert-merge'){const input=$('gg-parent'),c=state.commits.find(x=>x.id===id);input.replaceChildren();c.parents.forEach((p,i)=>{const item=el('option','Parent '+(i+1)+' · '+short(p));item.value=String(i+1);input.append(item);});}
    const candidateOps=['revert','revert-merge','drop','reword','squash-commits','fixup','reorder','commit','amend','reset','restore','revert-range','fast-forward'];
    const candidates=candidateOps.includes(kind)&&!selection.branchOnly&&!selection.branchName?containingBranches(state,[...selection.ids,...(kind==='reorder'?[selection.to]:[])]).filter(b=>!['commit','amend','reset','restore','revert-range','fast-forward'].includes(kind)||b.tip===id):[];
    const context=$('gg-context-branch'),previous=context.value;
    context.replaceChildren();const blank=el('option','Select branch…');blank.value='';context.append(blank);
    candidates.forEach(b=>{const item=el('option',b.name);item.value=b.name;context.append(item);});
    context.value=candidates.some(b=>b.name===previous)?previous:candidates.some(b=>b.name===state.head.branch)?state.head.branch:candidates.length===1?candidates[0].name:'';
    $('gg-context-wrap').hidden=candidates.length<2;
  }
  function runPreview(){
    preview=null;const kind=op.value;
    if(kind){
      try{preview=plan(state,kind,{...selection,branchName:selection.branchName||$('gg-context-branch').value||null,value:$('gg-value').value,resetMode:$('gg-reset-mode').value,parent:Number($('gg-parent').value||1)});status('gg-status',preview.note||'Preview only; repository unchanged.',!!preview.unverified);}
      catch(e){status('gg-status',e.message,true);}
    }else status('gg-status','');
  }
  function changed(preferred=''){preview=null;selectOptions(preferred);draw();}
  function connect(ids,to,sourceBranch=null,targetBranch=null,preferred=''){
    ids=[...new Set(ids)].filter(original);if(!ids.length||!original(to)||ids.includes(to))return;
    selection={ids,to,branchName:sourceBranch,targetBranch,branchOnly:false};selected=to;multi=false;
    const available=options(state,selection);changed(preferred||available[0]?.[0]||'');if(preferred&&!available.some(x=>x[0]===preferred))status('gg-status','That operation does not apply to this selection.',true);
  }
  function chooseNode(id,event){
    selected=id;if(!original(id)){draw();return;}
    if(multi||event?.shiftKey||event?.ctrlKey||event?.metaKey){
      const ids=selection.ids.includes(id)?selection.ids.filter(x=>x!==id):[...selection.ids,id];selection={...empty(),ids};changed();return;
    }
    if(selection.ids.length&&!selection.to&&!selection.ids.includes(id)){connect(selection.ids,id,selection.branchOnly?selection.branchName:null);return;}
    selection={...empty(),ids:selection.ids.length===1&&selection.ids[0]===id&&!selection.to?[]:[id]};changed();
  }
  function chooseBranch(name){
    const b=branchAt(name);if(!b)return;
    if(selection.ids.length&&!selection.to&&!selection.ids.includes(b.tip)){connect(selection.ids,b.tip,selection.branchOnly?selection.branchName:null,name);return;}
    selection={...empty(),ids:[b.tip],branchName:name,branchOnly:true};selected=b.tip;changed();
  }
  function chooseHead(id,name=null){
    if(!original(id))return;selection={...empty(),ids:[id],branchName:name,branchOnly:!!name};selected=id;multi=false;changed('checkout');
  }
  function payload(e){try{return JSON.parse(e.dataTransfer.getData('application/x-littletools-git')||e.dataTransfer.getData('text/plain'));}catch{return null;}}
  function draggable(button,data){
    button.draggable=true;button.ondragstart=e=>{const raw=JSON.stringify(data);e.dataTransfer.effectAllowed='link';e.dataTransfer.setData('application/x-littletools-git',raw);e.dataTransfer.setData('text/plain',raw);};
    button.ondragend=()=>canvas.querySelectorAll('.gg-drop').forEach(x=>x.classList.remove('gg-drop'));
  }
  function droppable(button,fn){
    button.ondragover=e=>{e.preventDefault();e.stopPropagation();e.dataTransfer.dropEffect='link';button.classList.add('gg-drop');};
    button.ondragleave=()=>button.classList.remove('gg-drop');
    button.ondrop=e=>{e.preventDefault();e.stopPropagation();button.classList.remove('gg-drop');const data=payload(e);if(data)fn(data);};
  }
  function dropOn(data,id,name=null,gap=false){
    if(data.type==='head'){chooseHead(id,name);return;}
    if(data.type==='branch'){const b=branchAt(data.name);if(b)connect([b.tip],id,b.name,name,gap?'reorder':'');return;}
    if(data.type==='commits')connect(data.ids,id,null,name,gap?'reorder':'');
  }
  function draw(){
    const shown=initialHead(preview?.state||state),basePoints=layout(state),baseLanes=new Map(basePoints.map(p=>[p.id,p.lane]));
    // Retain old nodes in the display only, so removed reachability is visible.
    const all=new Map(state.commits.map(c=>[c.id,c]));shown.commits.forEach(c=>all.set(c.id,c));
    const reachable=new Set([...shown.branches.map(b=>b.tip),...shown.tags.map(t=>t.tip),headId(shown)].filter(Boolean).flatMap(id=>[...ancestors({...shown,commits:[...all.values()]},id)]));
    const graph={...shown,commits:[...all.values()],laneHints:baseLanes};
    const points=layout(graph),columns=Math.max(1,...points.map(p=>p.column+1)),available=canvas.clientWidth||340,step=Math.max(54,Math.min(84,Math.floor((available-72)/Math.max(1,columns-1)))),w=Math.max(available,72+(columns-1)*step),h=Math.max(135,(Math.max(0,...points.map(p=>p.lane))+1)*100+28);
    const scroll=canvas.scrollLeft;canvas.replaceChildren();const surface=el('div',undefined,'gg-surface');surface.style.width=w+'px';surface.style.height=h+'px';
    const picture=svg('svg',{width:w,height:h,'aria-hidden':'true'}),pos=new Map(points.map(p=>[p.id,{...p,x:36+p.column*step,y:55+p.lane*100}]));
    const color=p=>palette[p.lane%palette.length];
    for(const p of pos.values())for(const parent of p.parents){const q=pos.get(parent),faded=!reachable.has(p.id);if(q)picture.append(svg('path',{d:'M'+q.x+' '+q.y+' C'+(q.x+24)+' '+q.y+' '+(p.x-24)+' '+p.y+' '+p.x+' '+p.y,stroke:color(p),opacity:faded?.28:1,'stroke-dasharray':faded?'4 4':'none',fill:'none','stroke-width':2.5}));else picture.append(svg('path',{d:'M'+Math.max(0,p.x-24)+' '+p.y+' H'+p.x,stroke:color(p),'stroke-dasharray':'3 3',opacity:faded?.28:1,fill:'none','stroke-width':2}));}
    surface.append(picture);
    for(const p of pos.values()){
      const tips=shown.branches.filter(b=>b.tip===p.id),tags=shown.tags.filter(t=>t.tip===p.id),isNew=!original(p.id),isHead=headId(shown)===p.id;
      const b=el('button',isNew?'＋':'●','gg-node secondary');b.type='button';b.style.left=p.x+'px';b.style.top=p.y+'px';b.style.color=p.rewritten?'#a855c9':color(p);b.title=p.message;b.dataset.commit=p.id;b.setAttribute('aria-label',p.message+' '+short(p.id)+(isHead?' · simulated HEAD':'')+(tips.length?' · '+tips.map(t=>t.name).join(', '):''));b.setAttribute('aria-pressed',String(selection.ids.includes(p.id)||selection.to===p.id));b.classList.toggle('gg-head-node',isHead);b.classList.toggle('gg-faded',!reachable.has(p.id));b.classList.toggle('gg-new',p.id.startsWith('preview-'));b.onclick=e=>chooseNode(p.id,e);
      if(!isNew){draggable(b,{type:'commits',get ids(){return selection.ids.includes(p.id)&&selection.ids.length>1?selection.ids:[p.id];}});droppable(b,data=>dropOn(data,p.id));}
      surface.append(b);
      const label=el('span',short(p.id),'gg-sha');label.style.left=p.x+'px';label.style.top=(p.y+21)+'px';if(!reachable.has(p.id))label.classList.add('gg-faded');surface.append(label);
      if(p.equivalent){const same=el('span','≈ '+short(p.equivalent),'gg-equivalent');same.style.left=p.x+'px';same.style.top=(p.y+37)+'px';same.title='Intended content equivalent to '+p.equivalent+' if the local operation succeeds; not verified';surface.append(same);}
      if(p.origin&&p.rewritten){const ghost=el('span','↻ '+short(p.origin),'gg-equivalent');ghost.style.left=p.x+'px';ghost.style.top=(p.y+37)+'px';ghost.title='Rewritten from '+p.origin;surface.append(ghost);}
      if(tips.length||tags.length){
        const names=el('div',undefined,'gg-tip-name');names.style.left=p.x+'px';names.style.top=(p.y-25)+'px';
        for(const t of tips){const live=branchAt(t.name)?.tip===p.id;
          const name=el(live?'button':'span',t.name,live?'secondary gg-tip-button':'gg-tip-preview');name.title=t.name;
          if(live){name.type='button';name.dataset.branch=t.name;name.setAttribute('aria-label','Branch '+t.name+' at '+short(p.id));name.onclick=()=>chooseBranch(t.name);draggable(name,{type:'branch',name:t.name});droppable(name,data=>dropOn(data,p.id,t.name));}
          names.append(name);
        }
        for(const t of tags)names.append(el('span','◆ '+t.name,'gg-tip-preview'));
        surface.append(names);
      }
      if(isHead){const pin=el('button','⌖ HEAD','gg-head-pin secondary');pin.type='button';pin.style.left=p.x+'px';pin.style.top=(p.y-48)+'px';pin.title='Simulated '+(shown.head.branch?'HEAD on '+shown.head.branch:'detached HEAD')+'; drag onto a commit or branch';pin.setAttribute('aria-label',pin.title);draggable(pin,{type:'head'});pin.onclick=()=>status('gg-status','Drag HEAD to a commit or branch, or choose Checkout.');surface.append(pin);}
      if(!isNew){const gap=el('span','⋮','gg-insert');gap.style.left=(p.x-36)+'px';gap.style.top=p.y+'px';gap.title='Drop a commit here to move it before this node';droppable(gap,data=>dropOn(data,p.id,null,true));surface.append(gap);}
    }
    droppable(surface,data=>{
      if(data.type==='commits'&&data.ids.length===1&&original(data.ids[0])){selection={...empty(),ids:data.ids};selected=data.ids[0];changed('create');}
      if(data.type==='branch'){const b=branchAt(data.name);if(b){selection={...empty(),ids:[b.tip],branchName:b.name,branchOnly:true};selected=b.tip;changed('commit');}}
    });
    canvas.append(surface);canvas.scrollLeft=scroll;
    if(preview){const pin=pos.get(headId(shown));if(pin&&(pin.x+34>scroll+available||pin.x-34<scroll))canvas.scrollLeft=Math.max(0,pin.x-available/2);}
    const labels=$('gg-labels');labels.replaceChildren();
    for(const [i,b] of state.branches.entries()){const updated=shown.branches.find(x=>x.name===b.name),button=el('button',b.name,'secondary small');button.type='button';button.style.borderColor=palette[i%palette.length];button.setAttribute('aria-pressed',String(selection.branchName===b.name||selection.targetBranch===b.name));button.textContent=(shown.head.branch===b.name?'⌖ ':'')+b.name;button.classList.toggle('gg-removed',!updated);button.onclick=()=>chooseBranch(b.name);draggable(button,{type:'branch',name:b.name});droppable(button,data=>dropOn(data,b.tip,b.name));labels.append(button);}
    const detail=shown.commits.find(c=>c.id===selected)||state.commits.find(c=>c.id===selected);
    $('gg-detail').textContent=detail?detail.id+' · '+detail.message:'Select a commit to inspect it. Drag HEAD to check out.';
    $('gg-summary').textContent=(state.dummy?'Sample · ':'Imported · ')+state.branches.length+' branches · '+state.commits.length+' commits'+(log.cursor?' · step '+log.cursor:'')+(preview?(preview.unverified?' · commands only':' · preview'):'');
    const from=selection.branchOnly?selection.branchName:selection.ids.map(short).join(', ');
    $('gg-connection').textContent=from?(from+(selection.to?' → '+short(selection.to):'')):'';
    $('gg-multi').setAttribute('aria-pressed',String(multi));$('gg-multi').textContent=multi?'Done selecting ('+selection.ids.length+')':'Select multiple';
    action.hidden=!selection.ids.length;$('gg-result').hidden=!op.value;
    let stepCommand=preview?.commands||'',canApply=recordable(preview,op.value)&&log.cursor<MAX_STEPS;
    if(canApply){try{stepCommand=exportStep(state,preview,op.value);}catch(e){canApply=false;status('gg-status',e.message,true);}}
    cmd.value=stepCommand;$('gg-copy').disabled=!cmd.value;
    const todo=todoExport(preview?.todo);
    $('gg-todo-wrap').hidden=!preview?.todo;$('gg-todo').value=todo.text;$('gg-copy-todo').disabled=!preview?.todo;
    $('gg-todo-label').textContent=todo.dynamic?'Run in the same shell to print the resolved interactive rebase todo':'Replace interactive rebase todo with these lines';
    $('gg-head-apply').hidden=!canApply;$('gg-head-apply').textContent=preview?.unverified?'Record command':'Apply to simulation';
    $('gg-apply-note').textContent=canApply&&log.cursor<log.entries.length-1?'Applying here replaces the later operations.':!canApply&&preview?.commands&&!preview.unverified?'Operation cannot be added to this plan.':preview?.unverified&&!canApply?'Unknown graph outcome: copy the command separately.':'';
    drawHistory();
    const selectedTip=state.branches.find(b=>b.name===selection.branchName||b.tip===selection.ids[0]);
    $('gg-add').hidden=$('gg-minus').hidden=!state.dummy||!selectedTip||!!preview;
    $('gg-add').disabled=!state.dummy||!selectedTip||!!preview;$('gg-minus').disabled=!state.dummy||!selectedTip||!!preview;
    $('gg-undo').disabled=!preview&&!selection.ids.length;
  }
  $('gg-multi').onclick=()=>{multi=!multi;if(multi&&selection.to){selection={...empty(),ids:selection.ids};changed();}else draw();};
  op.onchange=()=>{refreshInputs(true);runPreview();draw();};
  for(const id of ['gg-value','gg-reset-mode','gg-parent','gg-context-branch'])$(id).oninput=()=>{runPreview();draw();};
  function go(index){log=navigate(log,index);state=structuredClone(at(log));clear();draw();status('gg-status','Viewing operation '+log.cursor+' of '+(log.entries.length-1)+'.');}
  function drawHistory(){
    const list=$('gg-history-list');list.replaceChildren();
    log.entries.forEach((entry,i)=>{
      const b=el('button',String(i)+'. '+entry.label,'secondary gg-history-step');b.type='button';b.setAttribute('aria-current',i===log.cursor?'step':'false');b.classList.toggle('gg-future',i>log.cursor);
      b.title=entry.note||'Initial graph';b.onclick=()=>go(i);list.append(b);
    });
    $('gg-history').hidden=log.entries.length===1;
    $('gg-history-count').textContent=log.cursor+' / '+(log.entries.length-1);
    $('gg-history-back').disabled=log.cursor===0;$('gg-history-next').disabled=log.cursor===log.entries.length-1;
    $('gg-sequence').value=exportSequence(log);$('gg-copy-sequence').disabled=!log.cursor;$('gg-sequence-wrap').hidden=!log.cursor;
  }
  function applyResult(result,kind,label){
    try{log=record(log,result,kind,label);state=structuredClone(at(log));clear();draw();status('gg-status','Operation '+log.cursor+' recorded. Nothing executed.');}
    catch(e){status('gg-status',e.message,true);}
  }
  $('gg-head-apply').onclick=()=>{if(!recordable(preview,op.value))return;const label=op.selectedOptions[0]?.textContent+' · '+(selection.branchOnly?selection.branchName:selection.ids.map(short).join(', '))+(selection.to?' → '+short(selection.to):'')+(!$('gg-value-wrap').hidden&&$('gg-value').value?' · '+$('gg-value').value.slice(0,60):'');applyResult(preview,op.value,label);};
  $('gg-history-back').onclick=()=>go(log.cursor-1);$('gg-history-next').onclick=()=>go(log.cursor+1);
  $('gg-copy-sequence').onclick=()=>copyWithFallback($('gg-copy-sequence'),$('gg-sequence').value,{fallback:$('gg-sequence')});
  $('gg-undo').onclick=()=>{clear();draw();status('gg-status','Preview cleared. Recorded history unchanged.');};
  $('gg-sample').onclick=()=>{if(log.entries.length>1&&!confirm('Start a new sample and discard the current operation history?'))return;epoch++;chosenNames.clear();branchList=[];pick.replaceChildren();$('gg-filter').hidden=true;$('gg-import').disabled=true;$('gg-list').disabled=false;reset(sample());status('gg-status','Sample repository.');};
  function edit(add){
    const b=state.branches.find(b=>b.name===selection.branchName||b.tip===selection.ids[0]);if(!b||!state.dummy)return;
    if(add){selection={...empty(),ids:[b.tip],branchName:b.name,branchOnly:true};selected=b.tip;changed('commit');}
    else{const c=state.commits.find(c=>c.id===b.tip);if(!c||c.parents.length!==1||!original(c.parents[0])){status('gg-status','Cannot remove this tip.',true);return;}connect([b.tip],c.parents[0],b.name,null,'reset');}
  }
  $('gg-add').onclick=()=>edit(true);$('gg-minus').onclick=()=>edit(false);
  $('gg-copy').onclick=()=>copyWithFallback($('gg-copy'),cmd.value,{fallback:cmd});
  $('gg-copy-todo').onclick=()=>copyWithFallback($('gg-copy-todo'),$('gg-todo').value,{fallback:$('gg-todo')});
  function renderBranches(){
    const filter=$('gg-filter').value.trim().toLowerCase();pick.replaceChildren();
    const visible=branchList.filter(b=>chosenNames.has(b.name)||b.name.toLowerCase().includes(filter));
    for(const b of visible){const label=el('label',undefined,'check'),cb=document.createElement('input');cb.type='checkbox';cb.value=b.name;cb.checked=chosenNames.has(b.name);cb.disabled=!cb.checked&&chosenNames.size>=4;cb.onchange=()=>{if(cb.checked)chosenNames.add(b.name);else chosenNames.delete(b.name);renderBranches();};label.append(cb,document.createTextNode(b.name));pick.append(label);}
    $('gg-import').disabled=!chosenNames.size;$('gg-count').textContent=chosenNames.size+'/4 selected';
  }
  $('gg-filter').oninput=renderBranches;
  $('gg-list').onclick=async()=>{
    const token=++epoch;chosenNames.clear();pick.replaceChildren();$('gg-import').disabled=true;$('gg-list').disabled=true;status('gg-status','Fetching branches…');
    try{repo=parseRepo($('gg-repo').value);const [meta,list]=await Promise.all([get(repo),get(repo+'/branches?per_page=100')]);if(token!==epoch)return;if(!Array.isArray(list)||!list.length)throw Error('No branches found.');branchList=list;
      if(!list.some(x=>x.name===meta.default_branch)){const d=await get(repo+'/branches/'+encodeURIComponent(meta.default_branch));if(token!==epoch)return;branchList=[d,...list];}
      branchList.sort((a,b)=>Number(b.name===meta.default_branch)-Number(a.name===meta.default_branch));chosenNames.add(meta.default_branch);$('gg-filter').hidden=false;$('gg-filter').value='';renderBranches();status('gg-status','Choose up to four branches (default branch plus first 100 listed).');
    }catch(e){if(token===epoch)status('gg-status',e.message,true);}finally{if(token===epoch)$('gg-list').disabled=false;}
  };
  $('gg-import').onclick=async()=>{
    const token=++epoch,names=[...chosenNames],chosen=branchList.filter(b=>names.includes(b.name));if(!chosen.length||chosen.length>4)return;if(log.entries.length>1&&!confirm('Import a new graph and discard the current operation history?'))return;
    $('gg-import').disabled=true;$('gg-list').disabled=true;status('gg-status','Fetching recent commits…');
    try{const all=await Promise.all(chosen.map(b=>get(repo+'/commits?per_page=6&sha='+encodeURIComponent(b.commit.sha))));if(token!==epoch)return;
      const commits=new Map();for(const list of all)for(const c of list)commits.set(c.sha,{id:c.sha,parents:c.parents.map(p=>p.sha),message:c.commit.message});
      reset({dummy:false,branches:chosen.map(b=>({name:b.name,tip:b.commit.sha})),commits:[...commits.values()]});$('gg-import-details').open=false;status('gg-status','Imported up to six recent commits per branch. Dashed edges mark older history.');
    }catch(e){if(token===epoch)status('gg-status',e.message,true);}finally{if(token===epoch){$('gg-import').disabled=false;$('gg-list').disabled=false;}}
  };
  draw();
  let lastWidth=canvas.clientWidth;new ResizeObserver(()=>{const width=canvas.clientWidth;if(width&&width!==lastWidth){lastWidth=width;draw();}}).observe(canvas);
}
