import {$,el,copyWithFeedback} from '../ui.js?v=4';
import {parseCron} from './quick-core.js?v=3';
import {COLORS,period,bins,exportPlan,importPlan} from './cron-plan-core.js?v=1';
let jobs=[],view='Day',date=new Date(),selected=-1,undo=null;
const key='littletools-cron-plan-v1';
const examplePlan=[
  '# AI: Return the schedule in this format, one job per line.',
  '# Convert requested local times to UTC. Keep a short description after #.',
  'Timezone: UTC',
  'Format: Standard 5-field cron',
  '',
  '0 2 * * *  # Daily backup at 02:00 UTC',
  '*/15 9-17 * * MON-FRI  # Every 15 minutes on weekdays, 09:00–17:59 UTC',
  '0 0 1 * *  # Monthly report on the first day'
].join('\n');
let editorDefault='';
const button=(label,action)=>{const b=el('button',label,'secondary small');b.type='button';b.onclick=action;return b;};
const tell=s=>{$('cp-status').textContent=s;};
function save(){
  try{if($('cp-remember').checked)localStorage.setItem(key,JSON.stringify(jobs));else localStorage.removeItem(key);}catch{tell('Browser storage unavailable.');}
}
function change(fn){undo=structuredClone(jobs);fn();save();render();}
function load(i){
  selected=i;const j=jobs[i];$('qc-expression').value=j.expr;$('qc-expression').dispatchEvent(new Event('input'));
  $('cp-color').value=j.color;$('cp-update').disabled=false;
}
function render(){
  const root=$('cp-content');root.replaceChildren();
  const editor=$('cp-paste');
  if(editor.value===editorDefault){
    editorDefault=jobs.length?exportPlan(jobs):examplePlan;
    editor.value=editorDefault;
  }
  $('cp-copy-all').disabled=!jobs.length;$('cp-undo').disabled=!undo;$('cp-update').disabled=selected<0||!jobs[selected];
  $('cp-date').hidden=view==='Expr';$('cp-prev').hidden=view==='Expr';$('cp-next').hidden=view==='Expr';$('cp-today').hidden=view==='Expr';
  for(const b of document.querySelectorAll('[data-cp-view]'))b.setAttribute('aria-pressed',String(b.dataset.cpView===view));
  if(!jobs.length){if(view!=='Expr')root.append(el('p','Add a cron expression below to see its schedule.','muted'));return;}
  const {start,end}=period(date,view);const day=view==='Day';
  $('cp-date').value=start.toISOString().slice(0,10);
  const data=jobs.map(j=>bins(j.expr,start,end,view));
  const hits=new Map();if(day)for(let i=0;i<jobs.length;i++)if(jobs[i].enabled)for(const m of data[i].minuteHits)hits.set(m,(hits.get(m)||0)+1);
  const scroll=el('div',undefined,'cp-scroll');const grid=el('div',undefined,'cp-grid');
  if(view!=='Expr'){
    const head=el('div',undefined,'cp-row');head.append(el('span','Job','cp-label'));
    const axis=el('div',undefined,'cp-axis');const n=data[0].counts.length;
    axis.style.gridTemplateColumns='repeat('+n+',minmax(0,1fr))';
    for(let i=0;i<n;i++){axis.append(el('span',day?(i%3===0?String(i).padStart(2,'0'):''):view==='Week'?['Mon','Tue','Wed','Thu','Fri','Sat','Sun'][i]:String(i+1)));}
    head.append(axis);grid.append(head);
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
  for(const b of document.querySelectorAll('[data-cp-view]'))b.onclick=()=>{view=b.dataset.cpView;if(view==='Expr')$('cp-paste').closest('details').open=true;render();};
  $('cp-date').onchange=()=>{const d=new Date($('cp-date').value+'T00:00:00Z');if(Number.isFinite(+d)){date=d;render();}};
  for(const [id,dir] of [['cp-prev',-1],['cp-next',1]])$(id).onclick=()=>{date=period(date,view).start;if(view==='Month')date.setUTCMonth(date.getUTCMonth()+dir);else date.setUTCDate(date.getUTCDate()+dir*(view==='Week'?7:1));render();};
  $('cp-today').onclick=()=>{date=new Date();render();};
  $('cp-add').onclick=()=>{try{const expr=$('qc-expression').value.trim().replace(/\s+/g,' ');parseCron(expr);if(jobs.length>=50)throw Error('Maximum 50 jobs.');change(()=>jobs.push({expr,name:'Job '+(jobs.length+1),color:$('cp-color').value,enabled:true}));$('cp-color').value=COLORS[jobs.length%COLORS.length];tell('Added. Rename the job in the timeline.');}catch(e){tell(e.message);}};
  $('cp-update').onclick=()=>{try{const expr=$('qc-expression').value.trim().replace(/\s+/g,' ');parseCron(expr);change(()=>Object.assign(jobs[selected],{expr,color:$('cp-color').value}));tell('Updated.');}catch(e){tell(e.message);}};
  $('cp-copy-all').onclick=()=>copyWithFeedback($('cp-copy-all'),exportPlan(jobs));
  $('cp-import').onclick=()=>{try{const next=importPlan($('cp-paste').value,jobs);change(()=>{jobs=next;selected=-1;});tell('Schedule imported. Undo to restore previous jobs.');}catch(e){tell(e.message);}};
  $('cp-undo').onclick=()=>{if(undo){jobs=undo;undo=null;selected=-1;save();render();tell('Restored previous schedule.');}};
  $('cp-remember').onchange=save;render();
}
