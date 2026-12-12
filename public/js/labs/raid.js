import {layouts,MAX_DRIVES,health,capacity,perf,memory,startScrub} from './raid-core.js?v=1';
import {topology,members,locate,compatible,addDisk,assign,setSpare,dissolve,addRole,diskAction,replace,activateSpare,expand,growSpan,step,totals} from './raid-topology.js?v=2';
const $=id=>document.getElementById('ra-'+id);
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
const fmt=(n,d=1)=>Number(n).toLocaleString('en-US',{maximumFractionDigits:d});
const colors=['#548eea','#b878db','#27ae99','#d47c43','#ad83f0','#70a84f','#dc7194','#438cb7','#a29c47','#a57758','#6a83cf','#cf647a'];
const labels={online:'Online',offline:'Disconnected',failed:'Failed',rebuilding:'Rebuilding',distributed:'Distributed spare',copyback:'Copyback',reserved:'Expansion pending'};
const icon='<svg viewBox="0 0 36 40" aria-hidden="true"><rect x="2" y="2" width="32" height="36" rx="4" fill="#242831" stroke="#87909d"/><circle cx="18" cy="16" r="10" fill="#161a20" stroke="#aab1bd"/><circle cx="18" cy="16" r="3" fill="#aab1bd"/><path d="M29 29L19 17" stroke="#b9c2cf" stroke-width="2"/><path d="M7 33H29" stroke="#87909c" stroke-width="2"/></svg>';
const short=t=>({span:'JBOD span',zstripe:'Stripe',zmirror:'Mirror',raidz1:'RAIDZ1',raidz2:'RAIDZ2',raidz3:'RAIDZ3',draid1:'dRAID1',draid2:'dRAID2',draid3:'dRAID3',raid01:'RAID 0+1'})[t]||'RAID '+t.slice(4);
const isZ=p=>layouts[p.pool.type].z;
const name=p=>isZ(p)?'ZFS '+p.id:short(p.pool.type)+' · '+p.id;
const hue=p=>p.id<=colors.length?colors[p.id-1]:'hsl('+((p.id*137.508)%360).toFixed(2)+' 62% '+(p.id%2?45:64)+'%)';
const allGroups=p=>[...p.pool.groups,...p.pool.aux];
const role=g=>g.role?({cache:'L2ARC',log:'SLOG',special:'Special'})[g.role]:short(g.type);
const button=(text,fn,cls='secondary small')=>{const b=el('button',text,cls);b.type='button';b.onclick=fn;return b;};
const val=(id,min,max)=>{const e=$(id),v=Number(e.value);if(!e.value.trim()||!Number.isFinite(v)||v<min||v>max)throw Error('Invalid '+id+' value.');return v;};
function metric(label,value){const n=el('div',undefined,'rc-metric');n.append(el('span',label),el('strong',value));return n;}
function meter(label,v,max,unit,kind){const n=el('div',undefined,'rc-meter');n.dataset.kind=kind;const line=el('div',undefined,'rc-meter-label');line.append(el('span',label),el('strong',fmt(v)+' '+unit));const bar=el('progress');bar.max=Math.max(1,max);bar.value=v;bar.setAttribute('aria-label',label);n.append(line,bar);return n;}
export function init(){
 let t=topology(),selected=new Set(),inspect=null,multi=false,anchor=null,modifierHeld=false,history=[],events=[],timer=null,activeMenu=null,dragId=null,ramPrefs={ram:16,workload:'home',apps:0,cache:null,block:128,unique:null,dedup:false,ecc:false};
 const report=msg=>$('message').textContent=msg;
 const opts=()=>({fill:val('fill',1,100)/100,speed:val('speed',1,50000)});
 const stop=()=>{if(timer!==null){clearInterval(timer);timer=null;}};
 function snapshot(){return {t:structuredClone(t),selected:[...selected],inspect:inspect?{...inspect}:null,events:[...events]};}
 function save(s){history.push(s);if(history.length>30)history.shift();}
 function log(msg){events.unshift(msg);events=events.slice(0,30);}
 function act(msg,fn,{keep=false}={}){
  const before=snapshot();
  try{if(!fn()){report('Unavailable for this selection or state.');return false;}save(before);log(msg);if(!keep)activeMenu=null;report(msg);draw();return true;}
  catch(e){t=before.t;selected=new Set(before.selected);inspect=before.inspect;report(e.message);draw();return false;}
 }
 function selectedIds(){return [...selected].sort((a,b)=>a-b);}
 function selection(ids,view=null){selected=new Set(ids);inspect=view;activeMenu=null;report('');draw();}
 function choose(id,e){
  const additive=e.ctrlKey||e.metaKey||multi;
  if(e.shiftKey&&anchor!==null){const order=[...$('bays').querySelectorAll('[data-disk]')].map(b=>Number(b.dataset.disk));const a=order.indexOf(anchor),b=order.indexOf(id);if(a>=0&&b>=0)for(const x of order.slice(Math.min(a,b),Math.max(a,b)+1))selected.add(x);}
  else if(additive){selected.has(id)?selected.delete(id):selected.add(id);anchor=id;}
  else{selected=selected.size===1&&selected.has(id)?new Set():new Set([id]);anchor=id;}
  inspect=null;activeMenu=null;report('');draw();$('bays').querySelector('[data-disk="'+id+'"]')?.focus({preventScroll:true});
 }
 function groupView(p,g=null){selection(g?g.disks.map(d=>d.id):allGroups(p).flatMap(g=>g.disks.map(d=>d.id)),{pid:p.id,g:g?allGroups(p).indexOf(g):null});}
 function fieldEdit(host,label,value,onSave,{min=.001,max=1000,step='any'}={}){
  host.replaceChildren();const wrap=el('label',label,'rc-inline');const input=el('input');input.type='number';input.min=min;input.max=max;input.step=step;input.value=value;wrap.append(input);
  const commit=()=>{const v=Number(input.value);if(!input.value.trim()||!Number.isFinite(v)||v<min||v>max){input.reportValidity();report('Enter a value from '+min+' to '+max+'.');return;}onSave(v);};
  host.append(wrap,button('Apply',commit),button('Cancel',()=>{activeMenu=null;draw();}));input.onkeydown=e=>{if(e.key==='Enter')commit();if(e.key==='Escape'){activeMenu=null;draw();}};input.focus();input.select();
 }
 function newDrive(){act('Added an 8 TB JBOD drive.',()=>{if(!addDisk(t,8))return false;selected=new Set([t.next-1]);inspect=null;return true;});}
 function dropInto(targetId,fromId){
  if(targetId===fromId)return;
  const target=locate(t,targetId),source=locate(t,fromId);
  if(!target.p||!source.free||source.d.state!=='online'){report('Drag an online JBOD drive or hot spare to a compatible group member.');return;}
  const p=target.p,g=target.g;
  if(source.d.spare){act('Hot spare D'+fromId+' activated.',()=>activateSpare(t,targetId,fromId,opts()));return;}
  if(['failed','offline'].includes(target.d.state)){
   act('Rebuilding with D'+fromId+'.',()=>{source.d.spare=true;const ok=activateSpare(t,targetId,fromId,opts());if(!ok)source.d.spare=false;return ok;});return;
  }
  if(p.pool.type==='span'){act('JBOD span extended.',()=>growSpan(t,p.id,fromId));return;}
  if(g.z&&g.kind==='parity'&&!g.role){act('RAIDZ expansion started.',()=>expand(t,targetId,fromId,opts()));return;}
  report('This layout does not support adding a disk this way. Select drives to create another vdev or use a replacement.');
 }
 function bay(d,p=null,g=null){
  const b=button('',e=>choose(d.id,e),'rc-drive');b.dataset.disk=d.id;b.dataset.state=d.state;
  const h=p?health(p.pool):null,cat=!!h?.unavailable;
  const bad=cat||['failed','offline'].includes(d.state),warn=['rebuilding','copyback','distributed','reserved'].includes(d.state)||h?.state==='DEGRADED';
  b.dataset.tone=bad?'bad':warn?'warn':'ok';
  b.style.setProperty('--member',p?hue(p):d.spare?'#d5a52e':'#69717d');
  b.setAttribute('aria-pressed',String(selected.has(d.id)));
  const membership=p?name(p)+(g?.z?' · '+role(g):''):d.spare?'Hot spare':'JBOD';
  b.setAttribute('aria-label','D'+d.id+', '+fmt(d.size)+' TB, '+membership+', '+(cat?'pool unavailable':labels[d.state]));
  const graphic=el('span',undefined,'rc-drive-icon');graphic.innerHTML=icon;
  b.append(el('span','D'+d.id,'rc-drive-id'),graphic,el('strong',fmt(d.size)+' TB','rc-drive-size'),el('span',(bad?'✕':warn?'⚠':'✓')+(d.state==='rebuilding'||d.state==='copyback'?' '+fmt(d.progress*100,0)+'%':''),'rc-drive-status'));
  if(d.state==='offline'||d.state==='failed')b.title=labels[d.state];
  b.draggable=!p&&d.state==='online';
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
   const header=button('ZFS '+p.id+' · '+role(g),()=>groupView(p,g),'rc-vdev-label');
   const row=el('div',undefined,'rc-vdev-drives');for(const d of g.disks)row.append(bay(d,p,g));
   v.append(header,row);frag.append(v);
  }
  const plus=button('+',newDrive,'rc-add');plus.id='ra-add';plus.disabled=members(t).length>=MAX_DRIVES;plus.setAttribute('aria-label','Add 8 TB drive');plus.append(el('span','Add drive'));frag.append(plus);
  $('bays').replaceChildren(frag);
  const legend=[$('legend')];legend[0].replaceChildren();
  const chip=(text,c,fn,pressed=false)=>{const b=button(text,fn,'rc-chip');b.style.setProperty('--member',c);b.setAttribute('aria-pressed',String(pressed));legend[0].append(b);};
  if(t.free.some(d=>!d.spare))chip('JBOD','#69717d',()=>selection(t.free.filter(d=>!d.spare&&d.state!=='reserved').map(d=>d.id)));
  if(t.free.some(d=>d.spare))chip('Hot spare','#d5a52e',()=>selection(t.free.filter(d=>d.spare).map(d=>d.id)));
  for(const p of t.pools)chip(name(p)+(health(p.pool).state==='ONLINE'?'':' · '+health(p.pool).state.toLowerCase()),hue(p),()=>groupView(p),inspect?.pid===p.id&&inspect.g===null);
 }
 function drawOverview(){
  const v=totals(t),hs=t.pools.map(p=>health(p.pool)),lost=hs.filter(h=>h.lost).length,faulted=hs.filter(h=>h.unavailable&&!h.lost).length,degraded=hs.filter(h=>h.state==='DEGRADED').length,missing=t.free.filter(d=>['failed','offline'].includes(d.state)).length;
  const status=lost?'✕ '+lost+' lost':faulted?'✕ '+faulted+' unavailable':degraded||missing?'⚠ '+(degraded+missing)+' degraded / missing':'✓ Healthy';
  $('overview').replaceChildren(metric('Drives',members(t).length),metric('Raw',fmt(v.raw)+' TB'),metric('Usable',fmt(v.usable)+' TB'),metric('Accessible',fmt(v.accessible)+' TB'),metric('Status',status));
  $('overview').dataset.tone=lost||faulted?'bad':degraded||missing?'warn':'ok';
 }
 function allocationMenu(host,ids){
  const options=compatible(ids.length),freeOnly=ids.every(id=>{const x=locate(t,id);return x.free&&!x.d.spare&&x.d.state==='online';});
  if(!freeOnly)return;
  const list=el('div',undefined,'rc-actions');
  const perform=(o,target=null,dc=3,ds=1)=>act((target?'Added vdev to ZFS '+target:'Created '+o.label)+'.',()=>{if(!assign(t,ids,o.type,o.width,target,dc,ds))return false;const p=target?t.pools.find(p=>p.id===target):t.pools.at(-1);inspect={pid:p.id,g:null};return true;});
  const addOption=(o,target=null)=>{const b=button((target?'Add '+short(o.type)+' → ZFS '+target:short(o.type))+(o.type==='raid50'||o.type==='raid60'?' · '+ids.length/o.width+'×'+o.width:''),()=>perform(o,target));b.dataset.layout=o.type;b.dataset.target=target??'new';return b;};
  if(ids.length===1)list.append(button('Hot spare',()=>act('Assigned hot spare.',()=>setSpare(t,ids,true))));
  for(const o of options.filter(o=>!layouts[o.type].z&&['raid0','raid1','raid5','raid6','raid10','span'].includes(o.type)))list.append(addOption(o));
  const zs=options.filter(o=>layouts[o.type].z&&!o.type.startsWith('draid'));for(const o of zs)list.append(addOption(o));
  host.append(list);
  const extra=options.filter(o=>!layouts[o.type].z&&!['raid0','raid1','raid5','raid6','raid10','span'].includes(o.type)||o.type.startsWith('draid'));
  if(extra.length){const d=el('details');d.append(el('summary','More layouts'));const a=el('div',undefined,'rc-actions');for(const o of extra)a.append(addOption(o));d.append(a);host.append(d);
   const dr=extra.filter(o=>o.type.startsWith('draid'));if(dr.length){
    const advanced=el('details');advanced.append(el('summary','Custom dRAID columns'));const fields=el('div',undefined,'rc-fields');
    const pick=el('label','Parity layout'),type=el('select');for(const o of dr){const option=el('option',short(o.type));option.value=o.type;type.append(option);}pick.append(type);fields.append(pick);
    const cols=el('label','Data columns'),dc=el('input');dc.type='number';dc.min=1;dc.max=ids.length-2;dc.step=1;dc.value=3;cols.append(dc);
    const sp=el('label','Distributed spares'),ds=el('input');ds.type='number';ds.min=0;ds.max=ids.length-2;ds.step=1;ds.value=1;sp.append(ds);fields.append(cols,sp);
    const targetLabel=el('label','Destination'),target=el('select'),newPool=el('option','New ZFS pool');newPool.value='';target.append(newPool);
    for(const p of t.pools.filter(p=>isZ(p)&&health(p.pool).state==='ONLINE'&&!p.pool.job)){const option=el('option','ZFS '+p.id);option.value=p.id;target.append(option);}targetLabel.append(target);fields.append(targetLabel);
    advanced.append(fields,button('Create dRAID vdev',()=>{if(!dc.checkValidity()||!ds.checkValidity()||!dc.value||!ds.value){report('Enter valid integer data and spare column counts.');return;}perform({type:type.value,width:ids.length,label:short(type.value)},target.value?Number(target.value):null,Number(dc.value),Number(ds.value));}));d.append(advanced);
   }
  }
  const targets=t.pools.filter(p=>isZ(p)&&health(p.pool).state==='ONLINE'&&!p.pool.job);
  if(targets.length){const details=el('details');details.append(el('summary','Add to existing ZFS pool'));for(const p of targets){const a=el('div',undefined,'rc-actions');for(const o of options.filter(o=>layouts[o.type].z))a.append(addOption(o,p.id));if(ids.length<=3)for(const r of ['cache','log','special'].filter(r=>r!=='cache'||ids.length===1))a.append(button('Add '+({cache:'L2ARC',log:'SLOG',special:'special vdev'})[r]+' → ZFS '+p.id,()=>act('Added '+r+' device.',()=>addRole(t,ids,p.id,r))));details.append(a);}host.append(details);}
 }
 function contextual(){
  const host=$('context'),ids=selectedIds(),xs=ids.map(id=>locate(t,id)).filter(x=>x.d);
  host.replaceChildren();host.hidden=!xs.length||modifierHeld;if(!xs.length||modifierHeld)return;
  const head=el('div',undefined,'rc-context-head');head.append(el('strong',inspect?name(t.pools.find(p=>p.id===inspect.pid))+(inspect.g!==null?' · '+role(allGroups(t.pools.find(p=>p.id===inspect.pid))[inspect.g]):''):xs.length===1?'D'+xs[0].d.id+' · '+fmt(xs[0].d.size)+' TB · '+labels[xs[0].d.state]:xs.length+' drives selected'),button('Clear',()=>selection([])));host.append(head);
  const actions=el('div',undefined,'rc-actions');host.append(actions);
  const allFree=xs.every(x=>x.free&&x.d.state==='online'&&!x.d.spare);
  if(allFree){
   if(xs.length===1){const d=xs[0].d;actions.append(button('Edit size',()=>fieldEdit(actions,'Capacity (TB)',d.size,v=>act('Updated D'+d.id+' capacity.',()=>{d.size=v;return true;}))));}
   allocationMenu(host,ids);
  }
  if(xs.every(x=>x.free&&x.d.spare&&x.d.state==='online'))actions.append(button('Return to JBOD',()=>act('Returned to JBOD.',()=>setSpare(t,ids,false))));
  const single=xs.length===1&&!inspect?xs[0]:null;
  if(single){
   const {d,p,g}=single;
   if(!p&&d.state!=='reserved')actions.append(button('Remove drive',()=>act('Removed D'+d.id+'.',()=>{t.free=t.free.filter(x=>x.id!==d.id);selected.clear();return true;})));
   if(['online','offline','rebuilding','copyback'].includes(d.state)&&!p?.pool.lost){
    if(d.state==='online')actions.append(button('Disconnect',()=>act('D'+d.id+' disconnected.',()=>diskAction(t,d.id,'disconnect'))));
    if(d.state==='offline')actions.append(button('Reconnect',()=>act('D'+d.id+' reconnected.',()=>diskAction(t,d.id,'reconnect'))));
    actions.append(button('Fail',()=>act('D'+d.id+' failed.',()=>{if(!diskAction(t,d.id,'fail'))return false;if(p&&$('auto').checked){const s=t.free.find(x=>x.spare&&x.state==='online'&&x.size>=d.size);if(s&&activateSpare(t,d.id,s.id,opts())){selected=new Set([s.id]);log('Auto-activated hot spare D'+s.id+'.');}}return true;})));
   }
   if(['failed','offline','distributed'].includes(d.state)&&(!p||!health(p.pool).unavailable&&!p.pool.job)){
    if(p||d.state==='failed')actions.append(button('Put in drive',()=>fieldEdit(actions,'Replacement TB',d.size,v=>act('Replacement inserted.',()=>replace(t,d.id,v,opts())))));
    if(p&&d.state!=='distributed'){
     const sp=t.free.filter(s=>s.spare&&s.state==='online'&&s.size>=d.size);
     for(const s of sp)actions.append(button('Use spare D'+s.id,()=>act('Hot spare activated.',()=>{if(!activateSpare(t,d.id,s.id,opts()))return false;selected=new Set([s.id]);return true;})));
     if(g.kind==='draid')actions.append(button('Distributed spare',()=>act('Distributed spare activated.',()=>replace(t,d.id,d.size,{...opts(),distributed:true}))));
    }
   }
   if(p&&!p.pool.job)actions.append(button('Inspect '+name(p),()=>groupView(p)));
   if(p&&g.z&&g.kind==='parity'&&!g.role&&health(p.pool).state==='ONLINE'){
    const free=t.free.filter(x=>!x.spare&&x.state==='online');if(free.length){const more=el('details');more.append(el('summary','Expand this vdev'));const a=el('div',undefined,'rc-actions');for(const f of free)a.append(button('Add D'+f.id,()=>act('RAIDZ expansion started.',()=>expand(t,d.id,f.id,opts()))));more.append(a);host.append(more);}
   }
  }
  const same=xs[0].p&&xs.every(x=>x.p===xs[0].p)?xs[0].p:null;
  if(same&&!same.pool.job){
   const gi=inspect?.g??null;
   actions.append(button(gi!==null?'Dissolve vdev':'Ungroup → JBOD',()=>{if(!confirm('Dissolve this simulated '+(gi!==null?'vdev':'storage group')+'? Existing simulated data is discarded.'))return;act('Returned members to JBOD.',()=>{const ok=dissolve(t,same.id,gi);if(ok){selected.clear();inspect=null;}return ok;});}));
   if(isZ(same)&&!health(same.pool).unavailable)actions.append(button('Scrub pool',()=>act('Scrub started.',()=>startScrub(same.pool,opts().fill,opts().speed))));
  }
  if(!actions.children.length)actions.remove();
 }
 function drawDetails(){
  const host=$('detail');host.replaceChildren();host.hidden=true;if(modifierHeld)return;
  const p=inspect?t.pools.find(p=>p.id===inspect.pid):selected.size===1?locate(t,[...selected][0]).p:null;
  if(!p)return;host.hidden=false;const h=health(p.pool),c=capacity(p.pool,Number($('fill').value)/100);
  const head=el('div',undefined,'rc-context-head');head.append(el('strong',name(p)+' · '+h.state),el('span','Worst-case extra failures: '+h.tolerance,'muted'));host.append(head);
  const metrics=el('div',undefined,'rc-overview');metrics.append(metric('Usable',fmt(c.effective)+' TB'),metric('Binary',fmt(c.effective*1e12/2**40,2)+' TiB'),metric('Accessible',fmt(c.accessible)+' TB'),metric('Efficiency',fmt(c.efficiency*100)+'%'));host.append(metrics);
  try{
   const f=perf(p.pool,{read:val('read',1,50000),write:val('write',1,50000),iops:val('iops',1,10000000),network:Number($('network').value)});
   const bars=el('div',undefined,'rc-performance'),seq=el('div'),random=el('div');seq.append(el('h4','Sequential MB/s'),meter('Read',f.available?f.read:0,Math.max(f.localRead,f.localWrite),'MB/s','read'),meter('Write',f.available?f.write:0,Math.max(f.localRead,f.localWrite),'MB/s','write'));random.append(el('h4','Random 4K IOPS'),meter('Read',f.available?f.randR:0,Math.max(f.randR,f.randW),'IOPS','read'),meter('Write',f.available?f.randW:0,Math.max(f.randR,f.randW),'IOPS','write'));bars.append(seq,random);host.append(bars,el('p',h.unavailable?'Pool unavailable.':h.state==='DEGRADED'?'Nominal healthy-layout estimates; degraded speeds not predicted.':'Healthy uncached parallel estimates, not benchmarks.','muted'));
  }catch(e){host.append(el('p',e.message,'muted'));}
  if(isZ(p)){
   const cache=p.pool.aux.filter(g=>g.role==='cache').flatMap(g=>g.disks).reduce((s,d)=>s+d.size*1e12/2**30,0);
   const m=memory({...ramPrefs,cache:ramPrefs.cache??cache,unique:ramPrefs.unique??c.used*1e12/2**40});
   const r=el('div',undefined,'rc-ram');r.append(el('strong','ZFS RAM · '+fmt(m.target,2)+' GiB planning estimate'),el('span',(m.ok?'✓':'⚠')+' '+fmt(ramPrefs.ram)+' GiB installed','muted'),button('Adjust RAM',()=>ramEditor(r,p,cache,c)));host.append(r);
  }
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
   const j=p.pool.job,h=health(p.pool),progress=j.seconds?j.elapsed/j.seconds:0,paused=h.unavailable||j.kind==='expand'&&h.bad>0;
   const row=el('div',undefined,'rc-job');row.append(el('strong',name(p)+' · '+(j.kind==='repair'?'Rebuild / resilver D'+j.disk:j.kind==='expand'?'RAIDZ expansion':'Scrub')+' · '+fmt(progress*100,0)+'%'),el('span',(paused?'Paused · ':'')+fmt((j.seconds-j.elapsed)/3600,2)+' h remaining','muted'));
   const bar=el('progress');bar.max=100;bar.value=progress*100;row.append(bar);
   const a=el('div',undefined,'rc-actions'),play=button(timer?'Pause':'Play accelerated',()=>{if(timer){stop();draw();return;}save(snapshot());timer=setInterval(()=>{if(document.getElementById('raid').hidden||document.hidden){stop();draw();return;}const current=t.pools.find(x=>x.id===p.id);if(!current?.pool.job||!step(t,p.id,current.pool.job.seconds/40)){stop();draw();return;}if(!current.pool.job){stop();log('Operation completed.');}draw();},250);draw();});
   const go=button('Advance 25%',()=>act('Advanced recovery.',()=>step(t,p.id,j.seconds/4))),finish=button('Finish',()=>act('Operation finished.',()=>step(t,p.id,j.seconds)));
   for(const b of [play,go,finish])b.disabled=paused;a.append(play,go,finish);row.append(a);$('detail').before(row);
  }
 }
 function draw(){
  selected=new Set([...selected].filter(id=>locate(t,id).d));
  if(inspect&&!t.pools.some(p=>p.id===inspect.pid))inspect=null;
  drawCanvas();drawOverview();contextual();drawDetails();for(const j of document.querySelectorAll('#raid .rc-job'))j.remove();jobs();
  $('undo').disabled=!history.length;$('multi').setAttribute('aria-pressed',String(multi));$('hint').textContent=multi?'Tap drives to select or deselect.':'Select drives to configure them. Ctrl / Cmd-click for multiple.';
  $('events').hidden=!events.length;$('log').replaceChildren(...events.map(e=>el('li',e)));$('fill-out').textContent=$('fill').value+'%';
 }
 $('multi').onclick=()=>{multi=!multi;$('multi').setAttribute('aria-pressed',String(multi));$('hint').textContent=multi?'Tap drives to select or deselect.':'Select drives to configure them. Ctrl / Cmd-click for multiple.';};
 $('undo').onclick=()=>{stop();const h=history.pop();if(h){t=h.t;selected=new Set(h.selected);inspect=h.inspect;events=h.events;report('Undone.');draw();}};
 $('reset').onclick=()=>{if(!confirm('Reset to eight independent 8 TB drives?'))return;stop();act('Reset enclosure.',()=>{t=topology();selected.clear();inspect=null;return true;});};
 $('media').onchange=()=>{const a={hdd:[200,180,100],ssd:[550,500,50000],nvme:[3500,3000,200000]}[$('media').value];if(a)['read','write','iops'].forEach((k,i)=>$(k).value=a[i]);drawDetails();};
 for(const k of ['read','write','iops','network','fill'])$(k).oninput=()=>{if(['read','write','iops'].includes(k))$('media').value='custom';$('fill-out').textContent=$('fill').value+'%';drawDetails();};
 const raid=document.getElementById('raid');
 document.addEventListener('keydown',e=>{if(!raid.hidden&&['Control','Meta'].includes(e.key)&&!/INPUT|SELECT|TEXTAREA/.test(e.target.tagName)){modifierHeld=true;contextual();drawDetails();}});
 document.addEventListener('keyup',e=>{if(['Control','Meta'].includes(e.key)&&modifierHeld){modifierHeld=false;contextual();drawDetails();}});
 window.addEventListener('blur',()=>{if(modifierHeld){modifierHeld=false;contextual();drawDetails();}});
 raid.addEventListener('keydown',e=>{if(e.key==='Escape'&&!/INPUT|SELECT/.test(e.target.tagName)){selection([]);}});
 draw();
}
