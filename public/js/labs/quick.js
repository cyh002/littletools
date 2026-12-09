import {$,el,status,copyWithFeedback,download,table} from '../ui.js?v=2';
import {compareText,parseCron,nextCron,digestHex,checksumMatches,splitUrl,buildUrl,dataRows,selectRows,dataObjects,cellText} from './quick-core.js?v=1';
import {toCSV} from '../csv.js';
import {highlight} from '../pretty-json.js?v=2';

const value=id=>$(id).value;
const set=(id,v)=>{$(id).value=v;};
const listen=(id,event,fn)=>$(id).addEventListener(event,fn);
const buttons=(ids,disabled)=>ids.forEach(id=>$(id).disabled=disabled);
const defer=(fn,ms=180)=>{let timer;return()=>{clearTimeout(timer);timer=setTimeout(fn,ms);};};
const sampleA='{\n  "status": "pending",\n  "items": [1, 2],\n  "retry": false\n}';
const sampleB='{\n  "status": "paid",\n  "items": [1, 2, 3],\n  "retry": true\n}';
function renderDiff(){
  const mode=value('qd-mode');$('qd-ws').disabled=mode==='json';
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
  $('qd-sample').onclick=()=>{set('qd-mode','json');set('qd-a',sampleA);set('qd-b',sampleB);renderDiff();};
  $('qd-swap').onclick=()=>{const a=value('qd-a');set('qd-a',value('qd-b'));set('qd-b',a);renderDiff();};
  $('qd-clear').onclick=()=>{set('qd-a','');set('qd-b','');renderDiff();};
  renderDiff();
}
function renderCron(){
  const fields=$('qc-fields'),runs=$('qc-runs');fields.replaceChildren();runs.replaceChildren();
  try{
    const expr=value('qc-expression');const parsed=parseCron(expr);
    const labels=['Minute','Hour','Day','Month','Weekday'];const parts=expr.trim().split(/\s+/);
    parsed.forEach((p,i)=>{
      const tile=el('div',undefined,'cron-field');
      tile.append(el('span',labels[i],'muted'),el('strong',parts[i]),el('span',p.values.length+' values','muted'));fields.append(tile);
    });
    const raw=value('qc-start').trim();
    if(raw&&!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?Z$/i.test(raw))throw Error('Use UTC ISO format, e.g. 2027-01-01T00:00:00Z.');
    const start=raw?new Date(raw):new Date();
    if(raw&&Number.isFinite(start.getTime())&&start.toISOString().slice(0,16)!==raw.slice(0,16))throw Error('Invalid calendar date.');
    const dates=nextCron(expr,start);const fmt=new Intl.DateTimeFormat(undefined,{dateStyle:'medium',timeStyle:'short'});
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
  for(const b of document.querySelectorAll('[data-cron]'))b.onclick=()=>{set('qc-expression',b.dataset.cron);renderCron();};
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

// Static diagnostic reference. Not an exhaustive registry or a root-cause classifier.
const HTTP=[
[100,'Continue','Server is ready for the request body.','Expect: 100-continue'],
[101,'Switching Protocols','Protocol upgrade accepted.','Upgrade, WebSocket'],
[103,'Early Hints','Preliminary response headers.','Link preload'],
[200,'OK','Request succeeded.','Check response body and application-level errors'],
[201,'Created','Resource created.','Location header'],
[202,'Accepted','Accepted, not necessarily completed.','Async job status'],
[204,'No Content','Success with no response body.','Do not parse an empty body as JSON'],
[206,'Partial Content','A byte range was returned.','Range, Content-Range'],
[301,'Moved Permanently','Resource has a permanent new URL.','Location, cached redirect'],
[302,'Found','Temporary redirect.','Location; method may change'],
[303,'See Other','Retrieve another resource using GET or HEAD.','Location'],
[304,'Not Modified','Use the cached representation.','ETag, If-None-Match, cache'],
[307,'Temporary Redirect','Temporary redirect preserving method and body.','Location'],
[308,'Permanent Redirect','Permanent redirect preserving method and body.','Location'],
[400,'Bad Request','Server rejected the request.','Malformed JSON, parameters, schema'],
[401,'Unauthorized','Missing or invalid authentication.','Authorization, token expiry, WWW-Authenticate'],
[403,'Forbidden','Server refuses access.','Permissions, scopes, policy, origin'],
[404,'Not Found','Resource missing or concealed.','Path, base URL, route, resource ID'],
[405,'Method Not Allowed','Method not supported for this resource.','Allow header, GET versus POST'],
[406,'Not Acceptable','No acceptable representation.','Accept header, content negotiation'],
[408,'Request Timeout','Server did not receive the request in time.','Request upload, slow client'],
[409,'Conflict','Request conflicts with resource state.','Duplicate, version, concurrent writes'],
[410,'Gone','Resource is no longer available.','Expired URL, deleted resource'],
[411,'Length Required','Content-Length required.','Request framing'],
[412,'Precondition Failed','A request precondition failed.','If-Match, ETag'],
[413,'Content Too Large','Request content exceeds a limit.','Body size, upload or proxy limits'],
[414,'URI Too Long','Request URI exceeds a limit.','Query parameters'],
[415,'Unsupported Media Type','Request content type is unsupported.','Content-Type, encoding'],
[416,'Range Not Satisfiable','Requested range cannot be served.','Range, Content-Range'],
[418,"I'm a teapot",'Nonstandard application use; reserved in HTTP semantics.','Check server-specific meaning'],
[421,'Misdirected Request','Server cannot produce a response for this origin.','Host, TLS connection reuse'],
[422,'Unprocessable Content','Syntax understood; instructions cannot be processed.','Validation, schema, semantic error'],
[423,'Locked','Resource is locked.','WebDAV lock'],
[425,'Too Early','Server refuses possible replay risk.','TLS early data'],
[426,'Upgrade Required','Protocol upgrade required.','Upgrade header'],
[428,'Precondition Required','Conditional request required.','If-Match, ETag'],
[429,'Too Many Requests','Rate limit reached.','Retry-After, quota, concurrency'],
[431,'Request Header Fields Too Large','Headers exceed a limit.','Cookies, tokens, gateway header limits'],
[451,'Unavailable For Legal Reasons','Access restricted for legal reasons.','Server policy'],
[500,'Internal Server Error','Unexpected server failure.','Application logs, request ID'],
[501,'Not Implemented','Server does not support required functionality.','Method or protocol support'],
[502,'Bad Gateway','Gateway received an invalid upstream response.','Upstream connection, protocol, logs'],
[503,'Service Unavailable','Server temporarily unavailable.','Overload, maintenance, Retry-After'],
[504,'Gateway Timeout','Gateway did not receive a timely upstream response.','Upstream latency, proxy timeout'],
[505,'HTTP Version Not Supported','HTTP version unsupported.','Protocol negotiation'],
[507,'Insufficient Storage','Server cannot store required representation.','Storage quota'],
[511,'Network Authentication Required','Network access requires authentication.','Captive portal']
];
function renderHttp(){
  const q=value('hs-search').trim().toLowerCase(),group=value('hs-class');
  const result=HTTP.filter(r=>(!group||String(r[0]).startsWith(group))&&r.join(' ').toLowerCase().includes(q));
  const nodes=result.map(([code,name,meaning,checks])=>{
    const d=el('div',undefined,'http-card'),head=el('div',undefined,'result-head');
    head.append(el('strong',String(code),'pill '+(code>=400?'bad':code>=200&&code<300?'ok':'')),el('strong',name));
    d.append(head,el('p',meaning),el('p','Check: '+checks,'muted'));return d;
  });
  if(!group&&(!q||'cors network failed fetch timeout'.includes(q))){
    const d=el('div',undefined,'http-card');d.append(el('strong','No readable HTTP response'),el('p','Browser CORS, DNS, TLS, connection or timeout errors may have no visible HTTP status.'),el('p','Check DevTools and a trusted terminal; do not infer downtime from a browser failure.','muted'));nodes.push(d);
  }
  $('hs-results').replaceChildren(...nodes);$('hs-count').textContent=result.length+' common statuses';
}
function initHttp(){listen('hs-search','input',renderHttp);listen('hs-class','change',renderHttp);renderHttp();}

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
const pageSize=50;
const exportIds=['dx-copy','dx-csv','dx-json'];
function resetData(){
  data=null;page=0;selected=[];visible=[];outputColumns=[];outputRows=[];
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
}
function loadData(){
  resetData();
  try{
    data=dataRows(value('dx-input'),value('dx-format'));selected=data.columns.map(()=>true);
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
function initData(){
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
export function init(){initDiff();initCron();initHash();initHttp();initUrl();initData();}
