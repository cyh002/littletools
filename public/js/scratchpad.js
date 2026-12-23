import {$,el,copyWithFeedback,status,onCopy} from './ui.js?v=4';
import {beautifyFences,previewNote} from './scratch-code.js?v=2';
import {dataBlocks,withBlock,addHistory,clock,blockName,DATA_LANGS} from './scratch-blocks.js?v=3';
import {blankTable,mountTable,tableRows} from './scratch-table.js?v=1';
const KEY='littletools.scratchpad.v1',MAX_NOTES=20000,MAX_TABS=10,MAX_NAME=40,MAX_TASKS=100,MAX_TASK=300;
const MIN_W=320,MIN_H=320;
const empty=()=>({noteTabs:[{name:'Notes',text:''}],activeNote:0,size:null,tasks:[]});
// Other tools reach the Scratchpad only through these calls: Copy buttons feed the copy history (ui.js onCopy),
// and From Scratchpad lists copied data plus named blocks kept in notes.
let bridge=null;
/** Copied csv/tsv/json (newest first), then named ```csv / ```tsv / ```json blocks in notes. */
export function scratchpadBlocks(){return bridge?bridge.blocks():[];}
/** Wire a <select> that lists Scratchpad data; the list refreshes each time it is opened. */
export function bindScratchSelect(select,onPick){
  let blocks=[];
  const fill=()=>{
    blocks=scratchpadBlocks();select.replaceChildren(new Option(blocks.length?'From Scratchpad…':'From Scratchpad · copy a table first',''));
    for(const group of ['Copy history','Notes']){
      const items=blocks.map((b,i)=>[b,i]).filter(([b])=>b.group===group);if(!items.length)continue;
      const g=document.createElement('optgroup');g.label=group;for(const [b,i] of items)g.append(new Option(b.label,String(i)));select.append(g);
    }
  };
  fill();select.addEventListener('focus',fill);select.addEventListener('pointerdown',fill);
  select.addEventListener('change',()=>{if(select.value==='')return;const b=blocks[Number(select.value)];select.value='';if(b)onPick(b);});
}
export function validateScratch(raw){
  if(!raw||typeof raw!=='object')return empty();
  const noteTabs=Array.isArray(raw.noteTabs)?raw.noteTabs.filter(n=>n&&typeof n.text==='string').slice(0,MAX_TABS).map((n,i)=>({name:typeof n.name==='string'&&n.name.trim()?n.name.trim().slice(0,MAX_NAME):i?'Note '+(i+1):'Notes',text:n.text.slice(0,MAX_NOTES),...(n.kind==='table'?{kind:'table'}:{})})):[];
  if(!noteTabs.length)noteTabs.push({name:'Notes',text:typeof raw.notes==='string'?raw.notes.slice(0,MAX_NOTES):''});
  const activeNote=Number.isInteger(raw.activeNote)?Math.max(0,Math.min(noteTabs.length-1,raw.activeNote)):0;
  const size=raw.size&&Number.isFinite(raw.size.w)&&Number.isFinite(raw.size.h)?{w:Math.round(Math.min(4000,Math.max(MIN_W,raw.size.w))),h:Math.round(Math.min(4000,Math.max(MIN_H,raw.size.h)))}:null;
  return {noteTabs,activeNote,size,tasks:Array.isArray(raw.tasks)?raw.tasks.filter(x=>x&&typeof x.text==='string'&&x.text.trim()).slice(0,MAX_TASKS).map(x=>({text:x.text.slice(0,MAX_TASK),done:x.done===true})):[]};
}
export function scratchText(state){
  const s=validateScratch(state),tabs=s.noteTabs;
  const body=n=>n.kind==='table'?withBlock('', 'csv',blockName(n.name),n.text).text:n.text;
  const notes=tabs.length===1&&tabs[0].name==='Notes'&&tabs[0].kind!=='table'?tabs[0].text:tabs.filter(n=>n.text).map(n=>'## '+n.name+'\n\n'+body(n)).join('\n\n');
  return [notes,s.tasks.map(t=>'- ['+(t.done?'x':' ')+'] '+t.text).join('\n')].filter(Boolean).join('\n\n');
}
// Return the minimal replacement and the resulting selection for a four-space indent.
export function noteIndent(text,start,end,outdent=false){
  if(!outdent&&start===end)return {from:start,to:end,value:'    ',start:start+4,end:start+4};
  const from=start===0?0:text.lastIndexOf('\n',start-1)+1;
  const last=end>start&&text[end-1]==='\n'?end-1:end;
  const nl=text.indexOf('\n',last),to=nl<0?text.length:nl;
  const lines=text.slice(from,to).split('\n');
  let offset=from,newStart=start,newEnd=end;
  const value=lines.map(line=>{
    const remove=outdent?(line.match(/^(?:\t| {1,4})/)?.[0].length||0):0;
    const add=outdent?0:4;
    const move=pos=>pos>=offset?add-Math.min(remove,pos-offset):0;
    newStart+=move(start);newEnd+=move(end);
    offset+=line.length+1;
    return outdent?line.slice(remove):'    '+line;
  }).join('\n');
  return {from,to,value,start:newStart,end:newEnd};
}
export function init(){
  const panel=$('scratch-panel'),toggle=$('scratch-toggle'),notes=$('scratch-notes'),remember=$('scratch-remember'),list=$('scratch-list'),entry=$('scratch-new');
  const noteStrip=$('scratch-note-tabs'),nameInput=$('scratch-name'),preview=$('scratch-preview'),beautify=$('scratch-beautify'),nameHome=nameInput.parentElement;
  let state=empty(),stored=false,previewing=false,view='notes',previewEpoch=0,formatting=false,renaming=null;
  try{const raw=localStorage.getItem(KEY);if(raw!==null){state=validateScratch(JSON.parse(raw));stored=true;}}catch{}
  remember.checked=stored;
  const current=()=>state.noteTabs[state.activeNote];
  const tableRoot=$('scratch-table'),newMenu=$('scratch-new-menu');
  const tabLabel=note=>note.kind==='table'?'▦ '+note.name:note.name;
  function closeNew(){newMenu.hidden=true;$('scratch-note-add').setAttribute('aria-expanded','false');}
  const message=(s,error=false)=>status('scratch-status',s,error);
  function persist(){
    try{
      if(remember.checked){localStorage.setItem(KEY,JSON.stringify(state));message('Saved on this browser · not encrypted');}
      else{localStorage.removeItem(KEY);message('Tab only · not saved');}
    }catch{message('Browser storage unavailable; changes remain in this tab.',true);}
  }
  function counts(){
    const remaining=state.tasks.filter(t=>!t.done).length;
    $('scratch-count').textContent=remaining?String(remaining):'';
    $('scratch-count').hidden=!remaining;
    $('scratch-progress').textContent=state.tasks.length?remaining+' open / '+state.tasks.length+' tasks':'No tasks';
    $('scratch-add').disabled=state.tasks.length>=MAX_TASKS||!entry.value.trim();
    $('scratch-clear-done').disabled=!state.tasks.some(t=>t.done);
    $('scratch-copy').disabled=!scratchText(state);
    $('scratch-copy-note').disabled=!current().text;
    $('scratch-note-add').disabled=state.noteTabs.length>=MAX_TABS;
    $('scratch-note-delete').disabled=state.noteTabs.length<=1;
    beautify.disabled=formatting||!current().text.trim();
  }
  function renderTasks(focusIndex=-1,focusType='check'){
    list.replaceChildren();
    state.tasks.forEach((t,i)=>{
      const item=el('li',undefined,t.done?'scratch-task done':'scratch-task'),check=el('input'),edit=el('input'),remove=el('button','×','secondary small');
      check.type='checkbox';check.checked=t.done;check.setAttribute('aria-label','Complete task '+(i+1));check.dataset.taskCheck='';
      check.onchange=()=>{t.done=check.checked;item.classList.toggle('done',t.done);counts();persist();};
      edit.type='text';edit.value=t.text;edit.maxLength=MAX_TASK;edit.setAttribute('aria-label','Task '+(i+1));edit.dataset.taskEdit='';
      edit.oninput=()=>{if(edit.value.trim()){t.text=edit.value;counts();persist();}};edit.onblur=()=>{if(!edit.value.trim())edit.value=t.text;};
      remove.type='button';remove.setAttribute('aria-label','Delete task '+(i+1));remove.onclick=()=>{state.tasks.splice(i,1);renderTasks(Math.min(i,state.tasks.length-1),'check');persist();if(!state.tasks.length)entry.focus();};
      item.append(check,edit,remove);list.append(item);
    });
    counts();if(focusIndex>=0)list.children[focusIndex]?.querySelector(focusType==='edit'?'[data-task-edit]':'[data-task-check]')?.focus();
  }
  function finishRename(save=true){
    if(!renaming)return;
    const note=renaming;renaming=null;
    if(save&&nameInput.value.trim()){note.name=nameInput.value.trim().slice(0,MAX_NAME);persist();}
    const i=state.noteTabs.indexOf(note),button=noteStrip.querySelector('[data-note-index="'+i+'"]');
    if(button){button.textContent=tabLabel(note);button.title=note.name+' · Double-click or F2 to rename';button.hidden=false;}
    nameInput.hidden=true;nameHome.append(nameInput);
    return button;
  }
  function startRename(){
    if(renaming)return;
    const button=noteStrip.querySelector('[data-note-index="'+state.activeNote+'"]');
    if(!button)return;
    renaming=current();nameInput.value=renaming.name;button.before(nameInput);button.hidden=true;nameInput.hidden=false;nameInput.focus();nameInput.select();
  }
  nameInput.onkeydown=e=>{if(e.isComposing)return;if(e.key==='Enter'||e.key==='Escape'){e.preventDefault();e.stopPropagation();finishRename(e.key==='Enter')?.focus();}};
  nameInput.onblur=()=>finishRename();
  function renderTabs(){
    // Keep existing buttons connected across clicks so the browser can deliver dblclick.
    const buttons=[...noteStrip.querySelectorAll('[data-note-index]')];
    if(buttons.length!==state.noteTabs.length){noteStrip.replaceChildren();buttons.length=0;}
    state.noteTabs.forEach((note,i)=>{
      let b=buttons[i];
      if(!b){
        b=el('button',undefined,'secondary small scratch-note-tab');b.type='button';b.dataset.noteIndex=String(i);
        const select=()=>{finishRename();state.activeNote=i;setView('notes');persist();b.focus();};
        b.onclick=select;
        b.ondblclick=e=>{e.preventDefault();select();startRename();};
        b.onkeydown=e=>{if(e.key==='F2'){e.preventDefault();select();startRename();}};
        noteStrip.append(b);
      }
      if(b.textContent!==tabLabel(note))b.textContent=tabLabel(note);
      b.title=note.name+' · Double-click or F2 to rename';
      b.setAttribute('aria-pressed',String(view==='notes'&&i===state.activeNote));
    });
    const selected=noteStrip.querySelector('[aria-pressed="true"]');selected?.scrollIntoView({block:'nearest',inline:'nearest'});
  }
  async function showPreview(){
    const epoch=++previewEpoch,text=current().text;
    preview.replaceChildren(el('p','Loading preview…','muted'));
    try{const fragment=await previewNote(text);if(epoch===previewEpoch&&previewing&&view==='notes')preview.replaceChildren(fragment);}
    catch{if(epoch===previewEpoch){preview.replaceChildren(el('pre',text));message('Preview unavailable. Raw text preserved.',true);}}
  }
  function renderNote(){
    const isTable=current().kind==='table';
    $('scratch-note-toolbar').hidden=isTable;
    tableRoot.hidden=!isTable;
    if(isTable){
      notes.hidden=preview.hidden=true;previewEpoch++;preview.replaceChildren();
      if(view==='notes')mountTable(tableRoot,current(),()=>{counts();persist();},message);
      counts();return;
    }
    tableRoot.replaceChildren();
    notes.value=current().text;notes.hidden=previewing;preview.hidden=!previewing;
    $('scratch-edit').setAttribute('aria-pressed',String(!previewing));$('scratch-preview-button').setAttribute('aria-pressed',String(previewing));
    if(previewing&&view==='notes')showPreview();else{previewEpoch++;preview.replaceChildren();}
    counts();
  }
  function setView(next){
    closeNew();view=next;$('scratch-notes-view').hidden=next!=='notes';$('scratch-todo-view').hidden=next!=='todo';$('scratch-history-view').hidden=next!=='history';
    $('scratch-todo-button').setAttribute('aria-pressed',String(next==='todo'));$('scratch-history-button').setAttribute('aria-pressed',String(next==='history'));
    renderTabs();renderNote();if(next==='history')renderHistory();
  }
  let previousFocus=null;
  function open(on){
    if(on===!panel.hidden)return;
    if(on)previousFocus=document.activeElement;
    panel.hidden=!on;toggle.setAttribute('aria-expanded',String(on));
    if(on){(view==='history'?$('scratch-history-button'):view==='todo'?entry:current().kind==='table'?tableRoot.querySelector('button'):previewing?$('scratch-preview-button'):notes).focus({preventScroll:true});}
    else{
      finishRename();
      const target=previousFocus;previousFocus=null;
      if(target?.isConnected&&target!==document.body&&!target.closest('[hidden]')){
        target.focus({preventScroll:true});
        if(target.matches('iframe.tool-frame[data-lab="python"]')){
          target.contentWindow?.postMessage({type:'littletools:scratchpad-restore-focus'},new URL(target.dataset.src).origin);
          return;
        }
      }
      if(document.activeElement!==target||target===document.body)toggle.focus({preventScroll:true});
    }
  }
  toggle.onclick=()=>open(panel.hidden);$('scratch-close').onclick=()=>open(false);
  window.addEventListener('keydown',e=>{
    if(e.isComposing||e.getModifierState('AltGraph')||!e.altKey||!e.shiftKey||e.ctrlKey||e.metaKey||e.key.toLowerCase()!=='s')return;
    e.preventDefault();e.stopPropagation();
    if(!e.repeat)open(panel.hidden);
  },true);
  panel.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();if(!newMenu.hidden){closeNew();$('scratch-note-add').focus();}else open(false);}});
  $('scratch-todo-button').onclick=()=>{finishRename();setView('todo');entry.focus();};
  $('scratch-note-add').onclick=()=>{finishRename();if(state.noteTabs.length>=MAX_TABS)return;newMenu.hidden=!newMenu.hidden;$('scratch-note-add').setAttribute('aria-expanded',String(!newMenu.hidden));if(!newMenu.hidden)$('scratch-add-text').focus();};
  function addTab(kind){
    if(state.noteTabs.length>=MAX_TABS)return;
    const prefix=kind==='table'?'Table ':'Note ';let n=kind==='table'?1:2;
    while(state.noteTabs.some(t=>t.name===prefix+n))n++;
    state.noteTabs.push({name:prefix+n,text:kind==='table'?blankTable():'',...(kind==='table'?{kind}:{})});
    state.activeNote=state.noteTabs.length-1;previewing=false;setView('notes');persist();startRename();
  }
  $('scratch-add-text').onclick=()=>addTab('text');
  $('scratch-add-table').onclick=()=>addTab('table');
  $('scratch-note-delete').onclick=()=>{finishRename();if(state.noteTabs.length<=1||!confirm('Delete note "'+current().name+'"?'))return;state.noteTabs.splice(state.activeNote,1);state.activeNote=Math.min(state.activeNote,state.noteTabs.length-1);setView('notes');persist();};
  $('scratch-edit').onclick=()=>{previewing=false;renderNote();notes.focus();};
  $('scratch-preview-button').onclick=()=>{previewing=true;renderNote();};
  $('scratch-copy-note').onclick=()=>copyWithFeedback($('scratch-copy-note'),current().text);
  beautify.onclick=async()=>{
    if(formatting)return;const note=current(),original=note.text,owner=state;formatting=true;counts();beautify.textContent='Formatting…';
    try{
      const r=await beautifyFences(original);
      if(state!==owner||!state.noteTabs.includes(note)||note.text!==original){message('Note changed while formatting; nothing overwritten.',true);return;}
      if(r.text.length>MAX_NOTES){message('Formatted note exceeds 20,000 characters; unchanged.',true);return;}
      if(r.changed){note.text=r.text;if(current()===note)renderNote();persist();}
      message(r.total?r.changed+' formatted · '+r.failed+' failed · '+r.skipped+' skipped':'No closed code fences to format.',r.failed>0);
    }catch{message('Formatting unavailable; original note preserved.',true);}
    finally{formatting=false;beautify.textContent='Beautify';counts();}
  };
  notes.oninput=()=>{current().text=notes.value;counts();persist();};
  notes.onkeydown=e=>{
    if(e.key!=='Tab'||e.isComposing||e.ctrlKey||e.altKey||e.metaKey)return;
    e.preventDefault();
    const r=noteIndent(notes.value,notes.selectionStart,notes.selectionEnd,e.shiftKey);
    if(notes.value.length-(r.to-r.from)+r.value.length>MAX_NOTES){message('Note limit reached · 20,000 characters.',true);return;}
    if(notes.value.slice(r.from,r.to)===r.value)return;
    const direction=notes.selectionDirection;
    notes.setSelectionRange(r.from,r.to);
    // Use the native editing command where available to retain the browser undo stack.
    if(!document.execCommand('insertText',false,r.value)){notes.setRangeText(r.value,r.from,r.to,'end');}
    notes.setSelectionRange(r.start,r.end,direction);
    notes.oninput();
  };
  entry.oninput=counts;
  $('scratch-form').onsubmit=e=>{e.preventDefault();const text=entry.value.trim();if(!text||state.tasks.length>=MAX_TASKS)return;state.tasks.push({text,done:false});entry.value='';renderTasks();persist();entry.focus();};
  $('scratch-clear-done').onclick=()=>{state.tasks=state.tasks.filter(t=>!t.done);renderTasks();persist();entry.focus();};
  $('scratch-copy').onclick=()=>copyWithFeedback($('scratch-copy'),scratchText(state));
  remember.onchange=persist;
  $('scratch-clear').onclick=()=>{if(!confirm('Clear all scratchpad notes and tasks?'))return;finishRename(false);state=empty();entry.value='';previewing=false;setView('notes');renderTasks();persist();};
  // Copy history: last 20 Copy presses from any tool, newest first. Tab memory only: never saved, even with Remember.
  let history=[];
  const tool=btn=>{
    const sec=btn?.closest?.('section.lab'),name=sec?.querySelector('.section-head h2')?.textContent.trim()||document.title.replace(/\s*[·|-].*$/,'')||'LittleTools';
    const label=(btn?.dataset?.copyLabel||btn?.textContent||'').trim();return label&&!/^Cop(ied|y failed)/.test(label)?name+' · '+label:name;
  };
  function keep(entry){
    const name=blockName(entry.source.split(' · ')[0]+'_'+clock(entry.time).replace(':',''));
    try{const r=bridge.save(entry.lang==='text'?'text':entry.lang,name,entry.text);message('Kept as '+name+' in '+r.note);}catch(e){message(e.message,true);}
  }
  function renderHistory(){
    const list=$('scratch-history-list');list.replaceChildren();
    $('scratch-history-count').textContent=history.length?history.length+' of 20 · newest first':'';
    $('scratch-history-clear').disabled=!history.length;
    if(!history.length){list.append(el('li','Press Copy in any tool and it lands here.','muted'));return;}
    for(const h of history){
      const item=el('li',undefined,'scratch-hist'),meta=el('div',undefined,'scratch-hist-meta');
      meta.append(el('strong',h.source),el('span',clock(h.time)+' · '+(h.tooLarge?'too large to keep · ':'')+(h.size<1024?h.size+' chars':(h.size/1024).toFixed(1)+' KB')+(h.lang&&h.lang!=='text'?' · '+h.lang:'')));
      item.append(meta);
      if(!h.tooLarge){
        const lines=h.text.split('\n'),pre=el('pre',lines.slice(0,5).join('\n').slice(0,400)+(lines.length>5||h.text.length>400?'\n…':''),'scratch-hist-text');
        const actions=el('div',undefined,'scratch-hist-actions'),again=el('button','Copy','secondary small'),k=el('button','Keep in note','secondary small');
        again.type=k.type='button';again.onclick=()=>copyWithFeedback(again,h.text);k.onclick=()=>keep(h);k.title='Save as a named block in the current note';
        actions.append(again,k);item.append(pre,actions);
      }
      list.append(item);
    }
  }
  const historyCount=()=>{const b=$('scratch-history-badge');b.textContent=String(history.length);b.hidden=!history.length;};
  onCopy((text,btn)=>{
    if(btn?.closest?.('#scratch-panel,[data-no-history]'))return;
    history=addHistory(history,text,tool(btn));historyCount();if(view==='history'&&!panel.hidden)renderHistory();
  });
  $('scratch-history-button').onclick=()=>{finishRename();setView('history');};
  $('scratch-history-clear').onclick=()=>{history=[];historyCount();renderHistory();message('Copy history cleared');};
  bridge={
    blocks:()=>[
      ...history.filter(h=>!h.tooLarge&&DATA_LANGS.includes(h.lang)).map(h=>({group:'Copy history',lang:h.lang,body:h.text,name:'',label:clock(h.time)+' · '+h.source+' · '+h.lang})),
      ...state.noteTabs.flatMap((n,i)=>{
        if(n.kind==='table'){try{tableRows(n.text);return [{group:'Notes',lang:'csv',name:n.name,body:n.text,note:n.name,noteIndex:i,label:n.name+' · table'}];}catch{return [];}}
        return dataBlocks(n.text).map((b,k)=>({group:'Notes',lang:b.lang,name:b.name,body:b.body,note:n.name,noteIndex:i,label:(b.name||n.name+' block '+(k+1))+' · '+b.lang+' · '+n.name}));
      })
    ],
    save(lang,name,body){
      finishRename();
      let i=state.noteTabs.findIndex(n=>n.kind!=='table'&&dataBlocks(n.text).some(b=>b.lang===lang&&b.name===name));
      if(i<0)i=current().kind==='table'?state.noteTabs.findIndex(n=>n.kind!=='table'):state.activeNote;
      if(i<0){if(state.noteTabs.length>=MAX_TABS)throw Error('Create a text note to keep this block.');i=state.noteTabs.length;state.noteTabs.push({name:'Notes',text:''});renderTabs();}
      const note=state.noteTabs[i],r=withBlock(note.text,lang,name,body);
      if(r.text.length>MAX_NOTES)throw Error('Too large for a note (20,000 characters). Download it instead.');
      note.text=r.text;
      if(i===state.activeNote&&view==='notes')renderNote();else counts();
      persist();
      return {note:note.name,replaced:r.replaced};
    }
  };
  // Diagonal resize from the top-left corner: the panel is docked bottom-right, so that corner is the free one.
  const grip=$('scratch-resize');
  const limits=()=>({w:Math.max(MIN_W,innerWidth-32),h:Math.max(MIN_H,innerHeight-96)});
  function applySize(){
    if(!state.size){panel.classList.remove('sized');panel.style.width='';panel.style.height='';return;}
    const max=limits();panel.classList.add('sized');
    panel.style.width=Math.min(max.w,Math.max(MIN_W,state.size.w))+'px';panel.style.height=Math.min(max.h,Math.max(MIN_H,state.size.h))+'px';
  }
  const sizeText=()=>{const r=panel.getBoundingClientRect();return Math.round(r.width)+' × '+Math.round(r.height);};
  grip.onpointerdown=e=>{
    if(e.button!==0)return;e.preventDefault();grip.setPointerCapture(e.pointerId);grip.classList.add('dragging');
    const r=panel.getBoundingClientRect(),sx=e.clientX,sy=e.clientY;
    grip.onpointermove=m=>{const max=limits();state.size={w:Math.round(Math.min(max.w,Math.max(MIN_W,r.width-(m.clientX-sx)))),h:Math.round(Math.min(max.h,Math.max(MIN_H,r.height-(m.clientY-sy))))};applySize();message(sizeText());};
    grip.onpointerup=grip.onpointercancel=()=>{grip.onpointermove=grip.onpointerup=grip.onpointercancel=null;grip.classList.remove('dragging');persist();};
  };
  grip.onkeydown=e=>{
    const step=e.shiftKey?64:16,d={ArrowLeft:[step,0],ArrowRight:[-step,0],ArrowUp:[0,step],ArrowDown:[0,-step]}[e.key];
    if(!d)return;e.preventDefault();e.stopPropagation();
    const r=panel.getBoundingClientRect(),max=limits();
    state.size={w:Math.round(Math.min(max.w,Math.max(MIN_W,r.width+d[0]))),h:Math.round(Math.min(max.h,Math.max(MIN_H,r.height+d[1])))};
    applySize();persist();message(sizeText());
  };
  grip.ondblclick=()=>{state.size=null;applySize();persist();message('Default size');};
  addEventListener('resize',applySize);
  const clearAll=$('scratch-clear').onclick;$('scratch-clear').onclick=()=>{clearAll();history=[];historyCount();if(view==='history')renderHistory();applySize();};
  applySize();
  setView('notes');renderTasks();message(stored?'Saved on this browser · not encrypted':'Tab only · not saved');
}
