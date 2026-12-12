import {$,el,status,copyWithFeedback,download,table} from '../ui.js?v=4';
import {compareText,parseCron,nextCron,digestHex,checksumMatches,splitUrl,buildUrl,dataRows,selectRows,dataObjects,cellText} from './quick-core.js?v=3';
import {toCSV} from '../csv.js?v=3';
import {highlight} from '../pretty-json.js?v=3';
import {profileTable,tokenCounts,plainCSV,KINDS,DEFAULT_TOKENS} from './profile-core.js?v=2';
import {fmt} from './sql-chart.js?v=3';
import {bindScratchSelect} from '../scratchpad.js?v=5';

const value=id=>$(id).value;
const set=(id,v)=>{$(id).value=v;};
const listen=(id,event,fn)=>$(id).addEventListener(event,fn);
const buttons=(ids,disabled)=>ids.forEach(id=>$(id).disabled=disabled);
const defer=(fn,ms=180)=>{let timer;return()=>{clearTimeout(timer);timer=setTimeout(fn,ms);};};
const sampleA='{\n  "status": "pending",\n  "items": [1, 2],\n  "retry": false\n}';
const sampleB='{\n  "status": "paid",\n  "items": [1, 2, 3],\n  "retry": true\n}';
function renderDiff(){
  const mode=value('qd-mode');if(!['words','lines','json'].includes(mode))return;$('qd-ws').disabled=mode==='json';
  const a=value('qd-a'),b=value('qd-b'),left=$('qd-left'),right=$('qd-right');
  left.replaceChildren();right.replaceChildren();
  if(!a&&!b){status('qd-status','Paste two inputs.');return;}
  try{
    const r=compareText(a,b,mode,$('qd-ws').checked);let adds=0,dels=0;
    for(const op of r.ops){
      const write=(root,tag)=>{
        const n=el(tag);
        if(mode==='json'&&op.text.length<=32768)highlight(n,op.text);else n.textContent=op.text;
        root.append(n);
      };
      if(op.type==='eq'){write(left,'span');write(right,'span');}
      if(op.type==='add'){write(right,'ins');adds++;}
      if(op.type==='del'){write(left,'del');dels++;}
    }
    status('qd-status',adds||dels?'+ '+adds+' added / − '+dels+' removed blocks':'No differences');
  }catch(e){status('qd-status',e.message,true);}
}
function initDiff(){
  const later=defer(renderDiff);
  for(const id of ['qd-a','qd-b'])listen(id,'input',later);
  for(const id of ['qd-mode','qd-ws'])listen(id,'change',renderDiff);
  $('qd-sample').onclick=()=>{set('qd-mode','json');set('qd-a',sampleA);set('qd-b',sampleB);renderDiff();$('qd-mode').dispatchEvent(new Event('change'));};
  $('qd-swap').onclick=()=>{const a=value('qd-a');set('qd-a',value('qd-b'));set('qd-b',a);renderDiff();};
  $('qd-clear').onclick=()=>{set('qd-a','');set('qd-b','');renderDiff();};
  renderDiff();
}
import {draftExpressions} from './cron-plan-core.js?v=3';
function renderCron(){
  const fields=$('qc-fields'),runs=$('qc-runs');fields.replaceChildren();runs.replaceChildren();
  const labels=['Minute','Hour','Day of month','Month','Weekday'];
  const rawExpr=value('qc-expression'),parts=rawExpr.trim().split(/\s+/),multiple=rawExpr.trim().includes('\n');
  if(!multiple){
    const inputs=[];
    labels.forEach((name,i)=>{
      const tile=el('label',undefined,'cron-field'),input=el('input');
      input.value=parts.length===5?parts[i]:['0','9','*','*','*'][i];
      input.spellcheck=false;input.setAttribute('aria-label',name);
      input.onchange=()=>{set('qc-expression',inputs.map(x=>x.value.trim()).join(' '));$('qc-expression').dispatchEvent(new Event('input'));};
      inputs.push(input);tile.append(el('span',name,'muted'),input);fields.append(tile);
    });
  }else fields.append(el('span','Multiple expressions: edit each line directly.','muted'));
  try{
    const exprs=draftExpressions(rawExpr);
    if(!exprs.length){status('qc-status','Select a time or enter an expression.');$('qc-copy').disabled=true;return;}
    const raw=value('qc-start').trim();
    if(raw&&!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?Z$/i.test(raw))throw Error('Use UTC ISO format, e.g. 2027-01-01T00:00:00Z.');
    const start=raw?new Date(raw):new Date();
    if(raw&&Number.isFinite(start.getTime())&&start.toISOString().slice(0,16)!==raw.slice(0,16))throw Error('Invalid calendar date.');
    const dates=[...new Set(exprs.flatMap(expr=>nextCron(expr,start).map(d=>+d)))].sort((a,b)=>a-b).slice(0,10).map(n=>new Date(n));const fmt=new Intl.DateTimeFormat(undefined,{dateStyle:'medium',timeStyle:'short'});
    for(const [i,d] of dates.entries()){
      const row=el('div',undefined,'quick-run');
      const info=el('div');info.append(el('strong',d.toISOString().replace('T',' ').slice(0,16)+' UTC'),el('span',fmt.format(d)+' · local','muted'));
      row.append(el('span',String(i+1).padStart(2,'0'),'mono muted'),info);runs.append(row);
    }
    status('qc-status',dates.length<10?dates.length+' runs within 8 years':'');
    $('qc-copy').disabled=false;
  }catch(e){status('qc-status',e.message,true);$('qc-copy').disabled=true;}
}
function initCron(){
  for(const id of ['qc-expression','qc-start'])listen(id,'input',defer(renderCron));
  for(const b of document.querySelectorAll('[data-cron]'))b.onclick=()=>{set('qc-expression',b.dataset.cron);$('qc-expression').dispatchEvent(new Event('input'));renderCron();};
  $('qc-now').onclick=()=>{set('qc-start','');renderCron();};
  $('qc-copy').onclick=()=>copyWithFeedback($('qc-copy'),value('qc-expression'));
  renderCron();
}
let hashFile=null,hashGeneration=0;
const hashMode=()=>document.querySelector('input[name="qh-mode"]:checked').value;
function verifyHash(){
  const actual=value('qh-result');
  if(!actual){status('qh-match','');return;}
  try{const same=checksumMatches(actual,value('qh-expected'));status('qh-match',same===null?'':same?'✓ Match':'✕ Mismatch',same===false);}
  catch(e){status('qh-match',e.message,true);}
}
function resetHash(){hashGeneration++;set('qh-result','');buttons(['qh-copy'],true);status('qh-status','');verifyHash();}
function hashInputs(){
  $('qh-text-panel').hidden=hashMode()!=='text';
  $('qh-file-panel').hidden=hashMode()!=='file';
  $('qh-warning').hidden=value('qh-alg')!=='SHA-1';resetHash();
}
function chooseFile(file){
  resetHash();hashFile=null;
  if(!file){$('qh-file-name').textContent='';return;}
  if(file.size>50*1024*1024){$('qh-file-name').textContent='';status('qh-status','File exceeds 50 MiB.',true);return;}
  hashFile=file;$('qh-file-name').textContent=file.name+' · '+file.size.toLocaleString()+' bytes';
}
async function runHash(){
  resetHash();const generation=hashGeneration,algorithm=value('qh-alg');
  try{
    let bytes;
    if(hashMode()==='file'){
      if(!hashFile)throw Error('Choose a file.');
      status('qh-status','Reading file…');bytes=await hashFile.arrayBuffer();
    }else{
      if(value('qh-text').length>1000000)throw Error('Text exceeds 1 million characters.');
      bytes=new TextEncoder().encode(value('qh-text'));
    }
    if(generation!==hashGeneration)return;
    status('qh-status','Calculating…');
    const digest=await digestHex(algorithm,bytes);
    if(generation!==hashGeneration)return;
    set('qh-result',digest);buttons(['qh-copy'],false);status('qh-status',bytes.byteLength.toLocaleString()+' bytes · '+algorithm);verifyHash();
  }catch(e){if(generation===hashGeneration)status('qh-status',e.message,true);}
}
function initHash(){
  for(const n of document.querySelectorAll('input[name="qh-mode"]'))n.onchange=hashInputs;
  listen('qh-alg','change',hashInputs);listen('qh-text','input',resetHash);listen('qh-expected','input',verifyHash);
  listen('qh-file','change',e=>{chooseFile(e.target.files[0]);e.target.value='';});
  drop($('qh-file-panel'),chooseFile);
  $('qh-run').onclick=runHash;
  $('qh-clear').onclick=()=>{set('qh-text','');set('qh-expected','');set('qh-file','');chooseFile(null);};
  $('qh-copy').onclick=()=>copyWithFeedback($('qh-copy'),value('qh-result'));
  hashInputs();
}


