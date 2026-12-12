import {$,el,status,copyWithFeedback} from '../ui.js?v=4';
import {COLORS,period,jobBins,exportPlan,importPlan,draftExpressions,paintPattern,paintExpression,upcomingRuns} from './cron-plan-core.js?v=4';
let jobs=[],view='Day',date=new Date(),selected=-1,undo=null,resolution=30,clock='09:00',syncing=false,newName='';
const key='littletools-cron-plan-v1';
const examplePlan=[
 '# AI: Convert my requirements into this format, one job per line.',
 '# Use multiple expressions if necessary; do not add unintended execution times.',
 '# Convert requested local times to UTC. Keep a short description after #.',
 'Timezone: UTC','Format: Standard 5-field cron','',
 '0 2 * * *  # Daily backup at 02:00 UTC',
 '*/15 9-17 * * MON-FRI  # Every 15 minutes on weekdays, 09:00–17:59 UTC',
 '0 0 1 * *  # Monthly report on the first day'
].join('\n');
let editorDefault='';
const button=(label,action)=>{const b=el('button',label,'secondary small');b.type='button';b.onclick=action;return b;};
const tell=s=>{$('cp-status').textContent=s;};
const pad=n=>String(n).padStart(2,'0');
const timeLabel=m=>pad(Math.floor(m/60))+':'+pad(m%60);
const draft=()=>{try{return draftExpressions($('qc-expression').value).join('\n');}catch{return null;}};
function save(){try{if($('cp-remember').checked)localStorage.setItem(key,JSON.stringify(jobs));else localStorage.removeItem(key);}catch{tell('Browser storage unavailable.');}}
function snapshot(){undo=structuredClone(jobs);}
function sync(i){
 selected=i;syncing=true;
 $('qc-expression').value=i>=0?jobs[i].expr:'';
 $('cp-color').value=i>=0?jobs[i].color:COLORS[jobs.length%COLORS.length];
 $('qc-expression').dispatchEvent(new Event('input'));syncing=false;
 $('cp-update').disabled=i<0;
 document.querySelectorAll('#cp-content .cp-row[data-job]').forEach(r=>r.classList.toggle('cp-selected',Number(r.dataset.job)===i));
}
function commit(i,expr,name,color){
 if(i<0&&jobs.length>=50){tell('Maximum 50 jobs.');return;}
 snapshot();
 if(i<0){if(!expr)return;const j={expr,name:name||'Job '+(jobs.length+1),color,enabled:true};jobs.push(j);newName='';i=jobs.length-1;}
 else if(!expr){jobs.splice(i,1);i=-1;}
 else Object.assign(jobs[i],{expr,name,color});
 sync(i);save();render();
}
function expressionFor(i){const d=draft();return selected===i&&d!==null?d:(i<0?'':jobs[i].expr);}
function colorFor(i){return selected===i?$('cp-color').value:(i<0?COLORS[jobs.length%COLORS.length]:jobs[i].color);}
function renderRuns(){
 const root=$('qc-runs');root.replaceChildren();
 const zone=Intl.DateTimeFormat().resolvedOptions().timeZone;
 $('qc-run-zone').textContent=zone.replaceAll('_',' ');
 try{
  const raw=$('qc-start').value.trim();
  if(raw&&!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?Z$/i.test(raw))throw Error('Use UTC ISO format, e.g. 2027-01-01T00:00:00Z.');
  const after=raw?new Date(raw):new Date();
  if(!Number.isFinite(+after)||(raw&&after.toISOString().slice(0,16)!==raw.slice(0,16)))throw Error('Invalid calendar date.');
  const plan=jobs.map((j,i)=>({...j,expr:expressionFor(i),color:colorFor(i),draft:expressionFor(i)!==j.expr||colorFor(i)!==j.color}));
  const pending=selected<0?draft():null;
  if(pending)plan.push({expr:pending,name:newName||'New job',color:colorFor(-1),draft:true});
  const entries=upcomingRuns(plan,after);
  const fmt=new Intl.DateTimeFormat(undefined,{month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit',hour12:true});
  for(const entry of entries){
   const row=el('div',undefined,'quick-run cp-upcoming-run');row.style.setProperty('--cp-job-color',entry.color);
   const info=el('div');info.append(el('strong',entry.name+(entry.draft?' (draft)':'')),el('time',fmt.format(new Date(entry.ts)),'muted'));
   info.lastChild.dateTime=new Date(entry.ts).toISOString();row.append(info);root.append(row);
  }
  if(!entries.length)root.append(el('p',plan.length?'No runs within 8 years.':'Add a job or select a time to see upcoming runs.','muted'));
  status('qc-status','');
 }catch(e){status('qc-status',e.message,true);}
}
function makeToolbar(root){
 const bar=el('div',undefined,'actions cp-design-toolbar');
 if(view==='Day'){
  const lab=el('label','Execution interval '),sel=el('select');sel.setAttribute('aria-label','Time slot interval');
  for(const n of [1,5,15,30,60]){const o=el('option',n+' min');o.value=n;sel.append(o);}
  sel.value=resolution;sel.onchange=()=>{resolution=Number(sel.value);render();};lab.append(sel);bar.append(lab);
 }else{
  const lab=el('label','New job time (UTC) '),t=el('input');t.type='time';t.value=clock;
  t.onchange=()=>{if(/^\d{2}:\d{2}$/.test(t.value))clock=t.value;};lab.append(t);bar.append(lab);
 }
 const hint=el('span',view==='Day'?'Click or drag across a job row to add/remove runs.':'Click or drag dates to repeat '+(view==='Week'?'weekly':'monthly')+'. Existing jobs keep their execution times.','muted');
 bar.append(hint);root.append(bar);
}
function render(){
 renderRuns();
 const root=$('cp-content'),prev=root.querySelector('.cp-scroll'),left=prev?.scrollLeft||0;root.replaceChildren();
 const editor=$('cp-paste');
 if(editor.value===editorDefault){editorDefault=jobs.length?exportPlan(jobs):examplePlan;editor.value=editorDefault;}
 $('cp-copy-all').disabled=!jobs.length;$('cp-undo').disabled=!undo;$('cp-update').disabled=selected<0;
 $('cp-editor').hidden=view!=='Expr';
 for(const id of ['cp-date','cp-prev','cp-next','cp-today'])$(id).hidden=view==='Expr';
 for(const b of document.querySelectorAll('[data-cp-view]'))b.setAttribute('aria-pressed',String(b.dataset.cpView===view));
 if(view==='Expr')return;
 const {start,end}=period(date,view),day=view==='Day';
 $('cp-date').value=start.toISOString().slice(0,10);
 makeToolbar(root);
 const keys=day?Array.from({length:1440/resolution},(_,i)=>i*resolution):Array.from({length:view==='Week'?7:Math.round((end-start)/86400000)},(_,i)=>view==='Week'?(i+1)%7:i+1);
 const label=k=>day?timeLabel(k):view==='Week'?['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][k]:String(k);
 const scroll=el('div',undefined,'cp-scroll'),grid=el('div',undefined,'cp-grid cp-edit-grid');
 grid.style.setProperty('--cp-columns',keys.length);grid.style.setProperty('--cp-cell-width',day?(resolution>=30?'16px':'24px'):'30px');
 const head=el('div',undefined,'cp-row');head.append(el('span','Job','cp-label'));const headAxis=el('div',undefined,'cp-edit-axis');
 keys.forEach((k,i)=>{const t=el('span',!day||k%(resolution>=30?180:60)===0?label(k):'','cp-tick');if(day&&k%60===0)t.classList.add('cp-hour-boundary');headAxis.append(t);});
 head.append(headAxis);grid.append(head);
 const overlaps=new Map();if(day)for(let i=0;i<jobs.length;i++)if(jobs[i].enabled)for(const m of jobBins(expressionFor(i)||'',start,end,view).minuteHits)overlaps.set(m,(overlaps.get(m)||0)+1);
 let total=0;
 for(let i=0;i<=jobs.length;i++){
  const isNew=i===jobs.length,idx=isNew?-1:i,j=isNew?null:jobs[i];
  const expr=expressionFor(idx)||'',color=colorFor(idx),name=j?.name||newName||'New job';
  const row=el('div',undefined,'cp-row');row.dataset.job=idx;row.classList.toggle('cp-selected',selected===idx);row.classList.toggle('cp-new-row',isNew);
  const side=el('div',undefined,'cp-label'),input=el('input');input.value=isNew?newName:j.name;input.placeholder=isNew?'New job':'';input.maxLength=120;
  input.className='cp-inline-name';input.setAttribute('aria-label',isNew?'New job name':'Job name: '+j.name);input.style.setProperty('--cp-job-color',color);
  input.onfocus=()=>{if(selected!==idx){sync(idx);renderSelection();renderRuns();}};
  input.onchange=()=>{const n=input.value.trim();if(isNew){newName=n;renderRuns();return;}if(n&&n!==j.name){snapshot();j.name=n;save();render();}else input.value=j.name;};
  input.onkeydown=e=>{if(e.key==='Enter')input.blur();if(e.key==='Escape'){input.value=isNew?newName:j.name;input.blur();}};
  side.append(input);
  if(j){const tools=el('div',undefined,'cp-row-tools');tools.append(button(j.enabled?'Hide':'Show',()=>{snapshot();j.enabled=!j.enabled;save();render();}),button('Delete',()=>{snapshot();jobs.splice(idx,1);sync(-1);save();render();}));side.append(tools);}
  row.append(side);
  const axis=el('div',undefined,'cp-edit-axis');axis.style.setProperty('--cp-job-color',color);
  const data=jobBins(expr,start,end,view);if(j?.enabled)total+=data.total;
  const pattern=paintPattern(expr,view,clock);
  const editable=!!pattern&&(!j||j.enabled);
  if(!editable){axis.classList.add('cp-readonly');axis.title=j&&!j.enabled?'Show this job to edit it.':'Mixed calendar rules: edit EXPR or the form to preserve the schedule.';if(j?.enabled)side.append(el('span','Edit via EXPR','muted'));}
  // Keep exact minute markers at coarse zoom, including executions between slot boundaries.
  const counts=day?Array(keys.length).fill(0):data.counts;
  const shared=new Set();if(day)for(const m of data.minuteHits){const n=Math.floor(m/resolution);counts[n]++;if(overlaps.get(m)>1)shared.add(n);}
  if(day&&pattern&&[...pattern.slots].some(m=>m%resolution!==0))side.append(el('span','Finer interval for individual runs','muted'));
  const patternCells=new Set(pattern?[...pattern.slots].map(m=>day?Math.floor(m/resolution)*resolution:m):[]);
  const patternCount=k=>Number(patternCells.has(k));
  const nodes=[];
  const updateVisual=(from,to,add)=>{
   for(let n=0;n<nodes.length;n++){const b=nodes[n],preview=n>=Math.min(from,to)&&n<=Math.max(from,to);
    b.classList.toggle('cp-paint-add',preview&&add);b.classList.toggle('cp-paint-remove',preview&&!add);}
  };
  const apply=(from,to,add)=>{
   if(!editable)return;
   const current=paintPattern(expressionFor(idx)||'',view,clock);if(!current)return;
   for(let n=Math.min(from,to);n<=Math.max(from,to);n++){const k=keys[n];if(add){if(!day||![...current.slots].some(m=>m>=k&&m<k+resolution))current.slots.add(k);}else if(day){for(const m of current.slots)if(m>=k&&m<k+resolution)current.slots.delete(m);}else current.slots.delete(k);}
   const next=paintExpression(current,view);
   commit(idx,next,j?.name||newName,color);
   tell(next?'Schedule updated · '+(view==='Day'?'time slots':view==='Week'?'weekdays':'month dates'):'Schedule removed. Undo to restore.');
  };
  keys.forEach((k,n)=>{
   const count=counts[n]||0,active=patternCount(k)>0;
   const b=button('',()=>{});b.className='cp-slot secondary';b.dataset.slot=k;b.dataset.index=n;b.setAttribute('aria-label',name+' · '+label(k)+' UTC · '+count+' runs');b.setAttribute('aria-pressed',String(active));
   b.title=label(k)+' UTC · '+count+' runs'+(!editable?' · '+axis.title:'');
   if(day&&k%60===0)b.classList.add('cp-hour-boundary');
   if(count&&j?.enabled!==false){b.classList.add('cp-run');if(count>1||!day)b.textContent=String(count);}
   if(active&&!count&&j?.enabled!==false)b.classList.add('cp-ghost');
   if(day&&count&&!pattern?.slots.has(k))b.classList.add('cp-offgrid');
   if(j?.enabled&&shared.has(n)){b.classList.add('cp-overlap');b.title+=' · overlapping execution';}
   b.disabled=!editable;
   b.onclick=e=>{if(e.detail===0||e.pointerType==='touch'||!mouseHandled){apply(n,n,!active);}mouseHandled=false;};
   nodes.push(b);axis.append(b);
  });
  let drag=null,mouseHandled=false;
  const position=e=>{const rect=axis.getBoundingClientRect();return Math.max(0,Math.min(keys.length-1,Math.floor((e.clientX-rect.left)/rect.width*keys.length)));};
  axis.onpointerdown=e=>{const b=e.target.closest('[data-index]');if(!editable||!b||e.pointerType!=='mouse'||e.button!==0)return;e.preventDefault();const n=Number(b.dataset.index);drag={from:n,to:n,add:!patternCount(keys[n])};mouseHandled=false;axis.setPointerCapture(e.pointerId);updateVisual(n,n,drag.add);};
  axis.onpointermove=e=>{if(!drag)return;drag.to=position(e);updateVisual(drag.from,drag.to,drag.add);};
  axis.onpointerup=e=>{if(!drag)return;const g=drag;drag=null;mouseHandled=true;if(axis.hasPointerCapture(e.pointerId))axis.releasePointerCapture(e.pointerId);apply(g.from,g.to,g.add);};
  axis.onpointercancel=()=>{drag=null;updateVisual(-1,-1,false);};
  row.append(axis);grid.append(row);
 }
 scroll.append(grid);root.append(scroll);scroll.scrollLeft=left;
 root.append(el('p',total+' runs · '+jobs.filter(j=>j.enabled).length+' visible jobs'+(day?' · '+[...overlaps.values()].filter(n=>n>1).length+' shared execution minutes':''),'muted'));
}
function renderSelection(){document.querySelectorAll('#cp-content .cp-row[data-job]').forEach(r=>r.classList.toggle('cp-selected',Number(r.dataset.job)===selected));}
export function show(id){if(id==='cron')renderRuns();}
export function init(){
 try{const raw=localStorage.getItem(key);if(raw){const a=JSON.parse(raw);if(Array.isArray(a)&&a.length<=50&&a.every(j=>typeof j.name==='string'&&j.name.length<=120&&typeof j.enabled==='boolean'&&/^#[0-9a-f]{6}$/i.test(j.color)&&draftExpressions(j.expr).length)){jobs=a;$('cp-remember').checked=true;}}}catch{}
 $('cp-color').value=COLORS[jobs.length%COLORS.length];
 for(const b of document.querySelectorAll('[data-cp-view]'))b.onclick=()=>{view=b.dataset.cpView;render();};
 $('cp-date').onchange=()=>{const d=new Date($('cp-date').value+'T00:00:00Z');if(Number.isFinite(+d)){date=d;render();}};
 for(const [id,dir] of [['cp-prev',-1],['cp-next',1]])$(id).onclick=()=>{date=period(date,view).start;if(view==='Month')date.setUTCMonth(date.getUTCMonth()+dir);else date.setUTCDate(date.getUTCDate()+dir*(view==='Week'?7:1));render();};
 $('cp-today').onclick=()=>{date=new Date();render();};
 $('qc-expression').addEventListener('input',()=>{if(!syncing)render();});
 $('cp-color').addEventListener('input',render);
 $('qc-start').addEventListener('input',renderRuns);
 $('qc-now').onclick=()=>{$('qc-start').value='';renderRuns();};
 $('cp-add').onclick=()=>{try{const expr=draftExpressions($('qc-expression').value).join('\n');if(!expr)throw Error('Select a time or enter an expression.');commit(-1,expr,newName,$('cp-color').value);}catch(e){tell(e.message);}};
 $('cp-update').onclick=()=>{try{const expr=draftExpressions($('qc-expression').value).join('\n');if(selected<0)return;if(!expr)throw Error('Enter an expression.');commit(selected,expr,jobs[selected].name,$('cp-color').value);}catch(e){tell(e.message);}};
 $('cp-copy-all').onclick=()=>copyWithFeedback($('cp-copy-all'),exportPlan(jobs));
 $('cp-import').onclick=()=>{try{const next=importPlan($('cp-paste').value,jobs);snapshot();jobs=next;editorDefault=$('cp-paste').value;sync(-1);save();render();tell('Schedule imported. Undo to restore previous jobs.');}catch(e){tell(e.message);}};
 $('cp-undo').onclick=()=>{if(undo){jobs=undo;undo=null;sync(-1);save();render();tell('Restored previous schedule.');}};
 $('cp-remember').onchange=save;render();
}
