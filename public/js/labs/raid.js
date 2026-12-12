import {layouts,MAX_DRIVES,health,capacity,perf,recommendedNetwork,speedRating,protectionRating,memory,startScrub,topology,members,locate,compatible,addDisk,assign,setSpare,dissolve,addRole,diskAction,replace,activateSpare,extend,canExtend,canAdd,combine,replaceWith,canReplace,returnSpare,canReturn,selectParity,addParity,canAddParity,step,totals} from './nas-model.js?v=5';
const $=id=>document.getElementById('ra-'+id);
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
const fmt=(n,d=1)=>Number(n).toLocaleString('en-US',{maximumFractionDigits:d});
const colors=['#548eea','#b878db','#27ae99','#d47c43','#ad83f0','#70a84f','#dc7194','#438cb7','#a29c47','#a57758','#6a83cf','#cf647a'];
const labels={online:'Online',offline:'Disconnected',failed:'Failed',rebuilding:'Rebuilding',distributed:'Distributed spare',copyback:'Copyback',reserved:'Expansion pending'};
const ssdIcon='<svg viewBox="0 0 36 40" aria-hidden="true"><rect x="2" y="2" width="32" height="36" rx="4" fill="#242831" stroke="#87909d"/><rect x="8" y="8" width="20" height="18" rx="2" fill="#161a20" stroke="#aab1bd"/><path d="M12 32h12M12 35h12" stroke="#87909c" stroke-width="2"/></svg>';
const icon='<svg viewBox="0 0 36 40" aria-hidden="true"><rect x="2" y="2" width="32" height="36" rx="4" fill="#242831" stroke="#87909d"/><circle cx="18" cy="16" r="10" fill="#161a20" stroke="#aab1bd"/><circle cx="18" cy="16" r="3" fill="#aab1bd"/><path d="M29 29L19 17" stroke="#b9c2cf" stroke-width="2"/><path d="M7 33H29" stroke="#87909c" stroke-width="2"/></svg>';
const short=t=>({unraid0:'Unraid array · no parity',unraid1:'Unraid array · 1 parity',unraid2:'Unraid array · 2 parity',bsingle:'Btrfs Single',b0:'Btrfs RAID 0',b1:'Btrfs RAID 1',b1c3:'Btrfs RAID 1C3',b1c4:'Btrfs RAID 1C4',b10:'Btrfs RAID 10',span:'JBOD span',zstripe:'Stripe',zmirror:'Mirror',raidz1:'RAIDZ1',raidz2:'RAIDZ2',raidz3:'RAIDZ3',draid1:'dRAID1',draid2:'dRAID2',draid3:'dRAID3',raid01:'RAID 0+1'})[t]||'RAID '+t.slice(4);
const isZ=p=>layouts[p.pool.type].z;
const standalone=p=>p.pool.type==='zstripe'&&p.pool.groups.length===1&&p.pool.groups[0].disks.length===1;
const name=p=>standalone(p)?'ZFS '+p.id+' · Standalone':isZ(p)?'ZFS '+p.id:short(p.pool.type)+' · '+p.id;
const hue=p=>p.id<=colors.length?colors[p.id-1]:'hsl('+((p.id*137.508)%360).toFixed(2)+' 62% '+(p.id%2?45:64)+'%)';
const allGroups=p=>[...p.pool.groups,...p.pool.aux];
const role=g=>g.dedup?'Dedup':g.role?({cache:'L2ARC',log:'SLOG',special:'Special'})[g.role]:short(g.type);
const button=(text,fn,cls='secondary small')=>{const b=el('button',text,cls);b.type='button';b.onclick=fn;return b;};
const val=(id,min,max)=>{const e=$(id),v=Number(e.value);if(!e.value.trim()||!Number.isFinite(v)||v<min||v>max)throw Error('Invalid '+id+' value.');return v;};
function metric(label,value){const n=el('div',undefined,'rc-metric');n.append(el('span',label),el('strong',value));return n;}
function verdict(label,value,note,tone='neutral'){
 const n=el('div',undefined,'rc-verdict');n.dataset.tone=tone;
 n.append(el('span',label,'rc-verdict-label'),el('strong',value),el('span',note,'rc-verdict-note'));return n;
}
function storageBar(usable,raw,free=0){
 const bar=el('div',undefined,'rc-storage-bar');bar.setAttribute('role','img');
 bar.setAttribute('aria-label',fmt(usable)+' TB usable, '+fmt(free)+' TB unallocated, '+fmt(Math.max(0,raw-usable-free))+' TB other capacity');
 for(const [kind,v] of [['usable',usable],['free',free]]){const seg=el('span');seg.dataset.kind=kind;seg.style.width=(raw?Math.min(100,Math.max(0,v/raw*100)):0)+'%';bar.append(seg);}return bar;
}
function capacityResult(usable,raw,free=0,accessible=usable){
 const n=el('div',undefined,'rc-capacity');const head=el('div',undefined,'rc-capacity-head');
 head.append(el('strong',fmt(usable)+' TB usable'),el('span',fmt(raw)+' TB raw','rc-verdict-note'));n.append(head,storageBar(usable,raw,free));
 const details=el('div',undefined,'rc-capacity-labels');
 details.append(el('span',fmt(raw?usable/raw*100:0,0)+'% of raw capacity'));
 if(free>0)details.append(el('span',fmt(free)+' TB unallocated'));
 const other=Math.max(0,raw-usable-free);if(other>.0001)details.append(el('span',fmt(other)+' TB redundancy / other'));
 if(Math.abs(accessible-usable)>.0001){const lost=el('strong',fmt(accessible)+' TB accessible');lost.dataset.tone='bad';details.append(lost);}
 n.append(details);return n;
}
function speedResult(label,v,random=false){
 const r=speedRating(v,random);return verdict(label,r.label,fmt(v,0)+(random?' IOPS':' MB/s · 10 GB in ~'+fmt(10000/v,1)+' s'),r.tone);
}
export function init(){
 let t=topology(),selected=new Set(),inspect=null,groupRefs=[],lastGroup=null,lastTap=null,touchPinned=false,touchInput=false,pointerBusy=false,redrawAfter=0,baseline=null,recording=false,records=[],preview=null,live=null,multi=false,anchor=null,modifierHeld=false,history=[],events=[],timer=null,activeMenu=null,dragId=null,ramPrefs={ram:16,workload:'home',apps:0,cache:null,block:128,unique:null,dedup:false,ecc:false};
 const report=msg=>$('message').textContent=msg;
 const opts=()=>({fill:val('fill',1,100)/100,speed:val('speed',1,50000)});
 const stop=()=>{if(timer!==null){clearInterval(timer);timer=null;}};
 const settingKeys=['media','read','write','iops','network','speed','fill','auto'];
 function snapshot(){return {t:structuredClone(t),selected:[...selected],inspect:inspect?{...inspect}:null,groupRefs:structuredClone(groupRefs),base:baseline?structuredClone(baseline.t):null,events:[...events],settings:Object.fromEntries(settingKeys.map(k=>[k,k==='auto'?$(k).checked:$(k).value])),ram:structuredClone(ramPrefs)};}
 function restore(s){touchPinned=false;lastTap=null;t=structuredClone(s.t);selected=new Set(s.selected);inspect=s.inspect?{...s.inspect}:null;groupRefs=structuredClone(s.groupRefs||[]);events=[...s.events];for(const [k,v] of Object.entries(s.settings||{})){if(k==='auto')$(k).checked=v;else $(k).value=v;}if(s.ram)ramPrefs=structuredClone(s.ram);baseline=s.base?{...s,t:structuredClone(s.base),base:null,selected:[],groupRefs:[],inspect:null,events:[]}:null;}
 function record(msg){if(!recording)return;if(records.length>=160){recording=false;report('Recording limit (160 events) reached. Export or clear history to continue.');return;}records.push({message:msg,state:snapshot()});}
 function transitions(before,msg){
  const notes=[];
  for(const p of t.pools){const old=before.t.pools.find(x=>x.id===p.id);if(!old)continue;const h=health(p.pool),prev=health(old.pool);
   if(h.state!==prev.state)notes.push(name(p)+': '+({ONLINE:'healthy',DEGRADED:'degraded',FAULTED:'unavailable','PARTIAL UNAVAILABLE':'some data unavailable',LOST:'DATA LOST','PARTIAL LOSS':'data lost on affected disks'})[h.state]+'.');
   const j=p.pool.job,oj=old.pool.job;
   if(j&&!oj)notes.push(jobName(j,p)+' started.');
   if(!j&&oj&&!h.lost)notes.push(jobName(oj,p)+(msg.includes('failed')?' interrupted.':' completed.'));
   if(!j&&oj&&h.lost)notes.push('Recovery stopped: data lost.');
  }
  return [msg,...notes].join(' ');
 }
 function jobName(j,p){return ({repair:p.pool.type.startsWith('unraid')?'Parity rebuild':p.pool.type.startsWith('b')?'Device rebuild':'Resilver',expand:'RAIDZ expansion',scrub:p.pool.type.startsWith('unraid')?'Parity check':'Scrub',balance:'Btrfs balance',clear:'Disk clearing',parityBuild:'Parity sync',spareReturn:'Spare replacement / resilver'})[j.kind]||j.kind;}

 function save(s){history.push(s);if(history.length>30)history.shift();}
 function log(msg){events.unshift(msg);events=events.slice(0,30);}
 function act(msg,fn,{keep=false}={}){
  if(preview!==null){report('Return to live or branch from this snapshot first.');return false;}
  const before=snapshot();
  try{if(!fn()){restore(before);report('Unavailable for this selection or state.');draw();return false;}save(before);touchPinned=false;lastTap=null;lastGroup=null;const sentence=transitions(before,msg);log(sentence);record(sentence);if(!keep)activeMenu=null;report(sentence);draw();return true;}
  catch(e){restore(before);report(e.message);draw();return false;}
 }
 // Lifecycle operations populate the starting layout atomically with the requested action.
 // The pre-action snapshot remains available for Undo and restoring the starting layout.
 function lifecycle(fn){if(t.mode==='design'){baseline=snapshot();t.mode='simulate';}return fn();}
 function liveModel(){const copy=structuredClone(t);copy.mode='simulate';return copy;}
 function selectedIds(){return [...selected].sort((a,b)=>a-b);}
 function clearPin(){touchPinned=false;lastTap=null;lastGroup=null;}
 function selection(ids,view=null){selected=new Set(ids);inspect=view;groupRefs=view?[view]:[];if(!ids.length){clearPin();multi=false;}activeMenu=null;report('');draw();}
 const refIds=r=>{const p=t.pools.find(x=>x.id===r.pid);return p?(r.g===null?allGroups(p):[allGroups(p)[r.g]]).filter(Boolean).flatMap(g=>g.disks.map(d=>d.id)):[];};
 function syncRefs(){
  groupRefs=groupRefs.filter(r=>{const ids=refIds(r);return ids.length&&ids.every(id=>selected.has(id));});
  inspect=groupRefs.length===1&&refIds(groupRefs[0]).length===selected.size?groupRefs[0]:null;
 }
 // Touch clicks can replace their DOM node between taps. Track object identity,
 // not a native dblclick event, and never run destructive desktop gestures on touch.
 function tapGesture(key,e,ensure){
  const touch=e&&(e.pointerType==='touch'||e.sourceCapabilities?.firesTouchEvents||touchInput&&e.detail>0);
  if(!touch){lastTap=null;return false;}
  touchInput=true;lastGroup=null;
  const now=performance.now(),second=lastTap?.key===key&&now-lastTap.at<=500;
  if(second){lastTap=null;if(!multi&&!touchPinned){touchPinned=true;ensure();}report('');draw();return true;}
  lastTap={key,at:now};return false;
 }
 function choose(id,e){
  if(tapGesture('disk:'+id,e,()=>{selected=new Set([id]);groupRefs=[];inspect=null;anchor=id;}))return;
  const additive=e.ctrlKey||e.metaKey||multi||touchPinned;
  if(e.shiftKey&&anchor!==null){const order=[...$('bays').querySelectorAll('[data-disk]')].map(b=>Number(b.dataset.disk));const a=order.indexOf(anchor),b=order.indexOf(id);if(a>=0&&b>=0)for(const x of order.slice(Math.min(a,b),Math.max(a,b)+1))selected.add(x);}
  else if(additive){selected.has(id)?selected.delete(id):selected.add(id);anchor=id;}
  else{selected=!inspect&&selected.size===1&&selected.has(id)?new Set():new Set([id]);anchor=id;groupRefs=[];}
  syncRefs();activeMenu=null;report('');draw();if(!touchInput)$('bays').querySelector('[data-disk="'+id+'"]')?.focus({preventScroll:true});
 }
 function groupView(p,g=null,e=null){
  const ref={pid:p.id,g:g?allGroups(p).indexOf(g):null},ids=refIds(ref),key=ref.pid+':'+ref.g;
  if(tapGesture('group:'+key,e,()=>{selected=new Set(ids);groupRefs=[ref];inspect=ref;}))return;
  if(g&&e&&!touchInput&&!e.ctrlKey&&!e.metaKey&&!multi&&!touchPinned&&t.mode==='design'&&preview===null&&lastGroup?.key===key&&performance.now()-lastGroup.at<420){lastGroup=null;ungroup(p,ref.g);return;}
  lastGroup=g&&e&&!touchInput?{key,at:performance.now()}:null;
  if(e&&(e.ctrlKey||e.metaKey||multi||touchPinned)){
   const has=groupRefs.some(r=>r.pid===ref.pid&&(r.g===ref.g||r.g===null));
   if(has){for(const id of ids)selected.delete(id);}
   else{groupRefs=groupRefs.filter(r=>r.pid!==ref.pid||r.g!==null&&ref.g!==null);groupRefs.push(ref);for(const id of ids)selected.add(id);}
   syncRefs();report('');draw();return;
  }
  selection(ids,ref);
 }
 function ungroup(p,g=null){act('Dissolved into unallocated disks.',()=>{if(!dissolve(t,p.id,g))return false;selected.clear();groupRefs=[];inspect=null;return true;});}
 function fieldEdit(host,label,value,onSave,{min=.001,max=1000,step='any'}={}){
  host.replaceChildren();const wrap=el('label',label,'rc-inline');const input=el('input');input.type='number';input.min=min;input.max=max;input.step=step;input.value=value;wrap.append(input);
  const commit=()=>{const v=Number(input.value);if(!input.value.trim()||!Number.isFinite(v)||v<min||v>max){input.reportValidity();report('Enter a value from '+min+' to '+max+'.');return;}onSave(v);};
  host.append(wrap,button('Apply',commit),button('Cancel',()=>{activeMenu=null;draw();}));input.onkeydown=e=>{if(e.key==='Enter')commit();if(e.key==='Escape'){activeMenu=null;draw();}};input.focus();input.select();
 }
 function newDrive(){act('Added a 4 TB JBOD drive.',()=>{if(!addDisk(t,4))return false;selected=new Set([t.next-1]);inspect=null;groupRefs=[];return true;});}
 function dropInto(targetId,fromId){
  if(preview!==null||targetId===fromId)return;
  const target=locate(t,targetId),source=locate(t,fromId);
  if(!target.p||!source.free||source.d.state!=='online'){report('Select an online unallocated drive and a compatible member.');return;}
  if(source.d.spare){act('Hot spare D'+fromId+' activated.',()=>activateSpare(t,targetId,fromId,opts()));return;}
  if(target.d.activeSpare&&canReturn(t,targetId,fromId)){act('Replacing active spare D'+targetId+'.',()=>returnSpare(t,targetId,fromId,opts()));return;}
  if(['failed','offline'].includes(target.d.state)){act('Replacing D'+targetId+' with D'+fromId+'.',()=>replaceWith(t,targetId,fromId,opts()));return;}
  if(canExtend(liveModel(),targetId,fromId)){act('Extending '+name(target.p)+' with D'+fromId+'.',()=>lifecycle(()=>extend(t,targetId,fromId,opts())));return;}
  report('No supported extension for this selection. Add a matching vdev, or select a missing member for replacement.');
 }
 function bay(d,p=null,g=null){
  const b=button('',e=>choose(d.id,e),'rc-drive');b.dataset.disk=d.id;b.dataset.state=d.state;
  const h=p?health(p.pool):null,cat=!!h?.unavailable||!!h?.lost&&!h.partial;
  const bad=cat||p?.pool.lostIds?.includes(d.id)||['failed','offline'].includes(d.state),warn=['rebuilding','copyback','distributed','reserved'].includes(d.state)||h?.state==='DEGRADED';
  b.dataset.tone=bad?'bad':warn?'warn':'ok';
  b.style.setProperty('--member',p?hue(p):d.spare?'#d5a52e':'#69717d');if(d.role)b.dataset.role=d.role;
  b.setAttribute('aria-pressed',String(selected.has(d.id)));b.dataset.pinned=String((touchPinned||multi)&&selected.has(d.id));
  const membership=p?name(p)+(g?.z?' · '+role(g):''):d.spare?'Hot spare':'JBOD';
  b.setAttribute('aria-label','D'+d.id+', '+fmt(d.size)+' TB, '+membership+', '+(cat?'pool unavailable':labels[d.state]));
  const graphic=el('span',undefined,'rc-drive-icon');graphic.innerHTML=$('media').value==='ssd'?ssdIcon:icon;
  const pending=d.state==='reserved'?t.pools.find(p=>p.pool.job?.physicalId===d.id)?.pool.job:null;
  b.append(el('span','D'+d.id,'rc-drive-id'),graphic,el('strong',fmt(d.size)+' TB','rc-drive-size'),el('span',(bad?'✕':warn?'⚠':'✓')+(d.state==='rebuilding'||d.state==='copyback'?' '+fmt(d.progress*100,0)+'%':pending?' '+fmt(pending.elapsed/pending.seconds*100,0)+'%':''),'rc-drive-status'));
  if(d.role||d.activeSpare)b.append(el('span',d.role==='parity'?'Parity':d.activeSpare?'Spare in use':'Data','rc-drive-role'));if(d.state==='offline'||d.state==='failed')b.title=labels[d.state];
  b.draggable=preview===null&&!touchInput&&!p&&d.state==='online';
  b.ondragstart=e=>{dragId=d.id;e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',String(d.id));};
  b.ondragend=()=>{dragId=null;};
  b.ondragover=e=>{if(dragId!==null&&p){e.preventDefault();e.dataTransfer.dropEffect='move';}};
  b.ondrop=e=>{e.preventDefault();if(dragId!==null)dropInto(d.id,dragId);dragId=null;};
  return b;
 }
 function drawCanvas(){
  const frag=document.createDocumentFragment(),vdevs=t.pools.filter(isZ).flatMap(p=>allGroups(p).map((g,i)=>({p,g,i})));
  const flat=members(t).filter(d=>!vdevs.some(v=>v.g.disks.some(x=>x.id===d.id))).sort((a,b)=>a.id-b.id);
  // Ordinary arrays/spares/JBOD share one flat canvas, no group wrappers.
  for(const d of flat){const {p,g}=locate(t,d.id);frag.append(bay(d,p,g));}
  for(const {p,g,i} of vdevs){
   const v=el('div',undefined,'rc-vdev');v.style.setProperty('--member',hue(p));v.dataset.vdev=p.id+'-'+i;
   v.dataset.selected=String(groupRefs.some(r=>r.pid===p.id&&(r.g===i||r.g===null)));v.dataset.pinned=String((touchPinned||multi)&&v.dataset.selected==='true');
   const header=button('ZFS '+p.id+' · '+(standalone(p)?'Standalone':role(g)),e=>groupView(p,g,e),'rc-vdev-label');
   header.setAttribute('aria-pressed',v.dataset.selected);v.onclick=e=>{if(e.target===v||e.target.classList.contains('rc-vdev-drives'))groupView(p,g,e);};
   const row=el('div',undefined,'rc-vdev-drives');for(const d of g.disks)row.append(bay(d,p,g));
   v.append(header,row);frag.append(v);
  }
  const plus=button('+',newDrive,'rc-add');plus.id='ra-add';plus.disabled=preview!==null||members(t).length>=MAX_DRIVES;plus.setAttribute('aria-label','Add 4 TB drive');plus.append(el('span','Add drive'));frag.append(plus);
  $('bays').replaceChildren(frag);
  const legend=[$('legend')];legend[0].replaceChildren();
  const chip=(text,c,fn,pressed=false)=>{const b=button(text,fn,'rc-chip');b.style.setProperty('--member',c);b.setAttribute('aria-pressed',String(pressed));legend[0].append(b);};
  if(t.free.some(d=>!d.spare))chip('Unallocated','#69717d',()=>selection(t.free.filter(d=>!d.spare&&d.state!=='reserved').map(d=>d.id)));
  if(t.free.some(d=>d.spare))chip('Hot spare','#d5a52e',()=>selection(t.free.filter(d=>d.spare).map(d=>d.id)));
  for(const p of t.pools)chip(name(p)+(health(p.pool).state==='ONLINE'?'':' · '+health(p.pool).state.toLowerCase()),hue(p),e=>groupView(p,null,e),groupRefs.some(r=>r.pid===p.id&&r.g===null));
 }
 function drawOverview(){
  const v=totals(t),host=$('overview');host.replaceChildren();delete host.dataset.tone;
  // For one allocated pool its capacity belongs with its own verdicts, not repeated here.
  const totalOnly=t.pools.length!==1||v.unallocated>0||v.spare>0||Math.abs(v.raw-(t.pools[0]?capacity(t.pools[0].pool).physical:0))>.0001;
  host.hidden=!totalOnly;
  if(!totalOnly)return;
  if(!t.pools.length){host.append(verdict('Available drives',fmt(v.unallocated)+' TB ready','Select drives to create a storage pool.'));return;}
  const cap=capacityResult(v.usable,v.raw,v.unallocated,v.accessible);
  host.append(el('strong','All storage · '+members(t).length+' drives'),cap);
 }
 function allocationMenu(host,ids,target=null){
  const options=compatible(t,ids).filter(o=>target===null||canAdd(t,target,o)),list=el('div',undefined,'rc-actions');
  const perform=(o,dc=3,ds=1)=>act((target?'Added matching vdev to ZFS '+target:'Created '+o.label)+'.',()=>{if(!assign(t,ids,o.type,o.width,target,dc,ds))return false;const p=target?t.pools.find(p=>p.id===target):t.pools.at(-1);multi=false;inspect={pid:p.id,g:null};groupRefs=[inspect];selected=new Set(allGroups(p).flatMap(g=>g.disks.map(d=>d.id)));return true;});
  const addOption=o=>{const standaloneLabel=target===null&&ids.length===1&&(o.type==='zstripe'||o.type==='bsingle');const b=button(standaloneLabel?(o.type==='zstripe'?'JBOD · single-disk ZFS':'JBOD · single-disk Btrfs'):(target?'Add ':'')+short(o.type),()=>perform(o));b.dataset.layout=o.type;b.dataset.target=target??'new';return b;};
  const ordinary=options.filter(o=>!o.type.startsWith('draid'));
  if(t.platform==='unraid'&&target===null){
   for(const [prefix,title] of [['unraid','Native array'],['b','Btrfs pool'],['zfs','ZFS pool']]){const os=ordinary.filter(o=>prefix==='zfs'?layouts[o.type].z:o.type.startsWith(prefix));if(os.length){const row=el('div',undefined,'rc-layout-family');row.append(el('span',title,'muted'));const a=el('div',undefined,'rc-actions');for(const o of os)a.append(addOption(o));row.append(a);list.append(row);}}
  }else for(const o of ordinary)list.append(addOption(o));
  const dr=options.filter(o=>o.type.startsWith('draid'));
  if(dr.length){const d=el('details');d.append(el('summary','Advanced dRAID'));const a=el('div',undefined,'rc-actions');for(const o of dr)a.append(addOption(o));d.append(a);
   const fields=el('div',undefined,'rc-fields'),pick=el('label','Parity layout'),type=el('select');for(const o of dr){const op=el('option',short(o.type));op.value=o.type;type.append(op);}pick.append(type);fields.append(pick);
   const cols=el('label','Data columns'),dc=el('input');dc.type='number';dc.min=1;dc.max=ids.length-2;dc.value=3;cols.append(dc);const sp=el('label','Distributed spares'),ds=el('input');ds.type='number';ds.min=0;ds.max=ids.length-2;ds.value=1;sp.append(ds);fields.append(cols,sp);d.append(fields,button('Create custom dRAID',()=>{if(dc.checkValidity()&&ds.checkValidity()&&dc.value&&ds.value)perform({type:type.value,width:ids.length,label:short(type.value)},Number(dc.value),Number(ds.value));}));host.append(d);}
  if(list.children.length)host.append(list);
 }
 function contextual(){
  const host=$('context'),ids=selectedIds(),xs=ids.map(id=>locate(t,id)).filter(x=>x.d),sim=t.mode==='simulate';
  host.replaceChildren();host.hidden=!xs.length||modifierHeld||preview!==null;if(host.hidden)return;
  const ip=inspect?t.pools.find(p=>p.id===inspect.pid):null;
  const head=el('div',undefined,'rc-context-head');head.append(el('strong',ip?name(ip)+(inspect.g!==null?' · '+role(allGroups(ip)[inspect.g]):''):groupRefs.length>1?groupRefs.length+' storage objects selected':xs.length===1?'D'+xs[0].d.id+' · '+fmt(xs[0].d.size)+' TB · '+labels[xs[0].d.state]:xs.length+' drives selected'),button('Clear',()=>selection([])));host.append(head);
  const actions=el('div',undefined,'rc-actions');host.append(actions);
  const free=xs.filter(x=>x.free&&x.d.state==='online'&&!x.d.spare).map(x=>x.d.id),allFree=free.length===xs.length;
  if(allFree){
   if(xs.length===1){const d=xs[0].d;actions.append(button('Edit size',()=>fieldEdit(actions,'Capacity (TB)',d.size,v=>act('Updated unallocated D'+d.id+' capacity.',()=>{d.size=v;return true;}))));}
   allocationMenu(host,free);
   for(const p of t.pools.filter(p=>isZ(p)&&health(p.pool).state==='ONLINE'&&!p.pool.job)){
    const d=el('details');d.append(el('summary','Add to '+name(p)));allocationMenu(d,free,p.id);const roles=el('div',undefined,'rc-actions');
    if(t.platform==='truenas'){
     if(free.length===1&&setSpare(structuredClone(t),free,true,p.id))roles.append(button('Hot spare for '+name(p),()=>act('Assigned D'+free[0]+' as hot spare for '+name(p)+'.',()=>setSpare(t,free,true,p.id))));
     for(const r of ['cache','log','special','dedup'])if(addRole(structuredClone(t),free,p.id,r))roles.append(button('Add '+({cache:'L2ARC',log:'SLOG',special:'special vdev',dedup:'dedup vdev'})[r],()=>act('Added '+r+' device.',()=>addRole(t,free,p.id,r))));
    }
    if(roles.children.length)d.append(roles);if(d.children.length>1)host.append(d);
   }
  }
  if(xs.every(x=>x.free&&x.d.spare&&x.d.state==='online'))actions.append(button('Return to unallocated',()=>act('Unassigned hot spare.',()=>setSpare(t,ids,false))));
  if(groupRefs.length>=2&&t.mode==='design'&&combine(structuredClone(t),groupRefs))actions.append(button('Combine into ZFS pool',()=>act('Combined matching staged vdevs into a pool.',()=>{if(!combine(t,groupRefs))return false;multi=false;inspect=null;groupRefs=[];return true;})));
  const occupied=xs.filter(x=>x.p);
  if(free.length===1&&occupied.length){
   const f=free[0],p=occupied[0].p,same=occupied.every(x=>x.p===p);
   const g=occupied[0].g,id=occupied[0].d.id;
   if(same&&canAddParity(liveModel(),p.id,f))actions.append(button('Add parity D'+f,()=>act('Adding parity D'+f+'.',()=>lifecycle(()=>addParity(t,p.id,f,opts())))));
   if(same&&occupied.every(x=>x.g===g)&&canExtend(liveModel(),id,f))actions.append(button(isZ(p)?g.kind==='parity'?'Extend '+role(g):'Attach mirror member':'Extend '+name(p),()=>act('Extending with D'+f+'.',()=>lifecycle(()=>extend(t,id,f,opts())))));
   if(occupied.length===1){
    const d=occupied[0].d;
    if(canReturn(t,d.id,f))actions.append(button('Replace active spare',()=>act('Replacing active spare D'+d.id+'.',()=>returnSpare(t,d.id,f,opts()))));
    if(canReplace(t,d.id,locate(t,f).d.size))actions.append(button('Replace with D'+f,()=>act('Replacing D'+d.id+' with D'+f+'.',()=>replaceWith(t,d.id,f,opts()))));
   }
  }
  if(free.length&&groupRefs.length===1&&occupied.length){const p=occupied[0].p;if(occupied.every(x=>x.p===p)&&isZ(p))allocationMenu(host,free,p.id);}
  const single=xs.length===1&&!inspect?xs[0]:null;
  if(single){
   const {d,p,g}=single;
   if(!p&&d.state!=='reserved')actions.append(button('Remove drive',()=>act('Removed D'+d.id+'.',()=>{t.free=t.free.filter(x=>x.id!==d.id);selected.clear();return true;})));
   if(!sim&&p&&p.pool.type.startsWith('unraid')&&d.role==='data')for(const q of g.disks.filter(q=>q.role==='parity'))if(selectParity(structuredClone(t),d.id,q.id))actions.append(button('Swap parity with D'+q.id,()=>act('Changed parity assignment.',()=>selectParity(t,d.id,q.id))));
   if(d.state==='online'&&!p?.pool.lost)actions.append(button('Disconnect',()=>act('D'+d.id+' disconnected.',()=>lifecycle(()=>diskAction(t,d.id,'disconnect')))));
   if(sim&&d.state==='offline'&&(!p?.pool.lost||p?.pool.type.startsWith('unraid')))actions.append(button('Reconnect',()=>act('D'+d.id+' reconnected.',()=>diskAction(t,d.id,'reconnect'))));
   if(['online','offline','rebuilding','copyback','reserved'].includes(d.state)&&(!p?.pool.lost||p?.pool.type.startsWith('unraid')))actions.append(button('Fail drive',()=>{
    if(!act('D'+d.id+' failed.',()=>lifecycle(()=>diskAction(t,d.id,'fail'))))return;
    if(p&&$('auto').checked&&!health(p.pool).lost){const s=t.free.find(s=>s.spare&&s.spareFor===p.id&&s.state==='online'&&s.size>=d.size);if(s)act('Hot spare D'+s.id+' activated.',()=>{if(!activateSpare(t,d.id,s.id,opts()))return false;selected=new Set([s.id]);return true;});}
   },'secondary small rc-fail'));
   if(sim&&['failed','offline','distributed'].includes(d.state)&&canReplace(t,d.id,d.size)){
    actions.append(button('Put in drive',()=>fieldEdit(actions,'Replacement TB',d.size,v=>act('Replacement '+fmt(v)+' TB inserted for D'+d.id+'.',()=>replace(t,d.id,v,opts())),{min:d.size})));
    if(p&&isZ(p))for(const s of t.free.filter(s=>s.spare&&s.spareFor===p.id&&s.state==='online'&&s.size>=d.size))actions.append(button('Use spare D'+s.id,()=>act('Hot spare D'+s.id+' activated.',()=>{if(!activateSpare(t,d.id,s.id,opts()))return false;selected=new Set([s.id]);return true;})));
    if(g?.kind==='draid')actions.append(button('Distributed spare',()=>act('Distributed spare activated.',()=>replace(t,d.id,d.size,{...opts(),distributed:true}))));
   }
   if(p)actions.append(button('Inspect '+name(p),()=>groupView(p)));
  }
  const same=xs[0].p&&xs.every(x=>x.p===xs[0].p)?xs[0].p:null;
  if(same&&!same.pool.job){
   if(!sim&&inspect)actions.append(button(inspect.g!==null?'Dissolve vdev':'Dissolve pool',()=>ungroup(same,inspect.g)));
   if(sim&&inspect)host.append(el('p','Populated layout: use Undo or restore the starting layout in Advanced to regroup drives.','muted'));
   if(!health(same.pool).unavailable&&!health(same.pool).lost)actions.append(button(same.pool.type.startsWith('unraid')?'Parity check':'Scrub pool',()=>act('Maintenance started.',()=>lifecycle(()=>startScrub(same.pool,opts().fill,opts().speed)))));
  }
  if(!actions.children.length)actions.remove();
 }
 function drawDetails(){
  const host=$('detail');const open=new Set([...host.querySelectorAll('details[open][data-pool]')].map(d=>d.dataset.pool));host.replaceChildren();host.hidden=true;if(modifierHeld)return;
  const p=inspect?t.pools.find(p=>p.id===inspect.pid):selected.size===1?locate(t,[...selected][0]).p:null;
  const pools=p?[p]:t.pools;
  if(!p&&selected.size===1){const d=locate(t,[...selected][0]).d;if(d){host.hidden=false;host.append(el('strong','D'+d.id+' · '+fmt(d.size)+' TB · '+labels[d.state]));}}
  for(const item of pools){host.hidden=false;drawPoolResult(host,item,p===item&&inspect?.g!==null&&inspect?.g!==undefined?allGroups(item)[inspect.g]:null,open);}
 }
 function drawPoolResult(host,p,scope,open){
  const h=health(p.pool),view=scope&&!scope.role?{...p.pool,groups:[scope],aux:[],spares:[]}:p.pool,c=capacity(view,Number($('fill').value)/100);
  const panel=el('section',undefined,'rc-result'),head=el('div',undefined,'rc-context-head');
  const status=el('span',h.state==='ONLINE'?'✓ Healthy':h.state==='DEGRADED'?'⚠ Degraded':h.lost?'✕ Data loss':'⚠ Unavailable','rc-health');status.dataset.tone=h.state==='ONLINE'?'good':h.state==='DEGRADED'?'warn':'bad';
  head.append(el('strong',name(p)+(scope?' · '+role(scope):'')),status);panel.append(head,capacityResult(c.effective,c.physical,0,h.unavailable?0:c.accessible));
  const grid=el('div',undefined,'rc-verdict-grid'),pr=protectionRating(h,p.pool.type.startsWith('unraid'));
  grid.append(verdict(scope?'Pool data protection':'Data protection',pr.label,pr.note,pr.tone));
  let f=null;
  try{
   const network=Number($('network').value);
   f=perf(view,{read:val('read',1,50000),write:val('write',1,50000),iops:val('iops',1,10000000),network,media:$('media').value});
   if(h.state==='ONLINE'&&f.available){
    grid.append(speedResult('Read speed',f.localRead),speedResult('Write speed',f.localWrite));
    const r=speedRating(f.randR,true),w=speedRating(f.randW,true),same=r.label===w.label;
    grid.append(verdict('Responsiveness · small requests',same?r.label:r.label+' reads / '+w.label+' writes',fmt(f.randR,0)+' / '+fmt(f.randW,0)+' IOPS',same?r.tone:r.tone==='warn'||w.tone==='warn'?'warn':'neutral'));
    const rec=recommendedNetwork(f.localRead,f.localWrite),peak=Math.max(f.localRead,f.localWrite),comparison=network|| (rec>10||rec===null?10:rec);
    const util=Math.min(100,Math.floor(comparison*112.5/peak*100));
    const constrained=comparison*112.5<peak;
    const note=constrained?comparison+' GbE delivers ~'+util+'% of peak speed':network?network+' GbE is sufficient':'Matches estimated peak speed';
    grid.append(verdict('Network for full speed',rec===null?'Above 100 GbE':rec+' GbE',note,network&&constrained?'warn':'good'));
   }else grid.append(verdict('Performance','Not estimated','Healthy-layout estimates only; degraded speed varies.','neutral'));
  }catch(e){grid.append(verdict('Speed inputs','Check Advanced',e.message,'warn'));}
  if(isZ(p)){
   const cache=p.pool.aux.filter(g=>g.role==='cache').flatMap(g=>g.disks).reduce((s,d)=>s+d.size*1e12/2**30,0);
   const m=memory({...ramPrefs,cache:ramPrefs.cache??cache,unique:ramPrefs.unique??c.used*1e12/2**40});
   const r=verdict('RAM',m.ok?'Sufficient':'Add RAM',fmt(ramPrefs.ram)+' GiB installed · '+fmt(m.target,2)+' GiB estimated need',m.ok?'good':'warn');
   r.append(button('Adjust RAM',()=>{if(preview===null){r.classList.add('rc-ram-edit');ramEditor(r,p,cache,c);}}));grid.append(r);
  }
  panel.append(grid);
  const technical=el('details');technical.dataset.pool=p.id+':'+(scope?allGroups(p).indexOf(scope):'all');technical.open=open.has(technical.dataset.pool);technical.append(el('summary','Technical details'));
  const values=el('div',undefined,'rc-overview');values.append(metric('Usable (binary)',fmt(c.effective*1e12/2**40,2)+' TiB'),metric('Capacity efficiency',fmt(c.efficiency*100)+'%'),metric('Extra failures tolerated',String(h.tolerance)));
  if(f&&h.state==='ONLINE'&&f.available)values.append(metric('Read / write over selected link',fmt(f.read,0)+' / '+fmt(f.write,0)+' MB/s'),metric('Random read / write',fmt(f.randR,0)+' / '+fmt(f.randW,0)+' IOPS'));
  technical.append(values,el('p','Fixed illustrative home-NAS speed bands; healthy uncached parallel estimates, not benchmarks. Network assumes 90% link efficiency. Random I/O is 4 KiB; responsiveness also depends on latency and workload. Mirror reads assume parallel I/O.','muted'));panel.append(technical);host.append(panel);
 }
 function ramEditor(host,p,cache,c){
  const fields=el('div',undefined,'rc-fields'),values={ram:ramPrefs.ram,apps:ramPrefs.apps,cache:ramPrefs.cache??cache,block:ramPrefs.block,unique:ramPrefs.unique??c.used*1e12/2**40};
  for(const [k,label,min,max] of [['ram','Installed GiB',1,16384],['apps','Apps / VM GiB',0,16384],['cache','L2ARC GiB',0,1000000],['block','Average block KiB',4,1024],['unique','Unique dedup TiB',0,60000]]){
   const l=el('label',label),i=el('input');i.type='number';i.min=min;i.max=max;i.step='any';i.value=values[k];i.onchange=()=>{if(i.value!==''&&i.checkValidity())ramPrefs[k]=Number(i.value);};l.append(i);fields.append(l);
  }
  const wl=el('label','Workload'),sel=el('select');for(const [v,l] of [['home','Home NAS'],['multi','Multi-user'],['heavy','VM / heavy I/O']]){const o=el('option',l);o.value=v;sel.append(o);}sel.value=ramPrefs.workload;sel.onchange=()=>ramPrefs.workload=sel.value;wl.append(sel);fields.append(wl);
  for(const [k,l] of [['dedup','Dedup enabled'],['ecc','ECC RAM']]){const lab=el('label',l,'rc-check'),i=el('input');i.type='checkbox';i.checked=ramPrefs[k];i.onchange=()=>ramPrefs[k]=i.checked;lab.prepend(i);fields.append(lab);}
  host.replaceChildren(fields,button('Done',drawDetails),el('p','8/16/32 GiB workload baseline; L2ARC ~100 B/header; DDT ~320 B/unique block. Estimates only. ECC recommended, not required.','muted'));
 }
 function jobs(){
  for(const p of t.pools.filter(p=>p.pool.job)){
   const j=p.pool.job,h=health(p.pool),progress=j.seconds?j.elapsed/j.seconds:0,paused=h.unavailable||h.lost||h.partial||['expand','spareReturn'].includes(j.kind)&&h.bad>0;
   const row=el('div',undefined,'rc-job');row.append(el('strong',name(p)+' · '+jobName(j,p)+' · '+fmt(progress*100,0)+'%'),el('span',(paused?'Paused · ':'')+fmt((j.seconds-j.elapsed)/3600,2)+' h remaining','muted'));
   const bar=el('progress');bar.max=100;bar.value=progress*100;row.append(bar);
   if(preview===null){
    const a=el('div',undefined,'rc-actions'),play=button(timer?'Pause':'Play accelerated',()=>{if(timer){stop();draw();return;}save(snapshot());timer=setInterval(()=>{
     if(document.getElementById('raid').hidden||document.hidden){stop();draw();return;}
     if(pointerBusy||performance.now()<redrawAfter)return;
     const current=t.pools.find(x=>x.id===p.id),before=snapshot(),old=current?.pool.job;
     if(!old||!step(t,p.id,old.seconds/40)){stop();draw();return;}
     if(!current.pool.job){stop();const msg=transitions(before,'Recovery finished.');log(msg);record(msg);report(msg);}
     draw();},250);draw();});
    const go=button('Advance 25%',()=>act('Advanced '+jobName(j,p)+'.',()=>step(t,p.id,j.seconds/4))),finish=button('Finish',()=>act('Finished '+jobName(j,p)+'.',()=>step(t,p.id,j.seconds)));
    for(const b of [play,go,finish])b.disabled=paused;a.append(play,go,finish);row.append(a);
   }
   $('detail').before(row);
  }
 }
 function previewAt(i){clearPin();multi=false;
  if(!records.length)return;stop();if(preview===null)live=snapshot();preview=Math.max(0,Math.min(records.length-1,i));restore(records[preview].state);selected.clear();inspect=null;groupRefs=[];report('History preview · read only.');draw();
 }
 function returnLive(){if(preview===null)return;restore(live);preview=null;live=null;report('Returned to live simulation.');draw();}
 function drawHistory(){
  const show=records.length>0;$('recording').hidden=!show;$('live').hidden=preview===null;$('branch').hidden=preview===null;
  $('record').setAttribute('aria-pressed',String(recording));$('record').textContent=recording?'■ Stop recording':'● Record';
  if(!show)return;const index=preview??records.length-1;$('scrub-history').max=records.length-1;$('scrub-history').value=index;$('prev').disabled=index===0;$('next').disabled=index===records.length-1;
  const list=$('history'),scroll=list.scrollTop;list.replaceChildren(...records.map((r,i)=>{
   const li=el('li'),b=button('',()=>previewAt(i),'rc-history-button');b.setAttribute('aria-current',String(i===index));
   const text=el('span',r.message,'rc-history-text'),mini=el('span',undefined,'rc-mini');
   for(const d of members(r.state.t).sort((a,b)=>a.id-b.id)){const x=locate(r.state.t,d.id),h=x.p?health(x.p.pool):null,mark=el('i');mark.style.setProperty('--mini',h?.unavailable||['failed','offline'].includes(d.state)?'#c34f55':d.spare?'#d5a52e':d.state==='rebuilding'?'#e1a555':x.p?hue(x.p):'#69717d');mini.append(mark);}
   b.append(el('span','#'+(i+1),'rc-history-index'),text,mini);li.append(b);return li;
  }));list.scrollTop=preview===null?list.scrollHeight:scroll;
 }
 function draw(){
  selected=new Set([...selected].filter(id=>locate(t,id).d));
  if(inspect&&!t.pools.some(p=>p.id===inspect.pid))inspect=null;
  groupRefs=groupRefs.filter(r=>t.pools.some(p=>p.id===r.pid&&(r.g===null||allGroups(p)[r.g])));
  $('platform').value=t.platform;$('platform').disabled=preview!==null;
  const ready=!!t.platform;
  for(const k of ['bays','legend','overview','tools','settings'])$(k).hidden=!ready;
  $('settings').inert=preview!==null;$('media').disabled=preview!==null;$('media').textContent='Speed: '+($('media').value==='ssd'?'SSD':'HDD');$('speed-controls').hidden=!ready;
  $('restart').hidden=!baseline;
  for(const k of ['restart','record','reset'])$(k).disabled=preview!==null;
  $('undo').disabled=preview!==null||!history.length;const pinMode=touchPinned||multi;$('multi').setAttribute('aria-pressed',String(pinMode));$('multi').textContent=pinMode?'Pinned · '+selected.size+' drives':'Multi-select';$('multi').disabled=preview!==null;
  const unassigned=t.free.filter(d=>!d.spare&&d.state==='online').length;const readiness=$('readiness');readiness.hidden=!ready||!t.pools.length;readiness.dataset.tone=unassigned||t.mode==='simulate'?'neutral':'good';readiness.textContent=unassigned?unassigned+' unallocated · assign or leave unused':t.mode==='simulate'?'Simulation active':'✓ All drives configured · ready to simulate';
  $('hint').textContent=!ready?'Choose a NAS platform.':preview!==null?'Read-only history preview.':pinMode?'Tap to add or remove. Tap Pinned to clear.':touchInput||matchMedia('(pointer: coarse)').matches?'Double-tap a drive or vdev to pin; tap more to select.':'Select a drive for actions. Ctrl / Cmd-click to combine.';
  $('auto').closest('label').hidden=t.platform!=='truenas';if(ready){drawCanvas();drawOverview();contextual();drawDetails();}else{$('context').hidden=true;$('detail').hidden=true;}
  for(const j of document.querySelectorAll('#raid .rc-job'))j.remove();if(ready)jobs();
  $('events').hidden=!events.length;$('log').replaceChildren(...events.map(e=>el('li',e)));$('fill-out').textContent=$('fill').value+'%';drawHistory();
 }
 $('platform').onchange=()=>{const platform=$('platform').value;if(t.pools.length&&!confirm('Changing platform discards this topology and simulation. Continue?')){$('platform').value=t.platform;return;}stop();clearPin();multi=false;t=topology(platform);baseline=null;selected.clear();groupRefs=[];inspect=null;history=[];events=[];records=[];recording=false;report('');draw();};
 $('restart').onclick=()=>{if(!baseline||!confirm('Restore the starting layout? This discards later storage changes.'))return;stop();act('Restored starting layout.',()=>{restore(baseline);t.mode='design';selected.clear();groupRefs=[];inspect=null;multi=false;return true;});};
 $('record').onclick=()=>{if(preview!==null)return;if(recording){recording=false;report('Recording stopped.');draw();return;}if(records.length>=160){report('Export or clear the 160-event recording first.');return;}recording=true;record(records.length?'Recording resumed.':'Initial layout snapshot.');draw();};
 $('prev').onclick=()=>previewAt((preview??records.length-1)-1);$('next').onclick=()=>previewAt((preview??records.length-1)+1);
 $('scrub-history').oninput=()=>previewAt(Number($('scrub-history').value));
 $('live').onclick=returnLive;
 $('branch').onclick=()=>{if(preview===null)return;if(!confirm('Branch from this recorded snapshot? Later recorded events will be discarded.'))return;records=records.slice(0,preview+1);preview=null;live=null;history=[];recording=true;record('Branched from recorded snapshot.');report('Branched into a new simulation path.');draw();};
 $('clear-history').onclick=()=>{if(!confirm('Clear the recorded history?'))return;returnLive();records=[];recording=false;draw();};
 $('export').onclick=()=>{const content=JSON.stringify({version:1,events:records.map(r=>({message:r.message,topology:r.state.t,settings:r.state.settings,ram:r.state.ram}))},null,2),url=URL.createObjectURL(new Blob([content],{type:'application/json'})),a=el('a');a.href=url;a.download='nas-upgrade-plan.json';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);};
 $('multi').onclick=()=>{if(touchPinned||multi){multi=false;selection([]);}else{multi=true;lastTap=null;draw();}};
 $('undo').onclick=()=>{stop();const h=history.pop();if(h){restore(h);record('Rewound one operation (simulation history).');report('Rewound one operation.');draw();}};
 $('reset').onclick=()=>{if(!confirm('Reset to four unallocated drives? This abandons the current scenario.'))return;stop();act('Reset enclosure.',()=>{t=topology(t.platform);baseline=null;multi=false;selected.clear();groupRefs=[];inspect=null;return true;});};
 $('media').onclick=()=>{const b=$('media');b.value=b.value==='hdd'?'ssd':'hdd';b.dispatchEvent(new Event('change'));};
 $('media').onchange=()=>{const a={hdd:[180,160,100],ssd:[550,450,50000]}[$('media').value];if(a)['read','write','iops'].forEach((k,i)=>$(k).value=a[i]);draw();};
 for(const k of ['read','write','iops','network','fill'])$(k).oninput=()=>{$('fill-out').textContent=$('fill').value+'%';drawOverview();drawDetails();};
 for(const k of settingKeys)$(k).addEventListener('change',()=>{if(preview===null){record('Updated simulation setting: '+k+'.');drawHistory();}});
 const raid=document.getElementById('raid');
 raid.addEventListener('pointerdown',e=>{pointerBusy=true;redrawAfter=performance.now()+550;if(e.pointerType==='touch'){touchInput=true;const b=e.target.closest('.rc-drive');if(b)b.draggable=false;}else if(e.pointerType==='mouse'||e.pointerType==='pen'){touchInput=false;}},{capture:true});
 const releasePointer=()=>{if(pointerBusy){pointerBusy=false;redrawAfter=performance.now()+550;}};
 window.addEventListener('pointerup',releasePointer,{capture:true});window.addEventListener('pointercancel',releasePointer,{capture:true});window.addEventListener('blur',releasePointer);
 document.addEventListener('keydown',e=>{if(!raid.hidden&&['Control','Meta'].includes(e.key)&&!/INPUT|SELECT|TEXTAREA/.test(e.target.tagName)){modifierHeld=true;contextual();drawDetails();}});
 document.addEventListener('keyup',e=>{if(['Control','Meta'].includes(e.key)&&modifierHeld){modifierHeld=false;contextual();drawDetails();}});
 window.addEventListener('blur',()=>{if(modifierHeld){modifierHeld=false;contextual();drawDetails();}});
 raid.addEventListener('keydown',e=>{if(e.key==='Escape'&&!/INPUT|SELECT/.test(e.target.tagName)){selection([]);}});
 draw();
}
