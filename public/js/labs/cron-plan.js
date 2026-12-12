import {$,el,copyWithFeedback} from '../ui.js?v=4';
import {parseCron} from './quick-core.js?v=3';
import {COLORS,period,bins,exportPlan,importPlan,visualCron,draftExpressions} from './cron-plan-core.js?v=2';
let jobs=[],view='Day',date=new Date(),selected=-1,undo=null;
const key='littletools-cron-plan-v1';
const examplePlan=[
  '# AI: Convert my requirements into this format, one job per line.',
  '# Use multiple expressions if necessary; do not add unintended execution times.',
  '# Convert requested local times to UTC. Keep a short description after #.',
  'Timezone: UTC',
  'Format: Standard 5-field cron',
  '',
  '0 2 * * *  # Daily backup at 02:00 UTC',
  '*/15 9-17 * * MON-FRI  # Every 15 minutes on weekdays, 09:00–17:59 UTC',
  '0 0 1 * *  # Monthly report on the first day'
].join('\n');
let editorDefault='';
let visualMode=null,minutes=new Set(),days=new Set(),resolution=30,clock='09:00',anchor=null,visualEditing=false;
const pad=n=>String(n).padStart(2,'0');
const labelTime=n=>pad(Math.floor(n/60))+':'+pad(n%60);
function resetVisual(){visualMode=null;minutes.clear();days.clear();anchor=null;}
function draft(){try{return draftExpressions($('qc-expression').value);}catch{return [];}}
function writeVisual(){
  let expr=[];
  if(visualMode==='Day')expr=visualCron(minutes);
  else if(days.size){const [h,m]=clock.split(':').map(Number);const d=[...days].sort((a,b)=>a-b).join(',');
    expr=visualCron([h*60+m],visualMode==='Month'?d:'*',visualMode==='Week'?d:'*');}
  visualEditing=true;$('qc-expression').value=expr.join('\n');$('qc-expression').dispatchEvent(new Event('input'));visualEditing=false;render();
}
function beginVisual(){
  if(visualMode===view)return;
  resetVisual();visualMode=view;
  // Seed a daily draft only when it is genuinely daily; never silently broaden a restricted cron.
  const expr=draft();
  if(view==='Day'&&expr.length&&expr.every(e=>e.split(' ').slice(2).every(x=>x==='*'))){
    const {start,end}=period(date,'Day');
    for(const e of expr)for(const m of bins(e,start,end,'Day').minuteHits)minutes.add(m);
  }
}
function renderDesigner(root,start,end){
  const wrap=el('div',undefined,'cp-designer');
  const bar=el('div',undefined,'actions cp-design-toolbar');
  const heading=el('strong',view==='Day'?'Repeat daily':view==='Week'?'Repeat weekly':'Repeat monthly');
  bar.append(heading);
  if(view==='Day'){
    const lab=el('label','Execution interval '),sel=el('select');
    sel.setAttribute('aria-label','Time slot interval');
    for(const n of [1,5,15,30,60]){const o=el('option',n+' min');o.value=n;sel.append(o);}
    sel.value=resolution;sel.onchange=()=>{resolution=Number(sel.value);anchor=null;render();};lab.append(sel);bar.append(lab);
  }else{
    const lab=el('label','Execution time (UTC) '),time=el('input');time.type='time';time.value=clock;time.required=true;
    time.onchange=()=>{if(!/^\d{2}:\d{2}$/.test(time.value))return;clock=time.value;if(visualMode===view)writeVisual();};lab.append(time);bar.append(lab);
  }
  wrap.append(bar);
  const hint=view==='Day'?'Tap times to select executions; drag or Shift-click to fill a range at the chosen interval.':view==='Week'?'Tap weekdays to repeat at the selected UTC time.':'Tap dates to repeat every month at the selected UTC time (missing dates are skipped).';
  wrap.append(el('p',hint,'muted'));
  const grid=el('div',undefined,'cp-select-grid');
  const current=draft();const preview=new Set();
  if(view==='Day')for(const e of current)for(const m of bins(e,start,end,'Day').minuteHits)preview.add(m);
  const focusKey=k=>root.querySelector('[data-slot="'+k+'"]')?.focus({preventScroll:true});
  const slot=(k,txt,active,action)=>{
    const b=button(txt,()=>{});b.className='secondary cp-slot';b.dataset.slot=k;b.setAttribute('aria-pressed',String(active));b.style.setProperty('--cp-job-color',$('cp-color').value);
    b.onclick=e=>{action(e);focusKey(k);};return b;
  };
  if(view==='Day'){
    // Mouse drag paints a contiguous range; touch remains tap-to-select so scrolling works.
    let dragStart=null,suppressClick=false;
    grid.addEventListener('pointerdown',e=>{const b=e.target.closest('[data-slot]');if(e.pointerType==='mouse'&&e.button===0&&b){dragStart=Number(b.dataset.slot);suppressClick=false;}});
    grid.addEventListener('pointerup',e=>{
      const b=e.target.closest('[data-slot]');if(dragStart===null||!b){dragStart=null;return;}
      const finish=Number(b.dataset.slot),start=dragStart;dragStart=null;
      if(start===finish)return;
      suppressClick=true;beginVisual();
      for(let i=Math.min(start,finish);i<=Math.max(start,finish);i+=resolution)minutes.add(i);
      anchor=finish;writeVisual();focusKey(finish);
    });
    grid.addEventListener('pointerleave',()=>{dragStart=null;});
    grid.addEventListener('click',e=>{if(suppressClick){e.stopImmediatePropagation();suppressClick=false;}},true);
    grid.classList.add('cp-select-day');grid.style.setProperty('--cp-slot-cols',60/resolution);
    for(let h=0;h<24;h++){
      const row=el('div',undefined,'cp-select-hour');row.append(el('span',pad(h)+':00','muted'));
      for(let m=0;m<60;m+=resolution){
        const n=h*60+m,active=visualMode===view?minutes.has(n):preview.has(n);
        const b=slot(n,labelTime(n),active,e=>{
          beginVisual();
          if(e.shiftKey&&anchor!==null){for(let i=Math.min(anchor,n);i<=Math.max(anchor,n);i+=resolution)minutes.add(i);}
          else if(minutes.has(n))minutes.delete(n);else minutes.add(n);
          anchor=n;writeVisual();
        });row.append(b);
      }
      grid.append(row);
    }
  }else{
    const names=['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];grid.classList.add('cp-select-days');
    if(view==='Month'){
      for(const name of names)grid.append(el('span',name,'muted'));
      const offset=(start.getUTCDay()+6)%7;
      for(let i=0;i<offset;i++)grid.append(el('span'));
    }
    const count=view==='Week'?7:Math.round((end-start)/86400000);
    for(let i=0;i<count;i++){
      const k=view==='Week'?(i+1)%7:i+1;
      const active=visualMode===view&&days.has(k);
      grid.append(slot(k,view==='Week'?names[i]:String(k),active,()=>{beginVisual();if(days.has(k))days.delete(k);else days.add(k);writeVisual();}));
    }
  }
  const scroll=el('div',undefined,'cp-design-scroll');scroll.append(grid);wrap.append(scroll);
  if(view==='Day'&&[...preview].some(m=>m%resolution!==0))wrap.append(el('p','Some runs fall between the displayed slots. Choose a finer interval to edit them.','muted'));
  if(current.length){
    const line=el('p',current.join(' · '),'cp-draft-expression');wrap.append(line);
    if(visualMode!==view)wrap.append(el('p','Draft preview below. Selecting a new pattern replaces the draft, not saved jobs.','muted'));
  }
  root.append(wrap);
}
const button=(label,action)=>{const b=el('button',label,'secondary small');b.type='button';b.onclick=action;return b;};
const tell=s=>{$('cp-status').textContent=s;};
function save(){
  try{if($('cp-remember').checked)localStorage.setItem(key,JSON.stringify(jobs));else localStorage.removeItem(key);}catch{tell('Browser storage unavailable.');}
}
function change(fn){undo=structuredClone(jobs);fn();save();render();}
function load(i){
  resetVisual();selected=i;const j=jobs[i];$('cp-color').value=j.color;$('qc-expression').value=j.expr;$('qc-expression').dispatchEvent(new Event('input'));
  $('cp-update').disabled=false;
}
function render(){
  const root=$('cp-content'),oldScroll=root.querySelector('.cp-design-scroll'),scrollTop=oldScroll?.scrollTop||0,scrollLeft=oldScroll?.scrollLeft||0;root.replaceChildren();
  const editor=$('cp-paste');
  if(editor.value===editorDefault){
    editorDefault=jobs.length?exportPlan(jobs):examplePlan;
    editor.value=editorDefault;
  }
  $('cp-copy-all').disabled=!jobs.length;$('cp-undo').disabled=!undo;$('cp-update').disabled=selected<0||!jobs[selected];
  $('cp-editor').hidden=view!=='Expr';$('cp-date').hidden=view==='Expr';$('cp-prev').hidden=view==='Expr';$('cp-next').hidden=view==='Expr';$('cp-today').hidden=view==='Expr';
  for(const b of document.querySelectorAll('[data-cp-view]'))b.setAttribute('aria-pressed',String(b.dataset.cpView===view));
  const {start,end}=period(date,view);const day=view==='Day';
  $('cp-date').value=start.toISOString().slice(0,10);
  if(view!=='Expr'){renderDesigner(root,start,end);const scroll=root.querySelector('.cp-design-scroll');scroll.scrollTop=scrollTop;scroll.scrollLeft=scrollLeft;}
  if(!jobs.length&&(!draft().length||view==='Expr'))return;
  const data=jobs.map(j=>bins(j.expr,start,end,view));
  const draftData=view==='Expr'?[]:draft().map(e=>bins(e,start,end,view));
  const previewCounts=Array.from({length:day?24:Math.round((end-start)/86400000)},(_,i)=>draftData.reduce((n,d)=>n+d.counts[i],0));
  const hits=new Map();if(day)for(let i=0;i<jobs.length;i++)if(jobs[i].enabled)for(const m of data[i].minuteHits)hits.set(m,(hits.get(m)||0)+1);
  const scroll=el('div',undefined,'cp-scroll');const grid=el('div',undefined,'cp-grid');
  if(view!=='Expr'){
    const head=el('div',undefined,'cp-row');head.append(el('span','Job','cp-label'));
    const axis=el('div',undefined,'cp-axis');const n=previewCounts.length;
    axis.style.gridTemplateColumns='repeat('+n+',minmax(0,1fr))';
    for(let i=0;i<n;i++){axis.append(el('span',day?(i%3===0?String(i).padStart(2,'0'):''):view==='Week'?['Mon','Tue','Wed','Thu','Fri','Sat','Sun'][i]:String(i+1)));}
    head.append(axis);grid.append(head);
    if(draftData.length){
      const row=el('div',undefined,'cp-row'),label=el('span','Draft · not added','cp-label'),axis=el('div',undefined,'cp-axis');
      axis.style.gridTemplateColumns='repeat('+previewCounts.length+',minmax(0,1fr))';
      for(const count of previewCounts){const cell=el('div',undefined,'cp-cell');if(count){const mark=el('span',String(count),'cp-mark cp-draft-mark');mark.style.backgroundColor=$('cp-color').value;cell.append(mark);}axis.append(cell);}
      row.append(label,axis);grid.append(row);
    }
  }
  jobs.forEach((j,i)=>{
    const row=el('div',undefined,'cp-row');const label=el('div',undefined,'cp-label');
    const name=button(j.name,()=>load(i));name.classList.add('cp-name');name.style.setProperty('--cp-job-color',j.color);
    name.ondblclick=()=>rename();function rename(){const input=el('input');input.value=j.name;input.maxLength=120;input.setAttribute('aria-label','Job description');name.replaceWith(input);input.focus();input.select();let done=false;const finish=commit=>{if(done)return;done=true;if(commit&&input.value.trim())change(()=>j.name=input.value.trim());else render();};input.onblur=()=>finish(true);input.onkeydown=e=>{if(e.key==='Enter')finish(true);if(e.key==='Escape')finish(false);};}
    const tools=el('div',undefined,'cp-row-tools');tools.append(button('Rename',rename),button(j.enabled?'Hide':'Show',()=>change(()=>j.enabled=!j.enabled)),button('Delete',()=>change(()=>{jobs.splice(i,1);selected=-1;})));
    label.append(name,tools);row.append(label);
    if(view==='Expr'){
      const right=el('div',undefined,'cp-expr');right.append(el('code',j.expr),button('Copy',()=>{}));right.lastChild.onclick=()=>copyWithFeedback(right.lastChild,j.expr);row.append(right);
    }else{
      const axis=el('div',undefined,'cp-axis');axis.style.gridTemplateColumns='repeat('+data[i].counts.length+',minmax(0,1fr))';
      data[i].counts.forEach((count,k)=>{const cell=el('div',undefined,'cp-cell');const text=day?String(k).padStart(2,'0')+':00 UTC':new Date(start.getTime()+k*86400000).toISOString().slice(0,10);cell.title=text+' · '+count+' runs';if(count&&j.enabled){const mark=button(String(count),()=>tell(j.name+' · '+text+' · '+count+' runs'+(day?' at minutes '+[...data[i].minuteHits].filter(m=>Math.floor(m/60)===k).map(m=>String(m%60).padStart(2,'0')).join(', '):'')));mark.className='cp-mark';mark.style.backgroundColor=j.color;mark.setAttribute('aria-label',cell.title);if(day&&[...data[i].minuteHits].some(m=>Math.floor(m/60)===k&&hits.get(m)>1))mark.classList.add('cp-overlap');cell.append(mark);}axis.append(cell);});
      row.append(axis);
    }
    if(!j.enabled)row.classList.add('cp-disabled');grid.append(row);
  });
  scroll.append(grid);root.append(scroll);
  if(view!=='Expr'){const total=data.reduce((s,x,i)=>s+(jobs[i].enabled?x.total:0),0);root.append(el('p',total+' runs · '+jobs.filter(j=>j.enabled).length+' visible jobs'+(day?' · '+[...hits.values()].filter(n=>n>1).length+' shared execution minutes':''),'muted'));}
}
export function init(){
  try{const raw=localStorage.getItem(key);if(raw){const a=JSON.parse(raw);if(Array.isArray(a)&&a.length<=50&&a.every(j=>typeof j.name==='string'&&j.name.length<=120&&typeof j.enabled==='boolean'&&/^#[0-9a-f]{6}$/i.test(j.color)&&(parseCron(j.expr),true))){jobs=a;$('cp-remember').checked=true;}}}catch{}
  $('cp-color').value=COLORS[jobs.length%COLORS.length];
  for(const b of document.querySelectorAll('[data-cp-view]'))b.onclick=()=>{view=b.dataset.cpView;render();};
  $('cp-date').onchange=()=>{const d=new Date($('cp-date').value+'T00:00:00Z');if(Number.isFinite(+d)){date=d;render();}};
  for(const [id,dir] of [['cp-prev',-1],['cp-next',1]])$(id).onclick=()=>{date=period(date,view).start;if(view==='Month')date.setUTCMonth(date.getUTCMonth()+dir);else date.setUTCDate(date.getUTCDate()+dir*(view==='Week'?7:1));render();};
  $('cp-today').onclick=()=>{date=new Date();render();};
  $('qc-expression').addEventListener('input',()=>{if(!visualEditing){resetVisual();render();}});
  $('cp-color').addEventListener('input',render);
  $('cp-add').onclick=()=>{try{const exprs=draftExpressions($('qc-expression').value);if(!exprs.length)throw Error('Select a time or enter an expression.');if(jobs.length+exprs.length>50)throw Error('Maximum 50 jobs.');const color=$('cp-color').value;change(()=>{for(const expr of exprs)jobs.push({expr,name:'Job '+(jobs.length+1),color,enabled:true});});resetVisual();$('qc-expression').value='';$('cp-color').value=COLORS[jobs.length%COLORS.length];$('qc-expression').dispatchEvent(new Event('input'));tell('Added. Rename the job in the timeline.');}catch(e){tell(e.message);}};
  $('cp-update').onclick=()=>{try{const exprs=draftExpressions($('qc-expression').value);if(!exprs.length)throw Error('Select a time or enter an expression.');if(jobs.length-1+exprs.length>50)throw Error('Maximum 50 jobs.');const original=jobs[selected],color=$('cp-color').value;change(()=>{jobs.splice(selected,1,...exprs.map(expr=>({...original,expr,color})));selected=-1;});resetVisual();$('qc-expression').value='';$('qc-expression').dispatchEvent(new Event('input'));tell('Updated.');}catch(e){tell(e.message);}};
  $('cp-copy-all').onclick=()=>copyWithFeedback($('cp-copy-all'),exportPlan(jobs));
  $('cp-import').onclick=()=>{try{const next=importPlan($('cp-paste').value,jobs);editorDefault=$('cp-paste').value;resetVisual();$('qc-expression').value='';change(()=>{jobs=next;selected=-1;});$('qc-expression').dispatchEvent(new Event('input'));tell('Schedule imported. Undo to restore previous jobs.');}catch(e){tell(e.message);}};
  $('cp-undo').onclick=()=>{if(undo){jobs=undo;undo=null;selected=-1;save();render();tell('Restored previous schedule.');}};
  $('cp-remember').onchange=save;render();
}
