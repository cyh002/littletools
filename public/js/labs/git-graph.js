import {$,el,status} from '../ui.js?v=4';
import {copyWithFallback} from './clipboard.js?v=2';
import {parseRepo} from './repotree-core.js?v=2';
import {palette,quote,sample,layout,operation,ancestors} from './git-core.js?v=2';

const NS='http://www.w3.org/2000/svg';
const svg=(name,attrs)=>{const e=document.createElementNS(NS,name);for(const [k,v] of Object.entries(attrs))e.setAttribute(k,v);return e;};
async function get(path){
  const r=await fetch('https://api.github.com/repos/'+path,{credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',signal:AbortSignal.timeout(15000),headers:{Accept:'application/vnd.github+json'}});
  if(!r.ok)throw Error(r.status===403||r.status===429?'GitHub rate limit reached. Try again later.':'GitHub HTTP '+r.status+' (public repositories only).');
  return r.json();
}
export function init(){
  let state=sample(),initial=structuredClone(state),selected=null,source=null,target=null,preview=null,history=[],repo='',branchList=[],epoch=0;
  const canvas=$('gg-canvas'),pick=$('gg-branches'),cmd=$('gg-commands'),action=$('gg-actions');
  const setMode=mode=>{for(const m of ['graph','tree']){$('gg-'+m+'-mode').hidden=m!==mode;$('gg-mode-'+m).setAttribute('aria-pressed',String(m===mode));}};
  $('gg-mode-graph').onclick=()=>setMode('graph');$('gg-mode-tree').onclick=()=>setMode('tree');
  function hashMode(){const h=location.hash.split('?')[0];if(h==='#git')setMode('graph');else if(h==='#tree'||h==='#repotree')setMode('tree');}
  window.addEventListener('hashchange',hashMode);hashMode();
  function reset(s){state=structuredClone(s);initial=structuredClone(s);selected=source=target=preview=null;history=[];draw();}
  function choose(name){if(!source){source=name;target=null;preview=null;}else if(source===name){source=target=preview=null;}else{target=name;runPreview();}draw();}
  function runPreview(){preview=null;if(!source||!target)return;try{
    const targetAncestors=ancestors(state,state.branches.find(b=>b.name===target).tip);if(![...ancestors(state,state.branches.find(b=>b.name===source).tip)].some(x=>targetAncestors.has(x)))throw Error('No common ancestor in loaded history.');
    preview=operation(state,$('gg-op').value,source,target);status('gg-status',preview.note||'Preview only; repository unchanged.');
  }catch(e){status('gg-status',e.message,true);}}
  function draw(){
    const shown=preview?.state||state, points=layout(shown),w=Math.max(340,points.length*62+110),h=Math.max(110,shown.branches.length*58+40);
    canvas.replaceChildren();const surface=el('div',undefined,'gg-surface');surface.style.width=w+'px';surface.style.height=h+'px';
    const picture=svg('svg',{width:w,height:h,'aria-hidden':'true'}),pos=new Map(points.map(p=>[p.id,p]));
    for(const p of points)for(const parent of p.parents){const q=pos.get(parent);if(q)picture.append(svg('path',{d:'M'+q.x+' '+q.y+' C'+(q.x+24)+' '+q.y+' '+(p.x-24)+' '+p.y+' '+p.x+' '+p.y,stroke:palette[p.lane],fill:'none','stroke-width':2.5}));else picture.append(svg('path',{d:'M'+Math.max(0,p.x-24)+' '+p.y+' H'+p.x,stroke:palette[p.lane],'stroke-dasharray':'3 3',fill:'none','stroke-width':2}));}
    for(const [i,b] of shown.branches.entries()){const p=pos.get(b.tip);if(!p)continue;const text=svg('text',{x:p.x,y:p.y+25,fill:palette[i],'font-size':11,'text-anchor':'middle'});text.textContent=b.name.length>18?b.name.slice(0,16)+'…':b.name;picture.append(text);}
    surface.append(picture);
    for(const p of points){const b=el('button',p.id.startsWith('preview-')?'＋':'●','gg-node secondary');b.type='button';b.style.left=p.x+'px';b.style.top=p.y+'px';b.style.color=palette[p.lane];b.title=p.message;b.setAttribute('aria-label',p.message+' '+p.id.slice(0,7));b.setAttribute('aria-pressed',String(selected===p.id));b.onclick=()=>{selected=p.id;draw();};surface.append(b);}
    canvas.append(surface);
    const labels=$('gg-labels');labels.replaceChildren();
    state.branches.forEach((b,i)=>{const button=el('button',b.name,'secondary small');button.type='button';button.style.borderColor=palette[i];button.setAttribute('aria-pressed',String(source===b.name||target===b.name));button.textContent=(source===b.name?'From: ':target===b.name?'To: ':'')+b.name+' · '+(shown.branches.find(x=>x.name===b.name)?.tip||b.tip).slice(0,7);button.draggable=true;button.onclick=()=>choose(b.name);button.ondragstart=e=>{e.dataTransfer.setData('text/plain',b.name);};button.ondragover=e=>e.preventDefault();button.ondrop=e=>{e.preventDefault();const name=e.dataTransfer.getData('text/plain');if(name!==b.name&&state.branches.some(x=>x.name===name)){source=name;target=b.name;runPreview();draw();}};labels.append(button);});
    const detail=shown.commits.find(c=>c.id===selected);
    $('gg-detail').textContent=detail?detail.id+' · '+detail.message:'Select a commit to inspect its message.';
    $('gg-summary').textContent=(state.dummy?'Sample · ':'Imported · ')+state.branches.length+' branches · '+state.commits.length+' commits'+(preview?' · preview':'');
    action.hidden=!target;cmd.value=preview?.commands||'';$('gg-copy').disabled=!cmd.value;
    $('gg-add').disabled=!state.dummy||!source||!!preview;$('gg-minus').disabled=!state.dummy||!source||!!preview;
    $('gg-undo').disabled=!preview&&!source&&!history.length;
  }
  $('gg-op').onchange=()=>{runPreview();draw();};
  $('gg-undo').onclick=()=>{if(preview||source){source=target=preview=null;draw();}else if(history.length){state=history.pop();selected=null;draw();}status('gg-status','Preview cleared.');};
  $('gg-sample').onclick=()=>{epoch++;pick.replaceChildren();$('gg-import').disabled=true;$('gg-list').disabled=false;reset(sample());status('gg-status','Sample repository.');};
  function edit(add){const b=state.branches.find(b=>b.name===source);if(!b||!state.dummy)return;
    history.push(structuredClone(state));if(add){let id='dummy-'+(state.commits.length+1);while(state.commits.some(c=>c.id===id))id+='x';state.commits.push({id,parents:[b.tip],message:'New commit'});b.tip=id;}
    else{const c=state.commits.find(c=>c.id===b.tip);if(!c||c.parents.length!==1){history.pop();status('gg-status','Cannot remove this tip.',true);return;}b.tip=c.parents[0];const keep=new Set(state.branches.flatMap(x=>[...ancestors(state,x.tip)]));state.commits=state.commits.filter(x=>keep.has(x.id));}
    draw();
  }
  $('gg-add').onclick=()=>edit(true);$('gg-minus').onclick=()=>edit(false);
  $('gg-copy').onclick=()=>copyWithFallback($('gg-copy'),cmd.value,{fallback:cmd});
  $('gg-list').onclick=async()=>{
    const token=++epoch;pick.replaceChildren();$('gg-import').disabled=true;$('gg-list').disabled=true;status('gg-status','Fetching branches…');
    try{repo=parseRepo($('gg-repo').value);const list=await get(repo+'/branches?per_page=100');if(token!==epoch)return;if(!Array.isArray(list)||!list.length)throw Error('No branches found.');branchList=list;
      list.forEach((b,i)=>{const label=el('label',undefined,'check'),cb=document.createElement('input');cb.type='checkbox';cb.value=b.name;cb.checked=b.name==='main'||(!list.some(x=>x.name==='main')&&i===0);cb.onchange=()=>{const checked=[...pick.querySelectorAll('input:checked')];if(checked.length>4)cb.checked=false;$('gg-import').disabled=!pick.querySelector('input:checked');};label.append(cb,document.createTextNode(b.name));pick.append(label);});$('gg-import').disabled=false;status('gg-status','Choose up to four branches (first 100 listed).');
    }catch(e){if(token===epoch)status('gg-status',e.message,true);}finally{if(token===epoch)$('gg-list').disabled=false;}
  };
  $('gg-import').onclick=async()=>{
    const token=++epoch,names=[...pick.querySelectorAll('input:checked')].map(x=>x.value),chosen=branchList.filter(b=>names.includes(b.name));if(!chosen.length||chosen.length>4)return;
    $('gg-import').disabled=true;$('gg-list').disabled=true;status('gg-status','Fetching recent commits…');
    try{const all=await Promise.all(chosen.map(b=>get(repo+'/commits?per_page=50&sha='+encodeURIComponent(b.commit.sha))));if(token!==epoch)return;
      const commits=new Map();for(const list of all)for(const c of list)commits.set(c.sha,{id:c.sha,parents:c.parents.map(p=>p.sha),message:c.commit.message});
      reset({dummy:false,branches:chosen.map(b=>({name:b.name,tip:b.commit.sha})),commits:[...commits.values()]});status('gg-status','Imported up to 50 recent commits per branch; dashed edges mark omitted parents.');
    }catch(e){if(token===epoch)status('gg-status',e.message,true);}finally{if(token===epoch){$('gg-import').disabled=false;$('gg-list').disabled=false;}}
  };
  draw();
}
