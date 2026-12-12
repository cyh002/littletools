import {layouts,MAX_DRIVES,clamp,disk,createPool,health,capacity,perf,memory,changeDisk,startRepair,startExpand,advance,addGroup,appendJBOD,deviceCount,addAux,startScrub} from './raid-core.js?v=1';
const $=id=>document.getElementById('ra-'+id);
const node=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
const fmt=(n,d=1)=>Number(n).toLocaleString('en-US',{maximumFractionDigits:d});
const val=(id,min,max,integer=false)=>{const e=$(id),v=Number(e.value);if(e.value.trim()===''||!Number.isFinite(v)||v<min||v>max||integer&&!Number.isInteger(v))throw Error('Check '+(e.labels?.[0]?.textContent||id)+'.');return v;};
const states={online:'Online',offline:'Disconnected',failed:'Failed',rebuilding:'Rebuilding',distributed:'On distributed spare',copyback:'Copying back'};
const icon='<svg viewBox="0 0 38 42" aria-hidden="true"><rect x="2" y="2" width="34" height="38" rx="4" fill="#30353c" stroke="#8b929d"/><circle cx="19" cy="17" r="11" fill="#1b1e23" stroke="#aab1bd"/><circle cx="19" cy="17" r="3" fill="#aab1bd"/><path d="M30 29L20 18" stroke="#b9c2cf" stroke-width="2"/><path d="M7 34H30" stroke="#87909c" stroke-width="2"/></svg>';
export function init(){
 let pool,selected=null,history=[],events=[],timer=null;
 const count=()=>deviceCount(pool);
 const fill=()=>val('fill',1,100)/100;
 const size=()=>val('replace-size',.001,1000);
 const speed=()=>val('speed',1,50000);
 const record=()=>{history.push({pool:structuredClone(pool),selected,events:[...events]});if(history.length>30)history.shift();};
 const event=msg=>{events.unshift(msg);events=events.slice(0,30);};
 function act(msg,fn){
  try{record();if(!fn()){history.pop();$('action-msg').textContent='Action unavailable in this configuration or state.';return;}event(msg);$('action-msg').textContent='';draw();}
  catch(e){const prior=history.pop();if(prior){pool=prior.pool;selected=prior.selected;events=prior.events;draw();}$('action-msg').textContent=e.message;}
 }
 function optionList(select,entries){for(const [id,l] of entries){const o=node('option',l.label);o.value=id;select.append(o);}}
 optionList($('type'),Object.entries(layouts));optionList($('group-type'),Object.entries(layouts).filter(([,l])=>l.z));
 $('type').value='raidz2';$('group-type').value='zmirror';
 function configLayout(reset=false){const t=$('type').value,l=layouts[t];
  $('width-wrap').hidden=!l.nested||t==='raid10';
  $('dcols-wrap').hidden=$('dsp-wrap').hidden=l.kind!=='draid';
  if(reset){const widths={raid50:3,raid60:4,raid10:2,zmirror:2,raidz1:6,raidz2:6,raidz3:6,draid1:6,draid2:6,draid3:7};
   const width=widths[t]||Math.max(1,l.min);let n=t==='raid50'?6:t==='raid60'?8:t==='raid10'?6:t==='zmirror'?6:Math.max(6,width,l.min);
   $('count').value=n;$('width').value=width;$('dcols').value=3;$('dsp').value=1;
   if(t==='draid3')$('count').value=7;
  }
 }
 $('type').onchange=()=>configLayout(true);
 $('group-type').onchange=()=>{$('group-width').value=layouts[$('group-type').value].min;};
 function build(){
  try{const t=$('type').value,n=val('count',1,60,true),s=val('size',.001,1000),sp=val('spares',0,59,true);
   const width=layouts[t].nested&&t!=='raid10'?val('width',2,60,true):n;
   const dc=layouts[t].kind==='draid'?val('dcols',1,58,true):3,ds=layouts[t].kind==='draid'?val('dsp',0,58,true):1;
   const next=createPool(t,n,width,s,sp,dc,ds);
   if(pool)record();stop();pool=next;selected=pool.groups[0].disks[0].id;$('replace-size').value=s;events=['Pool created: '+layouts[t].label];$('config-msg').textContent='Built. Click a drive bay to inspect or disconnect it.';$('action-msg').textContent='';draw();
  }catch(e){$('config-msg').textContent=e.message;}
 }
 $('create').onclick=build;
 $('undo').onclick=()=>{stop();const h=history.pop();if(h){pool=h.pool;selected=h.selected;events=h.events;draw();}};
 function locate(){for(const g of [...pool.groups,...pool.aux]){const d=g.disks.find(x=>x.id===selected);if(d)return {g,d};}const d=pool.spares.find(x=>x.id===selected);return d?{d,spare:true}:{};}
 function spareAvailable(d){return pool.spares.some(x=>x.size>=d.size&&x.state==='online');}
 function repair(g,d,opts={}){return startRepair(pool,g,d,opts.distributed?d.size:opts.spare?d.size:size(),{...opts,fill:fill(),speed:speed()});}
 function auto(g,d){if($('auto').checked&&!pool.job&&!health(pool).unavailable){if(spareAvailable(d)&&repair(g,d,{spare:true}))event('Hot spare activated for disk '+d.id+'.');else if(g.kind==='draid'&&repair(g,d,{distributed:true}))event('Distributed spare activated for disk '+d.id+'.');}}
 function doDisk(action){const {g,d,spare}=locate();if(!d)return;act('Disk '+d.id+': '+action+'.',()=>{
  if(spare){if(action==='disconnect'&&d.state==='online')d.state='offline';else if(action==='reconnect'&&d.state==='offline')d.state='online';else if(action==='fail'&&d.state!=='failed')d.state='failed';else return false;return true;}
  const ok=changeDisk(pool,g,d,action);if(ok&&action==='fail')auto(g,d);return ok;
 });}
 for(const a of ['disconnect','reconnect','fail'])$(a).onclick=()=>doDisk(a);
 $('replace').onclick=()=>{const {g,d,spare}=locate();if(!d)return;act('Inserted replacement for disk '+d.id+'.',()=>{
  if(spare){if(d.state==='online')return false;d.size=size();d.state='online';return true;}
  if((pool.type==='jbod'||g?.role==='cache'||g?.role==='log'&&!g.disks.some(x=>x.state==='online'))&&d.state==='failed'){d.size=size();d.state='online';event('New empty device; original contents are not recovered.');return true;}
  return repair(g,d);
 });};
 $('use-spare').onclick=()=>{const {g,d}=locate();if(g)act('Hot spare activated for disk '+d.id+'.',()=>repair(g,d,{spare:true}));};
 $('use-distributed').onclick=()=>{const {g,d}=locate();if(g)act('Distributed spare activated for disk '+d.id+'.',()=>repair(g,d,{distributed:true}));};
 $('add-spare').onclick=()=>act('Hot spare inserted.',()=>{if(count()>=MAX_DRIVES)return false;pool.spares.push(disk(pool.next++,size()));return true;});
 $('expand').onclick=()=>{const {g}=locate();if(g)act('RAIDZ expansion started.',()=>startExpand(pool,g,size(),fill(),speed()));};
 $('scrub').onclick=()=>act('Scrub started (verification timing only).',()=>startScrub(pool,fill(),speed()));
 $('aux-role').onchange=()=>{$('aux-width').value=$('aux-role').value==='cache'?1:2;};
 $('add-aux').onclick=()=>act('Advanced device group added.',()=>addAux(pool,$('aux-role').value,val('aux-width',1,3,true),size()));
 $('add-group').onclick=()=>act('New data vdev added.',()=>addGroup(pool,$('group-type').value,val('group-width',1,60,true),size(),3,1));
 const jbod=node('button','+ Put in JBOD disk','secondary');jbod.type='button';jbod.id='ra-add-jbod';$('bays').after(jbod);
 jbod.onclick=()=>act('New empty JBOD disk added.',()=>appendJBOD(pool,size()));
 function step(frac){if(!pool.job)return;act(frac===1?'Recovery / expansion completed.':'Simulated time advanced.',()=>{const before=pool.job.elapsed;const completed=advance(pool,pool.job.seconds*frac);return completed||pool.job?.elapsed!==before;});}
 function stop(){if(timer!==null){clearInterval(timer);timer=null;}$('play').textContent='Play accelerated';}
 $('play').onclick=()=>{if(timer!==null){stop();return;}if(!pool.job)return;record();$('play').textContent='Pause';timer=setInterval(()=>{if(!pool.job||document.getElementById('raid').hidden||document.hidden){stop();return;}const h=health(pool);if(h.unavailable||pool.job.kind==='expand'&&h.bad>0){stop();return;}const finished=advance(pool,pool.job.seconds/40);if(finished){event('Simulated operation completed.');stop();}draw();},250);};
 $('step').onclick=()=>{stop();step(.25);};$('complete').onclick=()=>{stop();step(1);};
 function bay(d,spare,catastrophic){
  const b=node('button',undefined,'raid-bay');b.type='button';b.dataset.disk=d.id;b.dataset.state=d.state;
  const bad=catastrophic||['failed','offline'].includes(d.state),warn=['rebuilding','copyback','distributed'].includes(d.state);
  b.dataset.tone=bad?'bad':warn?'warn':spare?'spare':'ok';
  b.setAttribute('aria-pressed',String(d.id===selected));b.setAttribute('aria-label',(spare?'Spare ':'Disk ')+d.id+', '+fmt(d.size)+' TB, '+states[d.state]+(catastrophic?', pool unavailable':''));
  const graphic=node('span');graphic.innerHTML=icon;
  const status=node('span',(bad?'✕':warn?'⚠':'✓')+' '+(spare&&d.state==='online'?'Standby':states[d.state]),'ra-led');
  b.append(graphic,node('strong',(spare?'S':'D')+d.id),node('span',fmt(d.size)+' TB'),status);
  if(d.state==='rebuilding'||d.state==='copyback')b.append(node('span',fmt(d.progress*100,0)+'%'));
  b.onclick=()=>{selected=d.id;$('replace-size').value=d.size;$('action-msg').textContent='';draw();document.querySelector('#raid [data-disk="'+d.id+'"]')?.focus();};return b;
 }
 function draw(){
  const h=health(pool),l=layouts[pool.type];$('health').dataset.state=h.state;
  $('health').textContent=({ONLINE:'✓ ONLINE',DEGRADED:'⚠ DEGRADED',FAULTED:'✕ FAULTED',LOST:'✕ DATA LOST'})[h.state];
  $('health-desc').textContent=h.lost?'Permanent losses exceeded redundancy. Reset or undo to explore another scenario.':h.unavailable?'Pool unavailable. Reconnect original disconnected disks to recover if possible.':h.partial?'Independent disks remain accessible; unavailable disks have isolated data loss or disconnection.':h.state==='DEGRADED'?'Data remains accessible; recovery or reduced redundancy. Worst-case additional failures tolerated: '+h.tolerance+'.':'Worst-case additional failures tolerated: '+h.tolerance+'.';
  const frag=document.createDocumentFragment();
  for(const [i,g] of [...pool.groups,...pool.aux].entries()){
   const group=node('div',undefined,'raid-group');const n=g.disks.length;
   group.append(node('h4',(g.role?({cache:'L2ARC',log:'SLOG',special:'SPECIAL VDEV'})[g.role]+' · ': (l.z?'VDEV ':'GROUP ')+(i+1)+' · ')+layouts[g.type].label+' · '+fmt(n)+' drives'));
   if(g.kind==='draid')group.append(node('p',g.dcols+' data / '+g.p+' parity / '+g.dsp+' distributed spare capacity','muted'));
   if(g.kind==='01'){for(let side=0;side<2;side++){group.append(node('p','Stripe '+(side+1),'muted'));const grid=node('div',undefined,'raid-bays');for(const d of g.disks.slice(side*n/2,(side+1)*n/2))grid.append(bay(d,false,h.unavailable));group.append(grid);}}
   else{const grid=node('div',undefined,'raid-bays');for(const d of g.disks)grid.append(bay(d,false,h.unavailable));group.append(grid);}
   frag.append(group);
  }
  $('bays').replaceChildren(frag);$('spare-bays').replaceChildren(...pool.spares.map(d=>bay(d,true,false)));if(!pool.spares.length)$('spare-bays').append(node('p','No standby disks.','muted'));
  const {g,d,spare}=locate();$('selected').textContent=d?(spare?'Spare ':'Drive ')+d.id+' · '+states[d.state]:'Select a drive';
  const available=!!d&&!h.lost,missing=!!d&&['offline','failed'].includes(d.state),repairable=missing&&!!g&&!h.unavailable&&!pool.job&&pool.type!=='jbod';
  $('disconnect').disabled=!available||d.state!=='online';
  $('reconnect').disabled=!available||d.state!=='offline';
  $('fail').disabled=!available||!['online','offline','rebuilding','copyback'].includes(d.state);
  $('replace').disabled=!available||!(spare&&missing||repairable||(pool.type==='jbod'||g?.role==='cache'||g?.role==='log')&&d.state==='failed'||g&&d.state==='distributed'&&!pool.job&&!h.unavailable);
  $('use-spare').disabled=!available||!repairable||!spareAvailable(d);
  $('use-distributed').hidden=g?.kind!=='draid';$('use-distributed').disabled=!repairable||g?.disks.filter(x=>['distributed','copyback'].includes(x.state)).length>=g?.dsp;
  $('add-spare').disabled=count()>=MAX_DRIVES||h.lost;
  $('zexpand').hidden=!l.z;$('expand').disabled=!g||g.kind!=='parity'||!g.z||h.state!=='ONLINE'||count()>=MAX_DRIVES;
  $('add-group').disabled=$('add-aux').disabled=h.state!=='ONLINE'||count()>=MAX_DRIVES;$('scrub').disabled=!!pool.job||h.unavailable;
  jbod.hidden=!['jbod','span'].includes(pool.type);jbod.disabled=h.state!=='ONLINE'||count()>=MAX_DRIVES;
  $('undo').disabled=!history.length;
  $('job').hidden=!pool.job;
  if(pool.job){const j=pool.job,progress=j.seconds?j.elapsed/j.seconds:0,paused=h.unavailable||j.kind==='expand'&&h.bad>0;
   $('job-title').textContent=j.kind==='expand'?'RAIDZ expansion':j.kind==='scrub'?'Scrubbing pool':(l.z?'Resilvering':'Rebuilding')+' drive '+j.disk;
   $('job-percent').textContent=fmt(progress*100,0)+'%';$('progress').value=progress*100;
   $('eta').textContent=(paused?'Paused · ':'')+fmt((j.seconds-j.elapsed)/3600,2)+' h estimated remaining at selected effective rate.';
   $('step').disabled=$('complete').disabled=$('play').disabled=paused;
  }
  $('log').replaceChildren(...events.map(e=>node('li',e)));analysis();
 }
 function metric(label,value){const n=node('div',undefined,'raid-metric');n.append(node('span',label),node('strong',value));return n;}
 function meter(label,v,max,unit,kind){const n=node('div',undefined,'raid-speed');n.dataset.kind=kind;const top=node('div',undefined,'raid-speed-label');top.append(node('span',label),node('strong',fmt(v,1)+' '+unit));const p=node('progress');p.max=Math.max(1,max);p.value=v;p.setAttribute('aria-label',label);n.append(top,p);return n;}
 function analysis(){
  if(!pool)return;
  try{
   const f=fill(),c=capacity(pool,f),h=health(pool),p=perf(pool,{read:val('read',1,50000),write:val('write',1,50000),iops:val('iops',1,10000000),network:Number($('network').value)});
   $('fill-out').textContent=fmt(f*100,0)+'%';
   $('capacity').replaceChildren(metric('Physical',fmt(c.physical)+' TB'),metric('Usable (theoretical)',fmt(c.effective)+' TB'),metric('Usable (binary)',fmt(c.effective*1e12/2**40,2)+' TiB'),metric('Accessible',fmt(c.accessible)+' TB'),metric('80% planning target',fmt(c.effective*.8)+' TB'),metric('Hardware efficiency',fmt(c.efficiency*100)+'%'));
   $('cap-bar').replaceChildren(...[[c.effective,'ra-data'],[c.overhead,'ra-overhead'],[c.spare,'ra-spare'],[c.aux,'ra-aux'],[c.retained,'ra-legacy']].map(([v,cls])=>{const s=node('span',undefined,cls);s.style.width=100*v/c.physical+'%';return s;}));
   $('cap-legend').textContent=fmt(c.effective)+' TB data · '+fmt(c.overhead)+' TB redundancy / unused · '+fmt(c.spare)+' TB hot spares'+(c.aux?' · '+fmt(c.aux)+' TB auxiliary devices':'')+(c.retained?' · '+fmt(c.retained)+' TB legacy parity estimate':'')+'. Filesystem overhead excluded.';
   const max=Math.max(p.localRead,p.localWrite,1),rmax=Math.max(p.randR,p.randW,1);
   $('performance').replaceChildren(meter('Read',p.available?p.read:0,max,'MB/s','read'),meter('Write',p.available?p.write:0,max,'MB/s','write'));
   $('random').replaceChildren(meter('Read',p.available?p.randR:0,rmax,'IOPS','read'),meter('Write',p.available?p.randW:0,rmax,'IOPS','write'));
   $('perf-note').textContent=h.unavailable||h.partial?'Full-pool I/O estimate unavailable; independent surviving disks still operate.':p.nominal?'Healthy-layout estimates shown; actual degraded/recovery throughput is not predicted.':'Estimated uncached parallel I/O, not benchmarks.'+(Number($('network').value)?' Network-capped sequential speeds; random IOPS are local.':'');
   $('memory').hidden=!layouts[pool.type].z;
   if(layouts[pool.type].z){
    const ram=val('ram',1,16384),m=memory({ram,workload:$('workload').value,apps:val('apps',0,16384),cache:val('cache',0,1000000),block:val('block',4,1024),unique:$('unique').value.trim()===''?c.used*1e12/2**40:val('unique',0,60000),dedup:$('dedup').checked});
    const mr=node('div',undefined,'raid-metrics');mr.append(metric('Installed',fmt(ram)+' GiB'),metric('Planning target',fmt(m.target,2)+' GiB'));
    $('memory-result').replaceChildren(mr,meter('Installed / target',ram,Math.max(ram,m.target),'GiB','memory'),node('p',(m.ok?'✓ Meets estimate':'⚠ Below estimate')+' · base '+fmt(m.base)+' + L2ARC '+fmt(m.l2,2)+' + DDT '+fmt(m.ddt,2)+' GiB + app allowance. '+($('ecc').checked?'ECC selected.':'ECC recommended.')));
   }
  }catch(e){$('perf-note').textContent=e.message;}
 }
 $('media').onchange=()=>{const presets={hdd:[200,180,100],ssd:[550,500,50000],nvme:[3500,3000,200000]};const p=presets[$('media').value];if(p){['read','write','iops'].forEach((id,i)=>$(id).value=p[i]);}analysis();};
 for(const id of ['read','write','iops'])$(id).addEventListener('input',()=>{$('media').value='custom';analysis();});
 for(const id of ['network','fill','ram','workload','apps','cache','block','unique','dedup','ecc'])$(id).addEventListener('input',analysis);
 configLayout();build();
}
