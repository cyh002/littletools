import {$,el,recordCopy, status} from '../ui.js?v=4';
import {art,kaomoji,terminal,decorative,rare,findItems,frame,ansi,rasterAscii} from './characters-core.js?v=2';
let open;
export function show(){open?.();}
export function init(){
 let tab='emoji',mode='gallery',group='All',view='all',limit=120,selected=null,dataset=null,loading=null,bitmap=null,photoGeneration=0,buildGeneration=0,output='';
 const saved=(key)=>{try{const x=JSON.parse(localStorage.getItem('littletools.ch.'+key)||'[]');return Array.isArray(x)?x.filter(r=>Array.isArray(r)&&typeof r[0]==='string'&&r[0].length<2000&&typeof r[1]==='string'&&typeof r[2]==='string').slice(0,100):[];}catch{return [];}};
 let favorites=saved('favorites'),recent=saved('recent');
 const persist=(key,rows)=>{try{localStorage.setItem('littletools.ch.'+key,JSON.stringify(rows));}catch{ /* optional storage */ }};
 const rows=()=>tab==='emoji'?(dataset?.emojis||[]):tab==='symbols'?[...decorative,...(dataset?.symbols||[])]:tab==='art'?art:tab==='kaomoji'?kaomoji:terminal;
 const visible=()=>findItems(view==='favorites'?favorites:view==='recent'?recent:rows(),$('ch-query').value,group,$('ch-ascii').checked);
 const isFav=r=>favorites.some(x=>x[0]===r[0]);
 function makeButton(label,fn){const b=el('button',label,'secondary');b.type='button';b.onclick=fn;return b;}
 function categories(){
  const groups=view==='all'?['All',...(tab==='emoji'?['Rare']:[]),...new Set(rows().map(r=>r[2]))]:['All'];
  $('ch-categories').replaceChildren(...groups.map(g=>{const b=makeButton(g,()=>{group=g;limit=120;categories();render();});b.setAttribute('aria-pressed',String(group===g));return b;}));
 }
 function selectedUI(){
  $('ch-selected').hidden=!selected;if(!selected)return;
  $('ch-selected-value').textContent=selected[0];$('ch-selected-name').textContent=selected[1];
  $('ch-star').textContent=isFav(selected)?'★ Saved':'☆ Save';$('ch-star').setAttribute('aria-pressed',String(isFav(selected)));
 }
 async function put(text,source){
  recordCopy(text,source);$('ch-manual').hidden=true;
  try{await navigator.clipboard.writeText(text);status('ch-status','Copied '+(text.length>16?'to clipboard':text));source.classList.add('ch-copied');clearTimeout(source._chTimer);source._chTimer=setTimeout(()=>source.classList.remove('ch-copied'),900);}
  catch{const f=$('ch-manual');f.value=text;f.hidden=false;f.focus();f.select();let ok=false;try{ok=document.execCommand('copy');}catch{}if(ok){f.hidden=true;source.focus();status('ch-status','Copied to clipboard');}else status('ch-status','Clipboard unavailable. Copy the selected text manually.',true);}
 }
 function activate(r,b){
  selected=r;selectedUI();$('ch-grid').querySelectorAll('[aria-current]').forEach(x=>x.removeAttribute('aria-current'));b?.setAttribute('aria-current','true');
  if($('ch-compose').checked){const c=$('ch-composition');if(c.value.length+r[0].length>20000){status('ch-status','Composition is limited to 20,000 characters.',true);return;}c.value+=r[0];status('ch-status','Added '+r[1]);return;}
  recent=[r,...recent.filter(x=>x[0]!==r[0])].slice(0,48);persist('recent',recent);put(r[0],b||$('ch-random'));
 }
 function render(){
  if(mode!=='gallery')return;
  const data=visible(),grid=$('ch-grid');grid.classList.toggle('ch-wide',tab==='art'||tab==='kaomoji'||tab==='terminal'||view!=='all');
  const fragment=document.createDocumentFragment();
  for(const r of data.slice(0,limit)){
   const b=makeButton(r[0],()=>activate(r,b));b.title=r[1];b.setAttribute('aria-label',r[1]+' · '+r[0]);if(selected?.[0]===r[0])b.setAttribute('aria-current','true');fragment.append(b);
  }
  grid.replaceChildren(fragment);
  $('ch-count').textContent=(!dataset&&['emoji','symbols'].includes(tab)&&view==='all')?'Loading Unicode…':data.length+' results';
  if(!data.length)grid.append(el('p',view==='favorites'?'Copy or select a character, then save it with the star.':view==='recent'?'Recently copied characters appear here.':!dataset&&['emoji','symbols'].includes(tab)?'Loading…':'No matches. Try another search or category.','muted'));
  $('ch-more').hidden=data.length<=limit;
  $('ch-favorites').setAttribute('aria-pressed',String(view==='favorites'));$('ch-recent').setAttribute('aria-pressed',String(view==='recent'));
  selectedUI();
 }
 async function load(){
  if(dataset)return;
  if(!loading)loading=import('./characters-data.js?v=1').then(x=>{dataset=x;categories();render();}).catch(()=>{loading=null;status('ch-status','Could not load Unicode data. Reopen Characters to retry.',true);});
  await loading;
 }
 function switchTab(t){
  tab=t;group='All';view='all';limit=120;selected=null;$('ch-query').value='';$('ch-ascii').checked=false;
  document.querySelectorAll('[data-ch-tab]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.chTab===tab)));
  $('ch-art-modes').hidden=tab!=='art';$('ch-terminal-modes').hidden=tab!=='terminal';
  $('ch-query').placeholder=tab==='emoji'?'Search emoji, names, meanings…':tab==='symbols'?'Search symbols, names, U+ codes…':'Search '+(tab==='art'?'art':tab)+'…';
  switchMode('gallery');if(['emoji','symbols'].includes(tab))load();
 }
 function switchMode(m){
  mode=m;buildGeneration++;document.querySelectorAll('[data-ch-mode]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.chMode===mode)));
  const gallery=mode==='gallery';$('ch-gallery').hidden=!gallery;$('ch-search-controls').hidden=!gallery;$('ch-categories').hidden=!gallery;$('ch-builder').hidden=gallery;
  for(const k of ['banner','frame','image','ansi'])$('ch-'+k+'-controls').hidden=mode!==k;
  $('ch-text-controls').hidden=mode==='image';$('ch-composer').hidden=!gallery||!$('ch-compose').checked;
  status('ch-status','');if(gallery){categories();render();}else build();
 }
 function setView(v){view=view===v?'all':v;group='All';limit=120;categories();render();}
 for(const b of document.querySelectorAll('[data-ch-tab]'))b.onclick=()=>switchTab(b.dataset.chTab);
 for(const b of document.querySelectorAll('[data-ch-mode]'))b.onclick=()=>switchMode(b.dataset.chMode);
 $('ch-query').oninput=()=>{group='All';limit=120;categories();render();};
 $('ch-ascii').onchange=()=>{limit=120;render();};
 $('ch-compose').onchange=()=>$('ch-composer').hidden=!$('ch-compose').checked;
 $('ch-favorites').onclick=()=>setView('favorites');$('ch-recent').onclick=()=>setView('recent');
 $('ch-more').onclick=()=>{limit+=120;const old=limit-120;render();$('ch-grid').children[old]?.focus();};
 $('ch-random').onclick=()=>{const r=visible();if(!r.length){status('ch-status','No matching characters.',true);return;}const i=Math.floor(Math.random()*r.length);const b=i<limit?$('ch-grid').children[i]:null;activate(r[i],b);$('ch-selected').scrollIntoView({block:'nearest'});};
 $('ch-star').onclick=()=>{if(!selected)return;favorites=isFav(selected)?favorites.filter(x=>x[0]!==selected[0]):[selected,...favorites].slice(0,100);persist('favorites',favorites);selectedUI();if(view==='favorites')render();};
 $('ch-clear').onclick=()=>{$('ch-composition').value='';};
 $('ch-copy-composition').onclick=()=>put($('ch-composition').value,$('ch-copy-composition'));
 $('ch-copy-output').onclick=()=>{if(output)put(output,$('ch-copy-output'));};
 let figletPromise=null;const fonts=new Map();
 async function figletFont(name){
  if(!figletPromise)figletPromise=import('/vendor/figlet/figlet.mjs').then(m=>m.default).catch(e=>{figletPromise=null;throw e;});
  const f=await figletPromise;
  if(!fonts.has(name)){const r=await fetch('/vendor/figlet/fonts/'+name+'.flf');if(!r.ok)throw Error('Font could not load.');f.parseFont(name,await r.text());fonts.set(name,true);}
  return f;
 }
 function display(text){output=text;$('ch-output').textContent=text;$('ch-copy-output').disabled=!text;}
 async function build(){
  const generation=++buildGeneration;display('');status('ch-status','');
  try{
   const text=$('ch-text').value;
   if(mode==='banner'){
    if(!/^[\x20-\x7e]*$/.test(text))throw Error('Use one line of printable ASCII text for banners.');
    const name=$('ch-font').value;const f=await figletFont(name);if(generation!==buildGeneration)return;display(f.textSync(text,{font:name}));
   }else if(mode==='frame')display(frame(text,$('ch-border').value));
   else if(mode==='ansi'){
    const color=$('ch-color').value;const p=$('ch-ansi-preview');p.textContent=text;p.className='ch-ansi-preview ch-ansi-'+color+($('ch-bold').checked?' ch-bold':'');display(ansi(text,color,$('ch-bold').checked,$('ch-language').value));
   }else if(mode==='image'){
    const w=Number($('ch-width').value);$('ch-width-value').textContent=w;if(!bitmap)return;
    const h=Math.max(1,Math.min(160,Math.round(bitmap.height/bitmap.width*w*.5))),canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;const ctx=canvas.getContext('2d');ctx.drawImage(bitmap,0,0,w,h);display(rasterAscii(ctx.getImageData(0,0,w,h).data,w,h,$('ch-invert').checked));
   }
  }catch(e){if(generation===buildGeneration)status('ch-status',e.message||'Could not generate output.',true);}
 }
 for(const id of ['ch-text','ch-font','ch-border','ch-color','ch-bold','ch-language','ch-width','ch-invert'])$(id).oninput=build;
 $('ch-image').onchange=async e=>{
  const file=e.target.files?.[0];e.target.value='';if(!file)return;
  const gen=++photoGeneration;bitmap?.close();bitmap=null;display('');
  if(file.size>5*1024*1024||!['image/png','image/jpeg','image/webp'].includes(file.type)){status('ch-status','Choose PNG, JPEG or WebP up to 5 MiB.',true);return;}
  try{const next=await createImageBitmap(file);if(gen!==photoGeneration){next.close();return;}if(next.width*next.height>16000000){next.close();throw Error('Image exceeds 16 megapixels.');}bitmap=next;if(mode==='image')build();}
  catch(err){if(gen===photoGeneration&&mode==='image')status('ch-status',err.message||'Could not decode image.',true);}
 };
 open=()=>{if(['emoji','symbols'].includes(tab))load();};
 // Defer large Unicode data and first render until route is actually opened.
 categories();render();
}