function urlRows(){return [...$('ub-params').children].map(n=>[n.querySelector('[data-key]').value,n.querySelector('[data-value]').value]);}
function renderUrl(){
  try{const u=buildUrl(value('ub-base'),urlRows(),value('ub-fragment'));if(u.length>32768)throw Error('URL exceeds 32 KiB.');set('ub-result',u);status('ub-status','');buttons(['ub-copy'],false);}
  catch(e){set('ub-result','');status('ub-status',e.message,true);buttons(['ub-copy'],true);}
}
function urlRow(k='',v=''){
  const row=el('div',undefined,'url-param'),key=el('input'),val=el('input'),remove=el('button','×','secondary small');
  key.value=k;val.value=v;key.placeholder='Key';val.placeholder='Value';key.dataset.key='';val.dataset.value='';
  for(const [n,l] of [[key,'Parameter name'],[val,'Parameter value']]){n.setAttribute('aria-label',l);n.autocomplete='off';n.spellcheck=false;n.oninput=renderUrl;}
  remove.type='button';remove.setAttribute('aria-label','Remove parameter');remove.onclick=()=>{row.remove();renderUrl();};row.append(key,val,remove);return row;
}
function importUrl(raw){
  try{
    if(raw.length>32768)throw Error('URL exceeds 32 KiB.');
    const u=splitUrl(raw);
    if(u.params.length>100)throw Error('Limit: 100 parameters.');
    set('ub-base',u.base);set('ub-fragment',u.fragment);$('ub-params').replaceChildren(...u.params.map(([k,v])=>urlRow(k,v)));renderUrl();
  }catch(e){set('ub-result','');buttons(['ub-copy'],true);status('ub-status',e.message,true);}
}
function initUrl(){
  $('ub-params').append(urlRow('limit','10'));
  $('ub-add').onclick=()=>{if($('ub-params').children.length>=100){status('ub-status','Limit: 100 parameters.',true);return;}const r=urlRow();$('ub-params').append(r);r.querySelector('input').focus();renderUrl();};
  $('ub-import').onclick=()=>importUrl(value('ub-source'));
  $('ub-from-decode').onclick=()=>{set('ub-source',value('decode-in'));importUrl(value('ub-source'));};
  for(const id of ['ub-base','ub-fragment'])listen(id,'input',renderUrl);
  $('ub-copy').onclick=()=>copyWithFeedback($('ub-copy'),value('ub-result'));renderUrl();
}

