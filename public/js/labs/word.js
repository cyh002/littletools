import {analyze,role,transform,LIMIT,normalize,tokenize} from './word-core.js?v=1';
import {copyWithFeedback} from '../ui.js?v=4';
const $=id=>document.getElementById(id);
export function init(){
 const source=$('wc-source'),view=$('wc-view'),lens=$('wc-lens'),detail=$('wc-detail'),status=$('wc-status');
 let mode='edit',selected='',report='frequency',custom=[],history=[],data;
 try{const x=JSON.parse(localStorage.getItem('lt-word-dictionary')||'[]');if(Array.isArray(x))custom=x.filter(v=>typeof v==='string').slice(0,100);}catch{}
 function showReport(){
  const rows=report==='fillers'?data.fillerFrequency:report==='ai'?data.aiFrequency:report==='phrases'?data.phrases:data.frequency;
  const list=$('wc-ranks');list.replaceChildren();for(const [key,n] of rows.slice(0,20)){const b=document.createElement('button');b.type='button';b.className='secondary small wc-rank';b.textContent=key+' · '+n;b.onclick=()=>{selected=key;if(mode==='edit')setLens(report==='fillers'?'speech':report==='ai'?'ai':'frequency');else paint();};list.append(b);}
  if(!rows.length)list.textContent='No matches.';
 }
 function paint(){
  const s=source.value;view.replaceChildren();source.hidden=mode!=='edit';view.hidden=mode==='edit';if(mode==='edit')return;
  const frag=document.createDocumentFragment(),marks=new Map();
  const active=mode==='speech'?data.fillers:mode==='ai'?data.aiHits:[];
  for(const h of active)for(let i=h.first;i<h.first+h.length;i++)marks.set(i,mode==='speech'?'filler':'ai');
  const freq=new Map(data.frequency),max=data.frequency[0]?.[1]||1;
  const pattern=tokenize(selected).map(t=>t.key),matched=new Set();
  if(pattern.length)for(let i=0;i<data.tokens.length;i++)if(pattern.every((p,j)=>data.tokens[i+j]?.key===p&&(j===0||/^\s+$/.test(s.slice(data.tokens[i+j-1].end,data.tokens[i+j].start)))))for(let j=0;j<pattern.length;j++)matched.add(i+j);
  let end=0;
  data.tokens.forEach((t,i)=>{frag.append(document.createTextNode(s.slice(end,t.start)));const span=document.createElement('span');span.textContent=t.text;span.dataset.word=t.key;
   const r=role(t);span.className='wc-token '+(marks.get(i)||((mode==='focus'||mode==='frequency')?r:''));
   if(mode==='frequency'&&r==='content')span.classList.add('wc-heat-'+Math.min(3,Math.floor(3*(freq.get(t.key)||0)/max)));
   if(matched.has(i))span.classList.add('wc-selected');frag.append(span);end=t.end;});
  frag.append(document.createTextNode(s.slice(end)));view.append(frag);
  $('wc-selection').textContent=selected?selected+' · '+(pattern.length?matched.size/pattern.length:0)+' occurrences':'';
 }
 function render(){try{data=analyze(source.value,custom);$('wc-words').textContent=data.words+' words';$('wc-chars').textContent=data.characters+' chars';$('wc-fillers').textContent=data.fillers.length+' potential fillers';$('wc-read').textContent=(data.words/220).toFixed(1)+' min read';$('wc-rate').textContent=(data.words?100*data.fillers.length/data.words:0).toFixed(1)+' hits / 100 words · English phrase matches';status.textContent='';paint();showReport();}catch(e){status.textContent=e.message;view.replaceChildren();}}
 function apply(next){if(next===source.value){status.textContent='No changes needed.';return;}if(next.length>LIMIT){status.textContent='Output exceeds input limit.';return;}history.push(source.value);if(history.length>20)history.shift();source.value=next;selected='';render();$('wc-undo').disabled=false;}
 source.oninput=()=>{selected='';render();};function setLens(next){mode=next;for(const b of lens.querySelectorAll('[data-wc-lens]'))b.setAttribute('aria-pressed',String(b.dataset.wcLens===mode));paint();}
 lens.onclick=e=>{const b=e.target.closest('[data-wc-lens]');if(b){setLens(b.dataset.wcLens);if(mode==='edit')source.focus();}};
 view.onclick=e=>{const word=e.target.closest('[data-word]')?.dataset.word;if(word){selected=word;paint();}};
 $('wc-words').onclick=()=>{report='frequency';detail.open=true;$('wc-report').value=report;showReport();};
 $('wc-fillers').onclick=()=>{report='fillers';detail.open=true;$('wc-report').value=report;setLens('speech');showReport();};
 $('wc-report').onchange=e=>{report=e.target.value;showReport();};
 $('wc-copy').onclick=()=>copyWithFeedback($('wc-copy'),source.value);
 $('wc-clear').onclick=()=>apply('');
 $('wc-undo').onclick=()=>{if(history.length){source.value=history.pop();selected='';render();}$('wc-undo').disabled=!history.length;};
 $('wc-transform').onclick=e=>{const b=e.target.closest('[data-wc-op]');if(!b)return;const before=source.value;apply(transform(before,b.dataset.wcOp));if(source.value!==before)status.textContent=(b.getAttribute('aria-label')||b.textContent.trim())+' applied · Undo available';};
 $('wc-replace').onclick=()=>apply(transform(source.value,'replace',$('wc-find').value,$('wc-replacement').value));
 $('wc-add').onclick=()=>{const v=normalize($('wc-custom').value.trim());if(!v||v.length>120||custom.length>=100||custom.includes(v))return;custom.push(v);$('wc-custom').value='';save();};
 $('wc-dictionary').onclick=e=>{const b=e.target.closest('button[data-phrase]');if(b){custom=custom.filter(x=>x!==b.dataset.phrase);save();}};
 function save(){try{localStorage.setItem('lt-word-dictionary',JSON.stringify(custom));}catch{}const d=$('wc-dictionary');d.replaceChildren();for(const x of custom){const b=document.createElement('button');b.type='button';b.className='secondary small';b.dataset.phrase=x;b.textContent=x+' ×';d.append(b);}render();}
 save();
}
