// Read-only API documentation from validated mock fixtures. No network calls here.
import {renderConsole} from './console.js';

const MAX_ROWS=100, MAX_COLUMNS=40;
const record=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
export function tableViews(body) {
  function rows(name, values) {
    const objects=values.every(record);
    const columns=objects?[...new Set(values.flatMap(Object.keys))]:['Value'];
    return {name,columns:columns.slice(0,MAX_COLUMNS),totalColumns:columns.length,totalRows:values.length,
      rows:values.slice(0,MAX_ROWS).map(v=>objects?columns.slice(0,MAX_COLUMNS).map(k=>Object.hasOwn(v,k)?v[k]:undefined):[v])};
  }
  if(Array.isArray(body))return [rows('Response',body)];
  if(record(body)){
    const arrays=Object.entries(body).filter(([,v])=>Array.isArray(v));
    if(arrays.length)return arrays.map(([key,v])=>rows(key,v));
    const entries=Object.entries(body);
    return [{name:'Response',columns:['Field','Value'],totalColumns:2,totalRows:entries.length,rows:entries.slice(0,MAX_ROWS)}];
  }
  return [rows('Response',[body])];
}

const shell=s=>"'"+s.replace(/'/g,"'\\''")+"'";
export function requestExamples(route,base) {
  const url=base+route.path, method=route.method;
  const payload=['POST','PUT','PATCH'].includes(method);
  return {
    Python:['import httpx','', 'url = '+JSON.stringify(url),
      'response = httpx.request('+JSON.stringify(method)+', url'+(payload?', json={}':'')+', timeout=35.0)',
      'print(response.status_code)','print(response.text)'].join('\n'),
    JavaScript:['const response = await fetch('+JSON.stringify(url)+', {',
      '  method: '+JSON.stringify(method)+',', '  credentials: "omit",',
      ...(payload?['  headers: {"Content-Type": "application/json"},','  body: JSON.stringify({}),']:[]),
      '});','console.log(response.status, await response.text());'].join('\n'),
    cURL:'curl -i -X '+method+' '+shell(url)+(payload?" -H 'Content-Type: application/json' --data '{}'":'')
  };
}
export function responseVariants(e) {
  return [{name:e.mode==='sequential'?'Step 1':e.mode==='intermittent'?'Normal response':'Configured response',response:e},
    ...(e.sequence||[]).map((response,i)=>({name:'Step '+(i+2),response})),
    ...(e.failure?[{name:'Failure ('+e.probability+'%)',response:e.failure}]:[])];
}

function el(tag,cls,text){
  const n=document.createElement(tag);
  if(cls)n.className=cls;
  if(text!==undefined)n.textContent=text;
  return n;
}
function button(text,fn){
  const b=el('button','small secondary',text);b.type='button';b.onclick=fn;return b;
}
function tablePreview(target,body){
  for(const v of tableViews(body)){
    const title=el('h4','explorer-table-name',v.name+' · '+v.totalRows+' rows');target.append(title);
    if(!v.rows.length||!v.columns.length){target.append(el('p','muted','No tabular values. See JSON for the full response.'));continue;}
    const wrap=el('div','explorer-table-wrap');wrap.tabIndex=0;wrap.setAttribute('role','region');wrap.setAttribute('aria-label',v.name+' response table');
    const table=el('table','explorer-table'),head=el('thead'),hr=el('tr'),tbody=el('tbody');
    for(const c of v.columns){const th=el('th','',c);th.scope='col';hr.append(th);}
    head.append(hr);
    for(const row of v.rows){
      const tr=el('tr');
      for(const value of row){
        const td=el('td',value===undefined?'missing-value':value===null?'console-literal':typeof value==='number'?'console-number':typeof value==='string'?'console-string':'',value===undefined?'(missing)':JSON.stringify(value));
        tr.append(td);
      }
      tbody.append(tr);
    }
    table.append(head,tbody);wrap.append(table);target.append(wrap);
    if(v.totalRows>MAX_ROWS||v.totalColumns>MAX_COLUMNS)target.append(el('p','muted','Showing up to '+MAX_ROWS+' rows and '+MAX_COLUMNS+' columns. JSON retains the full response.'));
  }
  if(record(body)&&Object.values(body).some(Array.isArray))target.append(el('p','muted','Tables show top-level arrays; JSON includes all other fields.'));
}
function detailsFor(e,base){
  const d=el('details','explorer-route'),sum=el('summary','explorer-summary');
  sum.append(el('span','method m-'+e.method.toLowerCase(),e.method),el('code','explorer-path',e.path),el('span',e.status>=400?'explorer-error':'explorer-ok',String(e.status)));
  if(e.description)sum.append(el('span','explorer-description',e.description));
  d.append(sum);
  let built=false;
  d.addEventListener('toggle',()=>{
    if(!d.open||built)return;built=true;
    const panel=el('div','explorer-detail'),variants=responseVariants(e),select=el('select');
    select.setAttribute('aria-label','Response example');
    variants.forEach((v,i)=>{const o=el('option','',v.name+' · HTTP '+v.response.status);o.value=String(i);select.append(o);});
    const meta=el('p','muted'),toolbar=el('div','explorer-toolbar'),out=el('div','explorer-output'),examples=requestExamples(e,base);
    out.setAttribute('aria-live','polite');
    const copyStatus=el('p','muted');copyStatus.setAttribute('role','status');
    const copyBtn=button('Copy',async()=>{
      const text=raw();
      try{await navigator.clipboard.writeText(text);copyStatus.textContent='Copied.';}catch{copyStatus.textContent='Clipboard unavailable; select and copy the text manually.';}
    });
    let tab='Table';
    const buttons=new Map();
    function raw(){
      if(Object.hasOwn(examples,tab))return examples[tab];
      const r=variants[Number(select.value)].response;
      return r.status===204?'':!r.format||r.format==='json'?JSON.stringify(r.body,null,2):r.body;
    }
    function render(){
      const r=variants[Number(select.value)].response, isJson=!r.format||r.format==='json';
      meta.textContent='HTTP '+r.status+' · '+(r.status===204?'No body':(r.format||'json').toUpperCase())+(r.delay?' · '+r.delay+' ms delay':'')+(r.headers?' · Custom response headers: '+JSON.stringify(r.headers):'');
      if(tab==='Table'&&(!isJson||r.status===204))tab='JSON';
      buttons.get('Table').disabled=!isJson||r.status===204;
      for(const [name,b] of buttons){b.setAttribute('aria-pressed',String(name===tab));b.classList.toggle('secondary',name!==tab);}
      buttons.get('JSON').textContent=isJson?'JSON':'Raw';
      out.replaceChildren();copyStatus.textContent='';
      copyBtn.hidden=tab==='Table'||(tab==='JSON'&&r.status===204);
      if(tab==='Table')tablePreview(out,r.body);
      else if(tab==='JSON'&&r.status!==204&&isJson){const tree=el('div','structured-output');out.append(tree);renderConsole(tree,raw(),false,'Example response');}
      else out.append(el('pre','',tab==='JSON'&&r.status===204?'(empty body)':raw()));
    }
    for(const name of ['Table','JSON','Python','JavaScript','cURL']){
      const b=button(name,()=>{tab=name;render();});buttons.set(name,b);toolbar.append(b);
    }
    toolbar.append(copyBtn);
    select.onchange=render;
    panel.append(el('p','muted','Configured examples, not live responses. Request body and authentication are not inferred; write requests use an empty JSON object.'),select,meta,toolbar,out,copyStatus);
    if(base.includes('YOUR_MOCK_ID'))panel.append(el('p','muted','Create the mock to get its actual base URL.'));
    d.append(panel);render();
  });
  return d;
}
export function renderExplorer(root,routes,base){
  root.replaceChildren();
  const search=el('input','explorer-search');search.type='search';search.placeholder='Filter method, path or description';search.setAttribute('aria-label','Filter API routes');
  const count=el('p','muted'),groups=el('div','explorer-groups'),nodes=[];
  const map=new Map();
  for(const route of routes){
    const group=route.path.split('/')[1]||'Root';
    if(!map.has(group)){
      const wrap=el('div','explorer-group'),heading=el('h3','',group);wrap.append(heading);groups.append(wrap);map.set(group,{wrap,nodes:[]});
    }
    const g=map.get(group),node=detailsFor(route,base);
    const entry={node,search:(route.method+' '+route.path+' '+(route.description||'')+' '+route.status).toLowerCase()};
    g.wrap.append(node);g.nodes.push(entry);nodes.push(entry);
  }
  const filter=()=>{
    const q=search.value.trim().toLowerCase();
    let shown=0;
    for(const e of nodes){e.node.hidden=!e.search.includes(q);if(!e.node.hidden)shown++;}
    for(const g of map.values())g.wrap.hidden=g.nodes.every(e=>e.node.hidden);
    count.textContent=shown+' / '+routes.length+' routes'+(shown?'':' · No matching endpoints');
  };
  search.oninput=filter;root.append(search,count,groups);filter();
}