function drop(panel,fn){
  panel.addEventListener('dragover',e=>{e.preventDefault();panel.classList.add('dropping');});
  panel.addEventListener('dragleave',e=>{if(!panel.contains(e.relatedTarget))panel.classList.remove('dropping');});
  panel.addEventListener('drop',e=>{e.preventDefault();panel.classList.remove('dropping');fn(e.dataTransfer.files[0]);});
}
let data=null,page=0,selected=[],visible=[],outputColumns=[],outputRows=[],fileGeneration=0;
let prof={tokens:new Set(DEFAULT_TOKENS),mode:'asis',iqr:1.5,kinds:{}},lastProfile=null;
const pageSize=50;
const exportIds=['dx-copy','dx-csv','dx-json'];
function resetData(){
  data=null;page=0;selected=[];visible=[];outputColumns=[];outputRows=[];lastProfile=null;$('dx-profile').hidden=true;status('dx-p-status','');
  for(const id of ['dx-column','dx-sort'])$(id).replaceChildren(new Option(id==='dx-column'?'All columns':'Original order','-1'));
  $('dx-columns').replaceChildren();$('dx-table').replaceChildren();$('dx-count').textContent='';$('dx-page').textContent='';buttons([...exportIds,'dx-prev','dx-next'],true);
}
function renderData(){
  if(!data)return;
  visible=selectRows(data,value('dx-filter'),Number(value('dx-column')),Number(value('dx-sort')),$('dx-desc').checked);
  const idx=selected.flatMap((on,i)=>on?[i]:[]);
  outputColumns=idx.map(i=>data.columns[i]);outputRows=visible.map(row=>idx.map(i=>row[i]));
  const pages=Math.max(1,Math.ceil(visible.length/pageSize));page=Math.min(page,pages-1);
  $('dx-count').textContent=visible.length.toLocaleString()+' / '+data.rows.length.toLocaleString()+' rows · '+idx.length+' columns';
  const wrap=el('div',undefined,'table-wrap dx-wrap');
  if(idx.length){
    const clip=v=>{const t=cellText(v);return t.length>300?t.slice(0,300)+'…':t;};
    wrap.append(table(outputColumns.map(clip),outputRows.slice(page*pageSize,(page+1)*pageSize).map(r=>r.map(clip))));
  }else wrap.append(el('p','Select at least one column.','muted'));
  $('dx-table').replaceChildren(wrap);$('dx-page').textContent=(page+1)+' / '+pages;
  $('dx-prev').disabled=page===0;$('dx-next').disabled=page===pages-1;buttons(exportIds,!idx.length);
  renderProfile();
}
function loadData(){
  resetData();
  try{
    data=dataRows(value('dx-input'),value('dx-format'));selected=data.columns.map(()=>true);prof.kinds={};prof.tokens=new Set(DEFAULT_TOKENS);
    for(const [i,k] of data.columns.entries()){
      $('dx-column').add(new Option(k,String(i)));$('dx-sort').add(new Option(k,String(i)));
      const l=el('label',undefined,'check'),box=el('input');box.type='checkbox';box.checked=true;
      box.onchange=()=>{selected[i]=box.checked;page=0;renderData();};l.append(box,document.createTextNode(k));$('dx-columns').append(l);
    }
    status('dx-status','Loaded · '+data.rows.length.toLocaleString()+' rows');renderData();
  }catch(e){status('dx-status',e.message,true);}
}
async function openData(file){
  if(!file)return;
  const generation=++fileGeneration;resetData();
  if(file.size>1024*1024){status('dx-status','File exceeds 1 MiB.',true);return;}
  try{const t=await file.text();if(generation!==fileGeneration)return;set('dx-input',t);set('dx-format',file.name.endsWith('.tsv')?'tsv':file.name.endsWith('.json')?'json':'auto');loadData();}
  catch(e){if(generation===fileGeneration)status('dx-status',e.message,true);}
}

