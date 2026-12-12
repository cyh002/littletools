import {analyze,role,transform,LIMIT,normalize,tokenize,frequencyGroup,phraseMatches,previewDiff} from './word-core.js?v=2';
import {randomText,validateTextBatch,bufferedRandom} from './random-text.js?v=3';
import {copyWithFeedback,download} from '../ui.js?v=4';
const $=id=>document.getElementById(id);
export function init(){
 const source=$('wc-source'),view=$('wc-view'),lens=$('wc-lens'),panel=$('wc-panel'),status=$('wc-status');
 let mode='edit',selected='',report='frequency',custom=[],history=[],data,colorBy='frequency',customGroups=['','','',''],enabled=new Set([0,1,2,3,4,5,6]);
 const groups=['Common connecting words','Appears once · 1×','Occasional · 2×','Recurring · 3–4×','Frequent · 5–7×','Very frequent · 8–12×','Highly repeated · 13+×'];
 const examples={ 'wc-cleanup-cards':[['spaces','Remove extra spaces','Hello   world'],['hesitation','Remove um / uh / erm / uhm','Um, hello'],['timestamps','Remove timestamps','00:12 Hello'],['punctuation','Remove punctuation','Hello, world!'],['dashes','Replace em dashes with commas','Hello — world'],['quotes','Normalize curly quotes','“Hello”'],['bold','Remove bold Markdown markers','**Hello**'],['blanklines','Reduce extra blank lines','Hello\n\n\nworld']], 'wc-case-cards':[['lower','Lowercase'],['upper','Uppercase'],['title','Title case'],['sentence','Sentence case'],['invert','Invert case']], 'wc-advanced-cards':[['snake','snake_case','Hello World'],['kebab','kebab-case','Hello World'],['camel','camelCase','Hello World'],['pascal','PascalCase','hello world'],['constant','CONSTANT_CASE','Hello World'],['sort','Sort lines A–Z','Banana\nApple'],['dedupe','Remove duplicate lines','Apple\nApple']]};
 for(const [id,items] of Object.entries(examples))for(const [op,name,before='hello WORLD'] of items){
  const b=document.createElement('button');b.type='button';b.className='secondary wc-op-card';b.dataset.wcOp=op;b.setAttribute('aria-label',name);
  const title=document.createElement('strong');title.textContent=name;b.append(title);
  const [left,right]=previewDiff(before,transform(before,op));
  for(const [label,parts] of [['Before',left],['After',right]]){
   const row=document.createElement('span');row.className='wc-example '+label.toLowerCase();const caption=document.createElement('span');caption.className='wc-example-label';caption.textContent=label;
   const value=document.createElement('span');value.className='wc-example-value';
   for(const part of parts){const mark=document.createElement('span');mark.textContent=part.text===' '&&op==='spaces'?'·':part.text==='\n'?'↵\n':part.text;if(part.changed)mark.className='wc-change';value.append(mark);}
   row.append(caption,value);b.append(row);
  }$(id).append(b);
 }
 function legend(){const list=$('wc-legend');list.replaceChildren();groups.forEach((name,i)=>{const b=document.createElement('button');b.type='button';b.className='secondary small wc-group';b.setAttribute('aria-pressed',String(enabled.has(i)));const sw=document.createElement('span');sw.className='wc-swatch wc-band-'+i;sw.setAttribute('aria-hidden','true');b.append(sw,document.createTextNode(name));b.onclick=()=>{enabled.has(i)?enabled.delete(i):enabled.add(i);b.setAttribute('aria-pressed',String(enabled.has(i)));paint();};list.append(b);});}

 try{const x=JSON.parse(localStorage.getItem('lt-word-dictionary')||'[]');if(Array.isArray(x))custom=x.filter(v=>typeof v==='string').slice(0,100);}catch{}
 function showReport(){
  const rows=report==='fillers'?data.fillerFrequency:report==='ai'?data.aiFrequency:report==='phrases'?data.phrases:data.frequency;
  const list=$('wc-ranks');list.replaceChildren();for(const [key,n] of rows.slice(0,20)){const b=document.createElement('button');b.type='button';b.className='secondary small wc-rank';b.textContent=key+' · '+n;b.onclick=()=>{selected=selected===key?'':key;paint();};list.append(b);}
  if(!rows.length)list.textContent='No matches.';
 }
 function paint(){
  const s=source.value;view.replaceChildren();view.hidden=mode!=='frequency'&&mode!=='speech';source.hidden=!view.hidden;if(view.hidden){$('wc-selection').textContent='';return;}
  const frag=document.createDocumentFragment(),marks=new Map();
  const active=mode==='speech'?data.fillers:[];
  for(const h of active)for(let i=h.first;i<h.first+h.length;i++)marks.set(i,'filler');
  const freq=new Map(data.frequency),customMarks=new Map();
  if(mode==='frequency'&&colorBy==='custom')customGroups.forEach((value,g)=>{for(const phrase of value.split(',').map(v=>v.trim()).filter(Boolean))for(const h of phraseMatches(s,data.tokens,phrase))for(let i=h.first;i<h.first+h.length;i++)if(!customMarks.has(i))customMarks.set(i,g);});
  const pattern=tokenize(selected).map(t=>t.key),matched=new Set();
  if(pattern.length)for(let i=0;i<data.tokens.length;i++)if(pattern.every((p,j)=>data.tokens[i+j]?.key===p&&(j===0||/^\s+$/.test(s.slice(data.tokens[i+j-1].end,data.tokens[i+j].start)))))for(let j=0;j<pattern.length;j++)matched.add(i+j);
  let end=0;
  data.tokens.forEach((t,i)=>{frag.append(document.createTextNode(s.slice(end,t.start)));const span=document.createElement('span');span.textContent=t.text;span.dataset.word=t.key;
   const r=role(t);span.className='wc-token '+(marks.get(i)||'');
   if(mode==='frequency'&&colorBy==='frequency'){const g=frequencyGroup(t,freq.get(t.key)||0);span.classList.add(enabled.has(g)?'wc-band-'+g:'wc-dim');if(r==='logic')span.classList.add('logic');}
   if(mode==='frequency'&&colorBy==='custom')span.classList.add(customMarks.has(i)?'wc-custom-'+customMarks.get(i):'wc-dim');
   if(matched.has(i))span.classList.add('wc-selected');frag.append(span);end=t.end;});
  frag.append(document.createTextNode(s.slice(end)));view.append(frag);
  $('wc-selection').textContent=selected?selected+' · '+(pattern.length?matched.size/pattern.length:0)+' occurrences':'';
 }
 function render(){try{data=analyze(source.value,custom);$('wc-words').textContent=data.words+' words';$('wc-chars').textContent=data.characters+' chars';$('wc-fillers').textContent=data.fillers.length+' potential fillers';$('wc-read').textContent=(data.words/220).toFixed(1)+' min read';$('wc-rate').textContent=mode==='speech'?(data.words?100*data.fillers.length/data.words:0).toFixed(1)+' hits / 100 words · '+Math.round(data.words/130*60)+' sec speaking at 130 wpm':data.unique+' unique words · '+data.words+' total';status.textContent='';paint();showReport();}catch(e){status.textContent=e.message;view.replaceChildren();}}
 function apply(next){if(next===source.value){status.textContent='No changes needed.';return;}if(next.length>LIMIT){status.textContent='Output exceeds input limit.';return;}history.push(source.value);if(history.length>20)history.shift();source.value=next;selected='';render();$('wc-undo').disabled=false;}
 source.oninput=()=>{selected='';render();};function setLens(next){mode=next;selected='';panel.hidden=mode==='edit';$('wc-transform').hidden=mode!=='cleanup';$('wc-generate').hidden=mode!=='generate';$('wc-analysis').hidden=mode!=='frequency'&&mode!=='speech';$('wc-frequency-controls').hidden=mode!=='frequency';$('wc-filler-settings').hidden=mode!=='speech';$('wc-report-label').hidden=mode==='speech';$('wc-panel-title').textContent=mode==='cleanup'?'Clean up text':mode==='speech'?'Speech analysis':mode==='generate'?'Generate sentences':'Word frequency';report=mode==='speech'?'fillers':'frequency';$('wc-report').value=report;for(const b of lens.querySelectorAll('[data-wc-lens]'))b.setAttribute('aria-pressed',String(b.dataset.wcLens===mode));render();}
 lens.onclick=e=>{const b=e.target.closest('[data-wc-lens]');if(b){setLens(mode===b.dataset.wcLens?'edit':b.dataset.wcLens);if(mode==='edit')source.focus();}};
 $('wc-close').onclick=()=>{const previous=mode;setLens('edit');lens.querySelector('[data-wc-lens="'+previous+'"]')?.focus();};
 view.onclick=e=>{const word=e.target.closest('[data-word]')?.dataset.word;if(word){selected=word;paint();}};
 $('wc-words').onclick=()=>setLens('frequency');
 $('wc-fillers').onclick=()=>setLens('speech');
 $('wc-report').onchange=e=>{report=e.target.value;selected='';paint();showReport();};
 $('wc-color-by').onchange=e=>{colorBy=e.target.value;$('wc-legend').hidden=colorBy!=='frequency';$('wc-frequency-actions').hidden=colorBy!=='frequency';$('wc-custom-groups').hidden=colorBy!=='custom';paint();};
 $('wc-show-all').onclick=()=>{enabled=new Set(groups.map((_,i)=>i));legend();paint();};
 $('wc-repetition').onclick=()=>{enabled=new Set([4,5,6]);legend();paint();};
 $('wc-custom-groups').oninput=e=>{if(e.target.matches('[data-wc-group]')){customGroups[Number(e.target.dataset.wcGroup)]=e.target.value;paint();}};
 const genOutput=$('wc-gen-output'),genStatus=$('wc-gen-status');
 $('wc-gen-run').onclick=()=>{try{const words=$('wc-gen-words').valueAsNumber,quantity=$('wc-gen-quantity').valueAsNumber;validateTextBatch(words,quantity);const random=bufferedRandom();const options={words,punctuation:$('wc-gen-punctuation').checked,letters:$('wc-gen-letters').checked,digits:$('wc-gen-digits').checked,symbols:$('wc-gen-symbols').checked};genOutput.value=Array.from({length:quantity},()=>randomText(options,random)).join('\n');genOutput.hidden=$('wc-gen-actions').hidden=false;genStatus.textContent=quantity+' result(s) · '+words+' words each';}catch(e){genOutput.value='';genOutput.hidden=$('wc-gen-actions').hidden=true;genStatus.textContent=e.message;}};
 $('wc-gen-append').onclick=()=>{const next=source.value+(source.value?'\n':'')+genOutput.value;if(next.length>LIMIT){genStatus.textContent='Editor limit exceeded; copy or download the batch instead.';return;}apply(next);genStatus.textContent='Appended · Undo available';};
 $('wc-gen-replace').onclick=()=>{if(genOutput.value.length>LIMIT){genStatus.textContent='Editor limit exceeded; copy or download the batch instead.';return;}apply(genOutput.value);genStatus.textContent='Editor replaced · Undo available';};
 $('wc-gen-copy').onclick=()=>copyWithFeedback($('wc-gen-copy'),genOutput.value);
 $('wc-gen-download').onclick=()=>download('littletools-text.txt',genOutput.value,'text/plain;charset=utf-8');
 $('wc-copy').onclick=()=>copyWithFeedback($('wc-copy'),source.value);
 $('wc-clear').onclick=()=>apply('');
 $('wc-undo').onclick=()=>{if(history.length){source.value=history.pop();selected='';render();}$('wc-undo').disabled=!history.length;};
 $('wc-transform').onclick=e=>{const b=e.target.closest('[data-wc-op]');if(!b)return;const before=source.value;apply(transform(before,b.dataset.wcOp));if(source.value!==before)status.textContent=(b.getAttribute('aria-label')||b.textContent.trim())+' applied · Undo available';};
 $('wc-replace').onclick=()=>apply(transform(source.value,'replace',$('wc-find').value,$('wc-replacement').value));
 $('wc-add').onclick=()=>{const v=normalize($('wc-custom').value.trim());if(!v||v.length>120||custom.length>=100||custom.includes(v))return;custom.push(v);$('wc-custom').value='';save();};
 $('wc-dictionary').onclick=e=>{const b=e.target.closest('button[data-phrase]');if(b){custom=custom.filter(x=>x!==b.dataset.phrase);save();}};
 function save(){try{localStorage.setItem('lt-word-dictionary',JSON.stringify(custom));}catch{}const d=$('wc-dictionary');d.replaceChildren();for(const x of custom){const b=document.createElement('button');b.type='button';b.className='secondary small';b.dataset.phrase=x;b.textContent=x+' ×';d.append(b);}render();}
 legend();save();
}
