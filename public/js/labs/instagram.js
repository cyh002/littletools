import {$,el,status,copyWithFeedback,download} from '../ui.js?v=2';
import {MAX_BYTES,MAX_ACCOUNTS,fileRole,parseExportJson,parsePasted,profileName,compareFollowers} from './instagram-core.js?v=1';

const PAGE=100;
const labels={notBack:"Doesn't follow you back",fans:"You don't follow back",mutual:"Mutual"};
let result=null,category='notBack',page=0,generation=0;
function clearResults(){
  result=null;page=0;$('ig-results').hidden=true;$('ig-list').replaceChildren();
  for(const id of ['ig-followers-count','ig-following-count','ig-notBack-count','ig-fans-count','ig-mutual-count'])$(id).textContent='—';
}
function render(){
  if(!result)return;
  const q=$('ig-search').value.trim().toLowerCase().replace(/^@/,'');
  const names=result[category].filter(n=>n.includes(q)),pages=Math.max(1,Math.ceil(names.length/PAGE));page=Math.max(0,Math.min(page,pages-1));
  for(const b of document.querySelectorAll('[data-ig-category]'))b.setAttribute('aria-pressed',String(b.dataset.igCategory===category));
  $('ig-list-title').textContent=labels[category];$('ig-visible-count').textContent=names.length.toLocaleString()+' accounts';
  const rows=names.slice(page*PAGE,(page+1)*PAGE).map(n=>{
    const row=el('div',undefined,'ig-account');
    const a=el('a','@'+n);a.href='https://www.instagram.com/'+encodeURIComponent(n)+'/';a.target='_blank';a.rel='noopener noreferrer';
    const b=el('button','Copy','secondary small');b.type='button';b.setAttribute('aria-label','Copy '+n);b.onclick=()=>copyWithFeedback(b,n);
    row.append(a,b);return row;
  });
  $('ig-list').replaceChildren(...(rows.length?rows:[el('p','No matching accounts.','muted')]));
  $('ig-page').textContent=(page+1)+' / '+pages;$('ig-prev').disabled=page===0;$('ig-next').disabled=page===pages-1;
  $('ig-copy').disabled=!names.length;$('ig-csv').disabled=!names.length;
  return names;
}
function show(followers,following,source){
  result=compareFollowers(followers,following);category='notBack';page=0;$('ig-search').value='';
  $('ig-followers-count').textContent=followers.size.toLocaleString();$('ig-following-count').textContent=following.size.toLocaleString();
  for(const k of Object.keys(labels))$('ig-'+k+'-count').textContent=result[k].length.toLocaleString();
  $('ig-results').hidden=false;status('ig-status',source);render();
}
function htmlNames(text){
  // A template's contents are inert. Never attach export markup to the page.
  const t=document.createElement('template');t.innerHTML=text;
  const names=new Set();
  for(const a of t.content.querySelectorAll('a[href]')){
    const n=profileName(a.getAttribute('href'));
    if(n)names.add(n);
    if(names.size>MAX_ACCOUNTS)throw Error('Account limit exceeded.');
  }
  if(!names.size)throw Error('No profile links found. For empty lists, use the JSON export.');
  return names;
}
async function importFiles(files){
  const run=++generation;clearResults();$('ig-files-name').textContent='';
  if(!files.length){status('ig-status','Select both export lists.');return;}
  try{
    if(files.length>100||files.reduce((n,f)=>n+f.size,0)>MAX_BYTES)throw Error('Choose up to 100 files, 20 MiB total.');
    const identified=files.map(f=>({f,info:fileRole(f.name)}));
    if(identified.some(x=>!x.info))throw Error('Choose only followers and following JSON/HTML files. Extract ZIP files first.');
    const lists={followers:[],following:[]};
    for(const x of identified)lists[x.info.role].push(x);
    for(const role of ['followers','following']){
      const group=lists[role];
      if(!group.length)throw Error('Missing '+role+' file(s). Select both lists together.');
      if(new Set(group.map(x=>x.info.format)).size!==1)throw Error('Use one export format per list.');
      const parts=group.map(x=>x.info.part);
      if(parts.some(p=>p!==null)){
        if(parts.some(p=>p===null)||parts.some(p=>!Number.isSafeInteger(p)||p<1)||new Set(parts).size!==parts.length||Math.max(...parts)!==parts.length)throw Error('Missing or duplicate numbered '+role+' files. Include every part, starting at 1.');
      }else if(group.length!==1)throw Error('Choose one unnumbered '+role+' file.');
    }
    $('ig-files-name').textContent=files.length+' files selected · '+lists.followers.length+' followers · '+lists.following.length+' following';
    status('ig-status','Reading files locally…');
    const sets={followers:new Set(),following:new Set()};
    for(const {f,info} of identified){
      const text=await f.text();if(run!==generation)return;
      let names;
      try{names=info.format==='json'?parseExportJson(text,info.role):htmlNames(text);}
      catch(e){throw Error(f.name+': '+e.message);}
      for(const n of names)sets[info.role].add(n);
      if(sets[info.role].size>MAX_ACCOUNTS)throw Error('Account limit exceeded.');
    }
    if(run===generation)show(sets.followers,sets.following,'Compared selected files. Include all parts from the same all-time export.');
  }catch(e){if(run===generation)status('ig-status',e.message,true);}
}
export function init(){
  const input=$('ig-files'),drop=$('ig-drop');
  input.onchange=()=>{importFiles([...input.files]);input.value='';};
  drop.addEventListener('dragover',e=>{e.preventDefault();drop.classList.add('dropping');});
  drop.addEventListener('dragleave',()=>drop.classList.remove('dropping'));
  drop.addEventListener('drop',e=>{e.preventDefault();drop.classList.remove('dropping');importFiles([...e.dataTransfer.files]);});
  $('ig-paste-run').onclick=()=>{
    generation++;clearResults();$('ig-files-name').textContent='';
    try{
      const f=$('ig-paste-followers').value,g=$('ig-paste-following').value;
      if(!f.trim()||!g.trim())throw Error('Paste both lists. For an empty list use a JSON export.');
      if(f.length+g.length>MAX_BYTES)throw Error('Lists too large.');
      show(parsePasted(f),parsePasted(g),'Compared pasted lists.');
    }catch(e){status('ig-status',e.message,true);}
  };
  for(const id of ['ig-paste-followers','ig-paste-following'])$(id).oninput=()=>{generation++;clearResults();$('ig-files-name').textContent='';status('ig-status','Compare the pasted lists to update results.');};
  $('ig-sample').onclick=()=>{generation++;$('ig-files-name').textContent='';$('ig-paste-followers').value='sample_alex\nsample_jo\nsample_mina';$('ig-paste-following').value='sample_alex\nsample_jo\nsample_kai';show(parsePasted($('ig-paste-followers').value),parsePasted($('ig-paste-following').value),'Synthetic example');};
  $('ig-clear').onclick=()=>{generation++;input.value='';$('ig-files-name').textContent='';$('ig-paste-followers').value='';$('ig-paste-following').value='';$('ig-search').value='';clearResults();status('ig-status','');};
  for(const b of document.querySelectorAll('[data-ig-category]'))b.onclick=()=>{category=b.dataset.igCategory;page=0;render();};
  $('ig-search').oninput=()=>{page=0;render();};
  $('ig-prev').onclick=()=>{page--;render();};$('ig-next').onclick=()=>{page++;render();};
  $('ig-copy').onclick=()=>{const names=render();if(names?.length)copyWithFeedback($('ig-copy'),names.join('\n'));};
  $('ig-csv').onclick=()=>{const names=render();if(names?.length)download('instagram-'+category+'.csv','username\r\n'+names.join('\r\n')+'\r\n','text/csv;charset=utf-8');};
}