// ---------- Profile: missing values, types, quick stats and flags for the current view ----------
const TOKEN_LABEL={'':'blank','null':'null','none':'None','nan':'NaN','n/a':'N/A','na':'NA','#n/a':'#N/A','-':'-','--':'--','?':'?','undefined':'undefined','nil':'nil','missing':'missing','unknown':'unknown'};
const COLORS={present:'#2e2b25',missing:'#e8946b',filled:'#7d8696',track:'#1f1d19',bar:'#8a8170'};
const n0=v=>Number(v).toLocaleString();
function stat(label,valueText,warn=false){const d=el('div',undefined,'dx-stat'+(warn?' warn':''));d.append(el('span',label,'dx-stat-label'),el('strong',valueText));return d;}
function renderTokens(){
  const counts=tokenCounts(outputRows),box=$('dx-p-tokens');box.replaceChildren();
  const found=Object.keys(counts).filter(t=>t&&counts[t]);
  const blank=el('span','blank ×'+n0(counts[''])+' · always','muted');box.append(blank);
  for(const t of found){
    const l=el('label',undefined,'check'),c=el('input');c.type='checkbox';c.checked=prof.tokens.has(t);
    c.onchange=()=>{if(c.checked)prof.tokens.add(t);else prof.tokens.delete(t);renderProfile();};
    l.append(c,document.createTextNode(TOKEN_LABEL[t]+' ×'+n0(counts[t])));box.append(l);
  }
  if(!found.length)box.append(el('span','No placeholder values found.','muted'));
}
function drawHeat(p){
  const c=$('dx-p-heat'),rows=p.heatmap.rows,cols=p.columns.length;
  const cw=Math.max(4,Math.min(40,Math.floor(720/cols))),ch=rows.length?Math.max(1,Math.min(12,Math.floor(240/rows.length))):0,top=24;
  c.width=cols*cw;c.height=top+rows.length*ch;c.style.width=c.width+'px';
  const g=c.getContext('2d');if(!g)return;
  g.clearRect(0,0,c.width,c.height);
  p.columns.forEach((col,i)=>{
    const share=p.summary.sourceRows?col.originalMissing/p.summary.sourceRows:0;
    g.fillStyle=COLORS.track;g.fillRect(i*cw,0,cw-1,top-4);
    g.fillStyle=col.missing?COLORS.missing:COLORS.bar;const h=Math.round((top-4)*share);g.fillRect(i*cw,top-4-h,cw-1,h);
  });
  rows.forEach((r,k)=>r.forEach((state,i)=>{g.fillStyle=state===1?COLORS.missing:state===2?COLORS.filled:COLORS.present;g.fillRect(i*cw,top+k*ch,cw-1,Math.max(1,ch-(ch>2?1:0)));}));
  c.onmousemove=e=>{const r=c.getBoundingClientRect(),i=Math.min(cols-1,Math.floor((e.clientX-r.left)/r.width*cols)),col=p.columns[i];c.title=col.name+' · '+col.missing+' missing ('+col.missingPct+'%)'+(col.filled?' · '+col.filled+' filled':'');};
  const worst=[...p.columns].filter(x=>x.originalMissing).sort((a,b)=>b.originalMissing-a.originalMissing).slice(0,3).map(x=>x.name+' '+x.originalMissing);
  c.setAttribute('aria-label','Missing-value map, '+rows.length+' rows by '+cols+' columns. '+(worst.length?'Most missing: '+worst.join(', ')+'.':'No missing values.'));
  const notes=[];
  if(p.heatmap.sampled)notes.push('Showing '+n0(rows.length)+' evenly spaced rows of '+n0(p.summary.rows)+'.');
  if(prof.mode==='drop')notes.push('Dropped '+n0(p.summary.sourceRows-p.summary.rows)+' rows with any missing value.');
  if(prof.mode==='fill')notes.push('Filled '+n0(p.summary.filled)+' cells.');
  notes.push('Bars on top: share missing before the setting. Hover a column for counts.');
  $('dx-p-heat-note').textContent=notes.join(' ');
}
function miniChart(col){
  if(col.stats&&col.stats.bins.length){
    const bins=col.stats.bins,max=Math.max(...bins.map(b=>b.count)),wrap=el('div',undefined,'dx-hist');
    wrap.setAttribute('role','img');wrap.setAttribute('aria-label','Histogram of '+col.name+': '+bins.map(b=>b.label+' '+b.count).join(', '));
    for(const b of bins){const bar=el('span');bar.style.height=Math.max(2,Math.round(b.count/max*100))+'%';bar.title=b.label+': '+b.count;wrap.append(bar);}
    const axis=el('div',undefined,'dx-axis');axis.append(el('span',fmt(col.stats.min)),el('span',fmt(col.stats.max)));
    const f=el('div');f.append(wrap,axis);return f;
  }
  if(col.range)return el('p',col.range[0]+' → '+col.range[1],'dx-range');
  if(col.kind==='id')return el('p',col.distinct===col.count-col.missing?'All '+n0(col.distinct)+' values unique':n0(col.distinct)+' unique of '+n0(col.count-col.missing),'dx-range');
  if(col.top){
    const list=el('div',undefined,'dx-top'),total=col.top.reduce((a,t)=>a+t.n,0)+col.other,rows=[...col.top];
    if(col.other)rows.push({value:'Other',n:col.other,other:true});
    for(const t of rows){
      const r=el('div',undefined,'dx-top-row'+(t.other?' other':'')),bar=el('span',undefined,'dx-top-bar');
      bar.style.width=Math.max(2,Math.round(t.n/total*100))+'%';
      const label=t.value===''?'(blank)':t.value;r.append(el('span',label.length>22?label.slice(0,22)+'…':label,'dx-top-label'),bar,el('span',n0(t.n),'dx-top-n'));r.title=label+': '+t.n;list.append(r);
    }
    return list;
  }
  return el('p','No values to chart.','muted');
}
function card(col){
  const a=el('article',undefined,'dx-card'+(col.flags.length?' flagged':''));
  const head=el('div',undefined,'dx-card-head'),name=el('h4',col.name);name.title=col.name;
  const kind=el('select');kind.className='compact';kind.setAttribute('aria-label','Type of '+col.name);
  kind.add(new Option('auto · '+col.guessed,'auto'));for(const k of KINDS)kind.add(new Option(k,k));
  kind.value=col.auto?'auto':col.kind;kind.onchange=()=>{if(kind.value==='auto')delete prof.kinds[col.name];else prof.kinds[col.name]=kind.value;renderProfile();};
  head.append(name,kind);a.append(head);
  const miss=el('div',undefined,'dx-miss'),track=el('span',undefined,'dx-miss-track'),fill=el('span');
  fill.style.width=col.missingPct+'%';track.append(fill);
  miss.append(el('span','Missing '+n0(col.missing)+' · '+col.missingPct+'%'+(col.filled?' · '+n0(col.filled)+' filled':''),col.missing?'warn-text':''),track);a.append(miss);
  a.append(miniChart(col));
  const dl=el('dl',undefined,'dx-stats'),add=(k,v)=>{const d=el('div');d.append(el('dt',k),el('dd',v));dl.append(d);};
  if(col.stats){const s=col.stats;add('min',fmt(s.min));add('median',fmt(s.median));add('mean',fmt(s.mean));add('max',fmt(s.max));add('sd',fmt(s.sd));add('n',n0(s.n));}
  else{add('distinct',n0(col.distinct));if(col.top&&col.kind!=='id')add('top',col.topShare+'%');if(col.length&&col.kind!=='id')add('length',fmt(col.length.mean)+' avg');}
  a.append(dl);
  if(col.flags.length){const ul=el('ul',undefined,'dx-flags');for(const f of col.flags)ul.append(el('li','⚠ '+f));a.append(ul);}
  return a;
}
function renderProfile(){
  const box=$('dx-profile');
  if(!data||!outputColumns.length){box.hidden=true;lastProfile=null;return;}
  box.hidden=false;
  const kinds={};outputColumns.forEach((c,i)=>{if(prof.kinds[c])kinds[i]=prof.kinds[c];});
  const p=lastProfile=profileTable(outputColumns,outputRows,{tokens:prof.tokens,mode:prof.mode,iqr:prof.iqr,kinds});
  const s=p.summary,filtered=visible.length<data.rows.length||outputColumns.length<data.columns.length;
  $('dx-p-scope').textContent=filtered?'Filtered view · '+n0(s.sourceRows)+' rows':'All '+n0(s.sourceRows)+' rows';
  $('dx-p-summary').replaceChildren(
    stat(prof.mode==='drop'?'Rows left':'Rows',prof.mode==='drop'?n0(s.rows)+' of '+n0(s.sourceRows):n0(s.rows),prof.mode==='drop'&&s.rows<s.sourceRows),
    stat('Columns',n0(s.columns)),
    stat('Missing cells',n0(s.missingCells)+' · '+s.missingPct+'%',s.missingCells>0),
    stat('Complete rows',n0(s.completeRows)),
    stat('Duplicate rows',n0(s.duplicates),s.duplicates>0),
    stat('Columns flagged',n0(s.flagged),s.flagged>0));
  for(const b of document.querySelectorAll('[data-p-mode]'))b.setAttribute('aria-pressed',String(b.dataset.pMode===prof.mode));
  renderTokens();drawHeat(p);
  $('dx-p-cards').replaceChildren(...p.columns.map(card));
}
function initProfile(){
  for(const b of document.querySelectorAll('[data-p-mode]'))b.onclick=()=>{prof.mode=b.dataset.pMode;renderProfile();};
  listen('dx-p-iqr','change',()=>{prof.iqr=Number(value('dx-p-iqr'));renderProfile();});
  $('dx-p-csv').onclick=()=>{if(lastProfile)download('data-result.csv','﻿'+toCSV([outputColumns,...lastProfile.rows.map(r=>r.map(v=>v!==null&&typeof v==='object'?JSON.stringify(v):v))]),'text/csv;charset=utf-8');};
  $('dx-p-copy').onclick=()=>{if(lastProfile)copyWithFeedback($('dx-p-copy'),plainCSV(outputColumns,lastProfile.rows));};
  bindScratchSelect($('dx-from'),b=>{
    fileGeneration++;set('dx-input',b.body);set('dx-format',b.lang);set('dx-filter','');loadData();
    if(data)status('dx-status','Loaded '+b.label+' from Scratchpad · '+n0(data.rows.length)+' rows');
  });
}
function initData(){
  initProfile();
  resetData();
  $('dx-load').onclick=()=>{fileGeneration++;loadData();};
  $('dx-sample').onclick=()=>{fileGeneration++;set('dx-input','name,region,qty\nKeyboard,SG,12\nCable,MY,4\nMouse,SG,9\nAdapter,ID,2');set('dx-format','auto');set('dx-filter','');loadData();};
  $('dx-clear').onclick=()=>{fileGeneration++;set('dx-input','');set('dx-filter','');set('dx-format','auto');$('dx-desc').checked=false;resetData();status('dx-status','');};
  listen('dx-input','input',()=>{fileGeneration++;resetData();status('dx-status','Input changed · Load to preview.');});
  listen('dx-format','change',()=>{if(value('dx-input').trim())loadData();});
  listen('dx-file','change',e=>{openData(e.target.files[0]);e.target.value='';});drop($('dx-input').closest('.panel'),openData);
  listen('dx-filter','input',defer(()=>{page=0;renderData();}));
  for(const id of ['dx-column','dx-sort','dx-desc'])listen(id,'change',()=>{page=0;renderData();});
  $('dx-prev').onclick=()=>{page--;renderData();};$('dx-next').onclick=()=>{page++;renderData();};
  const json=()=>JSON.stringify(dataObjects(outputColumns,outputRows),null,2);
  $('dx-copy').onclick=()=>copyWithFeedback($('dx-copy'),json());
  $('dx-json').onclick=()=>download('data.json',json(),'application/json');
  $('dx-csv').onclick=()=>download('data.csv','\uFEFF'+toCSV([outputColumns,...outputRows.map(r=>r.map(v=>v!==null&&typeof v==='object'?JSON.stringify(v):v))]),'text/csv;charset=utf-8');
}
export function show(id){if(id==='cron'&&!value('qc-start'))renderCron();}
export function init(){initDiff();initCron();initHash();initUrl();initData();}

export function refreshDiff(){renderDiff();}
