import {$,el,status} from '../ui.js?v=4';
import {copyWithFallback} from './clipboard.js?v=2';
import {parseRepo} from './repotree-core.js?v=2';
import {palette,quote,sample,layout,operation,ancestors,commandFor,nodeOperation} from './git-core.js?v=5';

const NS='http://www.w3.org/2000/svg';
const svg=(name,attrs)=>{const e=document.createElementNS(NS,name);for(const [k,v] of Object.entries(attrs))e.setAttribute(k,v);return e;};
async function get(path){
  const r=await fetch('https://api.github.com/repos/'+path,{credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',signal:AbortSignal.timeout(15000),headers:{Accept:'application/vnd.github+json'}});
  if(!r.ok)throw Error(r.status===403||r.status===429?'GitHub rate limit reached. Try again later.':'GitHub HTTP '+r.status+' (public repositories only).');
  return r.json();
}
export function init(){
  let state=sample(),initial=structuredClone(state),selected=null,source=null,target=null,nodeFrom=null,nodeTo=null,preview=null,history=[],repo='',branchList=[],chosenNames=new Set(),epoch=0;
  const canvas=$('gg-canvas'),pick=$('gg-branches'),cmd=$('gg-commands'),action=$('gg-actions');
  const panel=$('gg-panel'), expand=$('gg-expand');
  function setExpanded(v){panel.classList.toggle('gg-expanded',v);expand.textContent=v?'Close expanded view':'Expand';expand.setAttribute('aria-pressed',String(v));}
  expand.onclick=()=>setExpanded(!panel.classList.contains('gg-expanded'));
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&panel.classList.contains('gg-expanded')){setExpanded(false);expand.focus();}});
  const setMode=mode=>{setExpanded(false);for(const m of ['graph','tree']){$('gg-'+m+'-mode').hidden=m!==mode;$('gg-mode-'+m).setAttribute('aria-pressed',String(m===mode));}};
  $('gg-mode-graph').onclick=()=>setMode('graph');$('gg-mode-tree').onclick=()=>setMode('tree');
  function hashMode(){const h=location.hash.split('?')[0];if(h==='#git')setMode('graph');else if(h==='#tree'||h==='#repotree')setMode('tree');}
  window.addEventListener('hashchange',hashMode);hashMode();
  function reset(s){state=structuredClone(s);initial=structuredClone(s);selected=source=target=nodeFrom=nodeTo=preview=null;history=[];draw();}
  function choose(name){nodeFrom=nodeTo=null;if($('gg-op').value==='cherry-pick')$('gg-op').value='merge';if(!source){source=name;target=null;preview=null;}else if(source===name){source=target=preview=null;}else{target=name;runPreview();}draw();}
  function connectNodes(from,to){if(from===to||!state.commits.some(c=>c.id===from)||!state.commits.some(c=>c.id===to))return;source=target=null;nodeFrom=from;nodeTo=to;selected=to;runPreview();draw();}
  function chooseNode(id){selected=id;if(!state.commits.some(c=>c.id===id)){draw();return;}if(nodeFrom&&!nodeTo&&nodeFrom!==id){connectNodes(nodeFrom,id);return;}if(source&&!target){const start=state.branches.find(b=>b.name===source)?.tip;if(start&&start!==id){connectNodes(start,id);return;}}source=target=preview=null;nodeTo=null;nodeFrom=nodeFrom===id?null:id;draw();}
  function runPreview(){preview=null;if(nodeFrom&&nodeTo){preview=nodeOperation(state,$('gg-op').value,nodeFrom,nodeTo);status('gg-status',preview.note||'Preview only.',!!preview.unverified);return;}if(!source||!target)return;try{
    const targetAncestors=ancestors(state,state.branches.find(b=>b.name===target).tip);if(![...ancestors(state,state.branches.find(b=>b.name===source).tip)].some(x=>targetAncestors.has(x)))throw Error('Common ancestor outside the six-commit window.');
    preview=operation(state,$('gg-op').value,source,target);status('gg-status',preview.note||'Preview only; repository unchanged.');
  }catch(e){preview={state,commands:commandFor($('gg-op').value,source,target),unverified:true};status('gg-status',e.message+' Graph unchanged; commands only. Git will check the full history locally.',true);}}
  function draw(){
    const shown=preview?.state||state, points=layout(shown),columns=Math.max(1,...points.map(p=>p.column+1)),step=84,w=Math.max(340,columns*step+48),h=Math.max(110,shown.branches.length*76+35);
    const scroll=canvas.scrollLeft;canvas.replaceChildren();const surface=el('div',undefined,'gg-surface');surface.style.width=w+'px';surface.style.height=h+'px';
    const picture=svg('svg',{width:w,height:h,'aria-hidden':'true'}),pos=new Map(points.map(p=>[p.id,{...p,x:42+p.column*step,y:35+p.lane*76}]));
    for(const p of pos.values())for(const parent of p.parents){const q=pos.get(parent);if(q)picture.append(svg('path',{d:'M'+q.x+' '+q.y+' C'+(q.x+24)+' '+q.y+' '+(p.x-24)+' '+p.y+' '+p.x+' '+p.y,stroke:palette[p.lane],fill:'none','stroke-width':2.5}));else picture.append(svg('path',{d:'M'+Math.max(0,p.x-24)+' '+p.y+' H'+p.x,stroke:palette[p.lane],'stroke-dasharray':'3 3',fill:'none','stroke-width':2}));}
    function connect(from,to){if(from!==to&&state.branches.some(x=>x.name===from)&&state.branches.some(x=>x.name===to)){nodeFrom=nodeTo=null;source=from;target=to;if($('gg-op').value==='cherry-pick')$('gg-op').value='merge';runPreview();draw();}}
    function dragBranch(button,name){button.draggable=true;button.ondragstart=e=>{e.dataTransfer.effectAllowed='link';e.dataTransfer.setData('text/plain',name);};button.ondragover=e=>{e.preventDefault();e.dataTransfer.dropEffect='link';};button.ondrop=e=>{e.preventDefault();const raw=e.dataTransfer.getData('text/plain');if(raw.startsWith('commit:'))connectNodes(raw.slice(7),state.branches.find(b=>b.name===name)?.tip);else connect(raw,name);};}
    surface.append(picture);
    for(const p of pos.values()){const tips=shown.branches.filter(b=>b.tip===p.id),tip=tips.length===1?tips[0]:null;
      const b=el('button',p.id.startsWith('preview-')?'＋':'●','gg-node secondary');b.type='button';b.style.left=p.x+'px';b.style.top=p.y+'px';b.style.color=palette[p.lane];b.title=p.message;b.setAttribute('aria-label',p.message+' '+p.id.slice(0,7)+(tip?' · '+tip.name:''));b.dataset.commit=p.id;b.setAttribute('aria-pressed',String(selected===p.id||nodeFrom===p.id||nodeTo===p.id||tips.some(t=>t.name===source||t.name===target)));b.onclick=()=>chooseNode(p.id);
      if(state.commits.some(c=>c.id===p.id)){b.draggable=true;b.ondragstart=e=>{e.dataTransfer.effectAllowed='link';e.dataTransfer.setData('text/plain','commit:'+p.id);};b.ondragover=e=>{e.preventDefault();e.dataTransfer.dropEffect='link';b.classList.add('gg-drop');};b.ondragleave=()=>b.classList.remove('gg-drop');b.ondrop=e=>{e.preventDefault();b.classList.remove('gg-drop');const raw=e.dataTransfer.getData('text/plain');const from=raw.startsWith('commit:')?raw.slice(7):state.branches.find(x=>x.name===raw)?.tip;connectNodes(from,p.id);};b.ondragend=()=>surface.querySelectorAll('.gg-drop').forEach(x=>x.classList.remove('gg-drop'));}
      surface.append(b);
      const label=el('span',p.id.startsWith('preview-')?'new':p.id.slice(0,7),'gg-sha');label.style.left=p.x+'px';label.style.top=(p.y+22)+'px';surface.append(label);
      if(tips.length){const names=el('span',tips.map(t=>t.name).join(' · '),'gg-tip-name');names.title=names.textContent;names.style.left=p.x+'px';names.style.top=(p.y-26)+'px';surface.append(names);}
    }
    canvas.append(surface);canvas.scrollLeft=scroll;
    const labels=$('gg-labels');labels.replaceChildren();
    state.branches.forEach((b,i)=>{const button=el('button',b.name,'secondary small');button.type='button';button.style.borderColor=palette[i];button.setAttribute('aria-pressed',String(source===b.name||target===b.name));button.textContent=(source===b.name?'From: ':target===b.name?'To: ':'')+b.name;button.onclick=()=>choose(b.name);dragBranch(button,b.name);labels.append(button);});
    const detail=shown.commits.find(c=>c.id===selected);
    $('gg-detail').textContent=detail?detail.id+' · '+detail.message:'Select a commit to inspect its message.';
    $('gg-summary').textContent=(state.dummy?'Sample · ':'Imported · ')+state.branches.length+' branches · '+state.commits.length+' commits'+(preview?(preview.unverified?' · commands only':' · preview'):'');
    $('gg-connection').textContent=nodeFrom?(nodeFrom.slice(0,12)+(nodeTo?' → '+nodeTo.slice(0,12):' → select another commit')):source?(source+(target?' → '+target:' → select another branch')):'';
    $('gg-op').querySelector('[value=cherry-pick]').disabled=!nodeTo;action.hidden=!target&&!nodeTo;cmd.value=preview?.commands||'';$('gg-copy').disabled=!cmd.value;
    $('gg-add').hidden=$('gg-minus').hidden=!state.dummy;
    $('gg-add').disabled=!state.dummy||!state.branches.some(b=>b.name===source||b.tip===nodeFrom)||!!preview;$('gg-minus').disabled=!state.dummy||!state.branches.some(b=>b.name===source||b.tip===nodeFrom)||!!preview;
    $('gg-undo').disabled=!preview&&!source&&!nodeFrom&&!history.length;
  }
  $('gg-op').onchange=()=>{runPreview();draw();};
  $('gg-undo').onclick=()=>{if(preview||source||nodeFrom){source=target=nodeFrom=nodeTo=selected=preview=null;draw();}else if(history.length){state=history.pop();selected=null;draw();}status('gg-status','Preview cleared.');};
  $('gg-sample').onclick=()=>{epoch++;chosenNames.clear();branchList=[];pick.replaceChildren();$('gg-filter').hidden=true;$('gg-import').disabled=true;$('gg-list').disabled=false;reset(sample());status('gg-status','Sample repository.');};
  function edit(add){const b=state.branches.find(b=>b.name===source||b.tip===nodeFrom);if(!b||!state.dummy)return;
    history.push(structuredClone(state));if(add){let id='dummy-'+(state.commits.length+1);while(state.commits.some(c=>c.id===id))id+='x';state.commits.push({id,parents:[b.tip],message:'New commit'});b.tip=id;}
    else{const c=state.commits.find(c=>c.id===b.tip);if(!c||c.parents.length!==1){history.pop();status('gg-status','Cannot remove this tip.',true);return;}b.tip=c.parents[0];const keep=new Set(state.branches.flatMap(x=>[...ancestors(state,x.tip)]));state.commits=state.commits.filter(x=>keep.has(x.id));}
    if(nodeFrom){nodeFrom=b.tip;selected=b.tip;}draw();
  }
  $('gg-add').onclick=()=>edit(true);$('gg-minus').onclick=()=>edit(false);
  $('gg-copy').onclick=()=>copyWithFallback($('gg-copy'),cmd.value,{fallback:cmd});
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
    const token=++epoch,names=[...chosenNames],chosen=branchList.filter(b=>names.includes(b.name));if(!chosen.length||chosen.length>4)return;
    $('gg-import').disabled=true;$('gg-list').disabled=true;status('gg-status','Fetching recent commits…');
    try{const all=await Promise.all(chosen.map(b=>get(repo+'/commits?per_page=6&sha='+encodeURIComponent(b.commit.sha))));if(token!==epoch)return;
      const commits=new Map();for(const list of all)for(const c of list)commits.set(c.sha,{id:c.sha,parents:c.parents.map(p=>p.sha),message:c.commit.message});
      reset({dummy:false,branches:chosen.map(b=>({name:b.name,tip:b.commit.sha})),commits:[...commits.values()]});$('gg-import-details').open=false;status('gg-status','Imported up to six recent commits per branch. Dashed edges mark older history.');
    }catch(e){if(token===epoch)status('gg-status',e.message,true);}finally{if(token===epoch){$('gg-import').disabled=false;$('gg-list').disabled=false;}}
  };
  draw();
}
